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

## Step 2: Go builds print jobs for each feeder

A print job now says which feeder it is for. 27 complete jobs (four feeders, two papers, five sizes) are the same, byte
for byte, as those of Epson's filter. The 13 combinations that the printer does not take are refused.

The app does not send the feeder yet. So with exactly this commit the app can't print: the Go program refuses the job.
Step 4 closes this gap.

### Prompt Context

**User prompt (verbatim):** same as Step 1

**Assistant interpretation:** Phase 1 of the tasks.

**Inferred user intent:** Same as Step 1.

**Commit (code):** 5c9ab42 — "Build ET-8550 jobs for each feeder, checked against Epson's filter"

### What I did

- `scripts/02-make-feeder-hashes.py`: runs Epson's filter offline in Docker, and keeps only checksums
  (`backend/escpr/testdata/feeders.json`).
- `escpr/feeder_test.go`: written before the code.
- `escpr/job.go`: `Job.Feeder`. `head` was a fixed text, and is now a function of the feeder.
- `escpr/settings.go`: the table `feeders` with code, sizes, and if Velvet Fine Art may go in.

### Why

- Comparing complete jobs shows more than comparing three bytes: if the feeder changed something else, it would show.
- A job without a feeder is refused. If it meant "rear", a forgotten feeder would go unnoticed again.

### What worked

| Test | Result |
|---|---|
| 27 allowed jobs against Epson's filter | equal |
| 13 other combinations | refused |
| What we really send (with the extra commands of the Mac driver) | differs between feeders only in the one byte |
| The older comparisons (35 jobs, 130 command sets) | still equal |

### What didn't work

- Nothing.

### What I learned

- Epson's filter itself does not refuse Letter in cassette 1. The limits have to be ours.

### What was tricky to build

- Nothing. The reference script runs as the normal user and with the driver's folder read-only, so it leaves no files
  of root behind, as script 22 of EPSON-001 does on Linux.

### What warrants a second pair of eyes

- The extra commands from the Mac driver (`m-setm`, `p-setq` and others) are the same for all feeders. If Epson's Mac
  driver changes them for a cassette is not known.

### What should be done in the future

- Phase 2: read what is loaded.

### Code review instructions

- `escpr/settings.go`, then `escpr/feeder_test.go`. Run `go test ./escpr`.

### Technical details

- The feeder is the third byte after `PP 03 00`. Rear `00`, cassette 1 `01`, cassette 2 `02`, automatic `ff`.
- "Refused" was checked with `Job.Check`, for every combination that is not in `feeders.json`.

## Step 3: Go reads which paper is set for each feeder

The question for the ink levels now also asks for the paper of each feeder. The real ET-8550 answers: Letter luster in the
rear feeder, plain Letter in cassette 2, 4×6 photo paper in cassette 1.

The app does not show this yet.

### Prompt Context

**User prompt (verbatim):** same as Step 1

**Assistant interpretation:** Phase 2 of the tasks.

**Inferred user intent:** Same as Step 1.

**Commit (code):** baa5a1e — "Read which paper is set for each feeder of the printer"

### What I did

- `ipp/message.go`: `Response.Sets`. A paper in the printer's answer is a value made of other values (size, type,
  feeder). The reader skipped such values before.
- `printing/printing.go`: `Status.Loaded`, a list of feeder, type, width and height.
- `ipp/ipptest/printer.go`: the fake printer now answers like the real one, with every paper twice.

### Why

- The names stay as the printer says them (`main`, `stationery`). `Status` is also used for other printers, which may
  mean something else by them. The app knows what they mean for the ET-8550.

### What worked

| Check | Result |
|---|---|
| Go tests | passed |
| Random input for the reader, 20 seconds, 822,255 tries | no crash |
| The real printer, only reading | four entries: `rear`, `main`, `photo`, `disc` |

### What didn't work

- `TestSets` failed at first: `ipp_test.go:63: {0 map[after:[x] attributes-charset:[utf-8] …`. The test expected only one
  simple value, but every message also has two standard ones. The test was wrong, not the reader.

