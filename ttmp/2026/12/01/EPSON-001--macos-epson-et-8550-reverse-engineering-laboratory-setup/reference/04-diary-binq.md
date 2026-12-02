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

Looking for one mistake turned up four more of the same kind. All are fixed:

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
