package printing

import (
	"bytes"
	"context"
	"math/rand"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wesen/proofsheet/backend/escpr"
	"github.com/wesen/proofsheet/backend/ipp/ipptest"
)

func service() *Service {
	s := New(nil)
	s.Step, s.Limit = time.Millisecond, 50*time.Millisecond
	return s
}

func page(w, h int) []byte {
	p := bytes.Repeat([]byte{255}, 3*w*h)
	for i := 3 * w * 100; i < 3*w*200; i++ {
		p[i] = byte(i * 7)
	}
	return p
}
func spec(uri string) Spec {
	return Spec{Job: escpr.Job{Paper: "matte", Size: "4x6", Feeder: "cassette2", Quality: "high", Copies: 1}, URI: uri, Width: 1356, Height: 2076}
}

const printJob = 2

func TestPrinting(t *testing.T) {
	for _, c := range []struct {
		name  string
		set   func(*ipptest.Printer)
		state string
		says  string
		sent  int
	}{
		{"good", func(*ipptest.Printer) {}, "done", "1 page", 1},
		{"low ink is only a warning", func(p *ipptest.Printer) { p.Reasons = []string{"marker-supply-low-warning"} }, "done", "", 1},
		{"busy", func(p *ipptest.Printer) { p.State = 4 }, "failed", "processing", 0},
		{"another job", func(p *ipptest.Printer) { p.Queued = 1 }, "failed", "already has 1 job", 0},
		{"no paper, called a warning", func(p *ipptest.Printer) { p.Reasons = []string{"media-empty-warning"} }, "failed", "media-empty", 0},
		{"cover open", func(p *ipptest.Printer) { p.Reasons = []string{"cover-open-error"} }, "failed", "cover-open", 0},
		{"state not told", func(p *ipptest.Printer) { p.Break[0x0b] = "http" }, "failed", "HTTP status 500", 0},
		{"ticket refused", func(p *ipptest.Printer) { p.Status[4] = 0x040b }, "failed", "not supported", 0},
		{"job refused", func(p *ipptest.Printer) { p.Status[2] = 0x0507 }, "failed", "busy", 1},
		{"connection lost at the start of the job", func(p *ipptest.Printer) { p.Break[2] = "before" }, "unclear", "may have printed", 1},
		{"connection lost after the job", func(p *ipptest.Printer) { p.Break[2] = "after" }, "unclear", "may have printed", 1},
		{"no job number", func(p *ipptest.Printer) { p.NoJobID = true }, "unclear", "no job number", 1},
		{"connection lost while waiting", func(p *ipptest.Printer) { p.Break[9] = "before" }, "unclear", "job 77", 1},
		{"canceled", func(p *ipptest.Printer) { p.JobState = []int32{5, 7} }, "canceled", "1 of 1 pages", 1},
		{"canceled before a page", func(p *ipptest.Printer) { p.JobState, p.Pages = []int32{5, 7}, 0 }, "canceled", "no finished page", 1},
		{"aborted", func(p *ipptest.Printer) { p.JobState = []int32{8} }, "unclear", "aborted", 1},
		{"complete without a page", func(p *ipptest.Printer) { p.Pages = 0 }, "unclear", "no page", 1},
		{"never ends", func(p *ipptest.Printer) { p.JobState = []int32{5} }, "unclear", "processing", 1},
	} {
		t.Run(c.name, func(t *testing.T) {
			p := ipptest.New()
			defer p.Close()
			c.set(p)
			r := service().Print(context.Background(), spec(p.URI()), page(1356, 2076), nil)
			if r.State != c.state || !strings.Contains(r.Message, c.says) {
				t.Errorf("%+v", r)
			}
			if n := p.Count(printJob); n != c.sent {
				t.Errorf("Print-Job came %d times, wanted %d", n, c.sent)
			}
		})
	}
}

