package ipp

import "testing"

func TestAddresses(t *testing.T) {
	for uri, post := range map[string]string{
		"ipps://name.local:631/ipp/print": "https://name.local:631/ipp/print", "ipp://10.0.0.7/ipp/print": "http://10.0.0.7:631/ipp/print", "ipps://[fe80::1]/x": "https://[fe80::1]:631/x",
	} {
		p, err := Open(uri, nil)
		if err != nil || p.post != post {
			t.Errorf("%s: %v %v", uri, p, err)
		}
	}
	for _, uri := range []string{"", "http://a/b", "ipps://", "ipps://u:p@a/b", "ipps://a/b?c", "ipps://a/b#c", "ipps://a:0/b", "ipps://a:x/b", "file:///etc/passwd"} {
		if _, err := Open(uri, nil); err == nil {
			t.Errorf("%q was accepted", uri)
		}
	}
}

// A damaged answer must give an error, never a crash.
func TestDamagedAnswers(t *testing.T) {
	good := NewRequest(0, 1).integer("job-id", 5).add(tagKeyword, "k", "a", "b").bytes()
	r, err := decode(good)
	if err != nil || r.First("job-id") != "5" || len(r.Attr["k"]) != 2 {
		t.Fatal(r, err)
	}
	for n := range good {
		if _, err := decode(good[:n]); err == nil {
			t.Errorf("accepted the first %d bytes", n)
		}
	}
}

func FuzzDecode(f *testing.F) {
	f.Add(NewRequest(0, 1).integer("job-id", 5).bytes())
	f.Fuzz(func(t *testing.T, b []byte) { _, _ = decode(b) })
}
