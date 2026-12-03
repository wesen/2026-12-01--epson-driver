---
Title: binq Spec — Scriptable Binary Analysis in JavaScript
Ticket: EPSON-001
Status: active
Topics:
    - printing
    - reverse-engineering
    - macos
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://tools/binq.py
      Note: Command line entry point
ExternalSources: []
Summary: What binq is, how its parts fit together, and which answers it is allowed to give.
LastUpdated: 2026-12-02T14:04:58.716409-05:00
WhatFor: ""
WhenToUse: ""
---


# binq Spec

**binq** lets you ask questions about compiled programs in short JavaScript
scripts. Python does the analysis. JavaScript describes the question.

This document says what binq does and which answers it may give. It was revised
after the implementation, so it describes the real program. Section 16 lists what
is missing or weaker than first planned. The [guide](../reference/03-binq-guide-runnable-examples-and-results.md)
shows how to use it, with results copied from real runs.

## 1. The problem

The ticket had 30 analysis scripts: 3,094 lines of Python with 68 text
searches. Most of them do the same thing:

1. Print a program's machine code as text.
2. Cut out one function with a text search.
3. Check that certain pieces of text appear in it.
4. Print facts that a person worked out by hand.

This has four weaknesses.

| Weakness | Example |
|---|---|
| **Tied to one compiler's choices** | `mov w1, #0x12` stops matching if another register is used |
| **Proves presence, not connection** | "`ColorID`" and "`cmp #3`" both appear, so we assume one tests the other |
| **Copied code** | Ten scripts have their own "find the function" helper |
| **Conclusions are typed in** | Script 48 checks a hash, then prints a table a person wrote |

binq should **compute** the answer, and say how sure it is.

## 2. The main idea

```text
 script (JavaScript)          engine (Python)
 -------------------          -----------------------------------------
 describe a question   --->   read the file
 (nothing runs yet)           decode instructions
                              translate them into simple steps
                              work out where every value came from
 receive the answer    <---   match the question against those values
```

Five rules follow from this:

1. **Match meaning, not text.** A pattern says "a call to `SetData` whose second
   argument is 3". It never mentions registers.
2. **Describe first, run later.** Building a question has no side effects. The
   result is plain data (a *plan*) that can be printed and saved.
3. **Never guess.** If the engine can't tell, the answer is `unknown`, with a reason.
   What it takes for granted is listed in section 4.4.
4. **Small parts that combine.** One pattern language works for calls, stores,
   guards and tables, on both ARM and Intel code.
5. **Evidence travels with the answer.** Every answer can list its files, their
   fingerprints, code addresses and assumptions.

## 3. The core grammar

A grammar is a set of parts and the ways they may be joined.

```text
bin(path) --.arch()--> Binary
Binary    --.fn()----> Function      --.find(pattern)--> Matches
          --.cls()---> Class         --.summarize()----> Summary
          --.data()--> Data          --.strings()------> Rows
doc.*(path) ---------> Document      --.at()-----------> Document, Rows or value
Matches   --.select()> Rows          --.guard()--------> Conditions
Summary   --.over()--> Rows          --.equals()-------> Verdict
Rows      --.where() .map() .join() .one() .expect() ---> Rows
claim()   --.step() .missing() .test() -----------------> Verdict
```

| Part | What it is |
|---|---|
| `Binary` | One processor version of a program file |
| `Function`, `Class`, `Data` | Things found inside it |
| `Document` | A settings file: plist, PPD, JSON, XML or plain text |
| `Pattern` | A shape to look for, with named holes |
| `Matches`, `Rows` | Lists of results |
| `Summary` | A function described as "these inputs give that output" |
| `Formula` | A calculation you write yourself |
| `Oracle` | A real program we can feed inputs and watch |
| `Claim` | A statement plus the evidence for it |
| `Codec`, `Stream` | A byte layout, and a file made of such commands |
| `Param` | A setting the person running the script may change |
| `Fragment` | A bundle of extra methods for any part |
| `Session` | A live device. Its steps happen immediately |

### When lambdas run

| Kind | When | Receives | Example |
|---|---|---|---|
| **Recorded** | Once, while building | Stand-in values that write down what you do | `rows.where(r => r.id.eq(18))` |
| **Live** | While running | Real values | `rows.map(live(r => r.name.toUpperCase()))` |
| **Session** | Immediately | Real values | `session(uri, p => p.status())` |

