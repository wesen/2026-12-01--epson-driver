package pages

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"testing"
)

func pixels(w, h int) []byte {
	b, x := make([]byte, 3*w*h), uint32(7)
	for i := range b {
		x = x*1664525 + 1013904223
		b[i] = byte(x >> 24)
	}
	return b
}
func unpack(t *testing.T, b []byte) []byte {
	t.Helper()
	z, err := zlib.NewReader(bytes.NewReader(b))
	if err != nil {
		t.Fatal(err)
	}
	out, err := io.ReadAll(z)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// Reads the file with code of its own. Other programs read it in the app's tests.
func TestTIFF(t *testing.T) {
	for _, size := range [][2]int{{1, 1}, {3, 255}, {3, 256}, {7, 257}, {5, 700}} {
		for _, icc := range [][]byte{nil, []byte("profile")} {
			want, p := pixels(size[0], size[1]), Info{size[0], size[1], 360, icc, "x"}
			f, err := os.Create(filepath.Join(t.TempDir(), "x.tif"))
			if err != nil {
				t.Fatal(err)
			}
			if err := TIFF(f, p, bytes.NewReader(want)); err != nil {
				t.Fatal(err)
			}
			f.Close()
			b, _ := os.ReadFile(f.Name())
			le, at, tags := binary.LittleEndian, 0, map[uint16][]byte{}
			at = int(le.Uint32(b[4:]))
			last := uint16(0)
			for i := range int(le.Uint16(b[at:])) {
				e := b[at+2+12*i:]
				id, n := le.Uint16(e), int(le.Uint32(e[4:]))*map[uint16]int{2: 1, 3: 2, 4: 4, 5: 8, 7: 1}[le.Uint16(e[2:])]
				if id <= last {
					t.Error("tags must be in order")
				}
				last = id
				if tags[id] = e[8 : 8+min(4, n)]; n > 4 {
					o := le.Uint32(e[8:])
					tags[id] = b[o : int(o)+n]
				}
			}
			got, offs, counts := []byte{}, tags[273], tags[279]
			for i := 0; i < len(offs); i += 4 {
				o, n := le.Uint32(offs[i:]), le.Uint32(counts[i:])
				got = append(got, unpack(t, b[o:o+n])...)
			}
			if !bytes.Equal(got, want) || le.Uint32(tags[256]) != uint32(size[0]) || le.Uint32(tags[257]) != uint32(size[1]) || le.Uint32(tags[282]) != 360 || !bytes.Equal(tags[34675], icc) {
				t.Error(size, tags)
			}
		}
	}
}

func TestPDF(t *testing.T) {
	for _, icc := range [][]byte{nil, []byte("profile")} {
		want, p := pixels(7, 600), Info{7, 600, 360, icc, `Ä (a) \ b`}
		var out bytes.Buffer
		if err := PDF(&out, p, bytes.NewReader(want)); err != nil {
			t.Fatal(err)
		}
		b := out.Bytes()
		xref := regexp.MustCompile(`(\d{10}) 00000 n`).FindAllSubmatch(b, -1)
		for i, m := range xref {
			at, _ := strconv.Atoi(string(m[1]))
			if !bytes.HasPrefix(b[at:], fmt.Appendf(nil, "%d 0 obj\n", i+1)) {
				t.Errorf("object %d is not at %d", i+1, at)
			}
		}
		if len(xref) != map[bool]int{false: 7, true: 8}[icc != nil] {
			t.Error(len(xref))
		}
		start := regexp.MustCompile(`startxref\n(\d+)\n%%EOF\n$`).FindSubmatch(b)
		if at, _ := strconv.Atoi(string(start[1])); !bytes.HasPrefix(b[at:], []byte("xref\n")) {
			t.Error("startxref")
		}
		i := bytes.Index(b, []byte("/Length 6 0 R >>\nstream\n")) + len("/Length 6 0 R >>\nstream\n")
		n, _ := strconv.Atoi(string(regexp.MustCompile(`6 0 obj\n(\d+)\n`).FindSubmatch(b)[1]))
		if !bytes.Equal(unpack(t, b[i:i+n]), want) || !bytes.HasPrefix(b[i+n:], []byte("\nendstream")) {
			t.Error("pixels")
		}
		if !bytes.Contains(b, []byte(`/Title (? \(a\) \\ b)`)) || !bytes.Contains(b, []byte("/MediaBox [0 0 1.400 120.000]")) {
			t.Error("title or size")
		}
	}
}

// Many parts, so that they are squeezed at the same time. They must come out in order.
func TestManyParts(t *testing.T) {
	want := pixels(50, 256*60+3)
	for i := range want[:len(want)/2] {
		want[i] = byte(i / 5000) // easy to squeeze, so done sooner than the rest
	}
	var out bytes.Buffer
	if err := PDF(&out, Info{Width: 50, Height: 256*60 + 3, PPI: 360}, bytes.NewReader(want)); err != nil {
		t.Fatal(err)
	}
	b := out.Bytes()
	i := bytes.Index(b, []byte("/Length 6 0 R >>\nstream\n")) + len("/Length 6 0 R >>\nstream\n")
	if !bytes.Equal(unpack(t, b[i:]), want) {
		t.Error("pixels")
	}
}

type full struct{ left int }

func (f *full) Write(b []byte) (int, error) {
	if f.left -= len(b); f.left < 0 {
		return 0, errors.New("disk full")
	}
	return len(b), nil
}

type counting struct {
	r io.Reader
	n int
}

func (c *counting) Read(b []byte) (int, error) {
	n, err := c.r.Read(b)
	c.n += n
	return n, err
}

// A full disk is reported, and the rest of the page is not worked on.
func TestDiskFull(t *testing.T) {
	const h = 256 * 400
	in := &counting{r: bytes.NewReader(pixels(50, h))}
	err := PDF(&full{100000}, Info{Width: 50, Height: h, PPI: 360}, in)
	if err == nil || err.Error() != "disk full" {
		t.Error(err)
	}
	if in.n > 50*h*3/2 {
		t.Error("read on:", in.n)
	}
}

func TestTooFewPixels(t *testing.T) {
	var out bytes.Buffer
	if PDF(&out, Info{Width: 7, Height: 600, PPI: 360}, bytes.NewReader(pixels(7, 599))) == nil {
		t.Error("PDF took it")
	}
	f, _ := os.Create(filepath.Join(t.TempDir(), "x"))
	defer f.Close()
	if TIFF(f, Info{Width: 7, Height: 600, PPI: 360}, bytes.NewReader(pixels(7, 599))) == nil {
		t.Error("TIFF took it")
	}
}
