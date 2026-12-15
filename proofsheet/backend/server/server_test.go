package server

import (
	"bytes"
	"context"
	"encoding/base64"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/wesen/proofsheet/backend/ipp/ipptest"
	"github.com/wesen/proofsheet/backend/mdns"
	"github.com/wesen/proofsheet/backend/printing"
	"github.com/wesen/proofsheet/backend/store"
)

const token = "0123456789abcdef0123456789abcdef"

func run(t *testing.T) (base string) {
	s := httptest.NewUnstartedServer(nil)
	port := s.Listener.Addr().(*net.TCPAddr).Port
	p := printing.New(nil)
	p.Step = time.Millisecond
	data, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	s.Config.Handler = Handler(Options{Token: token, Port: port, Printing: p, Store: data, Find: func(context.Context, time.Duration) ([]mdns.Printer, error) { return []mdns.Printer{{Name: "x"}}, nil }})
	s.Start()
	t.Cleanup(s.Close)
	return s.URL
}
func call(t *testing.T, method, url string, body []byte, change ...func(*http.Request)) (int, string) {
	q, _ := http.NewRequest(method, url, bytes.NewReader(body))
	q.Header.Set("Authorization", "Bearer "+token)
	for _, f := range change {
		f(q)
	}
	a, err := http.DefaultClient.Do(q)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Body.Close()
	b, _ := io.ReadAll(a.Body)
	return a.StatusCode, string(b)
}

func TestOnlyWithTheToken(t *testing.T) {
	base := run(t)
	for path, method := range map[string]string{"/api/health": "GET", "/api/printer/discover": "GET", "/api/printer/state": "POST", "/api/print": "POST", "/api/printer/clean": "POST", "/api/printer/nozzle-check": "POST", "/api/printer/jobs": "POST", "/api/printer/cancel-job": "POST", "/api/print/cancel": "POST", "/": "GET", "/api/workspace": "PUT", "/api/photos/read": "POST", "/api/file": "POST", "/api/queue": "POST", "/api/profile/import": "POST"} {
		for name, f := range map[string]func(*http.Request){
			"no token": func(q *http.Request) { q.Header.Del("Authorization") }, "wrong token": func(q *http.Request) { q.Header.Set("Authorization", "Bearer x") },
			"other host": func(q *http.Request) { q.Host = "evil.example" }, "a web page": func(q *http.Request) { q.Header.Set("Origin", "https://evil.example") },
		} {
			if st, _ := call(t, method, base+path, nil, f); st != 403 {
				t.Errorf("%s with %s: %d", path, name, st)
			}
		}
	}
	if st, b := call(t, "GET", base+"/api/health", nil); st != 200 || !strings.Contains(b, "velvet-fine-art") {
		t.Error(st, b)
	}
}

