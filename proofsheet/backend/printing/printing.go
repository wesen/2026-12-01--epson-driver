// Package printing sends jobs to the printer, one at a time, and says honestly what happened.
package printing

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/wesen/proofsheet/backend/escpr"
	"github.com/wesen/proofsheet/backend/ipp"
)

// Result of something that may have used paper or ink. "unclear": it may have; never repeat it by itself.
type Result struct {
	State   string `json:"state"` // done, failed, unclear
	Message string `json:"message"`
	Details string `json:"details"`
}

// Progress of a job, for showing only.
type Progress struct {
	Step    string   `json:"step"` // check, send, print
	Sent    int64    `json:"sent"` // bytes
	Total   int64    `json:"total"`
	Job     int      `json:"job"`
	State   string   `json:"state"`   // of the job
	Pages   int      `json:"pages"`   // printed; -1: not told
	Reasons []string `json:"reasons"` // what the printer says about itself, such as media-empty
}

// Listener hears about progress. It may be nil.
type Listener func(Progress)

// Service prints. Only one job at a time.
type Service struct {
	Dial       ipp.Dialer
	Step       time.Duration // between questions about a job
	Limit      time.Duration // how long to ask, for each page
	Now        func() time.Time
	busy       sync.Mutex
	inProgress sync.WaitGroup
}

func New(dial ipp.Dialer) *Service {
	return &Service{Dial: dial, Step: 2 * time.Second, Limit: 5 * time.Minute, Now: time.Now}
}

// Wait returns when no job is being sent or watched.
func (s *Service) Wait() { s.inProgress.Wait() }

func failed(format string, a ...any) Result {
	return Result{State: "failed", Message: fmt.Sprintf(format, a...)}
}

