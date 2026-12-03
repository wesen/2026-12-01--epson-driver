package icc

import "testing"

func TestLatin(t *testing.T) {
	if len(high) != 32 || latin([]byte{0x41, 0xe9, 0x99, 0x80}) != "Aé™€" {
		t.Error(len(high), latin([]byte{0x41, 0xe9, 0x99, 0x80}))
	}
}

func FuzzParse(f *testing.F) {
	b := make([]byte, 180)
	copy(b[36:], "acsp")
	b[3], b[131] = 180, 1
	copy(b[132:], "desc\x00\x00\x00\x90\x00\x00\x00\x24mluc")
	f.Add(b)
	f.Fuzz(func(t *testing.T, b []byte) { _, _ = Parse(b) })
}
