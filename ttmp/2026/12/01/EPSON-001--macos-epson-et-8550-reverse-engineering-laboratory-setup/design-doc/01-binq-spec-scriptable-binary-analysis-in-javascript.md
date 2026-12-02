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

This document says what binq must do. The [guide](../reference/03-binq-guide-runnable-examples-and-results.md)
shows how to use it, with results copied from real runs.

## 1. The problem

The ticket has 30 analysis scripts: 3,094 lines of Python with 68 text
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
   result is a plain data tree (a *plan*) that can be printed, saved and cached.
3. **Never guess.** If the engine can't tell, the answer is `unknown`, with a reason.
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
doc.*(path) ---------> Document      --.at()-----------> Rows or value
Matches   --.select()> Rows          --.guard()--------> Conditions
Summary   --.over()--> Rows          --.equals()-------> Verdict
Rows      --.where() .map() .join() .one() .expect() ---> Rows
claim()   --.step() .missing() .test() -----------------> Verdict
```

| Part | What it is |
|---|---|
| `Binary` | One processor version of a program file |
| `Function`, `Class`, `Data` | Things found inside it |
| `Document` | A settings file: plist, PPD, JSON or plain text |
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

Recorded lambdas can be saved, compared and cached. Live lambdas can do anything
JavaScript can, so a plan that contains one is never cached.

JavaScript doesn't let us change what `+` or `if` mean. So recorded values use
methods (`.add()`, `.eq()`), and using `+` on one stops with an explanation.
`if (value)` cannot be caught. That is a known limit.

## 4. How the engine works

### 4.1 Layers

| Layer | Job | File |
|---|---|---|
| Container | Segments, symbols, strings, imported names | `macho.py` |
| Lifter | Turn each instruction into simple steps | `lift_arm64.py`, `lift_x86.py` |
| Values | Build and simplify expressions | `values.py` |
| Control flow | Blocks, jumps, jump tables, guards | `flow.py` |
| Explorer | Follow each path through a function | `explore.py` |
| Patterns | Match shapes against events and values | `match.py` |
| Plan runner | Carry out a plan | `engine.py` |
| Host | Run JavaScript safely | `host.py`, `js/prelude.js` |

### 4.2 Values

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

### 4.3 Two ways of looking at a function

**Flow** visits the whole function once and merges paths where they meet. It
handles loops and large functions. `find`, `strings`, `guard` and `never` use it.

**Explore** follows each path separately and remembers the conditions along the
way. It gives exact input-to-output answers for small functions. `summarize` uses
it. It stops at a limit on paths and loop turns. If it stops early, the result is
marked incomplete, and anything that depends on the missing part is `unknown`.

### 4.4 Being honest about what is certain

An instruction the lifter doesn't know becomes `unknown` for everything it may
change. Wrong answers are worse than missing ones.

| Answer | Meaning |
|---|---|
| `yes` | True under the listed assumptions |
| `no` | False, with a counterexample or the missing piece |
| `unknown` | Not decided, with the reason |

| Basis | How it was reached | Strength |
|---|---|---|
| `proved` | Every possible input was covered | 4 |
| `static` | Follows from the code, under the assumptions | 3 |
| `tested` | Held for every input tried | 2 |
| `observed` | Seen happening once, such as a print | 1 |
| `stated` | Someone wrote it down | 0 |

A claim is only as strong as its **weakest** step.

### 4.5 Assumptions

These are attached to every code answer. They're reasonable, but not proven.

| Id | Assumption |
|---|---|
| A1 | Calls keep the registers that the platform rules say they keep |
| A2 | A call changes a stack slot only if that slot, or one below it, had its address given away |
| A3 | A function's code lies between its symbol and the next function start |
| A4 | Read-only and constant data doesn't change while running |
| A5 | Error-handling paths started by a thrown exception are not followed |
| A6 | Functions known to never return (such as `abort`) never return |

### 4.6 How the engine itself is checked

The lifter is the part most likely to be subtly wrong. So tests take real
instructions from the Epson programs, run each one in **Unicorn** (an independent
processor emulator) with random inputs, run our translation on the same inputs,
and compare every register, flag-based condition and memory write.

## 5. Patterns

A pattern describes a shape. `$.name` is a hole that captures whatever is there.

### Value patterns

| Pattern | Matches |
|---|---|
| `v.any` | Anything |
| `$.x` | Anything, saved as `x` |
| `$.x.is(p)` | Whatever `p` matches, saved as `x` |
| `7`, `'ColorID'` | That number, or a pointer to that text |
| `v.arg(1)` | The function's second argument (counting from 0) |
| `v.field(base, offset)` | A value read from `base + offset` |
| `v.out(call, n)` | A value that call wrote through argument n |
| `v.result(call)` | A value that call returned |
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
| `code.store(address, value)` | A write to memory |
| `code.ret(value)` | A return |
| `code.seq(a, b)` | `b`, with `a` guaranteed to have happened before |

A name matches the end of the full name at a `::`. `*` matches any text. Add the
argument types to choose one version: `'Set(unsigned int, int)'`.

## 6. Rows

Matches and tables are lists of rows. All of these return a new list.

| Method | Effect |
|---|---|
| `select(m => ({...}))` | Choose and compute columns |
| `where(r => ...)` | Keep some rows |
| `map(r => ...)` | Change each row |
| `sort(key)`, `unique()`, `concat(other)` | As named |
| `keyBy(key, value)` | Turn rows into a lookup |
| `join(other, {on})` | Combine rows with equal keys |
| `one()`, `first()`, `count(n)` | Demand a number of rows |
| `expect(value)` | Fail unless the result equals this |
| `pick(name)` | Take one column |

`one()` and `expect()` turn a script into a test: it fails loudly if the file changes.

## 7. Summaries

```js
fn.summarize(f => f.call('SetESCPRParameter').arg(2), {
  inputs: { ColorID: setting('ColorID') },   // leaves to treat as inputs
  assume: [[v.result(code.call('GetData')), 1]],
})
```

| Method | Result |
|---|---|
| `.over({ColorID: [0, 1, 3]})` | One row per combination, with the output |
| `.paths()` | Each path: its conditions and output |
| `.equals(other)` | `yes`, `no` with a differing input, or `unknown` |

`equals` tries three methods in order: the same structure; every input, if there
are at most 2^24; the Z3 solver. If none decides, the answer is `unknown`.

## 8. Claims

```js
claim('Gamma menu reaches the printer command')
  .step('menu to filter', tone, { level: 'static' })
  .missing('a captured Epson print job')
