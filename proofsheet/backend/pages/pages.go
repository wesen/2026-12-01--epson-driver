// Package pages writes finished pages to TIFF and PDF files.
package pages

import (
	"bytes"
	"compress/flate"
	"compress/zlib"
	"encoding/binary"
	"errors"
	"fmt"
	"hash/adler32"
	"io"
	"regexp"
	"runtime"
	"strings"
)

// Info about a page of 8-bit RGB pixels.
type Info struct {
	Width, Height, PPI int
	ICC                []byte // nil: none
	Title              string
}

const stripRows = 256

var notASCII = regexp.MustCompile(`[^\x20-\x7e]`)

// eachStrip reads the pixels in parts of up to 256 rows.
func eachStrip(p Info, pixels io.Reader, f func([]byte) error) error {
	buf := make([]byte, 3*p.Width*min(stripRows, p.Height))
	for y := 0; y < p.Height; y += stripRows {
		b := buf[:3*p.Width*min(stripRows, p.Height-y)]
		if _, err := io.ReadFull(pixels, b); err != nil {
			return errors.New("the page is not complete")
		}
		if err := f(b); err != nil {
			return err
		}
	}
	return nil
}

func squeeze(b []byte) []byte {
	var z bytes.Buffer
	w := zlib.NewWriter(&z)
	_, _ = w.Write(b)
	_ = w.Close()
	return z.Bytes()
}

// part squeezes some bytes so that another part can follow in the same stream.
func part(b []byte) []byte {
	var z bytes.Buffer
	w, _ := flate.NewWriter(&z, flate.DefaultCompression)
	_, _ = w.Write(b)
	_ = w.Flush()
	return z.Bytes()
}

// eachSqueezed squeezes the strips on all processors, and puts them in order.
func eachSqueezed(p Info, pixels io.Reader, squeeze func([]byte) []byte, put func([]byte) error) error {
	queue, stop, done := make(chan chan []byte, runtime.GOMAXPROCS(0)), make(chan struct{}), make(chan error, 1)
	go func() {
		var err error
		for q := range queue {
			if z := <-q; err == nil {
				if err = put(z); err != nil {
					close(stop)
				}
			}
		}
		done <- err
	}()
	errStopped := errors.New("stopped")
	err := eachStrip(p, pixels, func(b []byte) error {
		own, q := bytes.Clone(b), make(chan []byte, 1)
		select {
		case queue <- q:
		case <-stop:
			return errStopped
		}
		go func() { q <- squeeze(own) }()
		return nil
	})
	close(queue)
	if e := <-done; e != nil {
		return e
	}
	return err
}

// TIFF writes the page, squeezed without loss.
func TIFF(w io.WriteSeeker, p Info, pixels io.Reader) error {
	at, offsets, counts := uint32(8), []uint32{}, []uint32{}
	if _, err := w.Write([]byte{'I', 'I', 42, 0, 0, 0, 0, 0}); err != nil {
		return err
	}
	err := eachSqueezed(p, pixels, squeeze, func(z []byte) error {
		offsets, counts = append(offsets, at), append(counts, uint32(len(z)))
		if len(z)&1 == 1 {
			z = append(z, 0)
		}
		if uint64(at)+uint64(len(z)) > 0xf0000000 {
			return errors.New("The page is too big for a TIFF file.")
		}
		at += uint32(len(z))
		_, err := w.Write(z)
		return err
	})
	if err != nil {
		return err
	}
	le := binary.LittleEndian
	long := func(v ...uint32) (b []byte) {
		for _, x := range v {
			b = le.AppendUint32(b, x)
		}
		return
	}
	short := func(v ...uint16) (b []byte) {
		for _, x := range v {
			b = le.AppendUint16(b, x)
		}
		return
	}
	type tag struct {
		id, typ uint16
		count   int
		data    []byte
	}
	const ascii, sh, lo, rational, undefined = 2, 3, 4, 5, 7
	ppi, n, name := uint32(p.PPI), len(offsets), []byte("Proofsheet\x00")
	tags := []tag{
		{256, lo, 1, long(uint32(p.Width))}, {257, lo, 1, long(uint32(p.Height))}, {258, sh, 3, short(8, 8, 8)}, {259, sh, 1, short(8)}, {262, sh, 1, short(2)},
		{273, lo, n, long(offsets...)}, {277, sh, 1, short(3)}, {278, lo, 1, long(stripRows)}, {279, lo, n, long(counts...)},
		{282, rational, 1, long(ppi, 1)}, {283, rational, 1, long(ppi, 1)}, {284, sh, 1, short(1)}, {296, sh, 1, short(2)}, {305, ascii, len(name), name},
	}
	if p.ICC != nil {
		tags = append(tags, tag{34675, undefined, len(p.ICC), p.ICC})
	}
	dir, extra := short(uint16(len(tags))), []byte{}
	after := at + uint32(2+12*len(tags)+4)
	for _, t := range tags {
		dir = le.AppendUint32(append(dir, short(t.id, t.typ)...), uint32(t.count))
		if len(t.data) <= 4 {
			dir = append(append(dir, t.data...), make([]byte, 4-len(t.data))...)
			continue
		}
		dir = le.AppendUint32(dir, after+uint32(len(extra)))
		extra = append(extra, t.data...)
		if len(t.data)&1 == 1 {
			extra = append(extra, 0)
		}
	}
	if _, err := w.Write(append(append(dir, 0, 0, 0, 0), extra...)); err != nil {
		return err
	}
	if _, err := w.Seek(4, io.SeekStart); err != nil {
		return err
	}
	_, err = w.Write(long(at))
	return err
}

