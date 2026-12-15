package store

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

var pngStart = []byte("\x89PNG\r\n\x1a\n")

// SavePasted keeps a picture from the clipboard as a PNG file in the folder pasted/, so that it is a photo like the others.
func (s *Store) SavePasted(data []byte, at time.Time) (File, error) {
	if !bytes.HasPrefix(data, pngStart) {
		return File{}, errors.New("The clipboard has no picture that Proofsheet can read.")
	}
	if len(data) > maxPhoto {
		return File{}, errors.New("This picture is too big.")
	}
	dir := filepath.Join(s.folder, "pasted")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return File{}, err
	}
	tmp, err := os.CreateTemp(dir, "new-*")
	if err != nil {
		return File{}, err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.Write(data)
	if err = errors.Join(err, tmp.Sync(), tmp.Close()); err != nil {
		return File{}, err
	}
	base := "Pasted " + at.Format("2006-01-02 15-04-05")
	for i := 1; i < 1000; i++ {
		name := base
		if i > 1 {
			name = fmt.Sprintf("%s (%d)", base, i)
		}
		file := filepath.Join(dir, name+".png")
		// A link keeps an existing file: it fails when the name is taken.
		if err := os.Link(tmp.Name(), file); err == nil {
			return File{file, name, int64(len(data))}, nil
		} else if !errors.Is(err, os.ErrExist) {
			return File{}, err
		}
	}
	return File{}, errors.New("Too many pictures were pasted in this second.")
}
