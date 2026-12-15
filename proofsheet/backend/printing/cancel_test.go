package printing

import (
	"context"
	"math/rand"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/wesen/proofsheet/backend/ipp"
	"github.com/wesen/proofsheet/backend/ipp/ipptest"
)

// noise does not get smaller when it is packed, so that it takes some time to send.
func noise() []byte {
	b := make([]byte, 3*1356*2076)
	rand.New(rand.NewSource(1)).Read(b)
	return b
}

func TestCanceling(t *testing.T) {
	const getJobs, cancelJob, printer = 0x0a, 8, 0x0b
	others := []ipptest.Job{{ID: 5, Name: "Letter to grandma", User: "someone", State: 5}, {ID: 6, Name: "Proofsheet 00000000", User: "proofsheet", State: 3}}
	sending := func(x Progress) bool { return x.Step == "send" && x.Sent > 0 }
	printing := func(x Progress) bool { return x.Step == "print" }
	for _, c := range []struct {
		name   string
		set    func(*ipptest.Printer)
		copies int
		when   func(Progress) bool // nil: before the start
		state  string
		says   string
		pages  int
		sent   int // Print-Job
		cancel int // Cancel-Job, accepted
	}{
		{"before the start", nil, 1, nil, "canceled", "Nothing was printed", 0, 0, 0},
		{"while the printer is asked", nil, 1, func(x Progress) bool { return x.Step == "check" }, "canceled", "Nothing was printed", 0, 0, 0},
		{"while the data is on its way", nil, 1, sending, "canceled", "no finished page", 0, 1, 1},
		{"the connection stays open, as with the real printer", func(p *ipptest.Printer) { p.KeepOpen = true }, 1, sending, "canceled", "no finished page", 0, 1, 1},
		{"not in the list at first", func(p *ipptest.Printer) { p.Unlisted = 5 }, 1, sending, "canceled", "no finished page", 0, 1, 1},
		{"others wait too", func(p *ipptest.Printer) { p.Waiting = others }, 1, sending, "canceled", "no finished page", 0, 1, 1},
		{"no list: canceled by its number when all is sent", func(p *ipptest.Printer) { p.Break[getJobs], p.Chunk = "http", time.Millisecond/16 }, 1, sending, "canceled", "no finished page", 0, 1, 1},
		{"one of three pages is printed", func(p *ipptest.Printer) { p.Pages = 1 }, 3, sending, "canceled", "1 of 3 pages", 1, 1, 1},
		{"while it prints", nil, 1, printing, "canceled", "no finished page", 0, 1, 1},
		{"while it prints, two pages are done", func(p *ipptest.Printer) { p.Pages = 2 }, 3, printing, "canceled", "2 of 3 pages", 2, 1, 1},
		{"too late", func(p *ipptest.Printer) { p.JobState, p.Pages, p.Status[cancelJob] = []int32{5, 9}, 1, 0x0404 }, 1, printing, "done", "too late to cancel. Printed", 0, 1, 0},
		{"the printer says no, again and again", func(p *ipptest.Printer) { p.Status[cancelJob] = 0x0505 }, 1, printing, "unclear", "job is processing", 0, 1, 0},
		{"the printer takes it, but goes on", func(p *ipptest.Printer) { p.Stubborn = true }, 1, printing, "unclear", "took the cancel, but the job is still processing", 0, 1, 1},
		{"the printer is gone", func(p *ipptest.Printer) { p.Break[cancelJob], p.Break[9] = "before", "before" }, 1, printing, "unclear", "may have printed", 0, 1, 0},
	} {
		t.Run(c.name, func(t *testing.T) {
			p := ipptest.New()
			defer p.Close()
			p.JobState, p.Pages, p.Chunk = []int32{5}, 0, time.Millisecond
			if c.set != nil {
				c.set(p)
			}
			s, v := service(), spec(p.URI())
			v.ID, v.Copies = "one", c.copies
			canceled, done := s.Expect(v.ID)
			defer done()
			if c.when == nil && !s.Cancel("one") {
				t.Fatal("not known")
			}
			start := time.Now()
			r := s.Print(canceled, v, noise(), func(x Progress) {
				if c.when != nil && c.when(x) {
					s.Cancel("one")
				}
			})
			if r.State != c.state || !strings.Contains(r.Message, c.says) || r.Pages != c.pages {
				t.Errorf("%+v", r)
			}
			if d := time.Since(start); p.KeepOpen && d > 4*time.Second {
				t.Errorf("went on sending for %v", d)
			}
			name, gone, cut := p.Seen()
			if n := p.Count(printJob); n != c.sent || cut {
				t.Errorf("Print-Job came %d times, cut %v", n, cut)
			}
			if len(gone) != c.cancel || slices.ContainsFunc(gone, func(n int32) bool { return n != ipptest.ID }) {
				t.Errorf("canceled: %v", gone)
			}
			if c.sent > 0 && !strings.HasPrefix(name, "Proofsheet ") {
				t.Errorf("name %q", name)
			}
			if c.sent > 0 && c.cancel == 0 && p.Count(cancelJob) == 0 {
				t.Error("did not try")
			}
		})
	}
}