// Spec of one page, and how often it is printed.
type Spec struct {
	escpr.Job
	URI    string `json:"uri"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
	DryRun bool   `json:"dryRun"`
}

// Check the settings. Nothing is sent.
func (s Spec) Check() error {
	if err := s.Job.Check(); err != nil {
		return err
	}
	w, h, err := escpr.PageSize(s.Size)
	if err != nil {
		return err
	}
	if !(s.Width == w && s.Height == h) && !(s.Width == h && s.Height == w) {
		return fmt.Errorf("a %s page must have %d × %d pixels", s.Size, w, h)
	}
	if !s.DryRun {
		_, err = ipp.Open(s.URI, nil)
	}
	return err
}

// Print builds a page's job and prints it.
func (s *Service) Print(spec Spec, page []byte, tell Listener) Result {
	if err := spec.Check(); err != nil {
		return failed("Not printed: %v.", err)
	}
	if len(page) == 3*spec.Width*spec.Height && spec.Width > spec.Height {
		page = escpr.Rotate(page, spec.Width, spec.Height)
	}
	job, err := spec.Job.Build(page)
	if err != nil {
		return failed("Not printed: %v.", err)
	}
	if spec.DryRun {
		return Result{"done", "The job was built. Nothing was printed.", fmt.Sprintf("%d bytes", size(job))}
	}
	return s.send(spec.URI, job, spec.Copies, escpr.Media(spec.Size), tell, func(state string, pages int) Result {
		switch {
		case state == "completed" && pages == 1 && spec.Copies == 1:
			return Result{State: "done", Message: "Printed: the printer reports 1 page. Please check the sheet."}
		case state == "completed" && pages == spec.Copies:
			return Result{State: "done", Message: fmt.Sprintf("Printed: the printer reports %d pages. Please check the sheets.", pages)}
		case state == "completed" && pages > 0:
			return Result{State: "unclear", Message: fmt.Sprintf("The printer says the job is complete, but it reports %d of %d pages. Count the sheets before trying again.", pages, spec.Copies)}
		case state == "completed":
			return Result{State: "unclear", Message: "The printer says the job is complete, but it reports no page. Check whether a sheet came out before trying again."}
		}
		return Result{State: "unclear", Message: fmt.Sprintf("Not confirmed: the job is %s. It may still print, so check the printer before trying again.", state)}
	})
}

func size(job [][]byte) (n int64) {
	for _, p := range job {
		n += int64(len(p))
	}
	return
}

// NozzleCheck prints one pattern sheet from the rear feeder.
func (s *Service) NozzleCheck(uri string) Result {
	// The ET-8550 reports 0 pages for a nozzle check, even when the pattern prints.
	return s.send(uri, [][]byte{escpr.NozzleCheck(s.Now())}, 1, escpr.Media("letter"), nil, func(state string, _ int) Result {
		if state == "completed" {
			return Result{State: "done", Message: "The nozzle check was sent. Look at the pattern: gaps in the lines mean clogged nozzles."}
		}
		return Result{State: "unclear", Message: "The printer says the job is " + state + ". Check the printer before trying again."}
	})
}

// CleanHead cleans the print head once. This uses ink.
func (s *Service) CleanHead(uri string) Result {
	return s.send(uri, [][]byte{escpr.CleanHead(s.Now())}, 1, escpr.Media("letter"), nil, func(state string, _ int) Result {
		if state == "completed" {
			return Result{State: "done", Message: "The head was cleaned. The printer may still be busy."}
		}
		return Result{State: "unclear", Message: "The printer says the job is " + state + ". It may be cleaning. Do not send it again without checking."}
	})
}

// Problems that stop a job, even when the printer calls them warnings.
var paperProblems = []string{"media-empty", "media-needed", "media-jam"}

func isPaper(r string) bool {
	for _, p := range paperProblems {
		if strings.HasPrefix(r, p) {
			return true
		}
	}
	return false
}

// notReady says why the printer can't take a job now, or "".
func notReady(a ipp.Response) string {
	if st := a.State("printer-state"); st == "" {
		return "the printer did not say its state"
	} else if st != "idle" {
		return "the printer is " + st
	}
	if n := a.First("queued-job-count"); n != "" && n != "0" {
		return "the printer already has " + n + " job(s)"
	}
	var bad []string
	for _, r := range a.Attr["printer-state-reasons"] {
		if r != "none" && (isPaper(r) || !(strings.HasSuffix(r, "-warning") || strings.HasSuffix(r, "-report"))) {
			bad = append(bad, r)
		}
	}
	if len(bad) > 0 {
		return "the printer reports " + strings.Join(bad, ", ")
	}
	return ""
}

// told removes "none", which means that there is nothing to say.
func told(reasons []string) []string {
	out := []string{}
	for _, r := range reasons {
		if r != "none" {
			out = append(out, r)
		}
	}
	return out
}

// send a job with a number of pages. The printer takes the data only as fast as it prints, so more pages get more time.
func (s *Service) send(uri string, job [][]byte, sheets int, media string, tell Listener, verdict func(state string, pages int) Result) (result Result) {
	if !s.busy.TryLock() {
		return failed("Not printed: a job is already on its way to the printer.")
	}
	defer s.busy.Unlock()
	s.inProgress.Add(1)
	defer s.inProgress.Done()

	var log []string
	note := func(format string, a ...any) {
		log = append(log, s.Now().Format("15:04:05 ")+fmt.Sprintf(format, a...))
	}
	defer func() { result.Details = strings.Join(log, "\n") }()

	now := Progress{Total: size(job), Pages: -1, Reasons: []string{}}
	show := func() {
		if tell != nil {
			tell(now)
		}
	}
	now.Step = "check"
	show()
	p, err := ipp.Open(uri, s.Dial)
	if err != nil {
		return failed("Not printed: %v.", err)
	}
	// Not tied to the window: once a job is on its way it is finished, even if the app quits.
	short := func() (context.Context, context.CancelFunc) {
		return context.WithTimeout(context.Background(), 30*time.Second)
	}
	ctx, cancel := short()
	a, err := p.Attributes(ctx, "printer-state", "printer-state-reasons", "queued-job-count")
	cancel()
	if err != nil {
		return failed("Not printed: %v.", err)
	}
	note("printer: %s, %s", a.State("printer-state"), strings.Join(a.Attr["printer-state-reasons"], ", "))
	if why := notReady(a); why != "" {
		return failed("Not printed: %s.", why)
	}
	ctx, cancel = short()
	err = p.Validate(ctx, media)
	cancel()
	if err != nil {
		return failed("Not printed: %v.", err)
	}
	note("ticket accepted, sending %d bytes", now.Total)
	ctx, cancel = context.WithTimeout(context.Background(), time.Duration(sheets)*15*time.Minute)
	now.Step = "send"
	show()
	n, err := p.Print(ctx, media, job, func(sent int64) {
		if tell != nil {
			tell(Progress{Step: "send", Sent: sent, Total: now.Total, Pages: -1, Reasons: []string{}})
		}
	})
	cancel()
	var notSent ipp.NotSent
	var refused ipp.Refused
	if errors.As(err, &notSent) || errors.As(err, &refused) {
		note("%v", err)
		return failed("Not printed: %v.", err)
	}
	if err != nil {
		note("%v", err)
		return Result{State: "unclear", Message: fmt.Sprintf("Not confirmed: %v. A page may have printed. Check the printer before trying again.", err)}
	}
	note("sent as job %d", n)
	now.Step, now.Sent, now.Job = "print", now.Total, n
	show()

	end, bad := s.Now().Add(time.Duration(sheets)*s.Limit), 0
	for {
		ctx, cancel = short()
		state, reasons, pages, err := p.Job(ctx, n)
		cancel()
		if err != nil {
			bad++
			note("%v", err)
			if bad >= 15 || s.Now().After(end) {
				return Result{State: "unclear", Message: fmt.Sprintf("Sent as job %d, but then: %v. A page may have printed. Check the printer before trying again.", n, err)}
			}
		} else {
			bad = 0
			note("job %s (%s), pages: %d", state, strings.Join(reasons, ", "), pages)
			if state == "completed" || state == "canceled" || state == "aborted" || s.Now().After(end) {
				return verdict(state, pages)
			}
			// What the printer needs, such as paper. Only for showing.
			now.State, now.Pages = state, pages
			if tell != nil {
				ctx, cancel = context.WithTimeout(context.Background(), 5*time.Second)
				if a, err := p.Attributes(ctx, "printer-state", "printer-state-reasons"); err == nil {
					now.Reasons = told(a.Attr["printer-state-reasons"])
				}
				cancel()
			}
			show()
		}
		time.Sleep(s.Step)
	}
}

// Ink is one color's level in percent. -1: not known.
type Ink struct {
	Name  string `json:"name"`
	Color string `json:"color"`
	Level int    `json:"level"`
}

// Loaded is the paper that someone set for a feeder on the printer. The printer does not look at the paper.
type Loaded struct {
	Feeder string `json:"feeder"` // the printer's names, such as "main" and "stationery"
	Type   string `json:"type"`
	Width  int    `json:"width"` // in 1/100 mm
	Height int    `json:"height"`
}

// Status of a printer. Reading it uses no ink.
type Status struct {
	State   string   `json:"state"`
	Reasons []string `json:"reasons"`
	Inks    []Ink    `json:"inks"`
	Loaded  []Loaded `json:"loaded"` // empty: the printer doesn't tell
}

func (s *Service) Status(ctx context.Context, uri string) (Status, error) {
	out := Status{Reasons: []string{}, Inks: []Ink{}, Loaded: []Loaded{}}
	p, err := ipp.Open(uri, s.Dial)
	if err != nil {
		return out, err
	}
	a, err := p.Attributes(ctx, "printer-state", "printer-state-reasons", "marker-names", "marker-colors", "marker-levels", "media-col-ready")
	if err != nil {
		return out, err
	}
	out.State = a.State("printer-state")
	out.Reasons = told(a.Attr["printer-state-reasons"])
	names, colors, levels := a.Attr["marker-names"], a.Attr["marker-colors"], a.Attr["marker-levels"]
	for i, n := range names {
		k := Ink{Name: n, Level: -1}
		if i < len(colors) {
			k.Color = colors[i]
		}
		if i < len(levels) {
			if _, err := fmt.Sscan(levels[i], &k.Level); err != nil || k.Level < 0 {
				k.Level = -1
			}
			k.Level = min(k.Level, 100)
		}
		out.Inks = append(out.Inks, k)
	}
	for _, m := range a.Sets["media-col-ready"] {
		l := Loaded{Feeder: m["media-source"], Type: m["media-type"]}
		l.Width, _ = strconv.Atoi(m["media-size/x-dimension"])
		l.Height, _ = strconv.Atoi(m["media-size/y-dimension"])
		// The same paper comes twice: with and without borders.
		if l.Feeder != "" && l.Width > 0 && l.Height > 0 && !slices.Contains(out.Loaded, l) {
			out.Loaded = append(out.Loaded, l)
		}
	}
	return out, nil
}
