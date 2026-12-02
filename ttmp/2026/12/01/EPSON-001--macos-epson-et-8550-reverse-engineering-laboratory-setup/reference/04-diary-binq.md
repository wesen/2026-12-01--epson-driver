---
Title: binq Diary
Ticket: EPSON-001
Status: active
Topics:
    - reverse-engineering
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://tests/test_binq_assumptions.py
      Note: Programs that break binq's assumptions
ExternalSources: []
Summary: Work on binq after the main diary's Step 160, done by a background agent.
LastUpdated: 2026-12-02T18:00:00-05:00
WhatFor: ""
WhenToUse: ""
---


# binq Diary

This diary continues the [main diary](01-diary.md) after Step 160, for binq only.
A background agent works on binq while the main session works on printing.

## Step B1: Stop wrong answers about local variables

binq could be wrong about a local variable that a pointer also reaches. It now
says "unknown" in those cases. No Epson result changed.

### Prompt Context

**User prompt (verbatim):** "i guess it would be best to then have the binq subagent and the printing agent as main, so i can interact with it more easily?"

**Assistant interpretation:** Work on binq in the background. First fix the wrong
answer found in Step 160.

**Inferred user intent:** Trust binq's answers without watching its work.

### What I did

- A write through a pointer now makes a local variable unknown, if the pointer may
  reach it.
- Added `tests/test_binq_assumptions.py`: 11 small functions, compiled for two
  processors and up to three optimization levels, then run and compared with binq.

**Commit:** the commit that adds this entry

### Why

binq promises never to guess.

### What worked

| Check | Result |
|---|---|
| Output of all 31 scripts, before and after | Identical |
| 14,221 functions in three Epson programs | All analyzed, none failed |
| Full test suite | 464 passed |

So no script's output depended on the old behavior.

### What didn't work

Looking for one mistake turned up three more of the same kind. All four are fixed:

| Case | Real | binq said before |
|---|---|---|
| Write to a local variable through a saved pointer | 5 | 7 |
| Read a local variable through a saved pointer, twice | 1 | 0 |
| Read an item of a local array by index, twice | 7 | 0 |
| Read memory in two turns of a loop | 1 | 0 |

I also fixed two cases that I found by reading the code, without a test:
an address that passes through an instruction binq can't translate, and an
untranslated instruction that writes memory.

- My first loop fix did nothing, because the instruction translator overwrote the
  mark that tells loop turns apart.
- One test failed because the compiler joined addresses with `orr`, not `add`.

### What I learned

