// Package queue prints with the system's print service, on macOS and Linux.
package queue

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/wesen/proofsheet/backend/printing"
)

// Spec of a print. Lengths in µm.
type Spec struct {
	Queue   string `json:"queue"`
	Options string `json:"options"`
	Copies  int    `json:"copies"`
	Media   struct {
		W int `json:"w"`
		H int `json:"h"`
	} `json:"media"`
}

var (
	name      = regexp.MustCompile(`^[A-Za-z0-9_][A-Za-z0-9_.-]{0,199}$`)
	option    = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_.-]*(=[A-Za-z0-9_.,:+*/-]+)?$`)
	requestID = regexp.MustCompile(`request id is (\S+)`)
	plain     = regexp.MustCompile(`[^\x20-\x7e]`)
)

// Args for lp. Nothing is sent.
func (s Spec) Args(file, title string) ([]string, error) {
	if !name.MatchString(s.Queue) {
		return nil, errors.New("this is not a print queue")
	}
	if s.Copies < 1 || s.Copies > 99 {
		return nil, errors.New("copies must be from 1 to 99")
	}
	if s.Media.W < 1 || s.Media.H < 1 {
		return nil, errors.New("the paper has no size")
	}
	mm := func(um int) string { return strconv.FormatFloat(float64((um+5)/10)/100, 'f', -1, 64) }
	title = plain.ReplaceAllString(title, "")
	if title = title[:min(80, len(title))]; title == "" {
		title = "Proofsheet"
	}
	out := []string{"-d", s.Queue, "-n", strconv.Itoa(s.Copies), "-t", title, "-o", fmt.Sprintf("media=Custom.%sx%smm", mm(s.Media.W), mm(s.Media.H)), "-o", "print-scaling=none"}
	for _, p := range strings.Fields(s.Options) {
		if !option.MatchString(p) {
			return nil, fmt.Errorf("This is not a print option: %s", p)
		}
		out = append(out, "-o", p)
	}
	return append(out, file), nil
}

type ran struct {
	out, err          string
	ok, missing, late bool
}

func run(ctx context.Context, limit time.Duration, cmd string, args ...string) (r ran) {
	ctx, cancel := context.WithTimeout(ctx, limit)
	defer cancel()
	c := exec.CommandContext(ctx, cmd, args...)
	var out, e bytes.Buffer
	c.Stdout, c.Stderr, c.WaitDelay = &out, &e, time.Second
	err := c.Run()
	r.out, r.err = out.String(), e.String()
	r.ok, r.missing, r.late = err == nil, errors.Is(err, exec.ErrNotFound), ctx.Err() != nil
	return
}

// List of the print queues.
func List(ctx context.Context) []string {
	out := []string{}
	for _, l := range strings.Split(run(ctx, 10*time.Second, "lpstat", "-e").out, "\n") {
		if l = strings.TrimSpace(l); name.MatchString(l) {
			out = append(out, l)
		}
	}
	return out
}

// Step between two looks at the queue, and how long to look.
var Step, Limit = 3 * time.Second, 10 * time.Minute

// Print sends a file and waits until the queue is done with it. If ctx ends, it stops waiting.
func Print(ctx context.Context, s Spec, file, title string) printing.Result {
	args, err := s.Args(file, title)
	if err != nil {
		return printing.Result{State: "failed", Message: err.Error()}
	}
	// Not tied to ctx: lp must not be stopped half way.
	r := run(context.WithoutCancel(ctx), time.Minute, "lp", args...)
	details := strings.TrimSpace(r.out + "\n" + r.err)
	answer := func(state, message string) printing.Result {
		return printing.Result{State: state, Message: message, Details: details}
	}
	id := requestID.FindStringSubmatch(r.out)
	switch {
	case r.missing:
		return answer("failed", "The print service (lp) is not installed. Nothing was printed.")
	case r.late:
		return answer("unclear", "The print service did not answer. The sheet may still print.")
	case !r.ok || id == nil:
		lines := strings.Split(details, "\n")
		return answer("failed", "Not printed: "+lines[len(lines)-1])
	}
	for end := time.Now().Add(Limit); time.Now().Before(end) && ctx.Err() == nil; {
		q := run(ctx, 15*time.Second, "lpstat", "-W", "not-completed", "-o", s.Queue)
		if q.ok && !strings.Contains("\n"+q.out, "\n"+id[1]+" ") {
			return answer("done", "The print queue finished "+id[1]+". Please check the sheet.")
		}
		select {
		case <-time.After(Step):
		case <-ctx.Done():
		}
	}
	return answer("unclear", id[1]+" is still waiting in the print queue. It may still print.")
}
