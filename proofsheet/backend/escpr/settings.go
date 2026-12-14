package escpr

import (
	"fmt"
	"slices"
)

type size struct {
	w, h           int // printable pixels at 360 dpi, upright
	paperW, paperH int
	number         byte // for m-setm
	media          string
}

const (
	margin          = 42 // pixels on every side
	colorLUT, bwLUT = 6, 7
	pageGamma       = 220
)

var sizes = map[string]size{
	"4x6":    {1356, 2076, 1440, 2160, 10, "na_index-4x6_4x6in"},
	"5x7":    {1716, 2438, 1800, 2522, 28, "na_5x7_5x7in"},
	"8x10":   {2796, 3516, 2880, 3600, 12, "na_govt-letter_8x10in"},
	"letter": {2976, 3876, 3060, 3960, 1, "na_letter_8.5x11in"},
	"a4":     {2892, 4125, 2976, 4209, 0, "iso_a4_210x297mm"},
}

type paper struct {
	number       byte            // what we send. From Epson's Mac driver, except for plain: from the Linux filter
	filterNumber byte            // what Epson's Linux filter sends. Differs for two papers
	levels       map[string]byte // the quality levels that Epson's driver has for it
	noBW         bool            // Epson does not allow Advanced B&W on it
	asFilter     bool            // goes out just as Epson's filter writes it, without our companion commands
}

// Quality levels. Every paper has High: it is what Epson's driver calls High, or the only level there is.
const High = "high"

var (
	twoLevels   = map[string]byte{"standard": 1, High: 2}
	threeLevels = map[string]byte{"standard": 0, High: 1, "best": 2}
)

// papers. A plain job with the companions and Advanced B&W gave no sheet, so plain goes out as Epson's filter has it.
var papers = map[string]paper{
	"premium-glossy":        {number: 11, filterNumber: 11, levels: twoLevels},
	"premium-semigloss":     {number: 12, filterNumber: 12, levels: twoLevels},
	"photo-paper-glossy":    {number: 52, filterNumber: 52, levels: twoLevels},
	"ultra-glossy":          {number: 38, filterNumber: 38, levels: threeLevels},
	"matte":                 {number: 5, filterNumber: 5, levels: twoLevels},
	"velvet-fine-art":       {number: 25, filterNumber: 5, levels: map[string]byte{High: 2}},
	"photo-quality-ink-jet": {number: 29, filterNumber: 5, levels: twoLevels, noBW: true},
	"plain":                 {number: 0, filterNumber: 0, levels: threeLevels, noBW: true, asFilter: true},
}

// MaxCopies in one job. The same limit as for print queues.
const MaxCopies = 99

type feeder struct {
	code     byte     // in the PP command. From Epson's Linux driver
	sizes    []string // nil: all. From the printer's own table, as is the next one
	noVelvet bool     // Velvet Fine Art must not go in. Epson's driver says the same
}

// feeders that Epson's driver lists for the ET-8550.
var feeders = map[string]feeder{
	"rear":      {code: 0},
	"cassette1": {code: 1, sizes: []string{"4x6", "5x7"}, noVelvet: true},
	"cassette2": {code: 2, noVelvet: true},
	"auto":      {code: 0xff}, // the printer chooses
}

// PageSize is the printable area of an upright sheet, in pixels at 360 dpi.
func PageSize(name string) (w, h int, err error) {
	s, ok := sizes[name]
	if !ok {
		return 0, 0, fmt.Errorf("unknown paper size %q", name)
	}
	return s.w, s.h, nil
}

// Media is the IPP name of a paper size.
func Media(name string) string { return sizes[name].media }

// BW holds the settings of Epson's Advanced Black & White. Values are what the sliders show.
type BW struct {
	Tone           string `json:"tone"`
	Brightness     int    `json:"brightness"`
	Contrast       int    `json:"contrast"`
	Shadow         int    `json:"shadow"`
	Highlight      int    `json:"highlight"`
	MaxDensity     int    `json:"maxDensity"`
	Horizontal     int    `json:"horizontal"`
	Vertical       int    `json:"vertical"`
	HighlightPoint string `json:"highlightPoint"`
}

var (
	tones           = map[string]int{"darkest": 240, "darker": 220, "dark": 200, "normal": 180, "light": 160}
	highlightPoints = map[string]int{"off": 0, "full-page": 2} // "on" needs Epson's closed packing
)

func (b BW) payload() (out []byte) {
	for _, v := range []int{b.Horizontal, b.Vertical, tones[b.Tone], b.Brightness, b.Contrast, b.Shadow, b.Highlight, b.MaxDensity, highlightPoints[b.HighlightPoint]} {
		out = append(out, u32(v)...)
	}
	return out
}

func (b BW) check() error {
	if tones[b.Tone] == 0 {
		return fmt.Errorf("unknown tone %q", b.Tone)
	}
	if b.HighlightPoint == "on" {
		return fmt.Errorf("Highlight Point \"On\" isn't possible with the built-in printing. Choose \"Off\" or \"Full page\"")
	}
	if _, ok := highlightPoints[b.HighlightPoint]; !ok {
		return fmt.Errorf("unknown highlight point %q", b.HighlightPoint)
	}
	for _, r := range []struct {
		name      string
		v, lo, hi int
	}{
		{"brightness", b.Brightness, -25, 25}, {"contrast", b.Contrast, -25, 25}, {"shadow", b.Shadow, -25, 25}, {"highlight", b.Highlight, -25, 25},
		{"max density", b.MaxDensity, -50, 0}, {"horizontal tint", b.Horizontal, -75, 75}, {"vertical tint", b.Vertical, -75, 75},
	} {
		if r.v < r.lo || r.v > r.hi {
			return fmt.Errorf("%s must be between %d and %d", r.name, r.lo, r.hi)
		}
	}
	return nil
}

func (j Job) check() (size, error) {
	s, ok := sizes[j.Size]
	if !ok {
		return s, fmt.Errorf("unknown paper size %q", j.Size)
	}
	p, ok := papers[j.Paper]
	if !ok {
		return s, fmt.Errorf("unknown paper %q", j.Paper)
	}
	f, ok := feeders[j.Feeder]
	if !ok {
		return s, fmt.Errorf("unknown feeder %q", j.Feeder)
	}
	if _, ok := p.levels[j.Quality]; !ok {
		return s, fmt.Errorf("the paper %s has no quality %q", j.Paper, j.Quality)
	}
	if j.Copies < 1 || j.Copies > MaxCopies {
		return s, fmt.Errorf("copies must be from 1 to %d", MaxCopies)
	}
	if f.sizes != nil && !slices.Contains(f.sizes, j.Size) {
		return s, fmt.Errorf("the feeder %s does not take %s paper", j.Feeder, j.Size)
	}
	if f.noVelvet && j.Paper == "velvet-fine-art" {
		return s, fmt.Errorf("the feeder %s does not take %s", j.Feeder, j.Paper)
	}
	if j.BW != nil {
		if p.noBW {
			return s, fmt.Errorf("Epson does not allow Advanced B&W on this paper")
		}
		return s, j.BW.check()
	}
	return s, nil
}

// Check says what is wrong with the settings, if anything.
func (j Job) Check() error { _, err := j.check(); return err }

// Papers lists the known papers.
func Papers() []string {
	var out []string
	for k := range papers {
		out = append(out, k)
	}
	slices.Sort(out)
	return out
}
