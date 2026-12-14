package escpr

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"
)

// Every level of every paper, plain paper in every feeder and size, and several copies give the job that Epson's whole
// Linux driver makes. See the ticket PROOFSHEET-004, 01-make-job-hashes.py.
func TestChoicesEqualEpsonsDriver(t *testing.T) {
	b, err := os.ReadFile("testdata/choices.json")
	if err != nil {
		t.Fatal(err)
	}
	var want map[string]string
	if err := json.Unmarshal(b, &want); err != nil || len(want) != 41 {
		t.Fatal(len(want), err)
	}
	seen := map[string]bool{}
	for key, hash := range want {
		f := strings.Split(key, " ")
		j := Job{Paper: f[0], Size: f[1], Feeder: f[2], Quality: f[3]}
		_, _ = fmt.Sscan(f[4], &j.Copies)
		if err := j.Check(); err != nil {
			t.Errorf("%s: %v", key, err)
			continue
		}
		seen[f[0]+" "+f[3]] = true
		w, h, _ := PageSize(j.Size)
		if sum(bytes.Join(j.parts(rle, false, picture(feederPage(w, h), w, h)), nil)) != hash {
			t.Errorf("%s differs", key)
		}
		if f[0] == "plain" { // and that is what we send
			if b, err := j.Build(feederPage(w, h)); err != nil || sum(bytes.Join(b, nil)) != hash {
				t.Errorf("%s is not sent like this (%v)", key, err)
			}
		}
	}
	for name, p := range papers { // no level that was not compared
		for level := range p.levels {
			if !seen[name+" "+level] {
				t.Errorf("%s %s was not compared", name, level)
			}
		}
	}
}

// The level changes one byte, in all jobs.
func TestOnlyTheLevelDiffers(t *testing.T) {
	w, h, _ := PageSize("4x6")
	for name, p := range papers {
		if _, ok := p.levels[High]; !ok {
			t.Errorf("%s has no %s", name, High)
		}
		build := func(level string) []byte {
			b, err := Job{Paper: name, Size: "4x6", Feeder: "rear", Quality: level, Copies: 1}.Build(feederPage(w, h))
			if err != nil {
				t.Fatal(err)
			}
			return bytes.Join(b, nil)
		}
		high := build(High)
		at := bytes.Index(high, []byte("setq")) + 5
		for level, code := range p.levels {
			want := bytes.Clone(high)
			want[at] = code
			if !bytes.Equal(build(level), want) {
				t.Errorf("%s %s differs in something else", name, level)
			}
		}
	}
}

// Copies repeat everything that belongs to the page. The picture is in memory once.
func TestCopiesRepeatThePage(t *testing.T) {
	w, h, _ := PageSize("letter")
	page := feederPage(w, h)
	for _, bw := range []*BW{nil, {Tone: "darker", HighlightPoint: "off"}} {
		b, err := Job{Paper: "matte", Size: "letter", Feeder: "cassette2", Quality: High, Copies: MaxCopies, BW: bw}.Build(page)
		if err != nil || len(b) != 2*MaxCopies+1 {
			t.Fatal(len(b), err)
		}
		for i := 3; i < len(b); i += 2 {
			if &b[i][0] != &b[1][0] {
				t.Fatal("the picture was copied")
			}
		}
		lut := byte(colorLUT)
		if bw != nil {
			lut = bwLUT
		}
		for i := 0; i < len(b)-1; i += 2 { // the commands before each picture
			left := min(MaxCopies-1-i/2, 2)
			start := slices.Concat(frame('p', "sttp"), frame('p', "setq", 0, 0, lut, 0, pageGamma, 0, 0, 0, 0, 0, 0, 0), frame('p', "setn", byte(left)))
			if i > 0 {
				start = slices.Concat(frame('p', "endp", 0), start)
			}
			if i > 0 && !bytes.Equal(b[i], start) || !bytes.HasSuffix(b[i], start) {
				t.Fatalf("page %d: %q", i/2+1, b[i])
			}
		}
	}
}

func TestLevelAndCopiesMustBeSet(t *testing.T) {
	ok := Job{Paper: "plain", Size: "letter", Feeder: "cassette2", Quality: High, Copies: 1}
	if err := ok.Check(); err != nil {
		t.Fatal(err)
	}
	for says, change := range map[string]func(*Job){
		"has no quality \"\"": func(j *Job) { j.Quality = "" }, "has no quality \"max\"": func(j *Job) { j.Quality = "max" },
		"matte has no quality \"best\"": func(j *Job) { j.Paper, j.Quality = "matte", "best" }, "velvet-fine-art has no quality": func(j *Job) { j.Paper, j.Feeder, j.Quality = "velvet-fine-art", "rear", "standard" },
		"copies must be": func(j *Job) { j.Copies = 0 }, "copies must be from 1 to 99": func(j *Job) { j.Copies = 100 }, "from 1": func(j *Job) { j.Copies = -1 },
		"Advanced B&W": func(j *Job) { j.BW = &BW{Tone: "darker", HighlightPoint: "off"} },
	} {
		j := ok
		if change(&j); j.Check() == nil || !strings.Contains(j.Check().Error(), says) {
			t.Errorf("%s: %v", says, j.Check())
		}
	}
}
