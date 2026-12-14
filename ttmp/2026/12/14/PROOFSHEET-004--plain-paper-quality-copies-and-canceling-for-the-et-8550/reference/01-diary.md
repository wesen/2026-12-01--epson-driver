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