### What I learned

- The printer lists each paper twice, with a border and without. The app needs it once.
- It answers in 0.8 seconds. So the app can ask each time the print dialog opens.

### What was tricky to build

- The end of a set has no name of its own. The reader keeps the list of open names, and drops the last one at each end.
- Broken answers: an end without a beginning is ignored, and a set that is never closed is left out. A print must not fail
  because of an odd value that nobody needs.

### What warrants a second pair of eyes

- If a value inside a set has several parts, only the first is kept. For the paper of a feeder that is enough.

### What should be done in the future

- Phase 3: the app offers the feeders and sends the chosen one.

### Code review instructions

- `decode` in `ipp/message.go`, with `TestSets`. Then `Status` in `printing/printing.go`.

### Technical details

- IPP value types: `0x34` begins a set, `0x4a` is a name inside it, `0x37` ends it.
- Sizes are in 1/100 mm: Letter is 21590 × 27940.

## Step 4: The app offers the feeders and sends the chosen one

In the Paper panel, "Feed" now has the rear feeder, cassette 1, cassette 2, and the printer's choice. The chosen one is in
the print job. A click test proves the whole way: it chooses each feeder, prints to the fake printer, and looks at the bytes.

Old saved data gets the new feeders when it is opened. What is loaded is still not shown; that is the next step.

### Prompt Context

**User prompt (verbatim):** same as Step 1

**Assistant interpretation:** Phase 3 of the tasks.

**Inferred user intent:** Same as Step 1.

**Commit (code):** 1195637 — "Choose the feeder of the ET-8550 in the app, and send it with the job"

### What I did

| Where | What |
|---|---|
| `shared/catalog.ts` | `EPSON_FEEDERS` (names in the job and at the printer), `EPSON_FEEDER_LIST`. A feeder may have a list of sizes |
| `shared/defaults.ts` | Epson's papers may use all four. Velvet Fine Art: rear and printer's choice |
| `shared/geometry.ts`, `strip.ts`, `pack.ts` | Sheets, test strips and Arrange only use a feeder that takes the size |
| `shared/checks.ts` | Errors for a wrong size, a paper that Epson does not allow, a feeder of another printer, and the older Python tools |
| `store/saved.ts` | Version 2. `withCassettes` changes data of version 1 |
| `modules/print.tsx`, `dialogs/printer.tsx` | Feeders that don't fit are gray and say why. The printer dialog shows only the feeders of the direct route |
| `main/print/jobs.ts`, `epson.ts` | Pass the feeder on. The older Python tools refuse all but the rear one |

### Why

- The app and the Go program must allow the same things. A unit test compares the app with `feeders.json`, the file that
  the Go test uses too.
- Canon's papers stay at "rear" and "printer's choice". Nobody told us if they fit into a cassette.

### What worked

| Check | Result |
|---|---|
| Unit tests | 91 passed, 4 skipped (10 of them new) |
| Click tests | 41 passed, 3 failed, 6 skipped |
| New click test: each feeder, bytes at the fake printer | `00 01 01`, `00 01 02`, `00 01 ff`, `00 01 00` |

### What didn't work

- Two of the three click tests failed before this work too (Step 1).
- The third was new: "Preview shows only the page, and the blue border can go away":
  `Expected: > 0.9  Received: 0.6622222222222223`. It had passed in the first run. Alone it passed 12 of 12 times with this
  change, and 12 of 12 without. So it probably measures the page too early when the computer is busy. Not proven.
- One unit test ran into its limit of 5 seconds once (`never crashes in a strange way on damaged files`, 5080 ms). Alone it
  needs about 2.7 seconds, with and without this change. The computer was busy. Three more full runs passed.

### What I learned

- "Printer's choice" existed before, and could be ticked for the ET-8550. Now it really is sent.
- A direct ET-8550 could be added in the demo data, where its feeders did not exist. Now they come along with the printer.

### What was tricky to build

