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
how to use it. This document says how it is built.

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
| Plans run in Python | Same rules for caching, evidence and checks |

## 2. Files

| File | Job | Rough size |
|---|---|---|
| `tools/binq.py` | Command line: `run`, `params`, `plan`, `guide` | 150 lines |
| `tools/binqlib/host.py` | QuickJS context, host calls, permissions | 250 |
| `tools/binqlib/js/prelude.js` | The fluent API, proxies, recording | 600 |
| `tools/binqlib/engine.py` | Runs plans; rows, claims, documents | 700 |
| `tools/binqlib/macho.py` | Program files: symbols, strings, pointers | 300 |
| `tools/binqlib/values.py` | Expressions and simplification | 350 |
| `tools/binqlib/lift_arm64.py`, `lift_x86.py` | Instructions to steps | 450 each |
| `tools/binqlib/flow.py` | Blocks, merging, guards, jump tables | 450 |
| `tools/binqlib/explore.py` | Path following, summaries | 350 |
| `tools/binqlib/match.py` | Patterns | 250 |
| `tools/binqlib/prove.py` | Equality: structure, all inputs, Z3 | 250 |
| `tools/binqlib/epson.py` | Epson oracles and file short names | 200 |

## 3. The JavaScript side

### 3.1 Nodes

Every lazy part is a small object wrapped in a Proxy:

```js
node = { kind: 'Function', op: 'fn', inputs: [binaryNode], args: { name: 'SetGamma' } }
```

| Field | Meaning |
|---|---|
| `kind` | Decides which methods exist |
| `op` | What the engine must do |
| `inputs` | Other nodes it depends on |
| `args` | Plain data, patterns or recorded lambdas |

Nodes never change. Sharing one node in two places makes the plan a graph with no
loops (a *DAG*), and the engine runs the shared part once.

### 3.2 Method tables

```js
define('Function', {
  strings: (self)          => node('Rows', 'fn.strings', [self]),
  find:    (self, pattern) => node('Matches', 'fn.find', [self], { pattern: check(pattern) }),
})
```

The Proxy's `get` looks up the method in this order: fragments attached to the
node, the kind's own table, and the parent kind (`Matches` falls back to `Rows`).
If nothing is found, it computes the closest name by edit distance and throws.

A few names must never throw, because JavaScript itself asks for them: `then`,
`toJSON`, `Symbol.*`, `inspect`, `constructor`.

### 3.3 Recording lambdas

```js
rows.where(r => r.id.eq(18))
```

1. Call the lambda once with a recorder Proxy.
2. `r.id` gives `{op:'get', of:{op:'row'}, name:'id'}`.
3. `.eq(18)` gives `{op:'eq', args:[..., {op:'lit', value:18}]}`.
4. The lambda's return value becomes the recorded expression. Objects and arrays
   are walked, so `m => ({a: m.id})` works.

Recorders define `Symbol.toPrimitive`, which throws with advice. This catches
`+`, `*`, `<` and text templates. It can't catch `===`, `&&`, `!` or `if`.

A column named like a method (say `sort`) is reached with `r.col('sort')`.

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
| `why`, `fingerprint` | Evidence, identity | Same as `run` |
| `param` | Read a parameter | None |
| `read` | `require` a script | Read |
| `emit` | Add a report | None |
| `session` | One immediate step | `printer-status` or `print` |

### 4.3 Numbers

JavaScript numbers are exact only up to 2^53. Larger whole numbers travel as
`{"$big": "18446744073709551615"}` and become BigInt. Patterns accept BigInt too.

### 4.4 Permissions

```python
def may_read(path):  return any(real(path).is_relative_to(real(r)) for r in read_roots)
```

`real` follows links first. Every file access goes through `may_read` or
`may_write`. Oracles and sessions check their ability at run time, not while
building, so you can always *print* a plan.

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

It refuses files that use chained pointers, because their raw bytes aren't plain
addresses. A wrong table would be worse than an error.

## 6. Values

### 6.1 Expressions

```python
E = (op, width, args)     # immutable and shared: equal expressions are one object
```

| Group | Ops |
|---|---|
| Leaves | `const reg load out result phi unknown` |
| Arithmetic | `add sub mul mulhu mulhs udiv sdiv neg` |
| Bits | `and or xor not shl lshr ashr` |
| Size | `zext sext trunc` |
| Choice | `ite` (if-then-else), and comparisons `eq ult ule slt sle` |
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

Each rule is tested by evaluating both sides on random inputs.

## 7. Lifting

Each instruction becomes calls on a small *machine* interface:

```python
m.get(reg)  m.set(reg, value)  m.load(addr, bits)  m.store(addr, value, bits)
m.flags(kind, a, b)  m.cond(code)  m.call(target)  m.jump(...)  m.havoc(regs)
```

Flow, the explorer and the emulator comparison all use the same lifter through
this interface. So testing it once covers all three.

Unknown instructions: Capstone reports which registers they change, and those
become `unknown`. If they may write memory, all memory becomes unknown.

Flags are kept as "the comparison that made them", such as `cmp a b`. A later
`b.ne` then becomes `a != b` directly.

### Checking against Unicorn

1. Collect real instructions from the Epson programs, up to 3 per shape.
2. Skip jumps, calls and unknown ones.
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
| Stack slot, address never given away | Tracked exactly |
| Stack slot given to a call | After it: `out(call, n)` |
| Read-only data | Read from the file |
| Anything else | `load(address)` with a version; calls and writes make a new version |

Writing through pointer `p+8` then reading `p+8` gives the same value back, as
long as no call or write through a *different* pointer comes between.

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

**Functions that never return** are found automatically: no path reaches a return.
Known library ones (`__cxa_throw`, `abort`) are listed. Deeper calls are checked up
to two levels.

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

`phi` matches if **every** branch matches with the same holes. `contains` may look
inside a phi, and then the row carries the warning "on some paths only".

## 12. Evidence

Each engine result carries a record:

```python
Evidence(basis, files={...}, assumptions={...}, warnings=[...])
```

Combining results merges the records and keeps the weakest basis.

## 13. Tests

| Test | Shows |
|---|---|
| Simplification rules on random inputs | Expressions keep their meaning |
| Lifter against Unicorn | Instructions are translated correctly |
| Tiny compiled C programs, both processors | Flow, guards, tables, summaries |
| Every guide example | The documentation is true |
| Error messages | Each row of the guide's table |
| Sandbox escapes | File, link and process limits hold |
| Port agreement and sabotage | See spec section 13 |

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

| Risk | Plan |
|---|---|
| Lifter is subtly wrong | Unicorn comparison |
| Large functions are slow | Analyze one function at a time; keep results in memory |
| Too many `unknown` answers | Measure in the ports, then improve the lifter |
| Stack rules too cautious | Measure; offer an explicit `assume` |
| API differs from the guide | Guide examples are tests |
