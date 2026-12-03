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
LastUpdated: 2026-12-02T19:00:00-05:00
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

## Step B5: Fingerprints that include the files

A changed program file now gives a different fingerprint.

### Prompt Context

**User prompt (verbatim):** See Step B1.

**Assistant interpretation:** Put every file's SHA-256 code into the fingerprint.

**Inferred user intent:** The same fingerprint should mean the same question about the same files.

### What I did

- The fingerprint covers the plan, the engine version and every file the plan reads.
- A question to Epson's program includes the SHA-256 code of that program.
- Added three tests in `tests/test_binq_api.py`.

**Commit:** 511682f

### Why

Saved answers (Step B8) need a key that changes when a file changes.

### What worked

All 25 script outputs that don't ask Epson's program stayed the same.

### What didn't work

Nothing.

### What I learned

A plan that chooses a file while it runs can't have a fingerprint. It gets an error.

### What was tricky to build

A list of files (`doc.list`) has no contents. Its list of names is used instead.

### What warrants a second pair of eyes

`READS` in `engine.py` must name every operation that reads a file.

### What should be done in the future

Nothing.

### Code review instructions

Read `sources()` and `fingerprint()` in `engine.py`.

### Technical details

A file that is already open counts as it was when it was opened.

## Step B6: Check called functions, mark unchecked calls, strict mode

binq now looks into called functions to see what they do with a pointer. Where it
can't, the answer says so.

### Prompt Context

**User prompt (verbatim):** See Step B1.

**Assistant interpretation:** Check A11 and A12 where the called code is visible. Never
say "safe" without proof. Mark the rest, and add a mode that refuses unmarked trust.

**Inferred user intent:** No quiet wrong answers.

### What I did

- `callee.py` follows a called function and everything it calls.
- `ctypes_.py` no longer guesses which register an argument gets.
- The state remembers which calls could not be checked, and which answers rely on them.
- Verdicts, claim steps and `.why()` name those calls. `.strict()` and `--strict` make
  such answers `unknown`.
- Added `tests/test_binq_calls.py`: 36 small functions, four optimization levels, two
  processors, once with the called code in the same file and once in another file.
- Added assumption A14 to the list. It was used before, but not written down.
- 256-bit x86 registers no longer leave an old value in the 128-bit register.

**Commits:** ac4f1d5, b48cda3, 41e2927, dc71a2c

### Why

Two known programs got the answer 7 when the real results were 9 and 5.

### What worked

- Both programs now give `unknown` when the called code is in the same file.
- The case where a function two levels down keeps the pointer gives `unknown`. The safe
  and the recursive cases stay exact.
- In the emulator, 8,113 runs to the end in five open-source libraries showed 0 wrong
  predictions. With false predictions on purpose, the same test found 540 in 20 seconds.
- Only one of the 25 compared script outputs changed. Script 48's verdict now has a
  `not_checked` list.

### What didn't work

- My first version of the marking covered only the variable whose address was given
  away. A test with a write *before* the variable got a wrong, unmarked answer. Now any
  local variable is in doubt after such a call.
- The marking missed values that a script takes out with `run()`. Strict mode stopped
  nine scripts, but only five had a note. That difference showed the gap. Now both lists
  are the same nine: 16, 26, 27, 29, 32, 39, 47, 48 and 53.
- One function in `ECXVp` took 76 seconds and never settled. Letting each block's
  incoming state only grow brought it to under 3.
- Letting every variable run to the end of the stack frame would remove A14. It made
  script 29 lose a result, so I dropped the idea.
- A command was refused because it was too long to check. I used the file tools instead.

### What I learned

- C++ names say less than they seem to. `namespace::f(int const*, int*)` looks like a
  method, and the missing `this` shifts every argument. One of Epson's functions
  (`CPrintSettingUtilities::GetSInt32FromDict`) was misread that way.
- Most unchecked calls end in two places: Apple's `CFNumberGetValue` and calls through
  pointers.

### What was tricky to build

A pointer can hide: in a structure on the stack, in a vector register, in an argument on
the stack, or as a number. Each of these must end in "can't tell", never in "safe".

### What warrants a second pair of eyes

- `Track.store`, `One.call` and `merge` in `callee.py`.
- `State.rely` and `is_fresh` in `state.py`: they decide what is marked.
- "Unsafe" can be a false alarm. `ColorChange::GetAppliedABWPColorImpl` looks like one.

### What should be done in the future

- Look into other files, such as Apple's libraries.
- Compare x86_64 libraries with the emulator. Only small x86_64 programs were compared.

### Code review instructions

Start with the list of values at the top of `callee.py`. Then read the tests
`test_never_a_wrong_number` and `test_a_wrong_number_is_always_marked`.

### Technical details