- When the size changes, the sheet may have to leave its feeder: cassette 1 does not take Letter. It then goes to the rear
  feeder, and "Feed" shows it. The rule for this existed (`fixSheet`), but knew no sizes.
- Old data: only Epson papers that still had exactly "rear feeder" get the new ones. Everything that the user chose stays.

### What warrants a second pair of eyes

- `withCassettes` in `store/saved.ts`. It changes the user's data, once. The file from before stays as `.bak` until the next
  save replaces it.
- After going from Letter back to 4×6, the sheet stays in the rear feeder. It does not go back to cassette 1 by itself.
- Arrange always takes the first feeder that fits, which is the rear one.

### What should be done in the future

- Phase 4: show what is loaded, and warn.

### Code review instructions

- `shared/catalog.ts`, then `tests/unit/feeders.test.ts`, then `store/saved.ts`.
- `npm test`, and `npx playwright test tests/e2e/builtin.spec.ts -g "goes to the feeder"`.

### Technical details

- Name in the app, in the job, at the printer: `et-rear` / `rear` / `rear`, `et-cassette1` / `cassette1` / `photo`,
  `et-cassette2` / `cassette2` / `main`, `auto` / `auto` / `auto`.

## Step 5: The app shows what is loaded, and warns

The Printer panel now lists the paper of each feeder, as it is set on the printer. If a sheet does not fit, there is a
warning in the panel and in the print dialog. The dialog asks the printer each time it opens.

All parts that need no real print are built. What is left: trying it with the real printer (reading only), and the README.

### Prompt Context

**User prompt (verbatim):** same as Step 1

**Assistant interpretation:** Phase 4 of the tasks.

**Inferred user intent:** Same as Step 1.

**Commit (code):** 289697c — "Show the paper that is set on the printer, and warn when a sheet differs"

### What I did

| Where | What |
|---|---|
| `shared/loaded.ts` (new) | What the printer's names mean, the text for the screen, and why a sheet does not fit |
| `shared/checks.ts` | The warning. Never an error |
| `main/ink.ts` | Passes the paper on, together with the ink levels |
| `modules/print.tsx` | The list in the Printer panel. The button is now "Read ink and paper" for the direct route |
| `dialogs/print.tsx` | The row "On the printer". Asks when the dialog opens. Print waits for the answer |
| `store/thunks/app.ts` | After "Find the printer…", the printer is read at once |
| `cmd/fakeprinter` | Two new moods: `glossy` (other paper in the rear feeder) and `thinking` (slow answers) |

### Why

- Print waits for the answer, because the touchscreen of this printer is broken. A quick click could otherwise start a job
  that nobody can continue at the printer. Saving a file, recording, and "Only build the job" do not wait.
- If the printer does not answer, Print is free again. Then the print itself says what is wrong.

### What worked

| Check | Result |
|---|---|
| Unit tests | 96 passed, 3 skipped |
| Go tests | passed |
| Click tests, all | 43 passed, 2 failed (the two of Step 1), 6 skipped |
| "Preview shows only the page", which failed once in Step 4 | passed in the full run |
| Two screenshots, looked at | fine after a better text and a straight heading |

### What didn't work

- My new click test waited for "All checks pass.", which never came: the small test photo always has a warning about its
  resolution. The test now looks for the missing paper warning instead.
- A unit test used the unit `mm`: `Argument of type '"mm"' is not assignable to parameter of type 'Units'`. There are only
  `in` and `cm`.
- The first text was hard to read: "Rear feeder is set to Letter 8.5 × 11 in, luster on the printer, but this sheet is …".
  Now: "The printer's rear feeder is set to Letter 8.5 × 11 in, luster. This sheet is 4 × 6 in, Premium Glossy."

### What I learned

- One more unit test runs when `PROOFSHEET_PYTHON` is set (3 skipped instead of 4).

### What was tricky to build

- The printer has three names for glossy paper, and nobody knows which belongs to which Epson paper. So only kinds of paper
  are compared. An unknown name never gives a warning about the kind, but the size is still compared.