type counter struct {
	w  io.Writer
	at int
}

func (c *counter) Write(b []byte) (int, error) {
	n, err := c.w.Write(b)
	c.at += n
	return n, err
}

// PDF writes one page with one picture that fills it exactly.
func PDF(out io.Writer, p Info, pixels io.Reader) error {
	c, offs, objects := &counter{w: out}, map[int]int{}, 8
	if p.ICC != nil {
		objects = 9
	}
	put := func(format string, a ...any) { fmt.Fprintf(c, format, a...) }
	start := func(n int) { offs[n] = c.at; put("%d 0 obj\n", n) }
	obj := func(n int, body string) { start(n); put("%s\nendobj\n", body) }
	w, h := fmt.Sprintf("%.3f", float64(p.Width)*72/float64(p.PPI)), fmt.Sprintf("%.3f", float64(p.Height)*72/float64(p.PPI))
	draw := fmt.Sprintf("q %s 0 0 %s 0 0 cm /I Do Q", w, h)
	title := strings.NewReplacer(`\`, `\\`, "(", `\(`, ")", `\)`).Replace(notASCII.ReplaceAllString(p.Title, "?"))
	put("%%PDF-1.5\n%%\xe2\xe3\xcf\xd3\n")
	obj(1, "<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>")
	obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>")
	obj(3, fmt.Sprintf("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %s %s] /Contents 4 0 R /Resources << /XObject << /I 5 0 R >> >> >>", w, h))
	obj(4, fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream", len(draw), draw))
	obj(7, "<< /Producer (Proofsheet) /Title ("+title+") >>")
	space := "/DeviceRGB"
	if p.ICC != nil {
		z := squeeze(p.ICC)
		start(8)
		put("<< /N 3 /Alternate /DeviceRGB /Filter /FlateDecode /Length %d >>\nstream\n%s\nendstream\nendobj\n", len(z), z)
		space = "[/ICCBased 8 0 R]"
	}
	start(5)
	put("<< /Type /XObject /Subtype /Image /Width %d /Height %d /BitsPerComponent 8 /ColorSpace %s /Interpolate false /Filter /FlateDecode /Length 6 0 R >>\nstream\n", p.Width, p.Height, space)
	// One zlib stream: its start, the parts, an empty last block, and the checksum of all pixels.
	from, sum := c.at, adler32.New()
	if _, err := c.Write([]byte{0x78, 0x9c}); err != nil {
		return err
	}
	if err := eachSqueezed(p, io.TeeReader(pixels, sum), part, func(z []byte) error { _, err := c.Write(z); return err }); err != nil {
		return err
	}
	if _, err := c.Write(sum.Sum([]byte{1, 0, 0, 0xff, 0xff})); err != nil {
		return err
	}
	length := c.at - from
	put("\nendstream\nendobj\n")
	obj(6, fmt.Sprint(length))
	xref := c.at
	put("xref\n0 %d\n0000000000 65535 f \n", objects)
	for i := 1; i < objects; i++ {
		put("%010d 00000 n \n", offs[i])
	}
	_, err := fmt.Fprintf(c, "trailer\n<< /Size %d /Root 1 0 R /Info 7 0 R >>\nstartxref\n%d\n%%%%EOF\n", objects, xref)
	return err
}
