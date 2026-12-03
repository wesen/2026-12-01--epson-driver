---
Title: Diary
Ticket: PROOFSHEET-002
Status: active
Topics:
    - go
    - printing
    - electron
    - packaging
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Step by step: the Go backend and the packages"
LastUpdated: 2026-12-02T23:01:29.865229-05:00
WhatFor: "What was done, why, and what failed"
WhenToUse: "Before continuing this work"
---

# Diary

## Step 1: Ticket, design, and print jobs built in Go

A Go package now builds complete ET-8550 print jobs. They equal those of Epson's filter in RLE
(simple packing) mode. Nothing talks to a printer yet.

### Prompt Context

**User prompt (verbatim):** "like i want a self contained dmg i can send to my dad who has a laptop,
but also use it for printing on my linux box". Then: "why is moving saving and profiles and all that
more work in go? where does it currently happen?". Then: "create a new docmgr ticket and a design
doc, as usual (see skills), then implement and commit at appropriate intervals, keeping a detailed
diary in the ticket (se skill as well)"

**Assistant interpretation:** Replace Python and Docker by a Go program inside the app. Make a DMG
and Linux packages. Work in a new ticket.

**Inferred user intent:** Someone without any technical setup can install the app and print.

**Commit (code):** the commit that adds this step

### What I did

- Read the skills `docmgr`, `diary` and `ticket-research-docmgr-remarkable`.
- Made this ticket, its tasks and the design document.
- `scripts/01-make-job-hashes.py`: Epson's filter (in Docker, no network) makes 70 reference jobs.
  Only checksums are committed.
- `proofsheet/backend/escpr`: packing, commands, settings, nozzle check, cleaning, tests.

### Why

Printing decides if the DMG can work without Docker. So it comes first.

### What worked

| Check | Result |
|---|---|
| 7 papers × 5 sizes, complete jobs, against Epson's filter in RLE mode | 35 of 35 equal |
| Commands around the picture, against the Python tools | 130 of 130 equal |
| Pack and unpack 300 random pages | All equal |
| Nozzle check and cleaning, against the Python tools | Equal |

### What didn't work

- I told the user that saving, photos and profiles would be "much more work" in Go. **That was
  wrong.** They are 158 lines. I had not counted. I corrected it.
- A stray `cat > /tmp/null` in my command waited for input until it was stopped. I removed the empty
  file it made and did the step again.

### What I learned

| Thing | Value |
|---|---|
| Plane in `q-setq` | 3 in Epson's packing, 0 in RLE |
| Signing certificates on this Mac | None |

### What was tricky to build

The commands of the Python tools exist only with Epson's packing. So Go can also write those fields,
but only for the comparison. A test checks that what we print differs from it in just 3 bytes.

### What warrants a second pair of eyes

- The plane in `p-setq`. We conclude 0, because it equals the one in `q-setq` in all known jobs.
- RLE together with Advanced B&W. Nobody has printed that.

### What should be done in the future

- Phase 2: talk to the printer.

### Code review instructions

`cd proofsheet/backend && go test -v ./escpr`

### Technical details

- Page sizes and all command bytes: `escpr/settings.go` and `escpr/job.go`.
