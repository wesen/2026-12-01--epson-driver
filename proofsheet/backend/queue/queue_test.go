package queue

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func spec() (s Spec) {
	s.Queue, s.Options, s.Copies, s.Media.W, s.Media.H = "Q-1", "MediaType=Glossy  a=1,2", 2, 101600, 152400
	return
}

func TestArgs(t *testing.T) {
	got, err := spec().Args("/x/p.pdf", "Blätter (1)")
	want := []string{"-d", "Q-1", "-n", "2", "-t", "Bltter (1)", "-o", "media=Custom.101.6x152.4mm", "-o", "print-scaling=none", "-o", "MediaType=Glossy", "-o", "a=1,2", "/x/p.pdf"}
	if err != nil || !slices.Equal(got, want) {
		t.Error(got, err)
	}
	for name, f := range map[string]func(*Spec){
		"queue": func(s *Spec) { s.Queue = "a b" }, "flag as queue": func(s *Spec) { s.Queue = "-h" }, "no copies": func(s *Spec) { s.Copies = 0 }, "many": func(s *Spec) { s.Copies = 100 },
		"flag": func(s *Spec) { s.Options = "-h evil" }, "shell": func(s *Spec) { s.Options = "a=$(x)" }, "size": func(s *Spec) { s.Media.W = 0 },
	} {
		s := spec()
		f(&s)
		if a, err := s.Args("p", "t"); err == nil {
			t.Error(name, a)
		}
	}
}

// Only fake programs are used here.
func fakes(t *testing.T, lp, lpstat string) {
	d := t.TempDir()
	for n, s := range map[string]string{"lp": lp, "lpstat": lpstat} {
		if s != "" {
			if err := os.WriteFile(filepath.Join(d, n), []byte("#!/bin/sh\n"+s+"\n"), 0o755); err != nil {
				t.Fatal(err)
			}
		}
	}
	t.Setenv("PATH", d)
	Step, Limit = time.Millisecond, 200*time.Millisecond
}

func TestPrint(t *testing.T) {
	const sent = `echo "request id is Q-1-7 (1 file(s))"`
	for _, c := range []struct{ lp, lpstat, state, says string }{
		{sent, "exit 0", "done", "finished Q-1-7"},
		{sent, `echo "Q-1-77 me 1"`, "done", "finished"},
		{sent, `echo "Q-1-7 me 1"`, "unclear", "still waiting"},
		{sent, "exit 1", "unclear", "still waiting"},
		{"echo 'no such queue' >&2; exit 1", "exit 0", "failed", "no such queue"},
		{"exit 0", "exit 0", "failed", "Not printed"},
		{"", "", "failed", "not installed"},
	} {
		fakes(t, c.lp, c.lpstat)
		if r := Print(context.Background(), spec(), "p.pdf", "t"); r.State != c.state || !strings.Contains(r.Message, c.says) {
			t.Error(c, r)
		}
	}
	// The app ends: lp still gets its time, then nothing waits any more.
	fakes(t, sent, `echo "Q-1-7 me 1"`)
	Limit = time.Hour
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if r := Print(ctx, spec(), "p.pdf", "t"); r.State != "unclear" || !strings.Contains(r.Details, "request id") {
		t.Error(r)
	}
}

func TestList(t *testing.T) {
	fakes(t, "", "printf 'A\\nB-2\\nbad name\\n'")
	if l := List(context.Background()); !slices.Equal(l, []string{"A", "B-2"}) {
		t.Error(l)
	}
}
