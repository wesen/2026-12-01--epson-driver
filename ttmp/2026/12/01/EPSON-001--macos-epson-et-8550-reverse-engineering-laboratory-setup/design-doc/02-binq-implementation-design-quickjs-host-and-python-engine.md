---
Title: binq Implementation Design — QuickJS Host and Python Engine
Ticket: EPSON-001
Status: active
Topics:
    - printing
    - reverse-engineering
    - macos
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: How binq works inside, from the JavaScript sandbox down to instruction decoding.
LastUpdated: 2026-12-02T14:09:12.304273-05:00
WhatFor: ""
WhenToUse: ""
---

# binq Implementation Design

The [spec](01-binq-spec-scriptable-binary-analysis-in-javascript.md) says what binq
does. The [guide](../reference/03-binq-guide-runnable-examples-and-results.md) shows
how to use it. This document says how it is built. It was revised after the
implementation.

## 1. The whole thing at a glance

```text
 +-------------------- child process --------------------+
 |  QuickJS                          Python              |
 |  -------                          ------              |
 |  your script                                          |
 |     | builds plan nodes                               |
 |  prelude.js  -- __host(json) -->  host.py  permission |
 |     ^                                |     checks     |
 |     |                             engine.py runs plan |
 |     '---- live lambda callback ---   |                |
 |                               +------+--------+       |
 |                             macho  flow  explore docs |
 |                               |      |      |         |
 |                               '-- lift + values       |
 +-------------------------------------------------------+
       parent process: time limit, output, exit code
```

| Choice | Reason |
|---|---|
| Child process | QuickJS's timer forbids calls into Python, so the parent enforces time |
| One host function | One place to check permissions and wrap errors |
| JSON both ways | QuickJS's Python package passes only simple values safely |
| Plans run in Python | Same rules for evidence and checks |

## 2. Files

All in `tools/binqlib/`, except the first.

| File | Job | Lines |
|---|---|---:|
| `tools/binq.py` | Command line: `run`, `plan`, `params`, `guide`, `cache` | 166 |
| `host.py` | QuickJS context, host calls, permissions | 298 |
| `js/prelude.js` | The fluent API, proxies, recording | 728 |
| `engine.py` | Runs plans: rows, summaries, claims, print jobs | 1,659 |
| `cache.py` | Answers kept between runs | 115 |
| `macho.py` | Program files: symbols, strings, pointers | 318 |
| `chained.py` | Chained pointers | 88 |
| `values.py` | Expressions and simplification | 358 |
| `state.py` | What registers and memory hold at one point | 500 |
| `callee.py` | What a called function does with a pointer | 534 |
| `ctypes_.py` | What a C++ name says about pointer arguments | 96 |
| `lift_arm64.py`, `lift_x86.py` | Instructions to state changes | 491, 387 |
| `lifters.py` | One lifter per processor | 11 |
| `flow.py` | Blocks, merging, guards, jump tables | 592 |
| `explore.py` | Path following, summaries | 292 |
| `match.py` | Patterns | 175 |
| `prove.py` | Equality: structure, all inputs, Z3 | 199 |
| `emucheck.py` | Comparison with the emulator | 193 |
| `docs.py` | Settings files | 131 |
| `epson.py` | Epson's files and questions to Epson's program | 124 |
| `printer.py` | Printer steps | 66 |
| `errors.py` | Errors for script authors | 14 |

## 3. The JavaScript side

### 3.1 Nodes

Every lazy part is a small object wrapped in a Proxy:

```js
node = { kind: 'Function', op: 'bin.fn', args: { of: binaryNode, name: 'SetGamma' }, frags: [] }
```

| Field | Meaning |
|---|---|
| `kind` | Decides which methods exist |
| `op` | What the engine must do |
| `args` | Plain data, patterns, recorded lambdas or other nodes |
| `frags` | Fragments, passed on to every part made from this one |

Nodes never change. Sharing one node in two places makes the plan a graph with no
loops (a *DAG*), and the engine runs the shared part once.

### 3.2 Method tables

```js
define('Function', 'Lazy', {
  strings: rows('fn.strings', []),
  find: (self, p) => make('Matches', 'fn.find', { of: self, pattern: event(eventPattern(p)) }, self, { item: 'Match' }),
})
```

The Proxy's `get` looks up the method in this order: fragments attached to the
node, the kind's own table, and the parent kind (`Matches` falls back to `Rows`).
If nothing is found, it returns a stand-in that throws with the closest name as soon
as it is *used*. Failing on use, not on lookup, gives the right line number.

A few names must never throw, because JavaScript itself asks for them: `then`,
`toJSON`, `Symbol.*`, `inspect`, `constructor`.