func TestTheJobArrivesUnchanged(t *testing.T) {
	p := ipptest.New()
	defer p.Close()
	s := spec(p.URI())
	service().Print(context.Background(), s, page(1356, 2076), nil)
	want, _ := s.Job.Build(page(1356, 2076))
	if !bytes.Equal(p.Document, bytes.Join(want, nil)) || p.Media != "na_index-4x6_4x6in" {
		t.Errorf("%d bytes, %s", len(p.Document), p.Media)
	}
	// Sideways pages are turned.
	s.Width, s.Height = 2076, 1356
	side := page(2076, 1356)
	service().Print(context.Background(), s, side, nil)
	want, _ = s.Job.Build(escpr.Rotate(side, 2076, 1356))
	if !bytes.Equal(p.Document, bytes.Join(want, nil)) {
		t.Error("the sideways page differs")
	}
}

func TestCopies(t *testing.T) {
	for _, c := range []struct {
		copies, printed int
		state, says     string
	}{{3, 3, "done", "3 pages"}, {3, 2, "unclear", "2 of 3 pages"}, {3, 0, "unclear", "no page"}, {2, 3, "unclear", "3 of 2 pages"}, {1, 2, "unclear", "2 of 1 pages"}} {
		p := ipptest.New()
		p.Pages = int32(c.printed)
		s := spec(p.URI())
		s.Copies = c.copies
		if r := service().Print(context.Background(), s, page(1356, 2076), nil); r.State != c.state || !strings.Contains(r.Message, c.says) {
			t.Errorf("%d of %d: %+v", c.printed, c.copies, r)
		}
		if want, _ := s.Job.Build(page(1356, 2076)); !bytes.Equal(p.Document, bytes.Join(want, nil)) || p.Count(printJob) != 1 {
			t.Errorf("%d copies: %d bytes in %d jobs", c.copies, len(p.Document), p.Count(printJob))
		}
		p.Close()
	}
}

func TestNothingIsSent(t *testing.T) {
	p := ipptest.New()
	defer p.Close()
	good := page(1356, 2076)
	for name, f := range map[string]func(*Spec) []byte{
		"dry run":     func(s *Spec) []byte { s.DryRun = true; return good },
		"short page":  func(s *Spec) []byte { return good[:len(good)-1] },
		"long page":   func(s *Spec) []byte { return append(bytes.Clone(good), 0) },
		"wrong size":  func(s *Spec) []byte { s.Width++; return good },
		"no feeder":   func(s *Spec) []byte { s.Feeder = ""; return good },
		"wrong paper": func(s *Spec) []byte { s.Paper = "gold"; return good },
		"no quality":  func(s *Spec) []byte { s.Quality = ""; return good },
		"no copies":   func(s *Spec) []byte { s.Copies = 0; return good },
		"bad address": func(s *Spec) []byte { s.URI = "http://x"; return good },
	} {
		s := spec(p.URI())
		pg := f(&s)
		r := service().Print(context.Background(), s, pg, nil)
		if want := map[bool]string{true: "done", false: "failed"}[name == "dry run"]; r.State != want || len(p.Ops) != 0 {
			t.Errorf("%s: %+v, %v", name, r, p.Ops)
		}
	}
	p.Close()
	if r := service().Print(context.Background(), spec(p.URI()), good, nil); r.State != "failed" || !strings.Contains(r.Message, "can't be reached") {
		t.Errorf("%+v", r)
	}
}

func TestOneJobAtATime(t *testing.T) {
	p := ipptest.New()
	defer p.Close()
	p.JobState = []int32{5}
	s := service()
	s.Limit = 300 * time.Millisecond
	done := make(chan Result)
	go func() { done <- s.Print(context.Background(), spec(p.URI()), page(1356, 2076), nil) }()
	for p.Count(9) == 0 {
		time.Sleep(time.Millisecond)
	}
	if r := s.CleanHead(p.URI()); r.State != "failed" || !strings.Contains(r.Message, "already on its way") {
		t.Errorf("%+v", r)
	}
	<-done
	if p.Count(printJob) != 1 {
		t.Error("two jobs")
	}
}