func TestPrint(t *testing.T) {
	base, p := run(t), ipptest.New()
	defer p.Close()
	spec := func(s string) func(*http.Request) {
		return func(q *http.Request) { q.Header.Set(SpecHeader, base64.StdEncoding.EncodeToString([]byte(s))) }
	}
	good := fmt.Sprintf(`{"paper":"matte","size":"4x6","feeder":"cassette1","quality":"high","copies":1,"width":1356,"height":2076,"uri":%q}`, p.URI())
	page := bytes.Repeat([]byte{9}, 3*1356*2076)
	for name, c := range map[string]struct {
		spec string
		page []byte
	}{"short": {good, page[1:]}, "long": {good, append(bytes.Clone(page), 1)}, "empty": {good, nil}, "unknown setting": {strings.Replace(good, "{", `{"x":1,`, 1), page}, "no JSON": {"", page},
		"no feeder": {strings.Replace(good, `"feeder":"cassette1",`, "", 1), page}, "no quality": {strings.Replace(good, `"quality":"high",`, "", 1), page}, "no copies": {strings.Replace(good, `"copies":1,`, "", 1), page}, "wrong size": {strings.Replace(good, "1356", "1355", 1), page}, "highlight on": {strings.Replace(good, "{", `{"bw":{"tone":"darker","highlightPoint":"on"},`, 1), page}} {
		if st, b := call(t, "POST", base+"/api/print", c.page, spec(c.spec)); st != 400 || len(p.Ops) != 0 {
			t.Errorf("%s: %d %s %v", name, st, b, p.Ops)
		}
	}
	st, b := call(t, "POST", base+"/api/print", page, spec(good))
	rows := strings.Split(strings.TrimSpace(b), "\n")
	if st != 200 || p.Count(2) != 1 || !strings.HasPrefix(rows[0], `{"progress":{"step":"check"`) || !strings.HasPrefix(rows[len(rows)-1], `{"result":{"state":"done"`) || strings.Count(b, `"result"`) != 1 || len(rows) < 4 {
		t.Error(st, b, p.Ops)
	}
	uri := []byte(fmt.Sprintf(`{"uri":%q}`, p.URI()))
	if st, b := call(t, "POST", base+"/api/printer/state", uri); st != 200 || !strings.Contains(b, `"level":42`) || !strings.Contains(b, `{"feeder":"main","type":"stationery","width":21590,"height":27940}`) {
		t.Error(st, b)
	}
	if st, b := call(t, "POST", base+"/api/printer/state", []byte(`{"uri":"http://x"}`)); st != 502 || !strings.Contains(b, "should look like") {
		t.Error(st, b)
	}
	p.Waiting = []ipptest.Job{{ID: 5, Name: "Letter", User: "someone", State: 6, Reason: "job-stopped"}}
	if st, b := call(t, "POST", base+"/api/printer/jobs", uri); st != 200 || strings.TrimSpace(b) != `[{"id":5,"name":"Letter","user":"someone","state":"processing-stopped","reasons":["job-stopped"],"pages":1}]` {
		t.Error(st, b)
	}
	if st, b := call(t, "POST", base+"/api/printer/cancel-job", []byte(fmt.Sprintf(`{"uri":%q,"job":5,"name":"Letter"}`, p.URI()))); st != 200 || !strings.Contains(b, `"state":"done"`) || p.Count(8) != 1 {
		t.Error(st, b)
	}
	if st, b := call(t, "POST", base+"/api/print/cancel", []byte(`{"id":"x"}`)); st != 200 || strings.TrimSpace(b) != `{"found":false}` {
		t.Error(st, b)
	}
	if st, _ := call(t, "POST", base+"/api/print/cancel", []byte(`x`)); st != 400 {
		t.Error(st)
	}
	if st, b := call(t, "GET", base+"/api/printer/discover", nil); st != 200 || !strings.Contains(b, `"name":"x"`) {
		t.Error(st, b)
	}
}

// The window cancels a print by its ID while the answer of the print is still open.
func TestCancelAPrint(t *testing.T) {
	base, p := run(t), ipptest.New()
	defer p.Close()
	p.JobState, p.Pages = []int32{5}, 0
	spec := fmt.Sprintf(`{"id":"abc","paper":"plain","size":"4x6","feeder":"cassette2","quality":"standard","copies":2,"width":1356,"height":2076,"uri":%q}`, p.URI())
	answer := make(chan string)
	go func() {
		_, b := call(t, "POST", base+"/api/print", bytes.Repeat([]byte{9}, 3*1356*2076), func(q *http.Request) { q.Header.Set(SpecHeader, base64.StdEncoding.EncodeToString([]byte(spec))) })
		answer <- b
	}()
	for p.Count(9) == 0 {
		time.Sleep(time.Millisecond)
	}
	if st, b := call(t, "POST", base+"/api/print/cancel", []byte(`{"id":"abc"}`)); st != 200 || strings.TrimSpace(b) != `{"found":true}` {
		t.Error(st, b)
	}
	if b := <-answer; !strings.Contains(b, `{"result":{"state":"canceled"`) {
		t.Error(b)
	}
	if _, b := call(t, "POST", base+"/api/print/cancel", []byte(`{"id":"abc"}`)); strings.TrimSpace(b) != `{"found":false}` {
		t.Error(b)
	}
}
