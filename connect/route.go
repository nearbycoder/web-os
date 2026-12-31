package main

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"time"

	"github.com/coder/websocket"
)

// Restrict both listeners to public IPv4 web destinations. Resolve once,
// check every answer, then connect to the chosen numeric address. IPv6 and
// literal mapped addresses are declined instead of being reinterpreted.
var excluded = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"), tailRange,
	netip.MustParsePrefix("169.254.0.0/16"),
	netip.MustParsePrefix("192.0.0.0/24"), netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("192.88.99.0/24"), netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("198.51.100.0/24"), netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("224.0.0.0/3"),
}

func public(a netip.Addr) bool {
	if !a.Is4() || !a.IsGlobalUnicast() || a.IsPrivate() {
		return false
	}
	for _, p := range excluded {
		if p.Contains(a) {
			return false
		}
	}
	return true
}

func publicName(s string) bool {
	if len(s) > 253 || !strings.Contains(s, ".") {
		return false
	}
	s = strings.ToLower(s)
	for _, suffix := range []string{".local", ".internal", ".ts.net", ".localhost", ".lan", ".arpa", ".onion"} {
		if strings.HasSuffix(s, suffix) {
			return false
		}
	}
	for _, label := range strings.Split(s, ".") {
		if label == "" || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return false
		}
		for _, r := range label {
			if (r < 'a' || r > 'z') && (r < '0' || r > '9') && r != '-' {
				return false
			}
		}
	}
	return true
}

var blocked = errors.New("destination unavailable")

func dialPublic(ctx context.Context, host, port string) (net.Conn, error) {
	if port != "80" && port != "443" {
		return nil, blocked
	}
	timeout, cancel := context.WithTimeout(ctx, 13*time.Second)
	defer cancel()
	var addrs []netip.Addr
	if a, e := netip.ParseAddr(host); e == nil {
		addrs = []netip.Addr{a}
	} else {
		if !publicName(host) {
			return nil, blocked
		}
		var err error
		addrs, err = net.DefaultResolver.LookupNetIP(timeout, "ip4", host+".")
		if err != nil || len(addrs) == 0 {
			return nil, blocked
		}
	}
	for _, addr := range addrs {
		if !public(addr.Unmap()) {
			return nil, blocked
		}
	}
	if strings.Contains(host, ":") {
		return nil, blocked
	}
	// Do not connect to another service on this computer's public IP either.
	if local, err := net.InterfaceAddrs(); err == nil {
		for _, a := range local {
			if prefix, err := netip.ParsePrefix(a.String()); err == nil {
				for _, addr := range addrs {
					if addr.Unmap() == prefix.Addr().Unmap() {
						return nil, blocked
					}
				}
			}
		}
	}
	d := net.Dialer{Timeout: 5 * time.Second}
	for i, a := range addrs {
		if i == 3 {
			break
		}
		if c, e := d.DialContext(timeout, "tcp4", net.JoinHostPort(a.Unmap().String(), port)); e == nil {
			return c, nil
		}
	}
	return nil, blocked
}

func (s *service) accept(w http.ResponseWriter, r *http.Request) (*websocket.Conn, error) {
	c, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{s.origin}})
	if err == nil {
		c.SetReadLimit(1 << 20)
	}
	return c, err
}
func (s *service) probe(w http.ResponseWriter, r *http.Request) {
	c, err := s.accept(w, r)
	if err != nil {
		return
	}
	defer c.CloseNow()
	_ = c.Write(r.Context(), websocket.MessageText, []byte("dusk-connect/1"))
	_ = c.Close(websocket.StatusNormalClosure, "")
}

func (s *service) tunnel(w http.ResponseWriter, r *http.Request, local bool) {
	if !local && (!strings.EqualFold(r.Header.Get("Upgrade"), "dusk-stream") || r.ContentLength != 0) {
		http.Error(w, "Missing stream upgrade", 400)
		return
	}
	q := r.URL.Query()
	dst, err := s.dial(r.Context(), q.Get("host"), q.Get("port"))
	if err != nil {
		http.Error(w, "Destination unavailable", 502)
		return
	}
	defer dst.Close()
	var src net.Conn
	var input io.Reader
	if local {
		socket, err := s.accept(w, r)
		if err != nil {
			return
		}
		defer socket.CloseNow()
		src = websocket.NetConn(r.Context(), socket, websocket.MessageBinary)
		socket.SetReadLimit(1 << 20)
		input = src
	} else {
		conn, rw, err := http.NewResponseController(w).Hijack()
		if err != nil {
			return
		}
		src = conn
		input = rw.Reader
		_, err = rw.WriteString("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: dusk-stream\r\n\r\n")
		if err != nil || rw.Flush() != nil {
			src.Close()
			return
		}
	}
	// No decoding of HTTP, TLS or application traffic. Both directions are
	// bounded by TCP backpressure and an inactivity timeout.
	defer src.Close()
	_ = src.SetDeadline(time.Time{})
	heartbeat := func() { _ = dst.SetDeadline(time.Now().Add(2 * time.Minute)) }
	heartbeat()
	done := make(chan struct{})
	go func() {
		defer close(done)
		defer func() {
			if tcp, ok := dst.(*net.TCPConn); ok {
				_ = tcp.CloseWrite()
			}
		}()
		_, _ = io.Copy(activity{dst, heartbeat}, input)
	}()
	_, _ = io.Copy(activity{src, heartbeat}, dst)
	_ = src.Close()
	_ = dst.Close()
	<-done
}

type activity struct {
	out  net.Conn
	seen func()
}

func (w activity) Write(b []byte) (int, error) {
	w.seen()
	_ = w.out.SetWriteDeadline(time.Now().Add(40 * time.Second))
	return w.out.Write(b)
}