A12 (a call doesn't keep the address of a plain number) can't be dropped. A strict
version made scripts 26, 29 and 48 fail, and 39 lose its three copies. Every later
call could then change every earlier result.

### What was tricky to build

Keeping useful answers. Pointers that come from the caller, from fixed addresses or
from memory read before any change can't reach a local variable, so they don't
count.

### What warrants a second pair of eyes

`outside()` in `tools/binqlib/state.py` decides which pointers can't reach a local
variable.

### What should be done in the future

Nothing for this step. A11 and A12 stay listed, and tests show they can be broken.

### Code review instructions

Start with `outside()` and `State.store()` in `tools/binqlib/state.py`, then run
`.venv/bin/python -m pytest -q tests/test_binq_assumptions.py`.

### Technical details

A13 now says only: an index stays inside its array.

## Step B2: Read chained pointers, test Epson's program, show plans

binq can now read programs that use chained pointers. Two smaller gaps are closed
too.

### Prompt Context

**User prompt (verbatim):** See Step B1.

**Assistant interpretation:** Close the gaps listed in spec section 16.

**Inferred user intent:** Friends can try binq on their own programs.

### What I did

- Added `tools/binqlib/chained.py`. It reads pointer formats 1, 2, 6 and 12, the
  only ones found in this Mac's apps and commands. Others still give an error.
- Added `tests/test_binq_chained.py`, which compares with Apple's `dyld_info`.
- Added `tests/test_binq_oracle.py` for scripts 31, 40 and 49–52. It runs only with
  `BINQ_ORACLE=1`, because it starts Epson's program.
- Added `binq.py plan`, which shows what a script would ask without running it.

**Commit:** the commit that adds this entry

### Why

Almost all of macOS's own commands use chained pointers.

### What worked

| Check | Result |
|---|---|
| Pointers in macOS commands, 1,817 program versions | 1,436,163 pointers, 0 different |
| Pointers in 11 chosen programs, 16 versions | 279,518 pointers, 0 different |
| README example without the special build option | Right answer |
| Functions of `ls`, `ssh` and `file` | None failed |
| Tests that run Epson's program | 7 passed |
| Full suite | 482 passed, 7 skipped |

### What didn't work

- Four macOS commands seemed to differ. They hold an arm64 and an arm64e version,
  and I compared one with the other. The corrected check found no difference.
- `/bin/ls` (Intel) crashed the analysis when a branch led to unreadable code. Fixed.
- I expected script 40's setting to stick. Epson's engine answers color type 0 even
  when 2 was chosen: both its answers are identical. Python gets the same.
- Only 12 of the 31 scripts can show a plan. The others need a result midway.

### What I learned

LIEF's targets for arm64e pointers can't be used as they are. They still contain
other bits, as in `0x2000049f3`.

### What was tricky to build

Each pointer format packs its bits differently. Comparing with Apple's tool found
no mistake in them.

### What warrants a second pair of eyes

If a file holds both arm64 and arm64e, binq uses the first of the two.

### What should be done in the future

Script 31's paper question still fails, in Python too.

### Code review instructions

Run `.venv/bin/python -m pytest -q tests/test_binq_chained.py tests/test_binq_plan.py`.

### Technical details

Epson's settings questions ran a few times during this work. They name a print
queue, `EPSON_ET_8550_Series`, which an earlier check did not find on this Mac. No
print job was sent.

## Step B3: Bring the documents up to date

### Prompt Context

**User prompt (verbatim):** See Step B1.

**Assistant interpretation:** Make the spec, design, guide and README match the
program.

**Inferred user intent:** Friends read these documents.

### What I did

- Spec: sections 4.4, 12, 13, 15 and 16.
- Implementation design: files, nodes, requests, memory, loops, tests and risks.
- Guide: section 19 is now a complete list of methods and options.
- README: the example no longer needs a special build option.

**Commit:** the commit that adds this entry

### Why

The README said that the design was out of date.

### What worked

| Check | Result |
|---|---|
| Guide examples | 23 of 23 give the printed result |
| README example, run from its own text | Right answer |
| Links between the documents | None missing |
| Emulator run, repeated | Same numbers as in Step 160 |

### What didn't work

My check of section 19 reported ten methods as missing. They exist. The check could
not read how three parts are written in the code. I confirmed those by reading.

### What I learned

The design said that a match inside a choice of values carries a warning. No code
does that. The design now says so.

### What was tricky to build

Nothing.

### What warrants a second pair of eyes

A `contains` pattern may match on some paths only, without a warning.

### What should be done in the future

See spec section 16.

### Code review instructions

Read spec sections 4.4, 15 and 16.

### Technical details

None.

## Step B4: Correct the note about script 31

Script 31's paper question works. The spec still said that it fails.

### Prompt Context

**User prompt (verbatim):** See Step B1.

**Assistant interpretation:** Fix the open issues of binq. First correct this note.

**Inferred user intent:** The documents should say what is true today.

### What I did

- Corrected the row about script 31 in spec section 13.
- Ran the script with `--allow oracle --param media=12`.

**Commit:** the commit that adds this entry

### Why

The question works now that the Mac's printer entry `EPSON_ET_8550_Series` uses
Epson's driver again. The main session changed it back.

### What worked

The script ended without an error. For paper 12 it answered with the profile name
`EPSON ET-8550 L8180 Series Matte`.

### What didn't work

Nothing. But the test of script 31 asks no paper question, so no test covers this.

### What I learned

The answer depends on a setting of this Mac, not only on program files.

### What was tricky to build

Nothing.

### What warrants a second pair of eyes

Nothing.

### What should be done in the future

Nothing.

### Code review instructions

Read the row about script 31 in spec section 13.

### Technical details

Before any change I ran all 31 scripts and kept their output, to compare later. The
tests gave 469 passed, 12 failed and 8 skipped. All 12 failures are printing tests.
They need Epson's Linux sources, which a new worktree doesn't have. I tried to copy
the sources in. That command was refused, so I left it.
