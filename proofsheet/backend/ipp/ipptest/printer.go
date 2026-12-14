// Package ipptest is a fake printer for tests. It answers like an ET-8550 and prints nothing.
package ipptest

import (
	"encoding/binary"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
)

type Printer struct {
	*httptest.Server
	mu       sync.Mutex
	Ops      []uint16
	Document []byte // what came after the ticket of Print-Job
	Media    string

	State    int32 // default 3, idle
	Queued   int32
	Reasons  []string // default none
	JobState []int32  // one per question, the last one repeats
	Pages    int32
	Status   map[uint16]uint16 // error status per operation
	Break    map[uint16]string // "before": close at once; "after": read everything, then close; "http": status 500
	NoJobID  bool
	Loaded   []Paper // default: like the real one
}

// Paper that is set for a feeder. Sizes in 1/100 mm.
type Paper struct {
	Feeder, Type  string
	Width, Height int32
}

// Like a real ET-8550, which uses these names. It tells every paper twice: with and without borders.
var loaded = []Paper{{"rear", "com.epson-luster", 21590, 27940}, {"main", "stationery", 21590, 27940}, {"photo", "photographic", 10160, 15240}, {"disc", "disc", 12000, 12000}}

func New() *Printer {
	p := &Printer{State: 3, Reasons: []string{"none"}, JobState: []int32{5, 9}, Pages: 1, Loaded: loaded, Status: map[uint16]uint16{}, Break: map[uint16]string{}}
	p.Server = httptest.NewTLSServer(p)
	return p
}

// Reset makes it a normal, ready printer again.
func (p *Printer) Reset() {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.State, p.Queued, p.Reasons, p.JobState, p.Pages, p.NoJobID, p.Loaded = 3, 0, []string{"none"}, []int32{9}, 1, false, loaded
	p.Status, p.Break = map[uint16]uint16{}, map[uint16]string{}
}

// BreakNow breaks an operation from now on.
func (p *Printer) BreakNow(op uint16, how string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.Break[op] = how
}

// URI of the printer.
func (p *Printer) URI() string { return "ipps" + strings.TrimPrefix(p.URL, "https") + "/ipp/print" }

// Count how often an operation came.
func (p *Printer) Count(op uint16) (n int) {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, o := range p.Ops {
		if o == op {
			n++
		}
	}
	return
}

func str(b []byte, tag byte, name, v string) []byte {
	b = append(b, tag)
	b = binary.BigEndian.AppendUint16(b, uint16(len(name)))
	b = append(b, name...)
	b = binary.BigEndian.AppendUint16(b, uint16(len(v)))
	return append(b, v...)
}
func num(b []byte, tag byte, name string, v int32) []byte {
	return str(b, tag, name, string(binary.BigEndian.AppendUint32(nil, uint32(v))))
}

func (p *Printer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	hangUp := func() { c, _, _ := w.(http.Hijacker).Hijack(); c.Close() }
	head := make([]byte, 8)
	if _, err := io.ReadFull(r.Body, head); err != nil {
		hangUp()
		return
	}
	op := binary.BigEndian.Uint16(head[2:])
	p.mu.Lock()
	p.Ops = append(p.Ops, op)
	how := p.Break[op]
	p.mu.Unlock()
	if how == "before" {
		hangUp()
		return
	}
	rest, _ := io.ReadAll(r.Body)
	if how == "after" {
		hangUp()
		return
	}
	if how == "http" {
		w.WriteHeader(500)
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if op == 2 {
		i := 0 // walk over the attributes to find where the document starts
		for rest[i] != 3 {
			if rest[i] < 0x10 {
				i++
				continue
			}
			n := int(binary.BigEndian.Uint16(rest[i+1:]))
			name := string(rest[i+3 : i+3+n])
			m := int(binary.BigEndian.Uint16(rest[i+3+n:]))
			if name == "media" {
				p.Media = string(rest[i+5+n : i+5+n+m])
			}
			i += 5 + n + m
		}
		p.Document = rest[i+1:]
	}
	b := []byte{2, 0}
	b = binary.BigEndian.AppendUint16(b, p.Status[op])
	b = append(append(b, head[4:]...), 1)
	b = str(str(b, 0x47, "attributes-charset", "utf-8"), 0x48, "attributes-natural-language", "en")
	switch op {
	case 0x0b:
		b = append(b, 4)
		b = num(b, 0x23, "printer-state", p.State)
		for i, s := range p.Reasons {
			n := "printer-state-reasons"
			if i > 0 {
				n = ""
			}
			b = str(b, 0x44, n, s)
		}
		b = num(b, 0x21, "queued-job-count", p.Queued)
		name := "media-col-ready"
		for _, l := range p.Loaded {
			for _, margin := range []int32{300, 0} { // values with values inside
				b = str(str(str(b, 0x34, name, ""), 0x4a, "", "media-size"), 0x34, "", "")
				b = num(str(b, 0x4a, "", "x-dimension"), 0x21, "", l.Width)
				b = str(num(str(b, 0x4a, "", "y-dimension"), 0x21, "", l.Height), 0x37, "", "")
				b = num(str(b, 0x4a, "", "media-top-margin"), 0x21, "", margin)
				b = str(str(b, 0x4a, "", "media-type"), 0x44, "", l.Type)
				b = str(str(str(b, 0x4a, "", "media-source"), 0x44, "", l.Feeder), 0x37, "", "")
				name = ""
			}
		}
		b = str(str(str(b, 0x42, "marker-names", "PB"), 0x42, "", "C"), 0x42, "", "MB")
		b = str(str(str(b, 0x42, "marker-colors", "#000000"), 0x42, "", "#00FFFF"), 0x42, "", "#000000")
		b = num(num(num(b, 0x21, "marker-levels", 42), 0x21, "", -2), 0x21, "", 100)
	case 2:
		if !p.NoJobID && p.Status[op] < 0x400 {
			b = num(append(b, 2), 0x21, "job-id", 77)
		}
	case 9:
		s := p.JobState[0]
		if len(p.JobState) > 1 {
			p.JobState = p.JobState[1:]
		}
		b = num(append(b, 2), 0x23, "job-state", s)
		b = str(b, 0x44, "job-state-reasons", "none")
		b = num(b, 0x21, "job-impressions-completed", p.Pages)
	}
	w.Header().Set("Content-Type", "application/ipp")
	_, _ = w.Write(append(b, 3))
}
