// fakeprinter is a printer for tests. It prints nothing. It keeps every job in a folder, and the file
// "mode" in that folder says how it behaves: busy, no-paper, lost, no-page, slow (and it wants paper while it
// prints), glossy (4×6 photo paper is set for the rear feeder), thinking (answers questions about itself after
// two seconds), or anything else for normal.
package main

import (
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
	"strconv"
	"strings"
	"time"

	"github.com/wesen/proofsheet/backend/ipp/ipptest"
)

func main() {
	dir, jobs, asked := os.Args[1], 0, 0
	p := ipptest.New()
	inner := p.Server.Config.Handler
	p.Server.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := os.ReadFile(filepath.Join(dir, "mode"))
		mode := strings.TrimSpace(string(b))
		p.Reset()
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
			if p.Pages = 0; asked >= 3 {
				p.Pages = 1
			}
			if jobs > 0 && asked == 2 {
				p.Reasons = []string{"media-needed-error"}
			}
		}
		var body []byte
		for chunk := make([]byte, 64<<10); ; {
			n, err := r.Body.Read(chunk)
			body = append(body, chunk[:n]...)
			if err != nil {
				break
			}
			if mode == "slow" {
				time.Sleep(20 * time.Millisecond)
			}
		}
		if op := operation(body); op == 2 {
			asked = 0
		} else if op == 9 && mode == "slow" {
			if asked++; asked <= 4 {
				p.JobState = []int32{5}
			}
		}
		if operation(body) == 11 && mode == "thinking" {
			time.Sleep(2 * time.Second)
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		inner.ServeHTTP(w, r)
		if operation(body) == 2 {
			jobs++
			_ = os.WriteFile(filepath.Join(dir, fmt.Sprintf("job-%d.escpr", jobs)), p.Document, 0o600)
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