```

`.run()` gives the verdict, the strength, every step's answer and what is missing.
`claim.suite(name, [...])` runs several. `--save` and `--against` compare two runs,
which shows what changed after a driver update.

## 9. Codecs, streams and sessions

A **codec** describes bytes once, and can then write, read and compare them.
A **stream** edits an existing print job and can demand that the picture bytes
stay the same. A **session** talks to a printer, so its steps happen immediately.

## 10. Safety

Scripts run in QuickJS, a small JavaScript engine with no file, network or
process access of its own. Every ability comes from Python and must be allowed.

| Ability | Default | Option to allow more |
|---|---|---|
| Read files | Epson folders and this repository | `--allow-read PATH` |
| Write files | Off | `--allow-write PATH` |
| Run Epson's color engine | Off | `--allow oracle` |
| Ask the printer its status | Off | `--allow printer-status` |
| Print | Off | `--allow print`, plus a yes from the script's `confirm` |

Limits: 256 MB of memory, and 120 seconds by default. The script runs in a child
process, because QuickJS's own timer can't be used while calling Python.

Paths are resolved first, so `..` and links can't escape an allowed folder.

## 11. Errors

An error names what went wrong, where, and the nearest right answer.

```text
Function has no method 'stings'. Did you mean 'strings'?
  at my-script.js:4
Methods: arch, calls, find, guard, never, paths, strings, summarize, ...
```

## 12. Plans and caching

`node.plan()` returns the data tree. Its fingerprint is made from the plan, the
file's SHA-256 and the engine version. The same fingerprint gives the same answer,
so it may come from the cache. Live lambdas, oracles and sessions are never cached.

## 13. Porting and validation

Each ported script must pass three checks:

| Check | What it shows |
|---|---|
| **Agreement** | The facts equal the Python script's facts on the same files |
| **Sabotage** | After changing one meaningful instruction or table entry in a *copy* of the program, the port fails or gives a different answer |
| **Derived, not typed** | Where the Python script printed a hand-written table, the port computes it |

Scripts in scope: 11, 16, 17, 25–32, 34–52. Script 33 only starts another program,
so it isn't ported. Scripts 01–10, 12–15, 18–24 and 53 capture, query or print.
They don't analyze programs.

## 14. Decisions

| Choice | Alternative | Why |
|---|---|---|
| Translate code to expressions | Match printed assembly | Works across compilers and processors |
| Plans run in Python | Run the logic in JavaScript | One place for caching, evidence and checks |
| `.run()` is immediate; `await` also works | Promises | Python calls are immediate anyway |
| QuickJS | Node | Small, embeddable, no abilities unless granted |
| Capstone, LIEF, Z3 | Our own decoder | Well tested. We write only the translation |
| `require('./lib')` | `import` | QuickJS's Python package has no import hook |

## 15. Known limits

- Mach-O programs on arm64 and x86_64 only.
- Floating point is followed only for moves and whole-number conversion.
- Calls through unknown pointers are reported, not resolved.
- `summarize` is for small functions. It says so when it gives up.
- Nothing here proves what a printer does. Only printing does.
