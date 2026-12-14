---
Title: Diary
Ticket: PROOFSHEET-004
Status: active
Topics:
    - printing
    - frontend
    - backend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: How plain paper, quality, copies and canceling were added to the direct ET-8550 connection
LastUpdated: 2026-12-14T17:07:14.107645708-05:00
WhatFor: What was done, what failed, and why things are as they are
WhenToUse: When continuing or reviewing this ticket
---

# Diary

## Goal

Add plain paper, a choice of quality, copies and canceling to the direct connection to the ET-8550. Write down what failed
too.

## Step 1: Facts, design and roadmap

The user wants four missing things in the app, and the others in a list. I first collected what is known: from Epson's
Linux driver, run without a network, from the diary of EPSON-001, and from the printer itself, by questions that do not
print.

The most important find is old: of three plain paper jobs in EPSON-001, the two that were just as Epson's filter writes
them came out. The third had our extra commands, and no sheet came out. So plain paper goes out in Epson's form. The design
document and `proofsheet/ROADMAP.md` are written. No program code yet.

### Prompt Context

**User prompts (verbatim):** "what if i just want to print to plain paper? do I have a choce for that?", then "ok how do we
add it though? What other features like that are missing?", then "ok, add plain paper, cancel, quality level, copyies.
Creaet a new docmgr for that and commit at appropriate intervals and keep a detailed diary as you work (using the diary
format from the skill)", and while I was reading code: "add the other ones to a ROADMAP.md or so"

**Assistant interpretation:** Build the four small things from my list in a ticket of its own. Put the larger ones into a
roadmap file. Commit in steps and keep this diary.

**Inferred user intent:** Print everyday pages and photos from Proofsheet without another program, and not lose sight of
what is missing.

**Commit (code):** 367236b — "Design plain paper, quality, copies and canceling, and list what is still missing"

### What I did

- Ran Epson's filter in its container for 17 combinations of paper and quality, and for jobs of one, two and three pages.
- Read `src/filter.c` and `src/wrapper.c` for copies, and the printer's driver file for the names of the levels.
- Read the steps about plain paper, quality and canceling in the diary of EPSON-001.
- Asked the printer with Validate-Job if it takes a job name, and for its list of jobs. Neither prints.
- Wrote the design, the tasks and the roadmap.
- The user's Proofsheet window is open. So I work in a second working copy (`git worktree`, branch `print-choices`). The
  files that the open window uses are not touched.

### Why

The four things all change what is sent to the printer, and a wrong job costs paper. Facts first is cheaper.

### What worked

- Between quality levels, only one byte of a job differs (position 127). Between papers, only the one before it (126).
- Pages of one job differ in the byte of `p-setn`, which says how many pages follow.
- The printer: `successful-ok` for a job with the name "Proofsheet 0123456789abcdef", and no waiting jobs.

### What didn't work

- `grep -rn "quality" proofsheet/src --include=*.ts` gave `no matches found: --include=*.ts`: zsh wants the pattern in quotes.
- A Python check of the driver file had `SyntaxError: invalid syntax` (an unfinished condition). Written again, shorter.
- I cited "Step 177" for Epson's rule about Advanced B&W on plain paper. The right one is Step 174. Corrected before the
  commit, after looking up every cited step.
- `rmdir` for the empty folders of the ticket was refused by the safety check of my tools, because the path was a variable.
  It was not needed: git does not keep empty folders.

### What I learned

- Epson's names differ per paper. Byte 2 is "High" for glossy paper, but "Best Quality" for plain paper. The app's jobs of
  today are "High" by Epson's names for every paper that has a choice. So `high` as the normal level changes no job.
- Epson's driver repeats pages for copies (`cupsManualCopies: True`).
- The number of a job is known only after all its data is sent. To cancel before that, the job must be found by a name.

### What was tricky to build

- To find out what is known about canceling while data is on its way. The answer was in Steps 133 and 134: the printer
  accepts it, but the connection can stay open.

