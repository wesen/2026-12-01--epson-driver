package store

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func open(t *testing.T) *Store {
	s, err := Open(filepath.Join(t.TempDir(), "data"))
	if err != nil {
		t.Fatal(err)
	}
	return s
}
func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func TestWorkspace(t *testing.T) {
	s := open(t)
	if l, err := s.Load("main"); err != nil || l.JSON != nil || l.Note != nil {
		t.Fatal(l, err)
	}
	must(t, s.Save("main", []byte(`{"a":1}`)))
	must(t, s.Save("main", []byte(`{"a":2}`)))
	if l, err := s.Load("main"); err != nil || *l.JSON != `{"a":2}` || l.Note != nil {
		t.Fatal(l, err)
	}
	for _, bad := range []string{"", "{", `{"a":1}x`} {
		if s.Save("main", []byte(bad)) == nil {
			t.Errorf("saved %q", bad)
		}
	}
	for _, name := range []string{"", "other", "../main"} {
		if _, err := s.Load(name); err == nil || s.Save(name, []byte("{}")) == nil || s.SetCurrent(name) == nil {
			t.Errorf("took the name %q", name)
		}
	}
}

func TestDamagedFileIsKeptAndTheBackupOpened(t *testing.T) {
	s := open(t)
	must(t, s.Save("main", []byte(`{"a":1}`)))
	must(t, s.Save("main", []byte(`{"a":2}`)))
	file, _ := s.workspace("main")
	must(t, os.WriteFile(file, []byte(`{"a":`), 0o600))
	l, err := s.Load("main")
	if err != nil || *l.JSON != `{"a":1}` || !strings.Contains(*l.Note, "damaged") {
		t.Fatal(l, err)
	}
	kept, _ := filepath.Glob(file + ".broken-*")
	if b, _ := os.ReadFile(kept[0]); len(kept) != 1 || string(b) != `{"a":` {
		t.Error(kept, string(b))
	}
	if l, err = s.Load("main"); err != nil || *l.JSON != `{"a":1}` || !strings.Contains(*l.Note, "missing") {
		t.Error(l, err)
	}
	must(t, os.WriteFile(file+".bak", []byte("x"), 0o600))
	must(t, os.WriteFile(file, []byte("x"), 0o600))
	if l, err = s.Load("main"); err != nil || l.JSON != nil || !strings.Contains(*l.Note, "no backup") {
		t.Error(l, err)
	}
}

// A file that can't be read is not "no data": the app would start empty, and save that.
func TestAFileThatCantBeReadIsAnError(t *testing.T) {
	if os.Getuid() == 0 {
		t.Skip("root reads everything")
	}
	s := open(t)
	must(t, s.Save("main", []byte(`{"a":1}`)))
	file, _ := s.workspace("main")
	must(t, os.Chmod(file, 0))
	if l, err := s.Load("main"); err == nil {
		t.Error("loaded", l)
	}
	must(t, os.Chmod(file, 0o600))
	if l, err := s.Load("main"); err != nil || *l.JSON != `{"a":1}` {
		t.Error(l, err)
	}
}

func TestCurrent(t *testing.T) {
	s := open(t)
	if s.Current() != "main" {
		t.Error(s.Current())
	}
	must(t, s.SetCurrent("demo"))
	if s.Current() != "demo" {
		t.Error(s.Current())
	}
}

func TestPhotos(t *testing.T) {
	d := t.TempDir()
	photo, text, link := filepath.Join(d, "A b.JPG"), filepath.Join(d, "secret.txt"), filepath.Join(d, "link.jpg")
	must(t, os.WriteFile(photo, []byte("abc"), 0o600))
	must(t, os.WriteFile(text, []byte("secret"), 0o600))
	must(t, os.Symlink(text, link))
	got := Photos([]string{photo, text, d, filepath.Join(d, "none.png")})
	if len(got) != 1 || got[0] != (File{photo, "A b", 3}) {
		t.Error(got)
	}
	f, n, err := OpenPhoto(photo)
	if err != nil || n != 3 {
		t.Fatal(n, err)
	}
	f.Close()
	for _, p := range []string{text, link, d, "A b.JPG"} {
		if f, _, err := OpenPhoto(p); err == nil {
			f.Close()
			t.Error("opened", p)
		}
	}
	if e := Exist([]string{photo, filepath.Join(d, "none.png")}); !e[0] || e[1] {
		t.Error(e)
	}
}

