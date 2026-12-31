package main

// Integration fixture for a second, userspace-only tailscaled. Test binaries
// alone understand PROXY. Production always uses the actual TCP source.
import (
	"bufio"
	"context"
	"fmt"
	"net"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"
)

type servedConn struct {
	net.Conn
	remote net.Addr
	r      *bufio.Reader
}

func (c servedConn) RemoteAddr() net.Addr         { return c.remote }
func (c servedConn) Read(buf []byte) (int, error) { return c.r.Read(buf) }

type served struct{ net.Listener }

func (l served) Accept() (net.Conn, error) {
	for {
		c, err := l.Listener.Accept()
		if err != nil {
			return nil, err
		}
		buf := bufio.NewReader(c)
		header, err := buf.ReadString('\n')
		parts := strings.Fields(header)
		if err == nil && len(parts) == 6 && parts[0] == "PROXY" && parts[1] == "TCP4" {
			addr, err := net.ResolveTCPAddr("tcp4", net.JoinHostPort(parts[2], parts[4]))
			if err == nil {
				return servedConn{c, addr, buf}, nil
			}
		}
		c.Close()
	}
}
func TestUserspaceTailnet(t *testing.T) {
	if os.Getenv("DUSK_TEST_TAILNET") != "1" {
		t.Skip("needs a disposable userspace tailnet")
	}
	me, err := tailOwner(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	s := newService(defaultOrigin)
	// Serve a deterministic file over the same tunnel used for downloads.
	// Keep this entirely within the fixture, even when offline.
	normal := s.dial
	s.dial = func(ctx context.Context, host, port string) (net.Conn, error) {
		if host != "speed.dusk.invalid" || port != "80" {
			return normal(ctx, host, port)
		}
		client, server := net.Pipe()
		go func() {
			defer server.Close()
			_ = server.SetDeadline(time.Now().Add(2 * time.Minute))
			request, err := http.ReadRequest(bufio.NewReader(server))
			if err != nil {
				return
			}
			defer request.Body.Close()
			block := make([]byte, 32<<10)
			for i := range block {
				block[i] = byte(i)
			}
			const count = 2048
			fmt.Fprintf(server, "HTTP/1.1 200 OK\r\nContent-Length: %d\r\nConnection: close\r\n\r\n", len(block)*count)
			for i := 0; i < count; i++ {
				if _, err := server.Write(block); err != nil {
					return
				}
			}
		}()
		return client, nil
	}
	s.tailHost = net.JoinHostPort(me.ip.String(), port)
	s.authorize = func(ctx context.Context, addr string) bool {
		ok := me.allows(ctx, addr)
		fmt.Println("identity", ok)
		return ok
	}
	s.ownerID = me.id
	s.sessions = &files{dir: t.TempDir()}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	fmt.Println("Dusk fixture", listener.Addr())
	h := s.handler(false)
	srv := http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Println("Private request", r.Method, r.URL.Path)
		h.ServeHTTP(w, r)
	})}
	go srv.Serve(served{listener})
	defer srv.Close()
	bufio.NewReader(os.Stdin).ReadString('\n')
}