### 3.3 Recording lambdas

```js
rows.where(r => r.id.eq(18))
```

1. Call the lambda once with a recorder Proxy.
2. `r.id` gives a node `value.prop` of the row, with the name `id`.
3. `.eq(18)` gives a node `value.eq` of that, with the number 18.
4. The lambda's return value becomes the recorded expression. Objects and arrays
   are walked, so `m => ({a: m.id})` works.

Recorders define `Symbol.toPrimitive`, which throws with advice. This catches
`+`, `*`, `<` and text templates. It can't catch `===`, `&&`, `!` or `if`.

A column named like a method works both ways. `r.col('size')` always means the column.

### 3.4 Lambdas over functions

`cls.fns('Set*').flatMap(f => f.find(p))` needs a stand-in *Function*. The lambda
is called with a node `{kind:'Function', op:'bound', args:{id}}`. The body becomes a
sub-plan. The engine runs it once per function, with `bound` filled in.

### 3.5 Live lambdas

`live(fn)` stores `fn` in a table and records `{op:'live', id}`. The engine calls
`__live(id, json)` back in QuickJS. A test showed that nested calls work.

### 3.6 Script wrapper

```js
(async () => { <script> })().then(ok, fail)
```

The host then runs pending jobs until none are left. `require(path)` reads a file
through the host, wraps it as a function with `module` and `exports`, and
remembers the result.

## 4. The bridge

### 4.1 One call

```text
JS:  __host('{"do":"run","plan":{...}}')
Py:  '{"ok":true,"value":...}'   or   '{"ok":false,"error":"...","hint":"..."}'
```

Python **never** raises through QuickJS, because the message is lost. It returns
the error as data, and the prelude throws a proper JavaScript error with the
script line.

### 4.2 Requests

| `do` | Purpose | Ability needed |
|---|---|---|
| `run` | Run a plan | Depends on nodes inside |
| `report` | Run a plan and print it, or only show it (`plan` command) | Same as `run` |
| `fingerprint` | Identity of a plan and the files it reads | None, but the files must be readable |
| `param` | Read a parameter | None |
| `require` | Load another script from the same folder | None |
| `log` | A message to the person | None |
| `write` | Write a print job | `--allow-write` |
| `session` | One immediate printer step | `printer-status` or `print` |

`why()` is an ordinary node, not a request.

### 4.3 Numbers

JavaScript numbers are exact only up to 2^53. Larger whole numbers travel as
`{"$big": "18446744073709551615"}` and become BigInt. Patterns accept BigInt too.

### 4.4 Permissions

```python
def may_read(path):  return any(real(path).is_relative_to(real(r)) for r in read_roots)
```

`real` follows links first. Every file access goes through `may_read` or
`may_write`. Oracles and sessions check their ability at run time, not while
building. So a plan can be shown without any permission. The `plan` command refuses
to run, write or contact a printer.

## 5. Reading program files

LIEF reads the file. On top of it, `macho.py` provides:

| Need | How |
|---|---|
| Function edges | Function-start table plus symbols. The end is the next start |
| Readable names | `c++filt`, all names in one call |
| Short-name lookup | Index by the last part of the name, without argument types |
| Text at an address | C strings, and Mac string objects (pointer at +16, length at +24) |
| Calls to other libraries | Follow a stub or pointer slot to its imported name |
| Pointers in data | Read as plain addresses; imported ones give a name |

### Chained pointers

Many programs store each address packed together with the distance to the next one.
`chained.py` follows those chains and puts plain addresses into binq's own copy of
the file's data. Formats that were not compared with Apple's `dyld_info` are
refused: a wrong table would be worse than an error.

## 6. Values

### 6.1 Expressions

```python
E = (op, width, args)     # immutable and shared: equal expressions are one object
```

| Group | Ops |
|---|---|
| Leaves | `const reg load out result phi unknown stack0 import input` |
| Arithmetic | `add sub mul mulhu mulhs udiv sdiv neg` |
| Bits | `and or xor not shl lshr ashr` |
| Size | `zext sext trunc` |
| Choice | `ite` (if-then-else), and comparisons `eq ult slt` |
| Numbers with fractions | `i2d d2i` only |

Widths are in bits. A register write to the low 32 bits is `zext(trunc(x))`.

### 6.2 Simplification

Only rules that are always true, such as:

| Rule | Example |
|---|---|
| Fold constants | `2 + 3` to `5` |
| Gather constant offsets | `(sp + 8) + 4` to `sp + 12` |
| Drop pointless size changes | `trunc32(zext64(a32))` to `a32` |
| Identities | `x ^ x` to `0`, `x + 0` to `x` |
| Put operands in a fixed order | `b + a` to `a + b` |