func TestThumbs(t *testing.T) {
	s := open(t)
	if b, err := s.Thumb("a-1_b.c"); b != nil || err != nil {
		t.Error(b, err)
	}
	must(t, s.SetThumb("a-1_b.c", []byte("x")))
	if b, _ := s.Thumb("a-1_b.c"); string(b) != "x" {
		t.Error(b)
	}
	for _, k := range []string{"", ".x", "../x", "a/b", `a\b`, "a b"} {
		if s.SetThumb(k, nil) == nil {
			t.Errorf("took %q", k)
		}
	}
}

func profile() []byte {
	b := make([]byte, 132)
	b[3] = 132
	copy(b[12:], "prtrRGB Lab ")
	copy(b[36:], "acsp")
	return b
}

func TestProfiles(t *testing.T) {
	folder, outside := t.TempDir(), t.TempDir()
	t.Setenv("PROOFSHEET_PROFILES", folder)
	s := open(t)
	must(t, os.MkdirAll(filepath.Join(folder, "a/b"), 0o700))
	in, out, link := filepath.Join(folder, "a/b/P.ICC"), filepath.Join(outside, "Q.icc"), filepath.Join(folder, "link.icc")
	screen := profile()
	copy(screen[12:], "mntr")
	for f, b := range map[string][]byte{in: profile(), out: profile(), filepath.Join(folder, "screen.icc"): screen, filepath.Join(folder, "same.icm"): profile(), filepath.Join(folder, "bad.icc"): []byte("x")} {
		must(t, os.WriteFile(f, b, 0o600))
	}
	must(t, os.Symlink(out, link))
	if l := s.InstalledProfiles(); len(l) != 1 || l[0] != (Installed{in, "P.ICC", "P.ICC", 132}) {
		t.Error(l)
	}
	for _, p := range []string{out, link, filepath.Join(folder, "../x.icc")} {
		if _, err := s.ImportProfile(p, true); err == nil {
			t.Error("imported", p)
		}
	}
	p, err := s.ImportProfile(in, true)
	if err != nil || p.FileName != "P.ICC" || len(p.FileID) != 64 {
		t.Fatal(p, err)
	}
	if q, err := s.ImportProfile(out, false); err != nil || q.FileID != p.FileID {
		t.Error(q, err)
	}
	if b, err := s.Profile(p.FileID); err != nil || string(b) != string(profile()) {
		t.Error(err)
	}
	must(t, os.WriteFile(filepath.Join(s.folder, "profiles", p.FileID+".icc"), []byte("damaged"), 0o600))
	if _, err := s.AddProfile(profile()); err != nil {
		t.Error(err)
	}
	if b, _ := s.Profile(p.FileID); string(b) != string(profile()) {
		t.Error("a damaged copy was not replaced")
	}
	if b, err := s.Profile(strings.Repeat("0", 64)); b != nil || err != nil {
		t.Error(b, err)
	}
	if _, err := s.Profile("../x"); err == nil {
		t.Error("took a path")
	}
	if _, err := s.AddProfile([]byte("no profile")); err == nil {
		t.Error("took no profile")
	}
	if left, _ := filepath.Glob(filepath.Join(s.folder, "profiles/new-*")); len(left) != 0 {
		t.Error(left)
	}
}

func TestPasted(t *testing.T) {
	s, err := Open(t.TempDir())
	must(t, err)
	at, png := time.Date(2026, 12, 14, 17, 30, 5, 0, time.Local), append([]byte("\x89PNG\r\n\x1a\n"), "rest"...)
	a, err := s.SavePasted(png, at)
	must(t, err)
	b, err := s.SavePasted(png, at)
	must(t, err)
	if a.Name != "Pasted 2026-12-14 17-30-05" || b.Name != "Pasted 2026-12-14 17-30-05 (2)" || filepath.Dir(a.Path) != filepath.Join(s.folder, "pasted") || a.Size != 12 {
		t.Fatal(a, b)
	}
	// It is a photo like the others.
	if l := Photos([]string{a.Path, b.Path}); len(l) != 2 || l[0] != a {
		t.Error(l)
	}
	if got, _ := os.ReadFile(b.Path); string(got) != string(png) {
		t.Error(got)
	}
	if _, err := s.SavePasted([]byte("GIF89a"), at); err == nil {
		t.Error("saved something that is not a PNG")
	}
	if l, _ := os.ReadDir(filepath.Join(s.folder, "pasted")); len(l) != 2 {
		t.Error("left over:", l)
	}
}
