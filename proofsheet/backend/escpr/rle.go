// Package escpr builds print jobs for the Epson ET-8550 in its command language, ESC/P-R.
// It never talks to a printer.
package escpr

import "bytes"

// packRow packs one row of RGB pixels into buf, as Epson's filter does in RLE mode:
// a run of 2 to 129 equal pixels is the byte 257-n and one pixel; 1 to 128 other pixels are the
// byte n-1 and the pixels. It returns the row itself and false when packing doesn't make it smaller.
func packRow(buf, row []byte) ([]byte, bool) {
	n, out := len(row)/3, buf[:0]
	same := func(a, b int) bool {
		return row[3*a] == row[3*b] && row[3*a+1] == row[3*b+1] && row[3*a+2] == row[3*b+2]
	}
	for i := 0; i < n; {
		run := 1
		for i+run < n && run < 129 && same(i, i+run) {
			run++
		}
		if run >= 2 {
			out = append(out, byte(257-run))
			out = append(out, row[3*i:3*i+3]...)
			i += run
		} else {
			// The last pixel of a row is always alone, unless it is part of a run.
			l := 1
			for i+l < n-1 && l < 128 && !same(i+l, i+l+1) {
				l++
			}
			out = append(out, byte(l-1))
			out = append(out, row[3*i:3*(i+l)]...)
			i += l
		}
		if len(out) >= len(row) {
			return row, false
		}
	}
	return out, true
}

// picture packs a page. White rows are left out.
func picture(page []byte, w, h int) []byte {
	out := make([]byte, 0, len(page)/2)
	buf, white := make([]byte, 0, 4*w), bytes.Repeat([]byte{0xff}, 3*w)
	for y := range h {
		row := page[3*w*y : 3*w*(y+1)]
		if bytes.Equal(row, white) {
			continue
		}
		data, packed := packRow(buf, row)
		flag := byte(0)
		if packed {
			flag = 1
		}
		n := len(data)
		out = append(out, frameHead('d', "dsnd", 7+n)...)
		out = append(out, 0, 0, byte(y>>8), byte(y), flag, byte(n>>8), byte(n))
		out = append(out, data...)
	}
	return out
}