Recorded lambdas can be saved and compared. Live lambdas can do anything
JavaScript can, so a plan that contains one has no fingerprint (section 12).

JavaScript doesn't let us change what `+` or `if` mean. So recorded values use
methods (`.add()`, `.eq()`), and using `+` on one stops with an explanation.
`if (value)` cannot be caught. That is a known limit.

## 4. What the engine promises

The [implementation design](02-binq-implementation-design-quickjs-host-and-python-engine.md)
describes the parts. This section covers only what a script author must know.

### 4.1 Values

Every register and stack slot holds an **expression**, not text. For this ARM code:

```text
bl   CSettingManager::GetData      ; asks for "Cyan", writes to sp+12
ldr  w8, [sp, #12]
neg  w8, w8
and  w2, w8, #0xff
```

`w2` becomes `zext(trunc8(neg(out(GetData("Cyan"), 2))))`: the low byte of minus
the value that `GetData` wrote through its pointer. The same meaning on Intel
gives the same expression.

Leaf kinds:

| Leaf | Meaning |
|---|---|
| `const` | A known number |
| `arg(n)` | The value passed in as argument n |
| `load(address)` | A value read from memory |
| `result(call)` | What a call returned |
| `out(call, n)` | What a call wrote through pointer argument n |
| `phi` | One of several values, depending on the path taken |
| `unknown` | The engine couldn't work it out; it records why |

### 4.2 Two ways of looking at a function

**Flow** visits the whole function once and merges paths where they meet. It
handles loops and large functions. `find`, `strings`, `guard`, `never` and
`always` use it.

**Explore** follows each path separately and remembers the conditions along the
way. It gives exact input-to-output answers for small functions. `summarize` uses
it. It stops at a limit on paths, loop turns and steps. If it stops early, anything
that depends on the missing part is `unknown`.

Both answer questions about **one function at a time**. They look into called
functions for one purpose only: to check assumptions A11 and A12 (section 4.4).
Example: `outer()` calls `inner()`, and `inner()` calls `fill()`. Then
`outer.never(code.call('fill'))` is `yes`, because `outer` itself never calls it.

### 4.3 Being honest about what is certain

An instruction the lifter doesn't know becomes `unknown` for everything it may
change. Wrong answers are worse than missing ones.

| Answer | Meaning |
|---|---|
| `yes` | True, if the listed assumptions hold |
| `no` | False, with a counterexample or the missing piece |
| `unknown` | Not decided, with the reason |

| Basis | How it was reached | Strength |
|---|---|---|
| `proved` | Every possible input was covered, under the assumptions | 4 |
| `static` | Follows from the code, under the assumptions | 3 |
| `tested` | Held for every input tried | 2 |
| `observed` | Seen happening once, such as a print | 1 |
| `stated` | Someone wrote it down | 0 |

A claim is only as strong as its **weakest** step.

### 4.4 Assumptions

Code answers rest on these. `.why()` lists the ones that were used. They're
usually true. binq checks A11 and A12 where it can, and none of the others.

| Id | Assumption | Used for |
|---|---|---|
| A1 | Calls keep the registers that the platform rules say they keep | All code |
| A2 | A call writes only to stack variables whose address was given away | All code |
| A3 | A function's code lies between its symbol and the next function | All code |
| A4 | Read-only data doesn't change while running | All code |
| A5 | Paths after a thrown error are not followed | All code |
| A6 | Functions known to never return (such as `abort`) never return | All code |
| A7 | An input keeps its value while the function runs | Summaries that read an input late |
| A8 | The object really has the class whose method table was used | `resolve()` |
| A9 | The same call with the same arguments gives the same answer in both functions | `equals()` |
| A10 | The values given with `assume` hold | Summaries with `assume` |
| A11 | A call doesn't write through a `const` pointer | All code |
| A12 | A call given the address of a plain number writes only that number, and only during that call | All code |
| A13 | An index stays inside its array | All code |
| A14 | A call given the address of a variable changes only that variable. An address given to a call is the start of a variable | All code |

**If an assumption is false, an answer can be wrong.**

**Checking A11 and A12.** For each such call, binq looks at the called function and
everything that function calls. There are three results:

| Result | When | What binq does |
|---|---|---|
| Checked | Proved: it writes only what its type allows, and doesn't keep the pointer | Needs no assumption for this call |
| Unsafe | It may write more, or may keep the pointer | Anything it may change is `unknown` |
| Not checked | The code isn't in this file, the call goes through a pointer, or a limit was reached | Keeps the assumption, and says so |

