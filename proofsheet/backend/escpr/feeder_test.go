package escpr

import (
	"bytes"
	"encoding/json"
	"os"
	"strings"
	"testing"
)

// feederPage is the same page as page in the ticket's 02-make-feeder-hashes.py.
func feederPage(w, h int) []byte {
	p := bytes.Repeat([]byte{255}, 3*w*h)
	for i := 300 * w; i < 600*w; i++ {
		p[i] = byte(i * 7)
	}
	return p
}

// Every feeder, paper and size that is allowed gives the job that Epson's filter makes. All others are refused.
func TestFeedersEqualEpsonsFilter(t *testing.T) {
	b, err := os.ReadFile("testdata/feeders.json")
	if err != nil {
		t.Fatal(err)
	}
	var want map[string]string
	if err := json.Unmarshal(b, &want); err != nil || len(want) != 27 {
		t.Fatal(len(want), err)
	}
	for _, feeder := range []string{"rear", "cassette1", "cassette2", "auto"} {
		for _, paper := range []string{"premium-glossy", "velvet-fine-art"} {
			for size := range sizes {
				key, j := strings.Join([]string{feeder, paper, size}, " "), Job{Paper: paper, Size: size, Feeder: feeder, Quality: High, Copies: 1}
				hash, allowed := want[key]
				if err := j.Check(); (err == nil) != allowed {
					t.Errorf("%s: allowed %v, but: %v", key, allowed, err)
				}
				if !allowed {
					continue
				}
				w, h, _ := PageSize(size)
				before, after := j.commands(rle, false)
				if sum(append(append(before, picture(feederPage(w, h), w, h)...), after...)) != hash {
					t.Errorf("%s differs", key)
				}
			}
		}
	}
}

// What is sent to the printer differs between feeders only in the feeder.
func TestOnlyTheFeederDiffers(t *testing.T) {
	w, h, _ := PageSize("4x6")
	build := func(feeder string) []byte {
		b, err := Job{Paper: "matte", Size: "4x6", Feeder: feeder, Quality: High, Copies: 1}.Build(feederPage(w, h))
		if err != nil {
			t.Fatal(err)
		}
		return bytes.Join(b, nil)
	}
	rear := build("rear")
	at := bytes.Index(rear, []byte("PP\x03\x00")) + 6
	for feeder, code := range map[string]byte{"rear": 0, "cassette1": 1, "cassette2": 2, "auto": 0xff} {
		want := bytes.Clone(rear)
		want[at] = code
		if !bytes.Equal(build(feeder), want) {
			t.Errorf("%s differs in something else", feeder)
		}
	}
}

// A job without a feeder must not go to some feeder.
func TestTheFeederMustBeSet(t *testing.T) {
	for _, f := range []string{"", "Rear", "manual", "cassette3"} {
		if err := (Job{Paper: "matte", Size: "4x6", Feeder: f, Quality: High, Copies: 1}).Check(); err == nil || !strings.Contains(err.Error(), "feeder") {
			t.Errorf("%q: %v", f, err)
		}
	}
}
