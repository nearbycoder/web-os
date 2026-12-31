package main

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"sync"
)

const maxWorkspace = 4 << 20

type record struct {
	Revision  string          `json:"revision"`
	Workspace json.RawMessage `json:"workspace"`
}
type files struct {
	dir string
	mu  sync.Mutex
}

func encodeJSON(out io.Writer, v any) error {
	enc := json.NewEncoder(out)
	// This is a JSON document, never HTML. Keep saved code and markup within
	// the same byte budget when it travels back to another device.
	enc.SetEscapeHTML(false)
	return enc.Encode(v)
}

func reply(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	var data bytes.Buffer
	if encodeJSON(&data, v) != nil {
		http.Error(w, "Cannot encode response", 500)
		return
	}
	w.Header().Set("Content-Length", strconv.Itoa(data.Len()))
	_, _ = w.Write(data.Bytes())
}

// Compare and swap prevents an offline or stale desktop from silently
// replacing a newer copy. The client can keep either after reviewing.
func (f *files) serve(w http.ResponseWriter, r *http.Request, distro string) {
	var next record
	fail := func() { http.Error(w, "Could not read or write this desktop", http.StatusInternalServerError) }
	if r.Method == "POST" {
		b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxWorkspace))
		var check struct {
			Version int
			Guest   string
			Windows []json.RawMessage
		}
		if err != nil || json.Unmarshal(b, &next) != nil || json.Unmarshal(next.Workspace, &check) != nil || check.Version != 1 || check.Guest != distro || len(check.Windows) < 1 || len(check.Windows) > 40 {
			http.Error(w, "Invalid workspace", 400)
			return
		}
	} else if r.Method != "GET" {
		http.Error(w, "Use GET or POST", 405)
		return
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	name := filepath.Join(f.dir, distro+".json")
	var prev record
	data, err := os.ReadFile(name)
	if err == nil {
		if json.Unmarshal(data, &prev) != nil || prev.Revision == "" {
			fail()
			return
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		fail()
		return
	}
	if r.Method == "GET" {
		reply(w, prev)
		return
	}
	if next.Revision != prev.Revision {
		reply(w, map[string]any{"conflict": true, "revision": prev.Revision})
		return
	}
	if err = os.MkdirAll(f.dir, 0700); err != nil {
		fail()
		return
	}
	temp, err := os.CreateTemp(f.dir, ".pending-")
	if err != nil {
		fail()
		return
	}
	defer os.Remove(temp.Name())
	next.Revision = rand.Text()
	err = encodeJSON(temp, next)
	if err == nil {
		err = temp.Sync()
	}
	if closeErr := temp.Close(); err != nil || closeErr != nil {
		fail()
		return
	}
	if os.Rename(temp.Name(), name) != nil {
		fail()
		return
	}
	reply(w, map[string]any{"revision": next.Revision})
}
