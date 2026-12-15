// Package ipptest is a fake printer for tests. It answers like an ET-8550 and prints nothing.
package ipptest

import (
	"encoding/binary"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"time"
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

	Chunk    time.Duration // pause after each 16 KB of a document
	Waiting  []Job         // jobs of others in the list of jobs
	Unlisted int           // how often the list of jobs comes without the job that is being sent
	KeepOpen bool          // go on reading a canceled job, as the real one does, until the sender gives up
	Stubborn bool          // take a cancel, but do not end the job
	Name     string        // of the last job
	Canceled []int32       // the jobs that were canceled, in order
	Cut      bool          // the connection broke off in the middle of a job that was not canceled
	active   bool          // the last job has not ended
}

// Job in the list of jobs.
type Job struct {
	ID         int32
	Name, User string
	State      int32
	Reason     string
}

// ID of every job that is sent to this printer.
const ID = 77

// Paper that is set for a feeder. Sizes in 1/100 mm.
type Paper struct {
	Feeder, Type  string
	Width, Height int32
}

// Like a real ET-8550, which uses these names. It tells every paper twice: with and without borders.
var loaded = []Paper{{"rear", "com.epson-luster", 21590, 27940}, {"main", "stationery", 21590, 27940}, {"photo", "photographic", 10160, 15240}, {"disc", "disc", 12000, 12000}}

func New() *Printer {
	p := &Printer{State: 3, Reasons: []string{"none"}, JobState: []int32{5, 9}, Pages: 1, Loaded: loaded, Status: map[uint16]uint16{}, Break: map[uint16]string{}}
	p.Server = httptest.NewUnstartedServer(p)
	p.Listener = small{p.Listener}
	p.StartTLS()
	return p
}

// small takes only a little data at a time, as a printer does. Otherwise Linux takes a whole job at once, and the sender
// believes that it was sent.
type small struct{ net.Listener }

func (l small) Accept() (net.Conn, error) {
	c, err := l.Listener.Accept()
	if t, ok := c.(*net.TCPConn); ok {
		_ = t.SetReadBuffer(64 << 10)
	}
	return c, err
}

// Behave makes it a normal, ready printer again, and then changes it. The job that it has stays.
func (p *Printer) Behave(change func()) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.State, p.Queued, p.Reasons, p.JobState, p.Pages, p.NoJobID, p.Loaded = 3, 0, []string{"none"}, []int32{9}, 1, false, loaded
	p.Chunk, p.Waiting, p.Unlisted, p.KeepOpen, p.Stubborn = 0, nil, 0, false, false
	p.Status, p.Break = map[uint16]uint16{}, map[uint16]string{}
	change()
}

// Working: it has a job that has not ended.
func (p *Printer) Working() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.active
}

// Job returns the last job, or nil when it was canceled.
func (p *Printer) Job() []byte {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.isCanceled() {
		return nil
	}
	return p.Document
}

// BreakNow breaks an operation from now on.
func (p *Printer) BreakNow(op uint16, how string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.Break[op] = how
}

// Stop ends the job that is being sent, as if someone canceled it at the printer.
func (p *Printer) Stop() {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.active, p.Canceled = false, append(p.Canceled, ID)
}

