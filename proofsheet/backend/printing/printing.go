// Package printing sends jobs to the printer, one at a time, and says honestly what happened.
package printing

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/wesen/proofsheet/backend/escpr"
	"github.com/wesen/proofsheet/backend/ipp"
)

// Result of something that may have used paper or ink. "unclear": it may have; never repeat it by itself.
// "canceled": someone canceled it, and Pages were printed before.
type Result struct {
	State   string `json:"state"` // done, failed, unclear, canceled
	Message string `json:"message"`
	Details string `json:"details"`
	Pages   int    `json:"pages"` // only for canceled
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
	mu         sync.Mutex
	expected   map[string]context.CancelFunc // prints that can be canceled, by their ID
}

func New(dial ipp.Dialer) *Service {
	return &Service{Dial: dial, Step: 2 * time.Second, Limit: 5 * time.Minute, Now: time.Now}
}

// Expect makes a print known by an ID, so that Cancel finds it. The context ends when it is canceled.
// done must be called when the print has ended.
func (s *Service) Expect(id string) (canceled context.Context, done func()) {
	ctx, cancel := context.WithCancel(context.Background())
	if id == "" {
		return ctx, cancel
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.expected == nil {
		s.expected = map[string]context.CancelFunc{}
	}
	s.expected[id] = cancel
	return ctx, func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.expected, id)
		cancel()
	}
}

// Cancel a print that was expected. False: there is none with this ID, or it has ended. What came of it is in the result
// of the print.
func (s *Service) Cancel(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	cancel := s.expected[id]
	if cancel == nil {
		return false
	}
	cancel()
	return true
}

// Wait returns when no job is being sent or watched.
func (s *Service) Wait() { s.inProgress.Wait() }

func failed(format string, a ...any) Result {
	return Result{State: "failed", Message: fmt.Sprintf(format, a...)}
}

