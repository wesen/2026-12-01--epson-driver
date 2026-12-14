package escpr

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"math/rand/v2"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"
)

// testPage is the same page as test_page in the ticket's 01-make-job-hashes.py.
func testPage(w, h int) []byte {
	s, out := uint32(7), make([]byte, 0, 3*w*h)
	rnd := func() byte { s = s*1664525 + 1013904223; return byte(s >> 24) }
	px := func() []byte {
		p := make([]byte, 3)
		for i := range p {
			v := []byte{0, 255, 128, rnd()}
			p[i] = v[rnd()&3]
		}
		return p
	}
	white := bytes.Repeat([]byte{255}, 3*w)
	noise := func(n int) []byte {
		b := make([]byte, n)
		for i := range b {
			b[i] = rnd()
		}
		return b
	}
	lengths := map[int][]int{7: {1, 1, 2, 3, 4, 127, 128, 129, 130, 131, 257, 258}, 8: {1, 1, 1, 2, 3}, 9: {2, 1}}
	for y := range h {
		row := white
		switch k := y % 24; k {
		case 1:
			row = bytes.Repeat(px(), w)
		case 2:
			row = nil
			for x := range w {
				row = append(row, bytes.Repeat([]byte{byte(x * 255 / w)}, 3)...)
			}
		case 3:
			row = append(append(bytes.Clone(white[:300]), noise(900)...), white[:3*w-1200]...)
		case 4:
			row = append(bytes.Clone(white[:3*w-3]), 0, 0, 0)
		case 5:
			row = append([]byte{0, 0, 1}, white[:3*w-3]...)
		case 6:
			row = noise(3 * w)
		case 7, 8, 9:
			row = nil
			for len(row) < 3*w {
				p := px()
				row = append(row, bytes.Repeat(p, lengths[k][int(rnd())%len(lengths[k])])...)
			}
			row = row[:3*w]
		}
		out = append(out, row...)
	}
	return out
}

type checksums struct{ FilterRle, ToolCommands, Pages map[string]string }

func load(t *testing.T) (c checksums) {
	b, err := os.ReadFile("testdata/jobs.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(b, &c); err != nil {
		t.Fatal(err)
	}
	return c
}

// commands are the bytes before and after the picture of a job with one page.
func (j Job) commands(k packing, companions bool) (before, after []byte) {
	p := j.parts(k, companions, nil)
	return p[0], p[2]
}
func sum(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }

func TestTestPagesAreTheSameAsInPython(t *testing.T) {
	for name, want := range load(t).Pages {
		w, h, err := PageSize(name)
		if err != nil || sum(testPage(w, h)) != want {
			t.Errorf("%s differs (%v)", name, err)
		}
	}
}

func TestCompleteJobsEqualEpsonsFilter(t *testing.T) {
	c := load(t)
	if len(c.FilterRle) != 35 {
		t.Fatalf("%d jobs", len(c.FilterRle))
	}
	for key, want := range c.FilterRle {
		size, paper, _ := strings.Cut(key, " ")
		w, h, _ := PageSize(size)
		before, after := Job{Paper: paper, Size: size, Feeder: "rear", Quality: High, Copies: 1}.commands(rle, false)
		job := append(append(before, picture(testPage(w, h), w, h)...), after...)
		if sum(job) != want {
			t.Errorf("%s differs", key)
		}
	}
}

func TestCommandsEqualThePythonTools(t *testing.T) {
	c := load(t)
	if len(c.ToolCommands) != 130 {
		t.Fatalf("%d command sets", len(c.ToolCommands))
	}
	for key, want := range c.ToolCommands {
		f := strings.SplitN(key, " ", 3)
		j := Job{Size: f[0], Paper: f[1], Feeder: "rear", Quality: High, Copies: 1}
		switch f[2] {
		case "color one-direction":
			j.OneDirection = true
		case "bw":
			j.BW = &BW{Tone: "darker", HighlightPoint: "off"}
		case "bw sliders":
			j.BW = &BW{Tone: "light", Brightness: -7, Contrast: 10, Shadow: 25, Highlight: -25, MaxDensity: -50, Horizontal: 20, Vertical: -75, HighlightPoint: "full-page"}
		}
		if err := j.Check(); err != nil {
			t.Errorf("%s: %v", key, err)
		}
		before, after := j.commands(closed, true)
		if sum(append(before, after...)) != want {
			t.Errorf("%s differs", key)
		}
	}
}

// What is printed differs from the compared commands only in the two packing fields.
func TestOnlyPackingFieldsDiffer(t *testing.T) {
	for _, bw := range []*BW{nil, {Tone: "darker", HighlightPoint: "off"}} {
		j := Job{Paper: "matte", Size: "4x6", Feeder: "rear", Quality: High, Copies: 1, BW: bw}
		a, _ := j.commands(rle, true)
		b, _ := j.commands(closed, true)
		n := 0
		for i := range a {
			if a[i] != b[i] {
				n++
			}
		}
		if len(a) != len(b) || n != 3 {
			t.Errorf("%d differences", n)
		}
	}
}

