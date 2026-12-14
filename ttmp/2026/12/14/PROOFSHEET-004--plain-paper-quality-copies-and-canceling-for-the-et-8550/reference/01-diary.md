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