The rules are tested together: 6,000 random expressions, three random inputs each.

## 7. Lifting

Each instruction changes a `State`:

```python
s.get(reg, bits)  s.set(reg, value)  s.load(addr, bits)  s.store(addr, value, bits)
s.condition(code)  s.after_call(key, name)  s.havoc_memory(why)
```

Flow, the explorer and the emulator comparison use the same lifter. So testing it
once covers all three.

Unknown instructions: Capstone reports which registers they change, and those
become `unknown`. If they may write memory, all memory becomes unknown. If they read
the address of a local variable, that variable counts as given away.

Flags are kept as "the comparison that made them", such as `cmp a b`. A later
`b.ne` then becomes `a != b` directly.

### Checking against Unicorn

1. Collect real instructions from the Epson programs, up to 3 per shape.
2. Skip jumps and calls.
3. Fill registers and a memory page with random bytes.
4. Run it in Unicorn and in our lifter with constants.
5. Compare registers and memory. `unknown` is allowed; a wrong value is not.

Report the share of instructions that are exact, unknown and wrong.
**Wrong must be zero.**

## 8. Flow analysis

### 8.1 Blocks

Start at the function's first address and follow jumps. Code that nothing jumps to
(error handlers, tables) is never decoded, so it can't be mistaken for logic.

### 8.2 Merging

```text
state = registers + stack slots + memory version
work through blocks until nothing changes:
    for each place that differs between incoming paths: use phi(block, place)
```

Each place in each block can change at most once (from a value to a phi), so this
always finishes. Afterwards one final pass records events with their final values.

### 8.3 Memory

| Place | Treatment |
|---|---|
| Local variable, address never given away | Tracked exactly |
| Local variable given to a call | After it: `out(call, n)` |
| Local variable, after a write through a pointer that may reach it | `unknown` |
| Local array, after a write at an unknown index | `unknown` from its start to the next variable |
| Read-only data | Read from the file |
| Anything else | `load(address)` with a version. Calls and writes make a new version |

Writing through pointer `p+8` then reading `p+8` gives the same value back, as
long as no call or write through a *different* pointer comes between.

`outside()` in `state.py` decides which pointers can't reach a local variable: the
caller's arguments, fixed addresses, and memory read before any change. Reads
through other pointers get a version of their own, because a local variable can
change without any write to other memory.

A C++ name tells how many bytes a call may write: `int *` means 4, and a `const`
pointer means none (assumptions A11 and A12). The name does not say which register
each argument gets. For example, it doesn't show whether a method is static. So
`ctypes_.py` lists every register that an argument may get, and keeps the most careful
answer.

### 8.3a Checking a called function

`callee.py` answers one question: what does this function do with the pointer in this
register? It follows the function with a much simpler state. Each place holds one of:

| Value | Meaning |
|---|---|
| a number | A known number |
| `P + n` | The pointer, moved by n bytes |
| `SP + n` | An address in the function's own stack frame |
| clean | Nothing to do with either |
| taint, frame, both | May be made from the pointer, from a frame address, or from both |

It collects the bytes written through the pointer, and whether the pointer is stored
somewhere, returned, or lost from sight. For a call it uses the answer for the called
function. All functions involved are solved together: start with "does nothing", repeat
until nothing changes. So recursion needs no special case.

Where code paths meet, two different values become one that stands for both. After four
visits, what comes into a block may only grow. Otherwise one large function went round
and round (76 seconds, now under 3). Growing can lose precision, but can't hide a
write. A test compares both ways.

A call is **checked** only if every one of these holds: all writes are inside the
allowed bytes, the pointer is stored nowhere, and nothing was lost from sight.

### 8.3b Which answers rely on an unchecked call

The state keeps a list of calls that could not be checked. Such a call might have
changed any local variable. Reading a local variable then notes those calls, except for
bytes that were written since. Every event and every path carries its notes. The
engine's `rely()` adds them to the answer, or makes it `unknown` in strict mode.

### 8.4 Jump tables

At a jump to a computed address:

1. Find the index inside the address expression.
2. Find a guard that limits it, such as `index <= 4`.
3. Work out the address for each index by reading the table from the file.
4. Check that each target lies inside the function.
5. Add those edges and repeat.

If any step fails, the jump is *unresolved*, and the function is marked incomplete.

### 8.5 Guards

A condition guards an event if **every** way to reach the event goes through that
side of the branch. To check, remove that edge and see whether the event can still
be reached.

## 9. Exploring paths

