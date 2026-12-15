package escpr

import (
	"encoding/binary"
	"fmt"
)

func frameHead(class byte, name string, n int) []byte {
	return append(binary.LittleEndian.AppendUint32([]byte{0x1b, class}, uint32(n)), name...)
}
func frame(class byte, name string, data ...byte) []byte {
	return append(frameHead(class, name, len(data)), data...)
}
func u32(v int) []byte { return binary.BigEndian.AppendUint32(nil, uint32(int32(v))) }

// The printer's older "remote" commands around every job.
const (
	start  = "\x00\x00\x00\x1b\x01@EJL 1284.4\n@EJL     \n"
	reset  = "\x1b@"
	remote = "\x1b(R\x08\x00\x00REMOTE1"
	leave  = "\x1b\x00\x00\x00"
)

func remoteCmd(name string, data ...byte) string {
	return name + string([]byte{byte(len(data)), byte(len(data) >> 8)}) + string(data)
}

// head is the same for all jobs, except for the feeder (PP): no time, no job name. From Epson's filter.
func head(f feeder) string {
	return start + reset + remote +
		remoteCmd("TI", 0, 0x07, 0x6c, 1, 1, 1, 1, 1) +
		remoteCmd("JS", 0, 0, 0, 0) +
		"JH\x0e\x00\x00\x00\x00\x00\x00\x00ESCPRLib" +
		remoteCmd("HD", 0, 3, 4) + remoteCmd("PP", 0, 1, f.code) + remoteCmd("US", 0, 5, 0) +
		leave + "\x1b(R\x06\x00\x00ESCPR"
}

var tail = reset + remote + remoteCmd("JE", 0) + leave

// Job is everything, besides the picture, that decides the bytes of a print job.
type Job struct {
	Paper        string `json:"paper"`
	Size         string `json:"size"`
	Feeder       string `json:"feeder"`  // where the paper comes from: rear, cassette1, cassette2, auto
	Quality      string `json:"quality"` // standard, high, best. Not every paper has every level
	Copies       int    `json:"copies"`
	BW           *BW    `json:"bw,omitempty"` // nil: color
	OneDirection bool   `json:"oneDirection,omitempty"`
}

// packing says how the picture is packed. Only RLE is used for printing. The fields for Epson's
// closed packing exist to compare our commands with those of the Python tools.
type packing struct{ plane, imageProcessing byte }

var rle, closed = packing{0, 0}, packing{3, 1}

// Build makes a job from an upright page: width × height RGB pixels, see PageSize. The job comes in parts, which must be
// sent one after the other. Copies repeat the page, as Epson's driver does it, but the picture is in memory only once.
func (j Job) Build(page []byte) ([][]byte, error) {
	s, err := j.check()
	if err != nil {
		return nil, err
	}
	if len(page) != 3*s.w*s.h {
		return nil, fmt.Errorf("the page has %d bytes, but %s needs %d", len(page), j.Size, 3*s.w*s.h)
	}
	return j.parts(rle, !papers[j.Paper].asFilter, picture(page, s.w, s.h)), nil
}

func (j Job) parts(k packing, companions bool, picture []byte) (out [][]byte) {
	next := j.head(k, companions)
	for left := j.Copies - 1; left >= 0; left-- {
		out = append(out, append(next, j.startPage(k, companions, left)...), picture)
		next = frame('p', "endp", 0)
	}
	return append(out, append(append(next, frame('j', "endj")...), tail...))
}

// head is everything before the first page. companions are the commands that the Python tools add to what Epson's filter
// writes.
func (j Job) head(k packing, companions bool) (out []byte) {
	s, p := sizes[j.Size], papers[j.Paper]
	number := p.filterNumber
	if companions {
		number = p.number
	}
	direction := byte(0)
	if j.OneDirection {
		direction = 1
	}
	add := func(b []byte) { out = append(out, b...) }
	add([]byte(head(feeders[j.Feeder])))
	add(frame('q', "setq", number, p.levels[j.Quality], 0, 0, 0, 0, k.plane, 0, 0))
	add(frame('q', "seti", k.imageProcessing, 0, 0, 0, 0, 0, 0, 0, 0, 0))
	if j.BW != nil {
		add(frame('q', "setb", j.BW.payload()...))
	}
	if companions {
		add(frame('m', "seti", 0, 0, 0, 0))
		add(frame('m', "setm", s.number, 0, 0, 0x63, 0, 0, 0))
		add(frame('u', "chku", 1, 0))
	}
	setj := append(u32(s.paperW), u32(s.paperH)...)
	setj = append(setj, 0, margin, 0, margin)
	setj = append(append(setj, u32(s.w)...), u32(s.h)...)
	add(frame('j', "setj", append(setj, 0, direction)...))
	return out
}

// startPage comes before each picture. left: how many pages follow this one.
func (j Job) startPage(k packing, companions bool, left int) []byte {
	out := frame('p', "sttp")
	if companions {
		lut := byte(colorLUT)
		if j.BW != nil {
			lut = bwLUT
		}
		out = append(out, frame('p', "setq", 0, k.plane, lut, 0, pageGamma, 0, 0, 0, 0, 0, 0, 0)...)
	}
	return append(out, frame('p', "setn", byte(min(left, 2)))...) // 2: two or more
}

// Rotate turns a page by 90 degrees clockwise. w and h are its size before.
func Rotate(page []byte, w, h int) []byte {
	out := make([]byte, len(page))
	for y := range h {
		for x := range w {
			copy(out[3*(x*h+h-1-y):], page[3*(y*w+x):3*(y*w+x)+3])
		}
	}
	return out
}
