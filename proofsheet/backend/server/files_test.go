package server

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func with(spec string) func(*http.Request) {
	return func(q *http.Request) {
		q.Header.Set(SpecHeader, base64.StdEncoding.EncodeToString([]byte(spec)))
	}
}

func TestSavedData(t *testing.T) {
	base := run(t)
	if st, b := call(t, "GET", base+"/api/workspace?name=main", nil); st != 200 || strings.TrimSpace(b) != `{"json":null,"note":null}` {
		t.Error(st, b)
	}
	if st, b := call(t, "PUT", base+"/api/workspace?name=main", []byte(`{"a":"ü"}`)); st != 200 {
		t.Error(st, b)
	}
	if st, b := call(t, "GET", base+"/api/workspace?name=main", nil); st != 200 || strings.TrimSpace(b) != `{"json":"{\"a\":\"ü\"}","note":null}` {
		t.Error(st, b)
	}
	if st, _ := call(t, "PUT", base+"/api/workspace?name=main", []byte(`{`)); st != 400 {
		t.Error(st)
	}
	if st, _ := call(t, "GET", base+"/api/workspace?name=../x", nil); st != 500 {
		t.Error(st)
	}
	if st, _ := call(t, "GET", base+"/api/thumb?key=k", nil); st != 404 {
		t.Error(st)
	}
	_, _ = call(t, "PUT", base+"/api/thumb?key=k", []byte("x"))
	if st, b := call(t, "GET", base+"/api/thumb?key=k", nil); st != 200 || b != "x" {
		t.Error(st, b)
	}
}

func TestPhotoBytes(t *testing.T) {
	base, p := run(t), filepath.Join(t.TempDir(), "a.png")
	_ = os.WriteFile(p, []byte("\x00png\xff"), 0o600)
	ask := func(p string) []byte { b, _ := json.Marshal(asked{Path: p, Paths: []string{p}}); return b }
	if st, b := call(t, "POST", base+"/api/photos/read", ask(p)); st != 200 || b != "\x00png\xff" {
		t.Error(st, b)
	}
	if st, _ := call(t, "POST", base+"/api/photos/read", ask(filepath.Dir(p))); st != 400 {
		t.Error(st)
	}
	if st, b := call(t, "POST", base+"/api/photos", ask(p)); st != 200 || !strings.Contains(b, `"name":"a"`) {
		t.Error(st, b)
	}
	if st, b := call(t, "POST", base+"/api/photos/pasted", []byte("\x89PNG\r\n\x1a\nrest")); st != 200 || !strings.Contains(b, `"name":"Pasted `) || !strings.Contains(b, `.png"`) {
		t.Error(st, b)
	}
	if st, _ := call(t, "POST", base+"/api/photos/pasted", []byte("text")); st != 400 {
		t.Error(st)
	}
}

func TestFile(t *testing.T) {
	base, dir := run(t), t.TempDir()
	path := filepath.Join(dir, "p.tif")
	spec := `{"width":2,"height":2,"ppi":360,"title":"x","embed":"sRGB","format":"tiff","path":"` + path + `"}`
	must := func(n int, want int, s string) string {
		t.Helper()
		st, b := call(t, "POST", base+"/api/file", make([]byte, n), with(s))
		if st != want {
			t.Error(st, b)
		}
		return b
	}
	_ = os.WriteFile(path, []byte("older"), 0o600)
	must(11, 400, spec)
	must(13, 400, spec)
	must(12, 400, strings.Replace(spec, "sRGB", strings.Repeat("0", 64), 1))
	must(12, 400, strings.Replace(spec, "tiff", "exe", 1))
	must(12, 400, strings.Replace(spec, dir, "x", 1))
	must(12, 400, strings.Replace(spec, "{", `{"other":1,`, 1))
	must(12, 400, strings.Replace(spec, `"width":2`, `"width":0`, 1))
	if b, _ := os.ReadFile(path); string(b) != "older" {
		t.Error("the older file was changed")
	}
	must(12, 200, spec)
	if b, _ := os.ReadFile(path); string(b[:2]) != "II" || !strings.Contains(string(b), string(sRGB)) {
		t.Error("not saved")
	}
	if l, _ := os.ReadDir(dir); len(l) != 1 {
		t.Error("something was left", l)
	}
	if st, b := call(t, "POST", base+"/api/file/check", nil, with(spec)); st != 200 {
		t.Error(st, b)
	}
}

func TestQueue(t *testing.T) {
	base, dir := run(t), t.TempDir()
	for n, s := range map[string]string{"lp": `for a in "$@"; do p="$a"; done; cat "$p" > "` + dir + `/sent"; echo "request id is Q-1 (1 file(s))"`, "lpstat": "exit 0"} {
		_ = os.WriteFile(filepath.Join(dir, n), []byte("#!/bin/sh\n"+s+"\n"), 0o755)
	}
	t.Setenv("PATH", dir+":/bin")
	t.Setenv("TMPDIR", t.TempDir())
	spec := `{"width":2,"height":2,"ppi":360,"title":"x","queue":"Q","copies":1,"options":"","media":{"w":1000,"h":1000}}`
	if st, b := call(t, "POST", base+"/api/queue", make([]byte, 11), with(spec)); st != 400 {
		t.Error(st, b)
	}
	if _, err := os.Stat(filepath.Join(dir, "sent")); err == nil {
		t.Error("an incomplete page was sent")
	}
	if st, b := call(t, "POST", base+"/api/queue", make([]byte, 12), with(spec)); st != 200 || !strings.Contains(b, `"done"`) {
		t.Error(st, b)
	}
	if b, _ := os.ReadFile(filepath.Join(dir, "sent")); !strings.HasPrefix(string(b), "%PDF-") {
		t.Error("no PDF was sent")
	}
	if l, _ := os.ReadDir(os.Getenv("TMPDIR")); len(l) != 0 {
		t.Error("something was left", l)
	}
}
