---
Title: Diary
Ticket: PROOFSHEET-003
Status: active
Topics:
    - printing
    - go
    - electron
    - typescript
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'Step by step: the feeders of the ET-8550'
LastUpdated: 2026-12-14T15:15:58.48928918-05:00
WhatFor: What was done, why, and what failed
WhenToUse: Before continuing this work
---

# Diary

How Proofsheet learned to show and use the feeders of the ET-8550. What led here is in PROOFSHEET-002, Steps 31 to 33.

## Step 1: The design, and what each feeder takes

The user said yes to building both parts: showing what is loaded, and printing from the cassettes. This step made the
ticket and the design. The rules for sizes and papers come from the printer's own table and from Epson's driver, so
nothing had to be guessed.

The work happens in a second checkout of the repository, because the user has the app open. It runs from the first
checkout, and a new build there would take its files away.

### Prompt Context

**User prompt (verbatim):** "yes"

**User prompt (verbatim):** "commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"

**User prompt (verbatim):** "continue"

**Assistant interpretation:** "Yes" answers: "Should I open a ticket with a short design and build both parts, stopping
before the two test sheets?" Commit each finished part, and write a full diary step for it.

**Inferred user intent:** Use the cassettes from the app, with a record that others can follow.

**Commit (code):** b8dce39 — "Design: show and use the feeders of the ET-8550"

### What I did

- Made the ticket PROOFSHEET-003, the design document and six tasks.
- `git worktree add -b feeders …`: a second checkout, on the new branch `feeders`.
- Ran all tests before changing anything.
- Asked the printer for its table of sizes, papers and feeders (`scripts/01-feeder-limits.py`, only reads).
- Read the rules about feeders in Epson's file for the ET-8550.

### Why

- Tests that fail before a change must be known, or the change gets the blame.
- The app may only offer what the printer takes.

### What worked

| Check before any change | Result |
|---|---|
| Type check | passed |
| Unit tests | 81 passed, 4 skipped |
| Go tests | passed |
| Click tests (`xvfb-run`, so that no window opens on the user's screen) | 41 passed, 2 failed, 6 skipped |

The printer's table and Epson's file agree:

- Cassette 1 (`photo`) takes 4×6 and 5×7, but no 8×10, Letter or A4.
- Cassette 2 (`main`) takes all sizes that the app prints.
- Velvet Fine Art goes into neither.

### What didn't work

- Two click tests fail on this computer, also without any change:

| Test | Error | Reason |
|---|---|---|
| "the card shows each step while a page is printed" | `Expected: > 5  Received: 1` | It counts the shown steps of sending. Why there is only one here was not looked into |
| "without the Go program the app says so and ends" | `Expected: 1  Received: null` | It starts Electron without `--no-sandbox`, and the sandbox helper is not set up here |

- The first run of the click tests had 35 failures, because there was no Go program: `npm run build` said
  `error obtaining VCS status: exit status 128`. Go did not accept the second checkout, and found an empty folder
  `/tmp/.git` above it, which is not from this work. `GOFLAGS=-buildvcs=false` helps. Only needed in that place.
- `ipptool -tv` did not show the table: it printed `media-col-database (1setOf collection) =` and nothing after it.
  With `-X` (XML) it did.

### What I learned

- The touchscreen of this printer is broken (EPSON-001, Step 143). When a job wants other paper, the printer may wait for
  a tap that nobody can give. This makes the warning about loaded paper more important.
- The same step proves that `main` is cassette 2: the screen said so during an AirPrint job.
- The first text of the design said that a job with the code of cassette 2 had printed from that cassette. The old diary
  only says that the page came out. The design was corrected before its commit.

### What was tricky to build

- Nothing was built yet.

### What warrants a second pair of eyes

- The rule "an older app refuses the new saved data". It protects against prints from the wrong feeder, but nobody can
  go back to an older version with the same data.

### What should be done in the future

- Phases 1 to 5 of the tasks. Phase 6, the test sheets, only when the user says so.

### Code review instructions

- Read the design, sections 3 and 5.
- `python3 scripts/01-feeder-limits.py ipps://NAME.local:631/ipp/print` in the ticket's folder shows the table again.

### Technical details

- Click tests: `GOFLAGS=-buildvcs=false PROOFSHEET_PYTHON=$(which python3) xvfb-run -a npx playwright test`
- 741 entries in the printer's table. Firmware 05.55.OP09QA.