// Spec of one page, and how often it is printed.
type Spec struct {
	escpr.Job
	ID     string `json:"id"` // for Expect. Empty: the print can't be canceled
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

// Print builds a page's job and prints it. When the context ends, the print is canceled. See Expect.
func (s *Service) Print(canceled context.Context, spec Spec, page []byte, tell Listener) Result {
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
		return Result{State: "done", Message: "The job was built. Nothing was printed.", Details: fmt.Sprintf("%d bytes", size(job))}
	}
	return s.send(canceled, spec.URI, job, spec.Copies, escpr.Media(spec.Size), tell, func(state string, pages int) Result {
		switch {
		case state == "canceled" && pages < 0:
			return Result{State: "unclear", Message: "Canceled, but the printer does not say if it printed a page. Check the printer before trying again."}
		case state == "canceled" && pages == 0:
			return Result{State: "canceled", Message: "Canceled. The printer reports no finished page. A sheet that it had already taken may still come out."}
		case state == "canceled":
			return Result{State: "canceled", Pages: pages, Message: fmt.Sprintf("Canceled. The printer reports %d of %d pages. One more sheet may still come out.", pages, spec.Copies)}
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
	return s.send(context.Background(), uri, [][]byte{escpr.NozzleCheck(s.Now())}, 1, escpr.Media("letter"), nil, func(state string, _ int) Result {
		if state == "completed" {
			return Result{State: "done", Message: "The nozzle check was sent. Look at the pattern: gaps in the lines mean clogged nozzles."}
		}
		return Result{State: "unclear", Message: "The printer says the job is " + state + ". Check the printer before trying again."}
	})
}

// CleanHead cleans the print head once. This uses ink.
func (s *Service) CleanHead(uri string) Result {
	return s.send(context.Background(), uri, [][]byte{escpr.CleanHead(s.Now())}, 1, escpr.Media("letter"), nil, func(state string, _ int) Result {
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

const notPrinted = "Canceled. Nothing was printed."

// sending is one job on its way. Its progress and log are written by two goroutines.
type sending struct {
	s       *Service
	p       *ipp.Printer
	name    string
	sheets  int
	stop    context.Context // ends when the user cancels
	tell    Listener
	mu      sync.Mutex
	log     []string
	current Progress
}

func (j *sending) note(format string, a ...any) {
	j.mu.Lock()
	defer j.mu.Unlock()
	j.log = append(j.log, j.s.Now().Format("15:04:05 ")+fmt.Sprintf(format, a...))
}

func (j *sending) show(change func(*Progress)) {
	j.mu.Lock()
	defer j.mu.Unlock()
	if change(&j.current); j.tell != nil {
		j.tell(j.current)
	}
}

// needs asks what the printer needs, such as paper. Only for showing.
func (j *sending) needs() (reasons []string, ok bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	a, err := j.p.Attributes(ctx, "printer-state", "printer-state-reasons")
	if err != nil {
		return nil, false
	}
	return told(a.Attr["printer-state-reasons"]), true
}

// find our job in the list, by its name. While data is on its way, nothing else says its number.
func (j *sending) find() (job ipp.JobInfo, ok bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	jobs, err := j.p.Jobs(ctx)
	if err != nil {
		j.note("list of jobs: %v", err)
		return job, false
	}
	for _, k := range jobs {
		if k.Name == j.name {
			return k, true
		}
	}
	return job, false
}

// cancel a job. True: the printer took it.
func (j *sending) cancel(n int) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := j.p.Cancel(ctx, n); err != nil {
		j.note("cancel job %d: %v", n, err)
		return false
	}
	j.note("the printer took the cancel of job %d", n)
	return true
}

// alongside runs while the data is on its way, until the context ends. It shows what the printer needs, and when the user
// cancels, it cancels the job and returns its number. Only then may the sending be cut: what the printer would do with half
// a job is not known.
func (j *sending) alongside(sent context.Context, cut func()) int {
	stop := j.stop.Done()
	for {
		select {
		case <-sent.Done():
			return 0
		case <-stop:
			stop = nil // at once, and then after each step
		case <-time.After(j.s.Step):
		}
		if j.stop.Err() != nil {
			if job, ok := j.find(); !ok {
				j.note("to cancel, but our job is not in the list yet")
			} else if j.cancel(job.ID) {
				cut()
				return job.ID
			}
		} else if j.tell != nil {
			reasons, ok := j.needs()
			job, listed := ipp.JobInfo{}, false
			if j.sheets > 1 { // the first pages are printed while the others are still on their way
				job, listed = j.find()
			}
			if sent.Err() == nil {
				j.show(func(p *Progress) {
					if ok {
						p.Reasons = reasons
					}
					if listed {
						p.Job, p.State, p.Pages = job.ID, job.State, job.Pages
					}
				})
			}
		}
	}
}

// send a job with a number of pages. The printer takes the data only as fast as it prints, so more pages get more time.
func (s *Service) send(stop context.Context, uri string, job [][]byte, sheets int, media string, tell Listener, verdict func(state string, pages int) Result) (result Result) {
	if !s.busy.TryLock() {
		return failed("Not printed: a job is already on its way to the printer.")
	}
	defer s.busy.Unlock()
	s.inProgress.Add(1)
	defer s.inProgress.Done()

	j := &sending{s: s, name: fmt.Sprintf("Proofsheet %08x", rand.Uint32()), sheets: sheets, stop: stop, tell: tell, current: Progress{Step: "check", Total: size(job), Pages: -1, Reasons: []string{}}}
	defer func() { result.Details = strings.Join(j.log, "\n") }()
	j.show(func(*Progress) {})
	p, err := ipp.Open(uri, s.Dial)
	if err != nil {
		return failed("Not printed: %v.", err)
	}
	j.p = p
	// The questions before the job end when the user cancels. Nothing else does: once a job is on its way it is watched
	// until it has ended, even if the app quits.
	ctx, cancel := context.WithTimeout(stop, 30*time.Second)
	a, err := p.Attributes(ctx, "printer-state", "printer-state-reasons", "queued-job-count")
	cancel()
	if stop.Err() != nil {
		return Result{State: "canceled", Message: notPrinted}
	}
	if err != nil {
		return failed("Not printed: %v.", err)
	}
	j.note("printer: %s, %s", a.State("printer-state"), strings.Join(a.Attr["printer-state-reasons"], ", "))
	if why := notReady(a); why != "" {
		return failed("Not printed: %s.", why)
	}
	ctx, cancel = context.WithTimeout(stop, 30*time.Second)
	err = p.Validate(ctx, j.name, media)
	cancel()
	if stop.Err() != nil {
		return Result{State: "canceled", Message: notPrinted}
	}
	if err != nil {
		return failed("Not printed: %v.", err)
	}
	j.note("ticket accepted, sending %d bytes as %q", j.current.Total, j.name)
	j.show(func(p *Progress) { p.Step = "send" })

	ctx, cancel = context.WithTimeout(context.Background(), time.Duration(sheets)*15*time.Minute)
	sent, end := context.WithCancel(context.Background())
	canceled := make(chan int, 1)
	go func() { canceled <- j.alongside(sent, cancel) }()
	n, err := p.Print(ctx, j.name, media, job, func(sent int64) { j.show(func(p *Progress) { p.Sent = sent }) })
	end()
	gone := <-canceled // the number of the job, if the printer took its cancel
	cancel()
	var notSent ipp.NotSent
	var refused ipp.Refused
	switch {
	case gone > 0:
		n = gone
	case errors.As(err, &refused) && refused.Status == ipp.StatusCanceled && n > 0:
		j.note("job %d: %v", n, err) // at the printer, or from another computer
	case errors.As(err, &notSent) || errors.As(err, &refused):
		j.note("%v", err)
		return failed("Not printed: %v.", err)
	case err != nil:
		j.note("%v", err)
		return Result{State: "unclear", Message: fmt.Sprintf("Not confirmed: %v. A page may have printed. Check the printer before trying again.", err)}
	}
	j.note("sent as job %d", n)
	j.show(func(p *Progress) { p.Step, p.Sent, p.Job = "print", p.Total, n })
	return j.watch(n, gone > 0, time.Duration(sheets)*s.Limit, verdict)
}

// watch a job until it has ended. canceled: the printer has already taken a cancel.
func (j *sending) watch(n int, canceled bool, limit time.Duration, verdict func(state string, pages int) Result) Result {
	stop, until, bad := j.stop.Done(), j.s.Now().Add(limit), 0
	for {
		if j.stop.Err() != nil && !canceled {
			canceled = j.cancel(n)
		}
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		state, reasons, pages, err := j.p.Job(ctx, n)
		cancel()
		late := j.s.Now().After(until)
		if err != nil {
			bad++
			j.note("%v", err)
			if bad >= 15 || late {
				return Result{State: "unclear", Message: fmt.Sprintf("Sent as job %d, but then: %v. A page may have printed. Check the printer before trying again.", n, err)}
			}
		} else {
			bad = 0
			j.note("job %s (%s), pages: %d", state, strings.Join(reasons, ", "), pages)
			if ended := state == "completed" || state == "canceled" || state == "aborted"; ended || late {
				r := verdict(state, pages)
				if j.stop.Err() != nil && state == "completed" {
					r.Message = "It was too late to cancel. " + r.Message
				} else if canceled && !ended {
					r.Message = fmt.Sprintf("The printer took the cancel, but the job is still %s. Check the printer before trying again.", state)
				}
				return r
			}
			var need []string
			ok := false
			if j.tell != nil {
				need, ok = j.needs()
			}
			j.show(func(p *Progress) {
				if p.State, p.Pages = state, pages; ok {
					p.Reasons = need
				}
			})
		}
		select {
		case <-stop:
			stop = nil                       // at once, and then after each step
			until = j.s.Now().Add(j.s.Limit) // the printer may need some time for it
		case <-time.After(j.s.Step):
		}
	}
}

// Jobs lists what the printer has not finished.
func (s *Service) Jobs(ctx context.Context, uri string) ([]ipp.JobInfo, error) {
	p, err := ipp.Open(uri, s.Dial)
	if err != nil {
		return nil, err
	}
	return p.Jobs(ctx)
}

// CancelJob cancels a job from the list, also one that was sent by another program. Printers begin to count again when they
// are switched on, so the job must still have the name that the user saw.
func (s *Service) CancelJob(uri string, n int, name string) Result {
	p, err := ipp.Open(uri, s.Dial)
	if err != nil {
		return failed("Not canceled: %v.", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	jobs, err := p.Jobs(ctx)
	if err != nil {
		return failed("Not canceled: %v.", err)
	}
	if !slices.ContainsFunc(jobs, func(j ipp.JobInfo) bool { return j.ID == n && j.Name == name }) {
		return failed("Job %d is no longer in the list. Read the list again.", n)
	}
	if err := p.Cancel(ctx, n); err != nil {
		return failed("Not canceled: %v.", err)
	}
	for range 10 {
		if state, _, _, err := p.Job(ctx, n); err == nil && (state == "canceled" || state == "completed" || state == "aborted") {
			return Result{State: "done", Message: fmt.Sprintf("Job %d is %s.", n, state)}
		}
		time.Sleep(s.Step)
	}
	return Result{State: "unclear", Message: fmt.Sprintf("The printer took the cancel of job %d, but has not ended it yet. Read the list again.", n)}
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