func TestMaintenanceAndStatus(t *testing.T) {
	p := ipptest.New()
	defer p.Close()
	p.Pages = 0
	s := service()
	s.Now = func() time.Time { return time.Date(2026, 12, 2, 1, 2, 3, 0, time.UTC) }
	if r := s.NozzleCheck(p.URI()); r.State != "done" || !bytes.Equal(p.Document, escpr.NozzleCheck(s.Now())) {
		t.Errorf("%+v", r)
	}
	if r := s.CleanHead(p.URI()); r.State != "done" || !bytes.Equal(p.Document, escpr.CleanHead(s.Now())) {
		t.Errorf("%+v", r)
	}
	st, err := s.Status(context.Background(), p.URI())
	if err != nil || st.State != "idle" || len(st.Reasons) != 0 || len(st.Inks) != 3 || st.Inks[0] != (Ink{"PB", "#000000", 42}) || st.Inks[1].Level != -1 || st.Inks[2].Level != 100 {
		t.Errorf("%+v %v", st, err)
	}
	want := []Loaded{{"rear", "com.epson-luster", 21590, 27940}, {"main", "stationery", 21590, 27940}, {"photo", "photographic", 10160, 15240}, {"disc", "disc", 12000, 12000}}
	if !slices.Equal(st.Loaded, want) {
		t.Errorf("%+v", st.Loaded)
	}
	p.Loaded = nil
	if st, err := s.Status(context.Background(), p.URI()); err != nil || st.Loaded == nil || len(st.Loaded) != 0 {
		t.Errorf("%+v %v", st, err)
	}
}

func TestProgress(t *testing.T) {
	p := ipptest.New()
	defer p.Close()
	p.JobState, p.Reasons = []int32{5, 5, 9}, []string{"media-low-warning"}
	var mu sync.Mutex
	var got []Progress
	s := spec(p.URI())
	big := make([]byte, 3*1356*2076) // noise does not get smaller, so that there is something to send
	rand.New(rand.NewSource(1)).Read(big)
	r := service().Print(context.Background(), s, big, func(x Progress) { mu.Lock(); got = append(got, x); mu.Unlock() })
	if r.State != "done" {
		t.Fatalf("%+v", r)
	}
	mu.Lock()
	defer mu.Unlock()
	var steps []string
	last := int64(-1)
	for _, x := range got {
		if len(steps) == 0 || steps[len(steps)-1] != x.Step {
			steps = append(steps, x.Step)
		}
		if x.Step == "send" {
			if x.Sent < last || x.Sent > x.Total || x.Total != int64(len(p.Document)) {
				t.Errorf("%+v after %d", x, last)
			}
			last = x.Sent
		}
	}
	end := got[len(got)-1]
	if strings.Join(steps, " ") != "check send print" || last != int64(len(p.Document)) || len(got) < 20 {
		t.Errorf("%v, %d of %d bytes, %d messages", steps, last, len(p.Document), len(got))
	}
	if end.Job != 77 || end.State != "processing" || end.Pages != 1 || len(end.Reasons) != 1 || end.Reasons[0] != "media-low-warning" {
		t.Errorf("%+v", end)
	}
	if p.Count(printJob) != 1 {
		t.Error("sent more than once")
	}
}

// A printer that stops answering questions about itself must not change the result.
func TestProgressCanFail(t *testing.T) {
	p := ipptest.New()
	defer p.Close()
	p.JobState = []int32{5, 9}
	r := service().Print(context.Background(), spec(p.URI()), page(1356, 2076), func(x Progress) {
		if x.Step == "print" {
			p.BreakNow(0x0b, "before")
		}
	})
	if r.State != "done" {
		t.Errorf("%+v", r)
	}
}