```text
explore(function, known inputs):
    start with one path
    at a branch:  decided? take that side. Not decided? split in two.
    at a call:    make fresh result and out values
    stop a path:  at return, error, the effect we want, or a limit
```

| Limit | Default | When hit |
|---|---|---|
| Paths | 4,000 | Result marked incomplete |
| Turns around one loop | 3 | That path marked cut short |
| Steps per path | 20,000 | That path marked cut short |

**Inputs are named by pattern.** `inputs: {ColorID: setting('ColorID')}` means: any
leaf matching that pattern *is* the input. `over` runs the explorer once per
combination with that input replaced by a number. Most branches are then decided.

**Loops.** Each turn is another moment. So memory read in the second turn is not
mistaken for memory read in the first.

**Functions that never return** are found automatically: no path reaches a return.
Known library ones (`__cxa_throw`, `abort`) are listed. Calls inside are checked up
to three levels.

## 10. Proving equality

| Step | Method | Basis |
|---|---|---|
| 1 | Rename leaves in order, then compare structure | `static` |
| 2 | Try every input with NumPy, up to 2^24 | `proved` |
| 3 | Ask Z3 with a 10-second limit | `proved` |
| 4 | Give up | `unknown` |

A difference always comes with an example input.

## 11. Pattern matching

A pattern is plain data. Matching takes a pattern, a value and the holes filled so
far. It returns a list of possible fillings. Size changes are skipped unless named.
`add`, `mul`, `and`, `or`, `xor` and `eq` try both operand orders.

A hole used twice must hold the same value both times.

`phi` matches if **every** branch matches with the same holes. `contains` also looks
inside a phi, so it may match on some paths only. No warning says so.

## 12. Evidence

Each engine result carries a record:

```python
Evidence(basis, files={...}, assumptions={...}, warnings=[...], unchecked={...}, volatile=False)
```

Combining results merges the records and keeps the weakest basis. `volatile` means that
the answer might differ next time, because the solver ran out of time.

### 12.1 Answers between runs

```text
key = SHA-256 of: plan, file contents, file paths, strictness,
                  hash of all source in tools/, library versions, macOS
record = { body: {key, value, evidence}, check: SHA-256 of body }
```

`host.answer()` looks for the record first. Permissions are checked while the key is
worked out, so a saved answer can't get around them. After working out a new answer it
hashes the files again. If they changed, or the engine saw other contents, it saves
nothing. A record is written to a temporary file and then renamed, so another process
never sees half of it.

Measured on 31 scripts, six of which stop early because they may not ask Epson's
program: 5.2 seconds without saved answers, 3.4 with them. Most of the rest is
start-up and hashing.

## 13. Tests

| File in `tests/` | Shows |
|---|---|
| `test_binq_base.py` | Simplification, lifters against Unicorn, flow, guards, jump tables |
| `test_binq_api.py` | Guide examples, error messages, permissions |
| `test_binq_assumptions.py` | No wrong numbers for small compiled programs |
| `test_binq_calls.py` | Checking called functions, marking, strict mode |
| `test_binq_cache.py` | Saved answers: stale, damaged, never saved |
| `test_binq_chained.py` | Chained pointers agree with Apple's tool |
| `test_binq_plan.py` | The `plan` command does nothing but show |
| `test_binq_ports.py` | Agreement with Python, sabotage, and "derived, not typed" (spec section 13) |
| `test_binq_oracle.py` | Scripts that start Epson's program. Only with `BINQ_ORACLE=1` |

Tests that need Epson's programs are skipped where they aren't installed.

## 14. Build order

1. Values, container, lifters, Unicorn check.
2. Flow, guards, jump tables, explorer, proving.
3. Patterns, plan runner.
4. Prelude, host, command line.
5. Guide examples from real runs.
6. Ports, in groups, with agreement and sabotage checks.
7. Codecs, streams, sessions.
8. Revise spec, guide and this document.

## 15. Risks

| Risk | What was done |
|---|---|
| Lifter is subtly wrong | Compared with Unicorn: 20,423 exact runs, 0 wrong |
| Memory rules are wrong | Compared with small compiled programs. This found four mistakes, all fixed |
| A call is wrongly called safe | Compared with Unicorn on five libraries: 8,113 runs to the end, 0 wrong (spec section 4.5). Mostly arm64 |
| A saved answer is out of date | The key covers everything the answer depends on. Tests change each part |
| Large functions are slow | One function at a time. 14,221 functions in four program versions took about two minutes |
| Too many `unknown` answers | The outputs of all 31 scripts stayed the same when the memory rules became stricter |
| API differs from the guide | Guide examples are tests |