### What warrants a second pair of eyes

- D1 of the design: plain paper without our extra commands. The reason is three printed jobs, and Advanced B&W was in the
  one that failed. The extra commands alone may be harmless. They were never tried alone on plain paper.

### What should be done in the future

- Phases 1 to 5 of the tasks. Phase 6 uses paper and waits for the user.

### Code review instructions

- Read the design, part 3 (what we know) and part 4 (decisions).

### Technical details

- `q-setq` starts with the number of the paper, then the quality: `00 01 …` is plain paper, High.
- `p-setn` in Epson's driver: 0 for the last page, 1 for the one before, 2 for all others.

## Step 2: The Go program builds plain paper jobs, levels and copies

The Go program now builds jobs for plain paper, for every quality level that Epson has, and for 1 to 99 copies. 41 complete
jobs are equal to what Epson's whole Linux driver makes, byte for byte. This time the whole driver ran in the container,
from a CUPS page to the finished job, and not only its last part.

Jobs without a new choice did not change. I built all 207 combinations of paper, size, feeder and color or B&W that were
possible before, with the old and the new code, and the checksums are the same.

### Prompt Context

**User prompt (verbatim):** same as Step 1

**Assistant interpretation:** Phase 1 of the tasks.

**Inferred user intent:** Same as Step 1.

**Commit (code):** 53b64ea — "Build jobs for plain paper, with a quality level and copies, checked against Epson's whole driver"

### What I did

- `scripts/01-make-job-hashes.py`: a small C program writes CUPS pages, Epson's wrapper and filter turn them into jobs. Only
  checksums are kept, in `backend/escpr/testdata/choices.json`.
- `escpr/settings.go`: each paper has its levels. `plain` has the mark `asFilter`: none of our extra commands.
- `escpr/job.go`: a job comes in parts. Copies use the same picture in memory.
- `printing.go`: compares the printed pages with the copies. More pages get more time.

### Why

Copies are decided in Epson's wrapper, not in its filter. I had read that code, but reading is not running.

### What worked

| Check | Result |
|---|---|
| New jobs against Epson's driver | 41 of 41 equal |
| Marks of 5 copies from Epson's driver | 2, 2, 2, 1, 0, as read in the source |
| Old combinations, old code against new code | 207 of 207 equal |
| All Go tests | pass |

### What didn't work

- The first run of Epson's whole driver gave 410,801 bytes for a job that its filter alone makes with 408,753. Cause: the
  driver file says `ESCPRCompression: 3, 16`, which is Epson's closed packing. The script now changes this line in its
  copy to the packing of the app (RLE).
- That showed a gap in my design. The two plain sheets of EPSON-001 used Epson's packing, because script 22 has 3 as its
  normal value. I had written "known to come out" for our form. The design now says what was printed and what was not.
- `TestLevelAndCopiesMustBeSet` failed once: `plain: Epson does not allow Advanced B&W on this paper`. The code was right,
  my test looked for the word "plain".

### What I learned

- RLE was printed on this printer, on Matte (PROOFSHEET-002, Step 8). Plain paper without extra commands was printed with the
  other packing. Both together were not.
- The printer takes the data about as fast as it prints. So the time limit for sending must grow with the copies.

### What was tricky to build

- Epson's wrapper asks CUPS for the driver file of a queue. There is no CUPS in the container. It also looks in the folder
  `CUPS_SERVERROOT/ppd`, and the name of the queue is the name by which the program was started (`exec -a`).

### What warrants a second pair of eyes

- `Job.parts`: the end of a page and the start of the next one are in one part.
- Plain paper uses the number of the Linux driver. The number of Epson's Mac driver is not known.

### What should be done in the future

- Phase 2: canceling.

### Code review instructions

- `escpr/job.go` from `Build` to `startPage`, then `escpr/choices_test.go`.
- `cd proofsheet/backend && go test ./escpr ./printing`

### Technical details

