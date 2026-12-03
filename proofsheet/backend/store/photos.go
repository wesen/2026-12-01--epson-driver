package store

import (
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

// PhotoTypes that the app can open.
var PhotoTypes = []string{"jpg", "jpeg", "png", "webp", "avif", "tif", "tiff", "bmp"}

const maxPhoto = 1 << 30

type File struct {
	Path string `json:"path"`
	Name string `json:"name"`
	Size int64  `json:"size"`
}

func isPhoto(path string) bool {
	return slices.Contains(PhotoTypes, strings.ToLower(strings.TrimPrefix(filepath.Ext(path), ".")))
}

// Photos returns those of the files that are photos.
func Photos(paths []string) []File {
	out := []File{}
	for _, p := range paths {
		if st, err := os.Stat(p); err == nil && filepath.IsAbs(p) && isPhoto(p) && st.Mode().IsRegular() && st.Size() <= maxPhoto {
			out = append(out, File{p, strings.TrimSuffix(filepath.Base(p), filepath.Ext(p)), st.Size()})
		}
	}
	return out
}

// OpenPhoto opens a photo. A link to something that is not a photo is refused.
func OpenPhoto(path string) (*os.File, int64, error) {
	real, err := filepath.EvalSymlinks(path)
	if err != nil {
		return nil, 0, err
	}
	if !filepath.IsAbs(path) || !isPhoto(real) {
		return nil, 0, errors.New("This file is not one of your photos.")
	}
	f, err := os.Open(real)
	if err != nil {
		return nil, 0, err
	}
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() || st.Size() > maxPhoto {
		f.Close()
		return nil, 0, errors.Join(err, errors.New("This file is not one of your photos."))
	}
	return f, st.Size(), nil
}

func Exist(paths []string) []bool {
	out := make([]bool, len(paths))
	for i, p := range paths {
		_, err := os.Stat(p)
		out[i] = err == nil
	}
	return out
}

var simple = regexp.MustCompile(`^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,199}$`)

func (s *Store) thumb(key string) (string, error) {
	if !simple.MatchString(key) {
		return "", errors.New("expected a simple name")
	}
	return filepath.Join(s.folder, "thumbs", key+".jpg"), nil
}

// Thumb returns nil when there is none.
func (s *Store) Thumb(key string) ([]byte, error) {
	f, err := s.thumb(key)
	if err != nil {
		return nil, err
	}
	b, _ := os.ReadFile(f)
	return b, nil
}
func (s *Store) SetThumb(key string, data []byte) error {
	f, err := s.thumb(key)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(f), 0o700); err != nil {
		return err
	}
	return os.WriteFile(f, data, 0o600)
}
