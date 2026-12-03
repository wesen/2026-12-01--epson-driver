package store

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"

	"github.com/wesen/proofsheet/backend/icc"
)

const MaxProfile = 16 << 20

var errBig = errors.New("This file is too big for an ICC profile.")

// systemProfiles: where systems keep color profiles.
func systemProfiles() []string {
	if v := os.Getenv("PROOFSHEET_PROFILES"); v != "" { // for tests
		return filepath.SplitList(v)
	}
	h, _ := os.UserHomeDir()
	if runtime.GOOS == "darwin" {
		return []string{"/Library/ColorSync/Profiles", filepath.Join(h, "Library/ColorSync/Profiles"), "/Library/Printers"}
	}
	return []string{"/usr/share/color/icc", "/usr/local/share/color/icc", filepath.Join(h, ".local/share/icc"), filepath.Join(h, ".local/share/color/icc"), filepath.Join(h, ".color/icc")}
}

type ProfileFile struct {
	FileID   string `json:"fileId"`
	FileName string `json:"fileName"`
	Bytes    []byte `json:"bytes"`
}

// AddProfile keeps a profile under its SHA-256.
func (s *Store) AddProfile(data []byte) (id string, err error) {
	if len(data) > MaxProfile {
		return "", errBig
	}
	if _, err := icc.Parse(data); err != nil {
		return "", err
	}
	sum := sha256.Sum256(data)
	id = hex.EncodeToString(sum[:])
	file := filepath.Join(s.folder, "profiles", id+".icc")
	if b, err := os.ReadFile(file); err == nil && sha256.Sum256(b) == sum {
		return id, nil
	}
	if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
		return "", err
	}
	tmp, err := os.CreateTemp(filepath.Dir(file), "new-*")
	if err != nil {
		return "", err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.Write(data)
	if err = errors.Join(err, tmp.Sync(), tmp.Close()); err != nil {
		return "", err
	}
	return id, os.Rename(tmp.Name(), file)
}

// ImportProfile from a file. With listed, only profiles of the system's folders are taken.
func (s *Store) ImportProfile(path string, listed bool) (ProfileFile, error) {
	if listed && !s.isListed(path) {
		return ProfileFile{}, errors.New("This profile is not in the list.")
	}
	st, err := os.Stat(path)
	if err != nil {
		return ProfileFile{}, err
	}
	if !st.Mode().IsRegular() || st.Size() > MaxProfile {
		return ProfileFile{}, errBig
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return ProfileFile{}, err
	}
	id, err := s.AddProfile(data)
	return ProfileFile{id, filepath.Base(path), data}, err
}

func (s *Store) isListed(path string) bool {
	real, err := filepath.EvalSymlinks(path)
	if err != nil || !isICC(real) {
		return false
	}
	return slices.ContainsFunc(s.profiles, func(f string) bool {
		f, err := filepath.EvalSymlinks(f)
		return err == nil && strings.HasPrefix(real, f+string(filepath.Separator))
	})
}

var profileID = regexp.MustCompile(`^[0-9a-f]{64}$`)

// Profile returns nil when there is none.
func (s *Store) Profile(id string) ([]byte, error) {
	if !profileID.MatchString(id) {
		return nil, errors.New("not a profile id")
	}
	b, err := os.ReadFile(filepath.Join(s.folder, "profiles", id+".icc"))
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	return b, err
}

func isICC(p string) bool {
	e := strings.ToLower(filepath.Ext(p))
	return e == ".icc" || e == ".icm"
}

type Installed struct {
	Path        string `json:"path"`
	FileName    string `json:"fileName"`
	Description string `json:"description"`
	Size        int    `json:"size"`
}

// InstalledProfiles are RGB printer profiles that came with the system or a printer driver.
func (s *Store) InstalledProfiles() []Installed {
	out, seen := []Installed{}, map[string]bool{}
	var walk func(dir string, depth int)
	walk = func(dir string, depth int) {
		entries, _ := os.ReadDir(dir)
		for _, e := range entries {
			p := filepath.Join(dir, e.Name())
			if e.IsDir() && depth > 0 {
				walk(p, depth-1)
			}
			if !e.Type().IsRegular() || !isICC(p) || len(out) >= 2000 || !isRGBPrinter(p) {
				continue
			}
			b, err := os.ReadFile(p)
			if err != nil || len(b) > MaxProfile {
				continue
			}
			d, err := icc.Parse(b)
			key := d.Description + strconv.Itoa(len(b))
			if err != nil || seen[key] {
				continue
			}
			seen[key] = true
			if d.Description == "" {
				d.Description = e.Name()
			}
			out = append(out, Installed{p, e.Name(), d.Description, len(b)})
		}
	}
	for _, f := range s.profiles {
		walk(f, 6)
	}
	slices.SortStableFunc(out, func(a, b Installed) int {
		return strings.Compare(strings.ToLower(a.Description), strings.ToLower(b.Description))
	})
	return out
}

func isRGBPrinter(path string) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	b := make([]byte, 40)
	n, _ := f.ReadAt(b, 0)
	return n == 40 && string(b[36:]) == "acsp" && string(b[12:16]) == "prtr" && string(b[16:20]) == "RGB "
}
