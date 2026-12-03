// Feasibility check: pack page rows the way Epson's filter does in RLE mode, and compare with its output.
package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"os"
	"time"
)

const bpp = 3

// packRow packs one row. ok is false when packing does not make the row smaller.
func packRow(dst, row []byte) (out []byte, ok bool) {
	n := len(row) / bpp
	same := func(a, b int) bool { return bytes.Equal(row[a*bpp:a*bpp+bpp], row[b*bpp:b*bpp+bpp]) }
	out = dst[:0]
	for i := 0; i < n; {
		r := 1
		for i+r < n && r < 129 && same(i, i+r) {
			r++
		}
		if r >= 2 {
			out = append(out, byte(257-r))
			out = append(out, row[i*bpp:i*bpp+bpp]...)
			i += r
		} else {
			l := 1 // the last pixel of a row is always alone, unless it is part of a run
			for i+l < n-1 && l < 128 && !same(i+l, i+l+1) {
				l++
			}
			out = append(out, byte(l-1))
			out = append(out, row[i*bpp:(i+l)*bpp]...)
			i += l
		}
		if len(out) >= len(row) {
			return row, false
		}
	}
	return out, true
}

// rows writes all rows of a page as d-dsnd commands.
func rows(page []byte, w, h int) []byte {
	var out []byte
	buf := make([]byte, 0, w*bpp+256)
	white := bytes.Repeat([]byte{0xff}, w*bpp)
	for y := 0; y < h; y++ {
		row := page[y*w*bpp : (y+1)*w*bpp]
		if bytes.Equal(row, white) {
			continue
		}
		data, ok := packRow(buf, row)
		out = append(out, 0x1b, 'd')
		out = binary.LittleEndian.AppendUint32(out, uint32(7+len(data)))
		out = append(out, "dsnd"...)
		out = append(out, 0, 0)
		out = binary.BigEndian.AppendUint16(out, uint16(y))
		if ok {
			out = append(out, 1)
		} else {
			out = append(out, 0)
		}
		out = binary.BigEndian.AppendUint16(out, uint16(len(data)))
		out = append(out, data...)
	}
	return out
}

func main() {
	page, _ := os.ReadFile(os.Args[1])
	want, _ := os.ReadFile(os.Args[2])
	a := bytes.Index(want, []byte("dsnd")) - 6
	b := bytes.LastIndex(want, []byte("endp")) - 6
	t := time.Now()
	got := rows(page[2:], 1356, 2076)
	fmt.Printf("%d bytes, %v\n", len(got), time.Since(t).Round(time.Millisecond))
	if bytes.Equal(got, want[a:b]) {
		fmt.Println("IDENTICAL picture data")
		return
	}
	ref := want[a:b]
	for i := range ref {
		if i >= len(got) || got[i] != ref[i] {
			fmt.Printf("first difference at %d of %d: got % x, want % x\n", i, len(ref), got[max(0, i-30):min(len(got), i+30)], ref[max(0, i-30):min(len(ref), i+30)])
			return
		}
	}
}
