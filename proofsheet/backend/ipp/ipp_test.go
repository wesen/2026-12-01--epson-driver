package ipp

import (
	"reflect"
	"strconv"
	"testing"
)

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

// Values inside values: two papers, as a printer lists them.
func TestSets(t *testing.T) {
	q := NewRequest(0, 1)
	for _, c := range []struct {
		name, w string
		source  []string
	}{{"media-col-ready", "21590", []string{"main", "other"}}, {"", "10160", []string{"photo"}}} {
		q.raw(tagBegin, c.name, nil)
		q.raw(tagMember, "", []byte("media-size"))
		q.raw(tagBegin, "", nil)
		q.raw(tagMember, "", []byte("x-dimension"))
		n, _ := strconv.Atoi(c.w)
		q.integer("", n)
		q.raw(tagEndSet, "", nil)
		q.raw(tagMember, "", []byte("media-source"))
		for _, s := range c.source {
			q.raw(tagKeyword, "", []byte(s))
		}
		q.raw(tagEndSet, "", nil)
	}
	b := q.add(tagKeyword, "after", "x").bytes()
	r, err := decode(b)
	want := []map[string]string{{"media-size/x-dimension": "21590", "media-source": "main"}, {"media-size/x-dimension": "10160", "media-source": "photo"}}
	if err != nil || !reflect.DeepEqual(r.Sets["media-col-ready"], want) || r.First("after") != "x" || len(r.Attr["media-source"]) != 0 || len(r.Attr["media-col-ready"]) != 0 {
		t.Errorf("%v %v", r, err)
	}
	for n := range b {
		if _, err := decode(b[:n]); err == nil {
			t.Errorf("accepted the first %d bytes", n)
		}
	}
	// Ends without a beginning, and a set that is never closed: no crash, and nothing made up.
	q = NewRequest(0, 1)
	q.raw(tagEndSet, "", nil)
	q.raw(tagBegin, "a", nil)
	q.raw(tagMember, "", []byte("m"))
	q.jobGroup().add(tagKeyword, "k", "v")
	if r, err := decode(q.bytes()); err != nil || len(r.Sets) != 0 || r.First("k") != "v" {
		t.Errorf("%v %v", r, err)
	}
}

func FuzzDecode(f *testing.F) {
	f.Add(NewRequest(0, 1).integer("job-id", 5).bytes())
	q := NewRequest(0, 1)
	q.raw(tagBegin, "a", nil)
	q.raw(tagMember, "", []byte("m"))
	q.integer("", 5).raw(tagEndSet, "", nil)
	f.Add(q.bytes())
	f.Fuzz(func(t *testing.T, b []byte) { _, _ = decode(b) })
}
