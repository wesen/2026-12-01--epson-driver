// fakeprinter is a printer for tests. It prints nothing. It keeps every job that was not canceled in a folder, and the file
// "mode" in that folder says how it behaves:
//
//	busy      it is printing something else
//	no-paper  the rear feeder is empty
//	lost      the connection breaks after a job
//	no-page   it reports no page
//	slow      it takes its time, and wants paper while it prints
//	stuck     it takes its time, prints one page, then wants paper until the job is canceled
//	waiting   a job of someone else waits
//	glossy    4×6 photo paper is set for the rear feeder
//	thinking  it answers questions about itself after two seconds
//
// Anything else is normal: every page of the job comes out.
package main

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/wesen/proofsheet/backend/ipp/ipptest"
)

func main() {
	dir := os.Args[1]
	var mu sync.Mutex
	jobs, asked := 0, 0 // asked: questions about the last job
	p := ipptest.New()
	inner := p.Server.Config.Handler
	p.Server.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := os.ReadFile(filepath.Join(dir, "mode"))
		mode, body := strings.TrimSpace(string(b)), bufio.NewReader(r.Body)
		head, _ := body.Peek(4)
		op := operation(head)
		r.Body = io.NopCloser(body)
		pages := max(1, int32(bytes.Count(p.Job(), []byte("\x1bp\x01\x00\x00\x00setn"))))
		working := p.Working()
		mu.Lock()
		if op == 2 {
			asked = 0
		} else if op == 9 {
			asked++
		}
		p.Behave(func() {
			p.Pages = pages
			switch mode {
			case "busy":
				p.State = 4
			case "no-paper":
				p.Reasons = []string{"media-empty-error"}
			case "lost":
				p.Break[2] = "after"
			case "glossy":
				p.Loaded = []ipptest.Paper{{Feeder: "rear", Type: "photographic-glossy", Width: 10160, Height: 15240}}
			case "no-page":
				p.Pages = 0
			case "slow":
				p.Chunk = 20 * time.Millisecond
				if asked <= 3 {
					p.Pages = 0
				}
				if jobs > 0 && asked == 2 {
					p.Reasons = []string{"media-needed-error"}
				}
				if asked <= 4 {
					p.JobState = []int32{5}
				}
			case "stuck":
				p.Chunk, p.JobState, p.Pages = 20*time.Millisecond, []int32{5}, 1
				if working && asked > 0 {
					p.Reasons = []string{"media-needed-error"}
				}
			case "waiting":
				if !slices.Contains(p.Canceled, 5) {
					p.Waiting = []ipptest.Job{{ID: 5, Name: "Letter to grandma", User: "someone", State: 6, Reason: "job-stopped"}}
				}
			}
		})
		mu.Unlock()
		if op == 11 && mode == "thinking" {
			time.Sleep(2 * time.Second)
		}
		inner.ServeHTTP(w, r)
		if job := p.Job(); op == 2 && job != nil {
			mu.Lock()
			defer mu.Unlock()
			jobs++
			_ = os.WriteFile(filepath.Join(dir, fmt.Sprintf("job-%d.escpr", jobs)), job, 0o600)
		}
	})
	answerSearches(p.Server)
	_ = json.NewEncoder(os.Stdout).Encode(map[string]string{"uri": p.URI(), "mdns": mdnsAddr})
	_, _ = io.Copy(io.Discard, os.Stdin) // until the test ends
}

func operation(body []byte) uint16 {
	if len(body) < 4 {
		return 0
	}
	return binary.BigEndian.Uint16(body[2:])
}

var mdnsAddr string

// answerSearches pretends to be a network with one ET-8550.
func answerSearches(s *httptest.Server) {
	c, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		panic(err)
	}
	mdnsAddr = c.LocalAddr().String()
	_, ps, _ := net.SplitHostPort(s.Listener.Addr().String())
	port, _ := strconv.Atoi(ps)
	name := func(n string) (b []byte) {
		for _, l := range strings.Split(n, ".") {
			b = append(append(b, byte(len(l))), l...)
		}
		return append(b, 0)
	}
	rr := func(n string, typ byte, data []byte) []byte {
		b := append(name(n), 0, typ, 0, 1, 0, 0, 0, 60, byte(len(data)>>8), byte(len(data)))
		return append(b, data...)
	}
	const service = "_ipps._tcp.local"
	full := "EPSON Test Printer." + service
	var txt []byte
	for _, kv := range []string{"rp=ipp/print", "ty=EPSON ET-8550 Series"} {
		txt = append(append(txt, byte(len(kv))), kv...)
	}
	msg := make([]byte, 12)
	msg[2], msg[7] = 0x84, 3
	msg = append(msg, rr(service, 12, name(full))...)
	msg = append(msg, rr(full, 33, append([]byte{0, 0, 0, 0, byte(port >> 8), byte(port)}, name("127.0.0.1")...))...)
	msg = append(msg, rr(full, 16, txt)...)
	go func() {
		b := make([]byte, 9000)
		for {
			_, from, err := c.ReadFromUDP(b)
			if err != nil {
				return
			}
			_, _ = c.WriteToUDP(msg, from)
		}
	}()
}