"Checked" is always a proof. "Unsafe" can be a false alarm: it means that binq saw a
way, not that the way is ever taken.

Small test programs break A11 and A12 on purpose:

| Broken | Real result | Called code in the same file | Called code in another file |
|---|---|---|---|
| A11: the called function casts `const` away and writes | 9 | `unknown` | 7, marked "not checked" |
| A12: a call keeps the address, and a later call writes to it | 5 | `unknown` | 7, marked "not checked" |

**Not checked.** An answer that relies on such a call names it:

| Where | What it shows |
|---|---|
| A verdict or claim step | `not_checked: [...]`, only if there is something to show |
| `.why()` | `not_checked: [...]`, always |
| `binq.py run` | "Report 1 relies on the call to ...", as text beside the result |

A value taken out with `run()` is a plain JavaScript value. It no longer says where
it came from. So `binq.py run` lists those calls too, as "Report 1 *may* rely on ...".

**Strict mode** turns such answers into `unknown`. Use `.strict()` after one
question, or `--strict` for a whole script.

A12 can't simply be dropped, so strict mode is not the default. With `--strict`,
9 of the 25 scripts that don't ask Epson's program change or stop: 16, 26, 27, 29, 32, 39, 47, 48 and 53. The main reason is that the code of
Apple's `CFNumberGetValue` is not in Epson's files.

These calls were counted in 23 of the 31 scripts. Script 49 is counted without its
questions to Epson's program. The other eight ask Epson's program or read no program.

| Assumption | Checked | Unsafe | Not checked |
|---|---:|---:|---:|
| A11 | 10 | 4 | 29 |
| A12 | 5 | 2 | 56 |

At least one of the "unsafe" calls looks like a false alarm
(`ColorChange::GetAppliedABWPColorImpl`). It changes no script's output.

A write or read through a pointer that may reach a local variable gives `unknown`.
These can't reach one: the caller's arguments, fixed addresses, and memory read
before the function changed anything. `tests/test_binq_assumptions.py` compiles
small programs, runs them and compares.

### 4.5 How the engine itself is checked

The lifter is the part most likely to be subtly wrong. So tests take real
instructions from Epson's programs and run each one twice, with the same random
inputs: in **Unicorn** (an independent processor emulator) and in binq. Every
register, flag-based condition and memory write is compared.

A run on three Epson programs:

| Program | Exact | Unknown | Wrong |
|---|---:|---:|---:|
| ESCPLib, arm64 | 3,286 | 954 | 0 |
| ESCPLib, x86_64 | 5,417 | 1,177 | 0 |
| EPConvertManager, arm64 | 1,768 | 428 | 0 |
| EPConvertManager, x86_64 | 2,479 | 451 | 0 |
| NativeEngine, x86_64 | 7,473 | 1,469 | 0 |
| **All** | **20,423** | **4,479** | **0** |

Unicorn could not run some more (590 runs), so those were not compared. This check
covers single instructions. It can't find a false assumption like A12.

The check of called functions was compared with Unicorn too, on five open-source
libraries. Each function that binq had an answer for ran up to three times with a
marked pointer. A write or a kept pointer that binq had not predicted counts as wrong.

| Library, arm64 | Functions and pointers with an answer | Runs to the end | Wrong |
|---|---:|---:|---:|
| Little CMS | 1,357 | 2,149 | 0 |
| libpng | 452 | 1,200 | 0 |
| libjpeg | 1,020 | 1,291 | 0 |
| zstd (stopped after 80 seconds) | 378 | 1,111 | 0 |
| libcrypto (stopped after 80 seconds) | 1,192 | 2,362 | 0 |
| **All** | **4,399** | **8,113** | **0** |

Another 6,545 runs stopped early, usually at a call that can't be run alone. Those
show less. With false answers put in on purpose, the same test reported 540 wrong
runs in Little CMS within 20 seconds. This was a one-time run, not part of the tests.
x86_64 was compared only on small programs (915 runs to the end, 0 wrong).

## 5. Patterns

A pattern describes a shape. `$.name` is a hole that captures whatever is there.

### Value patterns

