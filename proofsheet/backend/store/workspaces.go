// Package store keeps the user's data on disk: workspaces, photos' small pictures, and color profiles.
package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Store is one data folder.
type Store struct {
	folder   string
	profiles []string // where the system keeps color profiles
	mu       sync.Mutex
}

func Open(folder string) (*Store, error) {
	if !filepath.IsAbs(folder) {
		return nil, fmt.Errorf("the data folder must be an absolute path")
	}
	if err := os.MkdirAll(folder, 0o700); err != nil {
		return nil, err
	}
	return &Store{folder: folder, profiles: systemProfiles()}, nil
}

type Loaded struct {
	JSON *string `json:"json"`
	Note *string `json:"note"`
}

func (s *Store) workspace(name string) (string, error) {
	if name != "main" && name != "demo" {
		return "", errors.New("expected main or demo")
	}
	return filepath.Join(s.folder, "workspace-"+name+".json"), nil
}

// read returns nil when there is no such file. Any other problem is an error: the caller must not
// think that there is no data.
func read(file string) (*string, bool, error) {
	b, err := os.ReadFile(file)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, true, nil
	}
	if err != nil {
		return nil, false, fmt.Errorf("The saved data can’t be read: %w", err)
	}
	t := string(b)
	return &t, json.Valid(b), nil
}

// Load opens the saved data, or the version before it when the newest is damaged or gone.
func (s *Store) Load(name string) (Loaded, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	file, err := s.workspace(name)
	if err != nil {
		return Loaded{}, err
	}
	a, good, err := read(file)
	if err != nil {
		return Loaded{}, err
	}
	if a != nil && good {
		return Loaded{JSON: a}, nil
	}
	damaged := a != nil
	if damaged {
		if err := os.Rename(file, fmt.Sprintf("%s.broken-%d", file, time.Now().UnixMilli())); err != nil {
			return Loaded{}, err
		}
	}
	b, good, err := read(file + ".bak")
	if err != nil {
		return Loaded{}, err
	}
	note := func(t string) *string { return &t }
	switch {
	case b != nil && good && damaged:
		return Loaded{b, note("The saved data was damaged. The version before it was opened. The damaged file was kept.")}, nil
	case b != nil && good:
		return Loaded{b, note("The saved data was missing. The backup was opened.")}, nil
	case damaged:
		return Loaded{nil, note("The saved data was damaged and there is no backup. The damaged file was kept.")}, nil
	}
	return Loaded{}, nil
}

// Save never leaves a half-written file, and keeps the version before as .bak.
func (s *Store) Save(name string, data []byte) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	file, err := s.workspace(name)
	if err != nil {
		return err
	}
	if !json.Valid(data) {
		return errors.New("this is not JSON")
	}
	if err := writeSynced(file+".tmp", data); err != nil {
		return err
	}
	if err := os.Rename(file, file+".bak"); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return os.Rename(file+".tmp", file)
}

func writeSynced(file string, data []byte) error {
	f, err := os.OpenFile(file, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	_, err = f.Write(data)
	return errors.Join(err, f.Sync(), f.Close())
}

// Current is the workspace that was open last.
func (s *Store) Current() string {
	b, _ := os.ReadFile(filepath.Join(s.folder, "current.txt"))
	if strings.TrimSpace(string(b)) == "demo" {
		return "demo"
	}
	return "main"
}
func (s *Store) SetCurrent(name string) error {
	if _, err := s.workspace(name); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(s.folder, "current.txt"), []byte(name), 0o600)
}
