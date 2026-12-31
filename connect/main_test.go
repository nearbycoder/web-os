package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestPublic(t *testing.T) {
	for _, raw := range []string{"0.1.2.3", "127.0.0.1", "10.3.2.1", "100.111.2.3", "192.168.0.6", "172.31.0.2", "169.254.169.254", "192.0.2.3", "198.18.0.2", "198.51.100.99", "203.0.113.1", "224.0.0.2", "255.255.255.255", "::1", "::ffff:192.168.1.1", "fe80::1", "fd00::5", "2001:db8::1"} {
		if public(netip.MustParseAddr(raw)) {
			t.Fatalf("allowed %v", raw)
		}
	}
	for _, bad := range []string{"", "no-suffix", "a.local", "me.other.ts.net", "host.localhost", "foo.bad/x", "a.com\n", "a-.test", "b.b:4", "user@a.host"} {
		if publicName(bad) {
			t.Fatalf("allowed %v", bad)
		}
	}
	if !publicName("registry.npmjs.org") || !public(netip.MustParseAddr("1.1.1.1")) {
		t.Fatal("public web names should work")
	}
	for _, target := range [][2]string{{"127.0.0.1", "443"}, {"100.80.1.2", "80"}, {"1.1.1.1", "22"}, {"::ffff:1.1.1.1", "80"}} {
		if c, e := dialPublic(t.Context(), target[0], target[1]); e != blocked || c != nil {
			t.Errorf("invalid destination %v", target)
		}
	}
}
func TestSameOwner(t *testing.T) {
	a := netip.MustParseAddr("100.64.0.1")
	var p peer
	p.Node.User = 99
	p.UserProfile.ID = 99
	p.Node.Addresses = []netip.Prefix{netip.PrefixFrom(a, 32)}
	if !p.matches(a, 99) || p.matches(a, 100) || p.matches(a.Next(), 99) {
		t.Fatal("wrong identity or address")
	}
	p.Node.Tags = []string{"tag:ci"}
	if p.matches(a, 99) {
		t.Fatal("tagged")
	}
	p.Node.Tags = nil
	p.Node.Sharer = 1
	if p.matches(a, 99) {
		t.Fatal("shared")
	}
}
func TestAuthorization(t *testing.T) {
	s := newService(defaultOrigin)
	s.tailHost = "100.64.0.1:43127"
	for _, tc := range []struct {
		local        bool
		host, origin string
	}{
		{true, "unrelated.test", defaultOrigin}, {true, s.localHost, "https://other.test"}, {true, s.localHost, ""}, {true, s.localHost, defaultOrigin},
		{false, s.tailHost, ""}, {false, s.tailHost, defaultOrigin},
	} {
		req := httptest.NewRequest("GET", "http://"+tc.host+"/v1/session/debian", nil)
		if tc.origin != "" {
			req.Header.Set("Origin", tc.origin)
		}
		req.Header.Set("X-Dusk-Client", "1")
		req.Header.Set("Upgrade", "websocket")
		req.Header.Set("X-Forwarded-For", "100.64.0.2")
		w := httptest.NewRecorder()
		s.handler(tc.local).ServeHTTP(w, req)
		if w.Code != 403 {
			t.Errorf("accepted %v", tc)
		}
	}
	for _, candidate := range []string{"https://*.example", "http://evil.test", "https://user@example.org", "https://example.org/", "null"} {
		if validOrigin(candidate) {
			t.Fatal("invalid origin")
		}
	}
}
func TestSession(t *testing.T) {
	s := newService(defaultOrigin)
	s.tailHost = "100.64.0.1:43127"
	s.authorize = func(context.Context, string) bool { return true }
	s.sessions = &files{dir: t.TempDir()}
	call := func(data string) (int, string) {
		verb := "GET"
		if data != "" {
			verb = "POST"
		}
		req := httptest.NewRequest(verb, "http://"+s.tailHost+"/v1/session/debian", strings.NewReader(data))
		req.Header.Set("X-Dusk-Client", "1")
		w := httptest.NewRecorder()
		s.handler(false).ServeHTTP(w, req)
		return w.Code, w.Body.String()
	}
	data := `{"revision":"","workspace":{"version":1,"guest":"debian","windows":[{"app":"files"}]}}`
	var wg sync.WaitGroup
	results := make(chan string, 2)
	for range 2 {
		wg.Go(func() { _, b := call(data); results <- b })
	}
	wg.Wait()
	close(results)
	conflicts := 0
	for b := range results {
		if strings.Contains(b, "conflict") {
			conflicts++
		}
	}
	if conflicts != 1 {
		t.Fatal("stale writes should fail")
	}
	_, b := call("")
	var got record
	if json.Unmarshal([]byte(b), &got) != nil || got.Revision == "" || !bytes.Contains(got.Workspace, []byte("files")) {
		t.Fatal("missing desktop")
	}
	if code, _ := call(strings.ReplaceAll(data, "debian", "alpine")); code != 400 {
		t.Fatal("accepted wrong distro")
	}
	if code, _ := call(strings.Repeat("!", maxWorkspace+1)); code != 400 {
		t.Fatal("accepted oversized desktop")
	}
	info, err := os.Stat(filepath.Join(s.sessions.dir, "debian.json"))
	if err != nil || info.Mode().Perm() != 0600 {
		t.Error("incorrect cache permissions")
	}
}
func TestLocalDuplex(t *testing.T) {
	s := newService(defaultOrigin)
	s.dial = func(ctx context.Context, host, port string) (net.Conn, error) {
		a, b := net.Pipe()
		go func() { defer b.Close(); io.Copy(b, b) }()
		return a, nil
	}
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	s.localHost = l.Addr().String()
	server := http.Server{Handler: s.handler(true)}
	go server.Serve(l)
	defer server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 4*time.Second)
	defer cancel()
	u := url.URL{Scheme: "ws", Host: s.localHost, Path: "/v1/stream"}
	socket, _, err := websocket.Dial(ctx, u.String(), &websocket.DialOptions{HTTPHeader: http.Header{"Origin": []string{defaultOrigin}}})
	if err != nil {
		t.Fatal(err)
	}
	c := websocket.NetConn(ctx, socket, websocket.MessageBinary)
	defer c.Close()
	buf := bytes.Repeat([]byte{0, 1, 0xff, 33}, 16384)
	if _, err = c.Write(buf); err != nil {
		t.Fatal(err)
	}
	recv := make([]byte, len(buf))
	if _, err = io.ReadFull(c, recv); err != nil || !bytes.Equal(buf, recv) {
		t.Fatalf("duplex failed %v", err)
	}
}
