// Package icc checks color profiles and reads their name. It follows src/shared/icc/profile.ts.
package icc

import (
	"encoding/binary"
	"errors"
	"regexp"
	"strings"
	"unicode/utf16"
)

type Profile struct{ Class, Space, Description string }
type part struct{ at, size uint64 }

// Parse reads a profile. An error means that it is damaged, or no profile.
func Parse(b []byte) (Profile, error) {
	if len(b) < 132 || string(b[36:40]) != "acsp" {
		return Profile{}, errors.New("This is not an ICC profile.")
	}
	size, n := uint64(binary.BigEndian.Uint32(b)), uint64(binary.BigEndian.Uint32(b[128:]))
	if size > uint64(len(b)) {
		return Profile{}, errors.New("This profile is damaged: the file is shorter than it says.")
	}
	if n > 200 || 132+n*12 > size {
		return Profile{}, errors.New("This profile is damaged: its table of contents is wrong.")
	}
	parts := map[string]part{}
	for i := uint64(0); i < n; i++ {
		e := b[132+i*12:]
		p := part{uint64(binary.BigEndian.Uint32(e[4:])), uint64(binary.BigEndian.Uint32(e[8:]))}
		if p.at+p.size > size || p.size < 8 {
			return Profile{}, errors.New("This profile is damaged: a part lies outside the file.")
		}
		parts[string(e[:4])] = p
	}
	out := Profile{Class: strings.TrimRight(string(b[12:16]), " "), Space: strings.TrimRight(string(b[16:20]), " ")}
	if p, ok := parts["desc"]; ok {
		out.Description = text(b[p.at : p.at+p.size])
	}
	return out, nil
}

// text of a part, in one of the three ways that profiles use.
func text(d []byte) string {
	size := uint64(len(d))
	switch strings.TrimRight(string(d[:4]), " ") {
	case "desc":
		if size >= 12 {
			return clean(latin(d[12:min(size, 12+uint64(binary.BigEndian.Uint32(d[8:])))]))
		}
	case "text":
		return clean(latin(d[8:]))
	case "mluc":
		if size < 28 {
			return ""
		}
		n, pick := uint64(binary.BigEndian.Uint32(d[8:])), uint64(0)
		for i := uint64(0); i < n && 16+i*12+12 <= size; i++ {
			if string(d[16+i*12:18+i*12]) == "en" {
				pick = i
				break
			}
		}
		if n == 0 {
			return ""
		}
		e := d[16+pick*12:]
		length, off := uint64(binary.BigEndian.Uint32(e[4:])), uint64(binary.BigEndian.Uint32(e[8:]))
		if off+length > size {
			return ""
		}
		u := make([]uint16, length/2)
		for i := range u {
			u[i] = binary.BigEndian.Uint16(d[off+uint64(2*i):])
		}
		return clean(strings.TrimPrefix(string(utf16.Decode(u)), string(rune(0xfeff))))
	}
	return ""
}

var control = regexp.MustCompile(`[\x00-\x1f\x7f]+`)

func clean(s string) string {
	s, _, _ = strings.Cut(s, "\x00")
	return strings.TrimSpace(control.ReplaceAllString(s, " "))
}

// What browsers call latin1 is Windows-1252.
var high = []rune("€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ")

func latin(b []byte) string {
	r := make([]rune, len(b))
	for i, c := range b {
		r[i] = rune(c)
		if c >= 0x80 && c < 0xa0 {
			r[i] = high[c-0x80]
		}
	}
	return string(r)
}