| Pattern | Matches |
|---|---|
| `v.any` | Anything |
| `$.x` | Anything, saved as `x` |
| `$.x.is(p)` | Whatever `p` matches, saved as `x` |
| `7` or `v.number(7)` | That number |
| `'ColorID'` or `v.text('ColorID')` | A pointer to exactly that text |
| `v.arg(1)` | The function's second argument (counting from 0) |
| `v.field(base, offset, {bytes})` | A value read from `base + offset` |
| `v.load(address)` | A value read from that address |
| `v.out(call, n)` | A value that call wrote through argument n |
| `v.result(call)` | A value that call returned |
| `v.symbol(name)` | The address of a named thing |
| `v.op('neg', p)` | An operation |
| `v.contains(p)` | An expression with `p` anywhere inside |
| `v.either(p, q)` | Either one |

Size changes (cutting to 8 bits, filling to 64) are skipped when matching, unless
the pattern asks for them.

### Event patterns

| Pattern | Matches |
|---|---|
| `code.call(name, ...args)` | A call to a named function |
| `code.vcall(slot, ...args)` | A call through a class's method table |
| `code.objc(selector, ...args)` | An Objective-C message |
| `code.store(address, value)` | A write to memory |
| `code.ret(value)` | A return |
| `code.seq(a, b)` | `b`, with `a` guaranteed to have happened before |
| `code.either(a, b)` | Either one |

### Names

- A name matches the end of the full name at a `::`. An exact full name wins.
- `*` matches any text.
- Argument types choose one version: `'Set(unsigned int, int)'`.
- Text to look for is exact. Only `doc.text(...)` also accepts regular expressions,
  such as `/Set.*/`.

## 6. Rows

Matches and tables are lists of rows.

| Method | Effect |
|---|---|
| `select(m => ({...}))`, `map(r => ...)` | Compute new columns |
| `where(r => ...)` | Keep some rows |
| `flatMap(r => rows)` | Turn each row into several |
| `sort(key)`, `unique()`, `concat(other)`, `limit(n)` | As named |
| `keyBy(key, value)` | Turn rows into a lookup |
| `join(other, {on})` | Combine rows with equal keys. Rows without a partner are dropped |
| `pick(name)` | Take one column |
| `any(fn)`, `every(fn)`, `includes(x)` | Yes or no |
| `join_text(separator)` | One text made from all rows |
| `first()`, `last()`, `at(n)` | Take one row |
| `count()` | The number of rows |
| `one()` | Fail unless there is exactly one row |
| `expect(value)` | Fail unless the result equals this |

Matches also have `guard()`, `resolve(vtable)` and `after(pattern)`. One match has
`guard()`, `guardedBy(pattern)` and `arg(n)`.

`one()` and `expect()` turn a script into a test: it fails loudly if the file changes.

## 7. Summaries

A summary says what a function does for given inputs.

```js
fn.summarize(f => f.call('SetESCPRParameter').arg(2), {
  inputs: { ColorID: setting('ColorID') },   // values to treat as inputs
  assume: [[v.result(code.call('GetData')), 1]],
  limits: { paths: 4000, turns: 3, steps: 20000 },   // these are the defaults
})
```

What to watch (the *effect*):

| Effect | Watches |
|---|---|
| `f.ret()` | The returned value |
| `f.out(n)` | What is written through argument n |
| `f.call(name).arg(n)` | What a call receives. Add `.deref(bytes)` to read behind a pointer |
| `f.call(name).reached()` | Whether the call happens |
| `f.vcall(slot)` | The same, for a method table call |
| `f.store(address)` | What is written to an address |

Options for the value: `{bytes: 4}` cuts it, `{signed: true}` reads it as signed,
and `{float: true}` reads the result as a decimal number.

| Method | Result |
|---|---|
| `.over({ColorID: [0, 1, 3]})` | One row per combination, with the output |
| `.output()` | The output without fixing any input |
| `.paths()` | Each path: its conditions and output |
| `.equals(other)` | `yes`, `no` with a differing input, or `unknown` |

An output is one of these:

| Output | Meaning |
|---|---|
| A number or text | The value |
| `"throws"` | The function ends with an error |
| `"not written"` | Nothing was written there |
| `"reached"`, `"not reached"` | Whether the call happens |
| `{either: [...]}` | Several are possible |
| `{unknown: reason}` | Not known |

`equals` tries three methods in order: the same structure; every input, if there
are at most 2^24; the Z3 solver. If none decides, the answer is `unknown`.

## 8. Claims

```js
claim('Gamma menu reaches the printer command')
  .step('menu to filter', tone, { expect: { 0: 240, 1: 220 } })
  .observed('contrast page', 'printed page was visibly different')
  .stated('LUT value 7', 'third-party project')
  .missing('a captured Epson print job')
```