Distinct calls in 23 scripts: A11 has 10 checked, 4 unsafe and 29 not checked. A12 has 5
checked, 2 unsafe and 56 not checked. One more, about the register for large results, is
not checked. Before this step, 126 calls were trusted without a check. That count used
other rules, so the two can't be subtracted.

The emulator ran only open-source libraries and my own programs. Epson's code was only
read, because the rules allow running it only through the existing tests.

## Step B7: A "derived, not typed" test

Changing one constant in a copy of a program changes exactly the right answer.

### Prompt Context

**User prompt (verbatim):** See Step B1.

**Assistant interpretation:** Prove that the scripts' answers come from the program.

**Inferred user intent:** Trust the ports more than by reading them.

### What I did

- `test_answers_are_derived` makes 21 changes and compares *all* changed values.
- `test_grayscale_proof_is_derived` changes 59% green to 60% in a copy, and the proof
  of script 49 becomes "no".
- Three changes in settings files were there already. The one for script 26 also allowed
  a failure. It now expects the new answer.

**Commit:** 2e04d45, and 21bf7e5 for script 26

### Why

This was checked only by reading before.

### What worked

25 changes in 21 scripts. Every changed answer was the expected one, and nothing else
changed. (For script 48, details of the counterexample are not compared.)

### What didn't work

Ten scripts can't be covered: 32 and 36 list names only. 34, 35 and 37 read no program.
31, 40, 50, 51 and 52 ask Epson's program, which must run unchanged.

### What I learned

One constant can move several answers. Changing the length of a command also moves the
offsets of three fields, and the script follows.

### What was tricky to build

Nothing. The helper that damages a copy already existed.

### What warrants a second pair of eyes

Nothing.

### What should be done in the future

Nothing.

### Code review instructions

Read the `DERIVED` table in `tests/test_binq_ports.py`.

### Technical details

All changes are made in temporary folders. Installed files are only read.

## Step B8: Saved answers between runs

`binq.py run` keeps answers in `.binq-cache/` and uses them again when nothing changed.

### Prompt Context

**User prompt (verbatim):** See Step B1.

**Assistant interpretation:** Save answers on disk. Never use a stale or damaged one.

**Inferred user intent:** Faster runs without any risk of old answers.

### What I did

- Added `cache.py`, `--no-cache`, `BINQ_CACHE` and `binq.py cache`.
- Added `tests/test_binq_cache.py` with 38 tests.
- All other tests run with saving turned off.

**Commit:** e7cd0c8

### Why

The same questions were worked out again in every run.

### What worked

25 script outputs are the same without saved answers, when filling the folder, and when
using it. The 31 scripts took 5.2 seconds without saved answers and 3.4 with them. Six of
these scripts stop early, because they may not ask Epson's program.

### What didn't work

The gain is smaller than hoped. Much of the time is start-up and hashing.

### What I learned

The answer also depends on time: the solver may run out of it. Such answers are never
saved.

### What was tricky to build

A file can change between working out the key and reading it. So the files are hashed
again afterwards, and the hashes that the engine saw must match too.

### What warrants a second pair of eyes

`Cache.key` and `Host.unchanged`.

### What should be done in the future

Old records are never removed, except with `binq.py cache --clear`.

### Code review instructions

Read `cache.py`, then the "stale" and "corrupt" parts of the tests.

### Technical details

The source hash covers every `.py` file in `tools/` and `tools/binqlib/`, and the
JavaScript file. So a change to a printing tool also makes old answers unused. That is
more careful than needed.

## Step B9: Bring the documents up to date

### Prompt Context

**User prompt (verbatim):** See Step B1.

**Assistant interpretation:** Update the spec, design, guide and README.

**Inferred user intent:** The documents should say what is true today.

### What I did

- Spec: sections 4.2, 4.4, 4.5, 12, 13, 15 and 16.
- Design: files, checking called functions, marking, saved answers, tests, risks.
- Guide: `not_checked`, strict mode and the new options. One new example, "strict".
- README: what is checked, the new flags and the limits.

**Commit:** 21bf7e5, and the commit that adds this entry

### Why

They described the old state.

### What worked

All 24 guide examples run in the tests and give the printed results.

### What didn't work

My first example for `.strict()` did not turn into `unknown`, because it asked for
something that needs no unchecked call. I ran it before keeping it, and replaced it.

### What I learned

Nothing new.

### What was tricky to build

Nothing.

### What warrants a second pair of eyes

The table of known ways to get a wrong answer, in spec section 16.

### What should be done in the future

See spec section 16.

### Code review instructions

Read spec sections 4.4 and 16.

### Technical details

Six scripts were not compared again: 31, 40 and 49 to 52. They ask Epson's program, and
Epson Print Layout was open each time I looked. Early on, script 40's output
changed between two runs because the app had saved its settings in between. Our code
reads no program file for that script.