// Someone stops the job at the printer while its data is on its way.
func TestCanceledAtThePrinter(t *testing.T) {
	p := ipptest.New()
	defer p.Close()
	p.Pages, p.Chunk = 0, time.Millisecond/4
	once := false
	r := service().Print(context.Background(), spec(p.URI()), noise(), func(x Progress) {
		if x.Step == "send" && x.Sent > x.Total/2 && !once { // the printer knows it by now
			once = true
			p.Stop()
		}
	})
	if r.State != "canceled" || r.Pages != 0 || p.Count(8) != 0 {
		t.Errorf("%+v", r)
	}
}

func TestOnlyTheRightPrintIsCanceled(t *testing.T) {
	s := service()
	a, done := s.Expect("a")
	b, _ := s.Expect("b")
	none, _ := s.Expect("")
	if s.Cancel("c") || s.Cancel("") || !s.Cancel("b") || a.Err() != nil || b.Err() == nil || none.Err() != nil {
		t.Error("a wrong one")
	}
	if done(); s.Cancel("a") {
		t.Error("it has ended")
	}
}

// Pages of the first copies are shown while the others are on their way.
func TestPagesWhileSending(t *testing.T) {
	p := ipptest.New()
	defer p.Close()
	p.Pages, p.Chunk, p.Reasons = 2, time.Millisecond/2, []string{"media-low-warning"}
	s, seen := spec(p.URI()), false
	s.Copies = 2
	r := service().Print(context.Background(), s, noise(), func(x Progress) {
		seen = seen || x.Step == "send" && x.Pages == 2 && x.Job == ipptest.ID && len(x.Reasons) == 1
	})
	if r.State != "done" || !seen {
		t.Errorf("%+v %v", r, seen)
	}
}

func TestListOfJobs(t *testing.T) {
	p := ipptest.New()
	defer p.Close()
	s := service()
	if jobs, err := s.Jobs(context.Background(), p.URI()); err != nil || jobs == nil || len(jobs) != 0 {
		t.Errorf("%+v %v", jobs, err)
	}
	p.Waiting, p.Pages = []ipptest.Job{{ID: 5, Name: "Letter to grandma", User: "someone", State: 6, Reason: "job-stopped"}, {ID: 6, Name: "untitled", User: "proofsheet", State: 3, Reason: "none"}}, 0
	jobs, err := s.Jobs(context.Background(), p.URI())
	if err != nil || len(jobs) != 2 || jobs[0].Reasons[0] != "job-stopped" || len(jobs[1].Reasons) != 0 {
		t.Fatalf("%+v %v", jobs, err)
	}
	jobs[0].Reasons, jobs[1].Reasons = nil, nil
	for i, want := range []ipp.JobInfo{{ID: 5, Name: "Letter to grandma", User: "someone", State: "processing-stopped"}, {ID: 6, Name: "untitled", User: "proofsheet", State: "pending"}} {
		if got := jobs[i]; got.ID != want.ID || got.Name != want.Name || got.User != want.User || got.State != want.State || got.Pages != 0 {
			t.Errorf("%+v", got)
		}
	}
	// The printer was switched off and on, and 6 is now another job.
	if r := s.CancelJob(p.URI(), 6, "Letter to grandma"); r.State != "failed" || !strings.Contains(r.Message, "no longer in the list") || p.Count(8) != 0 {
		t.Errorf("%+v", r)
	}
	if r := s.CancelJob(p.URI(), 9, "untitled"); r.State != "failed" || p.Count(8) != 0 {
		t.Errorf("%+v", r)
	}
	if r := s.CancelJob(p.URI(), 6, "untitled"); r.State != "done" || r.Message != "Job 6 is canceled." || !slices.Equal(p.Canceled, []int32{6}) || len(p.Waiting) != 1 {
		t.Errorf("%+v %v", r, p.Canceled)
	}
	p.JobState, p.Stubborn = []int32{6}, true
	if r := s.CancelJob(p.URI(), 5, "Letter to grandma"); r.State != "unclear" || !strings.Contains(r.Message, "has not ended it yet") {
		t.Errorf("%+v", r)
	}
	if p.Count(printJob) != 0 {
		t.Error("printed")
	}
	p.Break[0x0a] = "before"
	if r := s.CancelJob(p.URI(), 5, "x"); r.State != "failed" {
		t.Errorf("%+v", r)
	}
}
