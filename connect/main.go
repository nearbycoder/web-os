// Dusk Connect is optional. It never binds to a wildcard address. The two
// listeners have different authentication and deliberately disjoint APIs.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"time"
)

const port = "43127"
const defaultOrigin = "https://os.nearbycoder.com"
const build = "1"

var tailRange = netip.MustParsePrefix("100.64.0.0/10")

type identity struct {
	BackendState string
	Self         struct {
		ID           string
		UserID       uint64
		TailscaleIPs []netip.Addr
		Tags         []string
	}
}
type owner struct {
	ip   netip.Addr
	user uint64
	id   string
	cli  string
}

func control(ctx context.Context, bin string, out any, args ...string) error {
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	b, err := exec.CommandContext(ctx, bin, args...).Output()
	if err != nil {
		return err
	}
	return json.Unmarshal(b, out)
}
func tailOwner(ctx context.Context) (owner, error) {
	bin, err := exec.LookPath("tailscale")
	if err != nil {
		return owner{}, errors.New("install Tailscale and make the tailscale CLI available first")
	}
	var info identity
	if err = control(ctx, bin, &info, "status", "--json"); err != nil {
		return owner{}, errors.New("cannot read tailscale status")
	}
	me := info.Self
	if info.BackendState != "Running" || me.UserID == 0 || me.ID == "" || len(me.Tags) != 0 {
		return owner{}, errors.New("sign in to Tailscale as a user on an untagged device")
	}
	for _, a := range me.TailscaleIPs {
		if tailRange.Contains(a) {
			return owner{a, me.UserID, me.ID, bin}, nil
		}
	}
	return owner{}, errors.New("no Tailscale IPv4 address was found")
}

type peer struct {
	Node struct {
		User, Sharer uint64
		Tags         []string
		Expired      bool
		Addresses    []netip.Prefix
	}
	UserProfile struct{ ID uint64 }
}

func (p peer) matches(ip netip.Addr, user uint64) bool {
	if !tailRange.Contains(ip) || user == 0 || p.UserProfile.ID != user || p.Node.User != user || p.Node.Sharer != 0 || len(p.Node.Tags) != 0 || p.Node.Expired {
		return false
	}
	for _, a := range p.Node.Addresses {
		if a.Addr() == ip && a.Bits() == 32 {
			return true
		}
	}
	return false
}
func (me owner) allows(ctx context.Context, remote string) bool {
	source, err := netip.ParseAddrPort(remote)
	if err != nil || !tailRange.Contains(source.Addr()) {
		return false
	}
	var p peer
	// Derive identity from the daemon and the TCP peer. Ignore every forwarded
	// header and reject subnet routes, shares, tagged nodes and other members.
	if control(ctx, me.cli, &p, "whois", "--json", source.String()) != nil || !p.matches(source.Addr(), me.user) {
		return false
	}
	// A user may have switched tailnets while the helper was running.
	now, err := tailOwner(ctx)
	return err == nil && me.id == now.id && me.user == now.user && me.ip == now.ip
}

type service struct {
	origin    string
	localHost string
	tailHost  string
	ownerID   string
	authorize func(context.Context, string) bool
	sessions  *files
	slots     chan struct{}
	dial      func(context.Context, string, string) (net.Conn, error)
}

func newService(origin string) *service {
	return &service{origin: origin, localHost: net.JoinHostPort("127.0.0.1", port), slots: make(chan struct{}, 48), dial: dialPublic}
}
func (s *service) handler(local bool) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'none'")
		deny := func() { http.Error(w, "Access denied", http.StatusForbidden) }
		if local {
			if r.Host != s.localHost || r.Method != "GET" || len(r.Header.Values("Origin")) != 1 || r.Header.Get("Origin") != s.origin || !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
				deny()
				return
			}
		} else if r.Host != s.tailHost || len(r.Header.Values("Origin")) != 0 || r.Header.Get("X-Dusk-Client") != build || s.authorize == nil {
			deny()
			return
		}
		select {
		case s.slots <- struct{}{}:
			defer func() { <-s.slots }()
		default:
			http.Error(w, "Busy", 429)
			return
		}
		if !local && !s.authorize(r.Context(), r.RemoteAddr) {
			deny()
			return
		}
		switch r.URL.Path {
		case "/v1/ready":
			if r.Method != "GET" {
				deny()
				return
			}
			if local {
				s.probe(w, r)
				return
			}
			reply(w, map[string]any{"service": "dusk-connect", "version": 1, "id": s.ownerID})
		case "/v1/stream":
			if r.Method != "GET" {
				deny()
				return
			}
			s.tunnel(w, r, local)
		case "/v1/session/debian", "/v1/session/alpine":
			if local || s.sessions == nil {
				deny()
				return
			}
			s.sessions.serve(w, r, strings.TrimPrefix(r.URL.Path, "/v1/session/"))
		default:
			http.NotFound(w, r)
		}
	})
}

func listen(addr string, handler http.Handler) (*http.Server, error) {
	l, err := net.Listen("tcp4", addr)
	if err != nil {
		return nil, err
	}
	srv := &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 45 * time.Second, WriteTimeout: 45 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 8192}
	go func() {
		if err := srv.Serve(l); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()
	return srv, nil
}
func validOrigin(s string) bool {
	u, err := url.Parse(s)
	if err != nil || u.Host == "" || u.User != nil || s != u.Scheme+"://"+u.Host || strings.ContainsAny(u.Host, "*?[]") {
		return false
	}
	return u.Scheme == "https" || u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost")
}

func main() {
	tail := flag.Bool("tailnet", false, "allow my own Tailscale devices to sync desktop sessions and route web traffic")
	local := flag.Bool("local", true, "serve a browser on this computer through loopback")
	origin := flag.String("origin", defaultOrigin, "one exact HTTPS site origin for the loopback connection")
	flag.Parse()
	if !validOrigin(*origin) || !*tail && !*local {
		log.Fatal("Choose a listener and an exact site origin")
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	s := newService(*origin)
	if *tail {
		me, err := tailOwner(ctx)
		if err != nil {
			log.Fatal(err)
		}
		dir, err := os.UserConfigDir()
		if err != nil {
			log.Fatal(err)
		}
		s.tailHost = net.JoinHostPort(me.ip.String(), port)
		s.authorize = me.allows
		s.ownerID = me.id
		s.sessions = &files{dir: filepath.Join(dir, "dusk-connect", "sessions", me.id)}
		server, err := listen(s.tailHost, s.handler(false))
		if err != nil {
			log.Fatalf("Cannot listen on your Tailscale address. Check your Tailscale network interface. %v", err)
		}
		defer server.Close()
		fmt.Printf("Private session and web access available to your own Tailscale devices at %s.\n", s.tailHost)
	}
	if *local {
		server, err := listen(s.localHost, s.handler(true))
		if err != nil {
			log.Fatal("Cannot listen on loopback. Is Dusk Connect already running?")
		}
		defer server.Close()
		fmt.Printf("Open %s and select Remote Access → Use this computer.\n", *origin)
	}
	fmt.Println("Only public web destinations on ports 80 and 443 are allowed. Press Ctrl+C to stop.")
	<-ctx.Done()
}