// Seen is what happened with jobs so far.
func (p *Printer) Seen() (name string, canceled []int32, cut bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.Name, slices.Clone(p.Canceled), p.Cut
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

// attributes reads a request up to its document. Only the first value of each is kept.
func attributes(r io.Reader) (map[string]string, error) {
	out, two := map[string]string{}, make([]byte, 2)
	text := func() (string, error) {
		if _, err := io.ReadFull(r, two); err != nil {
			return "", err
		}
		b := make([]byte, binary.BigEndian.Uint16(two))
		_, err := io.ReadFull(r, b)
		return string(b), err
	}
	for tag := make([]byte, 1); ; {
		if _, err := io.ReadFull(r, tag); err != nil || tag[0] == 3 {
			return out, err
		}
		if tag[0] < 0x10 {
			continue
		}
		name, err := text()
		if err != nil {
			return out, err
		}
		value, err := text()
		if err != nil {
			return out, err
		}
		if _, there := out[name]; !there {
			out[name] = value
		}
	}
}

// document reads a job as slowly as a printer, until its end or until it is canceled.
func (p *Printer) document(r io.Reader, size int) {
	var got []byte
	for chunk := make([]byte, 16<<10); ; {
		n, err := io.ReadFull(r, chunk)
		got = append(got, chunk[:n]...)
		p.mu.Lock()
		canceled, pause, open := !p.active, p.Chunk, p.KeepOpen
		p.mu.Unlock()
		if canceled && !open {
			return
		}
		if err != nil {
			p.mu.Lock()
			defer p.mu.Unlock()
			p.Document, p.Cut = got, p.active && len(got) < size
			return
		}
		time.Sleep(pause)
	}
}

func (p *Printer) isCanceled() bool {
	return !p.active && len(p.Canceled) > 0 && p.Canceled[len(p.Canceled)-1] == ID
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
	in, err := attributes(r.Body)
	if err != nil {
		hangUp()
		return
	}
	if op == 2 {
		p.mu.Lock()
		p.Name, p.Media, p.active = in["job-name"], in["media"], p.Status[op] < 0x400
		p.mu.Unlock()
		// The length of the whole request is known, but not where the document starts. So this is a bit too much.
		p.document(r.Body, int(r.ContentLength)-1000)
		p.mu.Lock()
		hang := p.KeepOpen && !p.active
		p.mu.Unlock()
		if hang { // no answer, until the sender gives up
			select {
			case <-r.Context().Done():
			case <-time.After(5 * time.Second):
			}
		}
	}
	_, _ = io.Copy(io.Discard, r.Body)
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
	status, number := p.Status[op], int32(0)
	if n := in["job-id"]; len(n) == 4 {
		number = int32(binary.BigEndian.Uint32([]byte(n)))
	}
	switch {
	case status >= 0x400:
	case op == 2 && !p.active:
		status = 0x0508
	case op == 8 && number == ID && p.active:
		p.active, p.Canceled = p.Stubborn, append(p.Canceled, number)
	case op == 8 && number == ID: // has ended
		status = 0x0404
	case op == 8:
		i := slices.IndexFunc(p.Waiting, func(j Job) bool { return j.ID == number })
		if i < 0 {
			status = 0x0406
			break
		}
		if !p.Stubborn {
			p.Canceled, p.Waiting = append(p.Canceled, number), slices.Delete(slices.Clone(p.Waiting), i, i+1)
		}
	}
	b := []byte{2, 0}
	b = binary.BigEndian.AppendUint16(b, status)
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
		if !p.NoJobID && (status < 0x400 || status == 0x0508) {
			b = num(append(b, 2), 0x21, "job-id", ID)
		}
	case 0x0a:
		jobs := slices.Clone(p.Waiting)
		if p.active && p.Unlisted == 0 {
			jobs = append(jobs, Job{ID, p.Name, "proofsheet", 5, "job-printing"})
		}
		p.Unlisted = max(0, p.Unlisted-1)
		for _, j := range jobs {
			b = num(append(b, 2), 0x21, "job-id", j.ID)
			b = str(str(b, 0x42, "job-name", j.Name), 0x42, "job-originating-user-name", j.User)
			b = num(str(num(b, 0x23, "job-state", j.State), 0x44, "job-state-reasons", j.Reason), 0x21, "job-impressions-completed", p.Pages)
		}
	case 9:
		s, why := p.JobState[0], "none"
		if slices.Contains(p.Canceled, number) && !(number == ID && p.active) {
			s, why = 7, "job-canceled-by-user"
		} else {
			if len(p.JobState) > 1 {
				p.JobState = p.JobState[1:]
			}
			p.active = p.active && s < 7
		}
		b = num(append(b, 2), 0x23, "job-state", s)
		b = str(b, 0x44, "job-state-reasons", why)
		b = num(b, 0x21, "job-impressions-completed", p.Pages)
	}
	w.Header().Set("Content-Type", "application/ipp")
	_, _ = w.Write(append(b, 3))
}