| A step holding | Counts as |
|---|---|
| A verdict | Its own answer. `{expect: 'no'}` turns it around |
| A value with `expect` | `yes` if equal, otherwise `no` |
| True or false | `yes` or `no` |
| Anything unknown, or an error | `unknown` |
| Any other value without `expect` | `yes`, marked "shown, not checked" |

A claim is `no` if one step is `no`. Otherwise it is `unknown` if one step is
`unknown`. Its strength is that of its weakest step.

**Watch out for "shown, not checked".** Such a step supports a `yes` without testing
anything. Give steps an `expect` whenever you can.

`claim.suite(name, [...])` runs several. `--save` and `--against` compare two runs,
which shows what changed after a driver update.

## 9. Codecs, streams and sessions

| Part | Job | Main methods |
|---|---|---|
| **Codec** | Describes bytes once | `encode` `decode` `offsets` `variant` `diff` `distinguish` |
| **Stream** | Edits an existing print job | `commands` `get` `before` `after` `replace` `preserve` `write` |
| **Session** | Talks to a printer, step by step | `status` `jobs` `print` |

`preserve('raster')` fails if the picture bytes changed. `raster` is the only thing
it can protect.

## 10. Safety

Scripts run in QuickJS, a small JavaScript engine with no file, network or
process access of its own. Every ability comes from Python and must be allowed.

| Ability | Default | Option to allow more |
|---|---|---|
| Read files | This repository, `/Library/Printers` and Epson's apps | `--allow-read PATH` |
| Use another file instead of `epson:NAME` | Off | `--swap NAME=PATH` |
| Write files | Off | `--allow-write PATH` |
| Ask Epson's own program | Off | `--allow oracle` |
| Ask the printer its status | Off | `--allow printer-status` |
| Print or cancel a job | Off | `--allow print`. Printing also needs a yes from the script's `confirm` |

`require()` reads only files in the script's own folder.

Limits: 256 MB of memory for the script, and 120 seconds by default (`--timeout`).
The script runs in a child process, because QuickJS's own timer can't be used while
calling Python.

Paths are resolved first, so `..` and links can't escape an allowed folder. Before
settings questions (`oracle.engine`), Epson's settings folder is copied.

This guards against accidents. It has not been reviewed as a defense against
hostile scripts. Epson's own program, when allowed, runs like any other program.

## 11. Errors

An error names what went wrong, where, and the nearest right answer.

```text
A step has no 'level'. It has: expect
  at claims.js:2
```

QuickJS sometimes doesn't know the right line. Then binq leaves the line out.

## 12. Plans and reuse

`node.plan()` returns the plan as data. `node.fingerprint()` is a short code made
from the plan, the engine version, strictness and the SHA-256 code of every file that
the plan reads. If a file changes, the fingerprint changes. Some plans have none:
those with a live lambda, and those that choose a file while they run.

`binq.py plan SCRIPT.js` prints the plan of each report as text and runs nothing. It
works only if the script needs no result midway: 12 of the 31 scripts.

Within one run, a part used twice is worked out once.

**Between runs**, `binq.py run` keeps answers in `.binq-cache/`, which git ignores. An
answer is found again only if nothing it depends on has changed: the question, the
files' contents and paths, strictness, binq's own source, the versions of Python and
the libraries below it, and macOS.

| Never saved | Why |
|---|---|
| Anything that asks Epson's program | Its answer depends on more than files |
| Errors, and claims that turned an error into `unknown` | The cause may go away |
| Answers that hit a time limit of the solver | Next time it may finish |
| Questions with a live lambda or a list of files | They have no complete fingerprint |
| Answers whose files changed meanwhile | They may mix old and new |

A damaged record counts as missing. Turn saving off with `--no-cache` or
`BINQ_CACHE=off`. `BINQ_CACHE=FOLDER` uses another folder. `binq.py cache --clear`
removes all saved answers. Saved answers don't give permissions: a file that may not
be read is still refused.

## 13. Porting and validation

30 Python scripts were ported: 11, 16, 17, 25–32 and 34–52. Script 33 only starts
another program. Script 53 in `scripts/js` is new and has no Python original. (The
Python file numbered 53 is a different, printing script.)