func unpack(t *testing.T, data []byte, w, h int) []byte {
	page := bytes.Repeat([]byte{255}, 3*w*h)
	for len(data) > 0 {
		n := int(data[2]) | int(data[3])<<8 | int(data[4])<<16
		d := data[10 : 10+n]
		y, l := int(d[2])<<8|int(d[3]), int(d[5])<<8|int(d[6])
		if len(d) != 7+l {
			t.Fatal("wrong length")
		}
		d, row := d[7:], page[3*w*y:3*w*y]
		if data[10+4] == 0 {
			row = append(row, d...)
		} else {
			for len(d) > 0 {
				if d[0] >= 128 {
					row = append(row, bytes.Repeat(d[1:4], 257-int(d[0]))...)
					d = d[4:]
				} else {
					m := 3 * (int(d[0]) + 1)
					row = append(row, d[1:1+m]...)
					d = d[1+m:]
				}
			}
		}
		if len(row) != 3*w {
			t.Fatalf("row %d has %d bytes", y, len(row))
		}
		data = data[10+n:]
	}
	return page
}

func TestUnpackingGivesThePageBack(t *testing.T) {
	r := rand.New(rand.NewPCG(1, 2))
	for range 300 {
		w, h := 1+r.IntN(700), 1+r.IntN(12)
		page := make([]byte, 0, 3*w*h)
		for len(page) < 3*w*h {
			p := []byte{byte(r.IntN(3) * 127), byte(r.IntN(2) * 255), 255}
			page = append(page, bytes.Repeat(p, 1+r.IntN(1+r.IntN(300)))...)
		}
		page = page[:3*w*h]
		if !bytes.Equal(unpack(t, picture(page, w, h), w, h), page) {
			t.Fatalf("%d × %d", w, h)
		}
	}
}

func TestRotate(t *testing.T) {
	// a b c      d a
	// d e f  ->  e b
	//            f c
	p := func(s string) (o []byte) {
		for _, c := range []byte(s) {
			o = append(o, c, c, c)
		}
		return
	}
	if got := Rotate(p("abcdef"), 3, 2); !bytes.Equal(got, p("daebfc")) {
		t.Errorf("%q", got)
	}
}

func TestBadSettingsAreRefused(t *testing.T) {
	ok := BW{Tone: "darker", HighlightPoint: "off"}
	bad := func(f func(*BW)) *BW { b := ok; f(&b); return &b }
	for i, j := range []Job{
		{Paper: "matte", Size: "13x19"}, {Paper: "Plain", Size: "4x6"}, {Paper: "photo-quality-ink-jet", Size: "4x6", BW: &ok},
		{Paper: "matte", Size: "4x6", BW: bad(func(b *BW) { b.Tone = "" })}, {Paper: "matte", Size: "4x6", BW: bad(func(b *BW) { b.HighlightPoint = "on" })},
		{Paper: "matte", Size: "4x6", BW: bad(func(b *BW) { b.Brightness = 26 })}, {Paper: "matte", Size: "4x6", BW: bad(func(b *BW) { b.MaxDensity = 1 })},
		{Paper: "matte", Size: "4x6", BW: bad(func(b *BW) { b.Vertical = -76 })},
	} {
		j.Feeder, j.Quality, j.Copies = "rear", High, 1
		w, h, err := PageSize(j.Size)
		if err != nil {
			w, h = 1, 1
		}
		if _, err := j.Build(make([]byte, 3*w*h)); err == nil {
			t.Errorf("case %d was accepted", i)
		}
	}
	if _, err := (Job{Paper: "matte", Size: "4x6", Feeder: "rear", Quality: High, Copies: 1}).Build(make([]byte, 3)); err == nil {
		t.Error("a tiny page was accepted")
	}
}

// Compare with the Python tools, if this is the repository and Python is there.
func TestMaintenanceEqualsThePythonTools(t *testing.T) {
	python, code := "../../../.venv/bin/python", `
import sys, time; sys.path.insert(0, '../../../tools')
import epson_nozzle_check as n, epson_clean_head as c
t = time.struct_time((2026, 12, 2, 23, 5, 7, 2, 336, 0))
sys.stdout.write(n.build(t, 'rear').hex() + ' ' + c.build(t).hex())`
	if _, err := os.Stat(python); err != nil {
		t.Skip("no Python")
	}
	out, err := exec.Command(python, "-c", code).Output()
	if err != nil {
		t.Skip(err)
	}
	at := time.Date(2026, 12, 2, 23, 5, 7, 0, time.UTC)
	if got := hex.EncodeToString(NozzleCheck(at)) + " " + hex.EncodeToString(CleanHead(at)); got != string(out) {
		t.Errorf("got  %s\nwant %s", got, out)
	}
}