- Levels: `standard`, `high`, `best`. Bytes 1, 2 for most papers; 0, 1, 2 for plain and Ultra Glossy; only 2 for Velvet.
- Time limits for each page: 15 minutes for sending, 5 minutes for watching afterwards.

## Step 3: The Go program cancels a job and lists the waiting ones

A print can now be canceled at every moment: before anything is sent, while its data is on its way, and while the printer
works on it. The answer says what the printer reports, and does not promise that nothing was printed when this is not
known. There is also a list of all jobs that wait at the printer, and each can be canceled.

Every job now has a name of its own, such as "Proofsheet 81a020cc". By this name the program finds its job in the list
while the number is not known yet. A job of someone else is never taken for ours.

### Prompt Context

**User prompt (verbatim):** same as Step 1

**Assistant interpretation:** Phase 2 of the tasks.

**Inferred user intent:** Same as Step 1. This printer's screen is broken, so a stuck job needs another way out.

**Commit (code):** 2be39f6 — "Cancel a job at every moment, and list the jobs that wait at the printer"

### What I did

- `ipp/message.go`, `ipp/client.go`: Cancel-Job, Get-Jobs, job names, answers with several jobs.
- `printing/printing.go`: `Expect` and `Cancel` for a print, `alongside` while data is sent, `watch` afterwards, `Jobs` and
  `CancelJob` for the list. New result `canceled` with the number of printed pages.
- `server/server.go`: `/api/print/cancel`, `/api/printer/jobs`, `/api/printer/cancel-job`.
- The fake printer reads a job slowly, lists it, and takes a cancel in the middle of it. Like the real one, it can leave
  the connection open afterwards.
- Asked the real printer to cancel job 17, which ended long ago, and job 987654, which never existed.

### Why

In EPSON-001, Step 133, the connection stayed open after a cancel. So the program must stop sending by itself, but only
after the printer has taken the cancel. What it does with half a job is not known.

### What worked

| Question to the real printer | Answer |
|---|---|
| Cancel a job that has ended, by its number | `client-error-not-possible` |
| Cancel a number that does not exist | `client-error-not-found` |

- 14 moments and troubles of canceling are tested, also with the race detector, 12 times in a row.
- I broke the code in two ways to see if the tests notice. Without stopping to send: `went on sending for 5.6s`. Without
  comparing the name: `canceled: [5]`, the job of someone else. Both tests failed, as they should.
- 1,010,611 random answers did not crash the decoder.

### What didn't work

- `go vet`: `invalid operation: cannot call pages (variable of type int): int is not a function`. A new helper had the name
  of a return value. Now `pagesOf`.
- `TestCanceledAtThePrinter` failed once with `The printer says the job is complete, but it reports no page`. My test
  canceled "at the printer" before the fake printer had read the start of the job. Now it waits for half of the data.
- My first test for the open connection could not fail, because the fake printer answered in the end anyway. It now stays
  silent until the sender gives up.

### What I learned

- With several copies, the first pages are printed while the others are still on their way. So the number of printed pages
  is now also asked for while sending.
- The printer's job numbers begin again when it is switched on. So a cancel from the list also compares the name.

### What was tricky to build

- The end of the sending and the cancel can happen at the same moment. The cancel request is not stopped when the sending
  ends. Otherwise nobody would know if the printer took it. The sender waits for its answer.
- The questions before a job end at once when the user cancels. Nothing after that does.

### What warrants a second pair of eyes

- `send`, `alongside` and `watch` in `printing/printing.go`, for two things at the same time.
- While data is on its way, the program now asks the printer for its state every 2 seconds. EPSON-001 did this too, in script 53,
  every few seconds. The app did not do it before.
- Not known: if the real printer shows our job name in its list while data is on its way. If not, the job is canceled by
  its number after all data is sent, which takes longer.

### What should be done in the future

- Phase 3: plain paper, quality and copies in the app.
- One real cancel, when the user agrees to lose a sheet.

### Code review instructions

