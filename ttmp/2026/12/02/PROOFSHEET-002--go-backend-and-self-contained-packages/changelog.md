# Changelog

## 2026-12-02

- Initial workspace created


## 2026-12-02

Design; print jobs built in Go equal Epson's filter in RLE mode (35 jobs, 130 command sets)


## 2026-12-02

The app prints with the Go program; printers are found on the network


## 2026-12-02

Self-contained DMG for Apple chips; tested alone with a fake printer


## 2026-12-02

Saving, photos, profiles, files and print queues moved to Go; unreadable data is no longer taken for missing data


## 2026-12-02

Diary format is mandatory and checked; gaps backfilled


## 2026-12-03

First sheet printed by the Go program (job 16, Matte 4x6, B&W); Linux package


## 2026-12-03

Step 11: test strips fill the paper, text sizes, print progress (5cbe53b). First color sheet printed by the user from the app: fine.


## 2026-12-03

Step 12: page-only preview (cb91085); Epson's Advanced B&W preview math probed.


## 2026-12-03

Step 13: user says the B&W chart matches, colors not sure; corrections to Steps 11 and 12.


## 2026-12-03

Step 14: exact Advanced B&W screen preview (73949cc), color chart file.


## 2026-12-03

Step 17: saving files is 2-3 times as fast (9844bc0), at most three helpers.


## 2026-12-03

Step 18: the memory left after saving is garbage in the Go program, not a leak.


## 2026-12-03

GitHub workflow: build the packages on main, publish them for a tag vX.Y.Z. Not run on GitHub yet


## 2026-12-03

The Mac app can be signed with an Apple certificate, if GitHub has the keys. Not tried with real keys yet


## 2026-12-03

Fixed the three review comments: print records, edition numbers per copy, profile of exact reprints