| Check | What it shows | Covered |
|---|---|---|
| **Agreement** | The same facts as the Python script | 22 ports: 11, 16, 17, 25–30, 32, 36–39, 41–48 |
| **Sabotage, programs** | Damaging a *copy* of the program changes the answer or makes the port fail | 22 changes, all noticed: 11, 16, 17, 25, 27, 29, 36, 38, 39, 41–48, 53 |
| **Sabotage, settings files** | The same for settings files | 3 changes, all noticed: 25, 26, 28 |
| **Derived, not typed** | Changing one constant in a *copy* of a program or settings file changes exactly the answer that should follow | 25 changes in 21 scripts: 11, 16, 17, 25–30, 38, 39, 41–49, 53 |

The "derived" test can't cover ten scripts:

| Script | Why not |
|---|---|
| 32, 36 | They list names of functions. There is no constant to change |
| 34, 35, 37 | They read saved settings or source code, not a program |
| 31, 40, 50–52 | They ask Epson's program, which must run unchanged |

Of script 49, only the proof is covered, not the part that asks Epson's program.

| Port | Weaker than planned because |
|---|---|
| 16, 17, 30, 32 | Python printed few exact values to compare with |
| 30, 32, 37 | No sabotage test |
| 34, 35 | Tested with made-up input files only, without sabotage |
| 31 | Its paper question needs a Mac printer entry that uses Epson's driver. No test covers it |
| 40 | Agrees with Python, but shows little: Epson's engine gives the same answer with and without Advanced B&W |

31, 40 and 49–52 start Epson's program. They have their own tests, which run only
with `BINQ_ORACLE=1`. One of them gives 49 a wrong formula and expects a "no".

The tests are in `tests/test_binq_ports.py` and `tests/test_binq_oracle.py`.

## 14. Decisions

| Choice | Alternative | Why |
|---|---|---|
| Translate code to expressions | Match printed assembly | Works across compilers and processors |
| Plans run in Python | Run the logic in JavaScript | One place for evidence and checks |
| `.run()` is immediate; `await` also works | Promises | Python calls are immediate anyway |
| QuickJS | Node | Small, embeddable, no abilities unless granted |
| Capstone, LIEF, Z3 | Our own decoder | Well tested. We write only the translation |
| `require('./lib')` | `import` | QuickJS's Python package has no import hook |

## 15. Known limits

**Files**

- Mac programs (Mach-O) on arm64 and x86_64 only.
- Chained pointers are a newer way to store addresses in a program. binq reads
  formats 1, 2, 6 and 12 and stops with an error at any other. No others were found
  in the apps and commands on one Mac. Apple's `dyld_info` gave the same result for
  all 1,436,163 pointers in 1,817 versions of macOS commands.
- If a file holds both arm64 and arm64e, binq uses the first of the two.

**Analysis**

- One function at a time (section 4.2).
- Checking a call (section 4.4) stops at 300 functions or 128 KB of code. It does not
  follow calls through pointers, calls into other files, or a pointer that lies on the
  stack while another function is called.
- Decimal numbers are followed only for moves and whole-number conversion.
- Calls through unknown pointers are reported, not resolved.
- `summarize` is for small functions. It says so when it gives up.
- Nothing here proves what a printer does. Only printing does.

## 16. Planned work: done and not done

| Planned | Today |
|---|---|
| Keep answers between runs | Done (section 12) |
| Fingerprint that includes the files | Done (section 12) |
| A "derived, not typed" test | Done for 21 of the 31 scripts (section 13) |
| Mark answers that rely on unchecked calls, and a strict mode | Done (section 4.4) |
| Check A11 and A12 | **Partly.** 15 calls proved, 6 unsafe, 85 not checked (section 4.4) |

Known ways to get a wrong answer today:

| Way | Is the answer marked? |
|---|---|
| A11 or A12 is false for a call that could not be checked | Yes, "not checked" |
| A14 is false: a function gets a structure, and later another call gets the address of a field inside it. If the first function's code is not in the file, its write to that field can be missed | No. A14 is only listed. A test keeps an example (`interior`) |
| A call gets the address of a structure or array that is really larger than it looks, and its code is not in the file | No. A14 is only listed |
| A1: a called function doesn't keep a register that it should | No. A1 is only listed |
| A3 to A10 or A13 is false | No. They are only listed |
| A value taken out with `run()` is reported as a plain value | Only in the notes of `binq.py run`, not in `.why()` |

Not done:

- Looking into other files, such as Apple's libraries. This would check the most calls.
- Following calls through pointers.
- Fewer false alarms when checking calls.