- `printing/cancel_test.go` first: the table says what should happen when.
- `cd proofsheet/backend && go test -race ./printing ./server`

### Technical details

- A print that is canceled after k pages has the state `canceled` and `pages: k`.
- When the number of pages is not told, the state is `unclear`.
- After a cancel the job is watched for 5 more minutes.

## Step 4: The app offers plain paper, quality and copies

In the app there is now a paper "Plain paper", a choice of quality in the panel "Print job", and a field for copies in the
print dialog. What is chosen is in the job and in the history. Data that was saved before gets plain paper once.

Without a new choice everything is as before: quality High and one copy. If a paper does not have the chosen level, High
is shown, printed and written down.

### Prompt Context

**User prompt (verbatim):** same as Step 1

**Assistant interpretation:** Phase 3 of the tasks.

**Inferred user intent:** Same as Step 1.

**Commit (code):** da6f518 — "Offer plain paper, quality levels and copies for the direct ET-8550 connection"

### What I did

- `shared/catalog.ts`: `EPSON_LEVELS`, `levelOf`, `PAPER_NAMES` with plain, `PYTHON_PAPERS` without it.
- `shared/defaults.ts`, `shared/loaded.ts`: the paper, and that it fits what the printer calls "stationery".
- `store/saved.ts`: version 3 of the saved data.
- `modules/print.tsx`, `dialogs/print.tsx`, `modules/history.tsx`, `store/thunks/print.ts`: the choices and the record.
- `main/print/epson.ts`: the older Python tools refuse plain paper, other levels and copies.
- `styles.css`: buttons in a group are now as wide as their text.

### Why

The level is a new setting and not the old "Quality" (High, Max). The old one belongs to system print queues, and it is in
every saved sheet with the value Max. Reading Max as "Best" would have changed what existing sheets print.

### What worked

| Check | Result |
|---|---|
| Typecheck | pass |
| Unit tests | 106 pass, 4 skipped |
| Printing tests with the fake printer | 10 of 12 pass |

- The app and the Go program allow the same combinations. Both tests read the file that was made with Epson's driver.
- In the job for 3 copies of plain Letter from cassette 2 with Standard: feeder 2, paper 0, quality 0, pages 2, 1, 0.

### What didn't work

- The 2 tests that fail are the same ones that failed on this computer before this ticket: "the card shows each step while
  a page is printed" (`Expected: > 5, Received: 1`) and "without the Go program the app says so and ends"
  (`Expected: 1, Received: null`). See PROOFSHEET-003.
- I first put `level: 'high'` into the starting values of every sheet. Then `a saved workspace reads back the same` failed,
  because reading added the level to older sheets. Now a missing level simply means High, and nothing is added.
- `expected 3 to be 2`: a test had the number of the saved version written in. It now uses the constant.
- On a screenshot the button "Standard" was cut off ("Standar"). "Proofsheet" had the same problem before ("Proofsh").

### What I learned

- The text in the panel was wrong before: it said that all choices below apply only to saved files. Sharpening is also used
  for the direct route. Only the resolution is not.
- The setting High or Max of system print queues changes nothing but the history. It is in the roadmap now.

### What was tricky to build

- Saved data: plain paper must be added once, after the other Epson papers, and never again when the user deletes it. The
  version number decides, not if the paper is missing.

### What warrants a second pair of eyes

- `withPlain` in `store/saved.ts`. An app from before this change refuses the new data. That is on purpose: it would print
  everything with High and one copy.
- Letterhead and thin paper no longer count as plain paper when the app compares with what is set on the printer.

### What should be done in the future

- Phase 4: the Cancel button.
- Find out why the two old tests fail on Linux.

### Code review instructions

- `tests/unit/choices.test.ts`, then `levelOf` in `shared/catalog.ts` and where it is used.
- `npx playwright test tests/e2e/builtin.spec.ts -g "plain paper"`

### Technical details

- The time that a sheet will take is now taken from the last job with the same quality and number of copies.