- Luster: the print job has no setting for it, so Canon Luster is printed as semigloss. On the printer, both luster and
  semigloss count as right for it.
- While the printer is asked, the old answer is gone. If it stayed, the dialog could show yesterday's paper.

### What warrants a second pair of eyes

- The question can take up to 20 seconds when the printer is on but does not answer. So long, Print is gray, and the dialog
  says "Asking the printer…".
- If a sheet is printed with "Print all", its warnings are in the list with the number of the sheet.

### What should be done in the future

- Phase 5: read the real printer with the app, open a copy of the user's data, README.
- The app can't cancel a job that waits at the printer. `tools/epson_job.py` can.

### Code review instructions

- `shared/loaded.ts` with the tests "the paper that is set on the printer" in `feeders.test.ts`.
- `useTarget` in `dialogs/print.tsx`.
- `npx playwright test tests/e2e/builtin.spec.ts -g "paper that is set"`

### Technical details

- Sizes may differ by up to 1 mm.
- The disc tray is in the printer's list, but the app does not show it.

## Step 6: Tried with the real printer, without printing

The app, with a copy of the user's data, asked the real ET-8550 and showed the right paper for each feeder. The warnings
came where they should. The user's own data was not touched, and nothing was printed.

Everything is built. What is open is one test sheet for each cassette, and that needs the user's word. For cassette 2
there is a question first, because it holds plain paper, which the app does not know.

### Prompt Context

**User prompt (verbatim):** same as Step 1

**Assistant interpretation:** Phase 5 of the tasks. Stop before phase 6.

**Inferred user intent:** Same as Step 1.

**Commit (code):** ebeda72 — "Describe the feeders in the README, and what is still open in the design"

### What I did

- Copied the user's saved data (version 1) to a temporary folder, and opened the copy with the new app.
- Clicked "Find the printer…" and opened the print dialog for four sheets. "Print" inside the dialog was never clicked.
- README: a table of the feeders. Design: what is open.

### Why

The fake printer only says what we told it to say. Only the real one shows if its answer is understood.

### What worked

| Sheet | "On the printer" | Warning |
|---|---|---|
| 4×6 Premium Glossy, rear feeder | Letter, luster | yes |
| 4×6 Premium Glossy, cassette 1 | 4×6, photo paper | none |
| Letter Premium Glossy, cassette 2 | Letter, plain paper | yes |
| Letter Canon Luster, rear feeder | Letter, luster | none |

- The printer answered in about 0.8 seconds each time.
- The copy was saved as version 2, with both cassettes. The checksum of the user's own file was the same before and after.
- No errors in the console of the window.

### What didn't work

- The first run stopped at `page.click: Timeout 15000ms exceeded … waiting for locator('#printBtn') … element is not enabled`.
  The script had chosen Epson Premium Luster. The direct route does not know that paper, so "Print…" is off. This is an old
  rule and right. The second run used Canon Luster.

### What I learned

- The two papers that are set now, luster (rear) and plain (cassette 2), are just those that the direct route has no own
  setting for. Cassette 1 is the only feeder whose paper fits an Epson paper of the app.

### What was tricky to build

- Nothing.

### What warrants a second pair of eyes

- What the printer does with a glossy job for a cassette that is set to plain paper is not known. It may wait at its
  screen, which is broken. So a test of cassette 2 should not be such a job.

### What should be done in the future

- Phase 6: one sheet from cassette 1, 4×6 Premium Glossy. It fits what is set.
- Cassette 2: first add plain paper to the app, or put in other paper and set it on the printer.
- After an update, `npm run build` is needed and not only `npm start`: `npm start` does not build the Go program. An old Go
  program refuses the new jobs with a message about an unknown field. It does not print them wrongly.

### Code review instructions

- All changes: `git diff 9666350..feeders -- proofsheet`.
- Run the app, click "Find the printer…", and compare the list with the printer's own settings.

### Technical details

- Branch `feeders`, from `linux-first-run`. Not pushed.
- Printer: ET-8550, firmware 05.55.OP09QA.
