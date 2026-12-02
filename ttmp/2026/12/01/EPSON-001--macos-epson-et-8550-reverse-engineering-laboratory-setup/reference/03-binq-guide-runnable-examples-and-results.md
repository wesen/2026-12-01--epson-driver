---
Title: binq Guide — Runnable Examples and Results
Ticket: EPSON-001
Status: active
Topics:
    - printing
    - reverse-engineering
    - macos
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: How to write binq scripts, with an example and a result for every part.
LastUpdated: 2026-12-02T14:04:58.784996-05:00
WhatFor: ""
WhenToUse: ""
---

# binq Guide

binq answers questions about compiled programs. You write a short JavaScript
script. binq reads the program, works out where values come from, and answers.

**About the results:** each result block is marked `expected` or `captured`.
`expected` was written before the code existed. `captured` was copied from a real
run by `tools/binq.py guide`, and a test re-runs it.

## 1. Your first script

```js name=first
const lib = bin('epson:ESCPLib').arch('arm64')

report({
  asksFor: lib.fn('CESCPRABWPSetting::SetGamma').strings(),
})
```

```json captured
{"asksFor": ["ABWPGamma"]}
```

Run it:

```sh
.venv/bin/python tools/binq.py run my-script.js
```

| Piece | Meaning |
|---|---|
| `bin(path)` | Open a program file. `epson:` is a short name for a known Epson file |
| `.arch('arm64')` | Choose one processor version. Many Mac files hold two |
| `.fn(name)` | Find a function |
| `.strings()` | The text it uses |
| `report({...})` | Run everything inside and print it |

Nothing runs until `report()` or `.run()`.

## 2. Finding things

### Functions

```js name=functions
const lib = bin('epson:ESCPLib').arch('arm64')
report({
  one: lib.fn('CESCPRABWPSetting::SetGamma').info(),
  many: lib.cls('CESCPRABWPSetting').fns('Set*').pick('name'),
})
```

```json captured
{
  "one": {"name": "CESCPRABWPSetting::SetGamma()", "address": "0xa9c2c", "size": 160, "blocks": 5, "complete": true},
  "many": [
    "CESCPRABWPSetting::SetColorCircle()",
    "CESCPRABWPSetting::SetGamma()",
    "CESCPRABWPSetting::SetBrightness()",
    "CESCPRABWPSetting::SetContrast()",
    "CESCPRABWPSetting::SetShadowTonality()",
    "CESCPRABWPSetting::SetHighlightTonality()",
    "CESCPRABWPSetting::SetMaxOpticalDensity()",
    "CESCPRABWPSetting::SetHighlightPointShiftMode()"
  ]
}
```

A short name matches the **end** of the full name, at a `::`. So `SetGamma` finds
every class's `SetGamma`. If more than one matches, binq stops and lists them.
Add argument types to choose one: `'SetData(unsigned long long, long long)'`.

### Calls

```js name=calls
const f = bin('epson:ESCPLib').arch('arm64').fn('CConsumerESCPRLv1CommandManager::SendABWPSettingCommand')
report(f.calls().pick('name'))
```

```json captured
[
  "CSettingManager::GetData(__CFString const*, int*)",
  "CException::Throw(int)",
  "CESCPRABWPSetting::CESCPRABWPSetting()",
  "CESCPRABWPSetting::OnInitialize(CSettingManager*)",
  "CException::Throw(int)",
  "CIOManager::SendCommand(CCommand*, unsigned char)",
  "CException::Throw(int)",
  "CSettingManager::GetPrintSettingDict()",
  "CLogManager::WriteCommandParam(CCommand&, __CFDictionary const*, unsigned char)",
  "CESCPRABWPSetting::~CESCPRABWPSetting()"
]
```

### Presence and absence

```js name=presence
const f = bin('epson:NativeEngine').fn('ColorChange::GetAppliedGrayScale')
report({
  readsColors: f.strings().includes('JKEY_CONVERT_SRC_COLOR_LIST'),
  neverPrints: f.never(code.call('*PrintPage*')),
})
```

```json captured
{"readsColors": true, "neverPrints": {"answer": "yes", "basis": "static"}}
```

`never` looks at the calls made **by this function itself**, not at what those
calls do in turn. It is strict: if some call's target is hidden, the answer is
`unknown`, not `yes`. Use `.neverNamed(pattern)` when only visible names matter.

## 3. Patterns and holes

`$.name` is a hole. It captures whatever is in that place.

```js name=holes
const lib = bin('epson:ESCPLib').arch('arm64')
const set = code.call('SetESCPRParameter', v.any, $.id, $.value)

report(
  lib.fn('CESCPRABWPSetting::SetGamma').find(set)
    .select(m => ({ id: m.id.constant(), value: m.value.text() }))
    .one())
```

```json captured
{"id": 18, "value": "out(CSettingManager::GetData(\"ABWPGamma\"), 2)"}
```

Read the value as: "what `GetData("ABWPGamma")` wrote through its third argument".
Arguments count from 0, and argument 0 is the object itself in C++ methods.

### Name a pattern once

```js name=setting
const setting = key => v.out(code.call('CSettingManager::GetData', v.any, key), 2)
const write   = code.call('SetESCPRParameter', v.any, $.id, $.from.is(v.contains(setting($.key))))

const lib = bin('epson:ESCPLib').arch('arm64')
report(
  lib.cls('CESCPRABWPSetting').fns('Set*')
    .flatMap(f => f.find(write).select(m => ({ id: m.id.constant(), key: m.key.string() })))
    .sort('id'))
```

```json captured
[
  {"id": 10, "key": "ABWPCircleX"},
  {"id": 14, "key": "ABWPCircleY"},
  {"id": 18, "key": "ABWPGamma"},
  {"id": 22, "key": "ABWPBrightness"},
  {"id": 26, "key": "ABWPContrast"},
  {"id": 30, "key": "ABWPShadowTonality"},
  {"id": 34, "key": "ABWPHighlightTonality"},
  {"id": 38, "key": "ABWPMaxOpticalDensity"},
  {"id": 42, "key": "ABWPHighlightPointShift"},
  {"id": 42, "key": "ObjectDistinction"}
]
```

This one query replaces most of scripts 27, 29, 45 and 47. The ids are 4 apart,
so each field is 4 bytes. Parameter 42 appears twice: Epson fills it from either
of two settings. I hadn't predicted that. The query found it. `setting` is an ordinary JavaScript function that
returns a pattern. That is how patterns combine.

### Value patterns

| Write | To match |
|---|---|
| `v.any` | Anything |
| `$.x` | Anything, and remember it as `x` |
| `$.x.is(p)` | What `p` matches, and remember it as `x` |
| `18` | The number 18 |
| `'Cyan'` | A pointer to the text `Cyan` (C text or a Mac string) |
| `v.arg(1)` | The function's second argument |
| `v.field(v.arg(1), 0x20)` | What is stored 0x20 bytes into that object |
| `v.out(call, 2)` | What that call wrote through its third argument |
| `v.result(call)` | What that call returned |
| `v.op('neg', v.any)` | A negation. Also `add`, `sub`, `mul`, `and`, `or`, `shl`, ... |
| `v.contains(p)` | Any expression with `p` somewhere inside |
| `v.either(p, q)` | Either one |

### Event patterns

| Write | To match |
|---|---|
| `code.call('A::b', ...args)` | A call to a named function |
| `code.vcall(0x40, ...args)` | A call through a class's method table |
| `code.store(address, value)` | A write to memory |
| `code.ret(value)` | A return |
| `code.seq(a, b)` | Event `b`, when `a` has always happened first |

Leave out trailing arguments you don't care about.

## 4. Guards: under what conditions?

```js name=guard
const setting = key => v.out(code.call('CSettingManager::GetData', v.any, key), 2)
const send = bin('epson:ESCPLib').arch('arm64')
  .fn('CConsumerESCPRLv1CommandManager::SendABWPSettingCommand')
  .find(code.call('CIOManager::SendCommand')).one()

report({
  conditions: send.guard(),
  onlyInAdvancedBW: send.guardedBy(v.op('eq', setting('ColorID'), 3)),
})
```

```json captured
{
  "conditions": [
    "low32(result(CSettingManager::GetData(\"ColorID\"))) == 0",
    "out(CSettingManager::GetData(\"ColorID\"), 2) == 3",
    "low32(result(CESCPRABWPSetting::OnInitialize())) == 0"
  ],
  "onlyInAdvancedBW": {"answer": "yes", "basis": "static"}
}
```

`guard()` lists conditions that **must** hold to get there. Two of these are
error checks: each earlier step must return 0 (success). There may be more
conditions that can't be written as one test.

## 5. Summaries: inputs to outputs

A summary follows every path through a small function.

### A menu table

```js name=tone
const tone = bin('epson:EPConvertManager').arch('arm64')
  .fn('CERCMUIDataConverter::ConvertFilterABWPGammaParameterValue')
  .summarize(f => f.out(1), { inputs: { menu: v.field(v.arg(1), 0) } })

report(tone.over({ menu: [0, 1, 2, 3, 4, 5] }))
```

```json captured
[
  {"menu": 0, "output": 240},
  {"menu": 1, "output": 220},
  {"menu": 2, "output": 200},
  {"menu": 3, "output": 180},
  {"menu": 4, "output": 160},
  {"menu": 5, "output": "throws"}
]
```

The compiler built this from a jump table. binq reads the table and follows it.
Menu position 5 doesn't exist, so the function throws an error.

### A decision with two inputs

```js name=plane
const lib = bin('epson:ESCPLib').arch('arm64')
const setting = key => v.out(code.call('CSettingManager::GetData', v.any, key), 2)
const plane = cls => lib.fn(cls + '::SetColorPlane').summarize(
  f => f.call('SetESCPRParameter').arg(2),
  { inputs: { ColorID: setting('ColorID'), compress: setting('RasterCompressType') },
    assume: [[v.result(code.call('GetData')), 0]] })

const job = plane('CESCPRPrintQuality'), page = plane('CESCPRPageQuality')
report({
  table: job.over({ ColorID: [0, 1, 2, 3], compress: [0, 1, 2, 3] }),
  sameDecision: job.equals(page),
})
```

```json captured
{
  "table": [
    {"ColorID": 0, "compress": 0, "output": 2},
    {"ColorID": 0, "compress": 1, "output": 4},
    {"ColorID": 0, "compress": 2, "output": 3},
    {"ColorID": 0, "compress": 3, "output": "throws"},
    {"ColorID": 1, "compress": 0, "output": 0},
    {"ColorID": 1, "compress": 1, "output": 3},
    {"ColorID": 1, "compress": 2, "output": 3},
    {"ColorID": 1, "compress": 3, "output": "throws"},
    {"ColorID": 2, "compress": 0, "output": "throws"},
    {"ColorID": 2, "compress": 1, "output": "throws"},
    {"ColorID": 2, "compress": 2, "output": "throws"},
    {"ColorID": 2, "compress": 3, "output": "throws"},
    {"ColorID": 3, "compress": 0, "output": 0},
    {"ColorID": 3, "compress": 1, "output": 3},
    {"ColorID": 3, "compress": 2, "output": 3},
    {"ColorID": 3, "compress": 3, "output": "throws"}
  ],
  "sameDecision": {
    "answer": "yes",
    "basis": "static",
    "how": "same structure",
    "not_checked": [
      "the call to CSettingManager::GetData at 0xa7e90, argument 2 (A12: CPrintSetting::GetData: CCFDictionary::GetValue: CCFNumber::GetValue: the code of CFNumberGetValue is not in this file)",
      "the call to CSettingManager::GetData at 0xa7eb0, argument 2 (A12: CPrintSetting::GetData: CCFDictionary::GetValue: CCFNumber::GetValue: the code of CFNumberGetValue is not in this file)",
      "the call to CSettingManager::GetData at 0xa8f7c, argument 2 (A12: CPrintSetting::GetData: CCFDictionary::GetValue: CCFNumber::GetValue: the code of CFNumberGetValue is not in this file)",
      "the call to CSettingManager::GetData at 0xa8f9c, argument 2 (A12: CPrintSetting::GetData: CCFDictionary::GetValue: CCFNumber::GetValue: the code of CFNumberGetValue is not in this file)"
    ]
  }
}
```

Script 48 compared bytes, checked a hash, and printed a table that a person had
worked out. Here the table is computed.

### What you can ask for

| Effect | Meaning |
|---|---|
| `f.ret()` | The return value |
| `f.out(n, {offset, bytes})` | What ends up in the memory argument `n` points to |
| `f.call(name).arg(n)` | Argument `n` of the first such call |
| `f.vcall(slot).arg(n)` | The same, for a method-table call |
| `f.call(name).arg(n).deref(bytes)` | What that argument pointed to at that moment |
| `f.store(address)` | The value written there |

### Possible outputs

| Output | Meaning |
|---|---|
| a number or text | The answer |
| `"throws"` | This input ends in an error |
| `"not written"` | The function finishes without doing it |
| `{ "unknown": "why" }` | Not decided |
| `{ "either": [a, b] }` | Depends on something that isn't an input |

## 6. Method tables

```js name=vtable
const cls = bin('epson:ESCPLib').arch('arm64').cls('CConsumerESCPRLv5CommandManager')
report(cls.fn('SendJobInitializeCommand').calls().resolve(cls.vtable()).pick('name'))
```

```json captured
[
  "CConsumerCommandManager::SendJobInitializeCommand()",
  "CException::Throw(int)",
  "CConsumerESCPRLv1CommandManager::SendJobInitializeRemoteCommand()",
  "CException::Throw(int)",
  "CConsumerESCPRLv1CommandManager::SendESCP2Command()",
  "CException::Throw(int)",
  "CConsumerESCPRLv1CommandManager::SendEnterESCPRCommand()",
  "CException::Throw(int)",
  "CConsumerESCPRLv1CommandManager::FlushCommand()",
  "CException::Throw(int)",
  "CConsumerESCPRLv1CommandManager::SendPrintQualityCommand()",
  "CException::Throw(int)",
  "CConsumerESCPRLv1CommandManager::SendImageProcessingCommand()",
  "CException::Throw(int)",
  "CConsumerESCPRLv5CommandManager::SendMechaSettingCommand()",
  "CException::Throw(int)",
  "CConsumerESCPRLv1CommandManager::SendABWPSettingCommand()",
  "CException::Throw(int)",
  "CConsumerESCPRLv1CommandManager::SendCopiesCollateCommand()",
  "CException::Throw(int)",
  "CConsumerESCPRLv1CommandManager::SendCheckPrintSettingCustomizeCommand()",
  "CException::Throw(int)",
  "CConsumerESCPRLv1CommandManager::SendUserMediaSettingCommand()",
  "CException::Throw(int)",
  "CConsumerESCPRLv1CommandManager::SendMechaAdditionalInformationSettingCommand()",
  "CException::Throw(int)",
  "CConsumerESCPRLv1CommandManager::SendJobStartCommand()",
  "CException::Throw(int)"
]
```

`resolve` assumes the object really has this class. That assumption is recorded.

## 7. Tables in data

```js name=table
const conv = bin('epson:EPConvertManager').arch('arm64')
const pairs = conv.data('CERCMUIDataConverter::sUIDataConvertOptionTable')
  .array(struct({ ui: t.cfstr, filter: t.cfstr }), { bytes: 0xbb0 })

report({
  count: pairs.count(),
  bw: pairs.where(r => r.filter.startsWith('ABWP')),
})
```

```json captured
{
  "count": 187,
  "bw": [
    {"ui": "EPIJ_CirX", "filter": "ABWPCircleX"},
    {"ui": "EPIJ_CirY", "filter": "ABWPCircleY"},
    {"ui": "EPIJ_MoGm", "filter": "ABWPGamma"},
    {"ui": "EPIJ_Mobr", "filter": "ABWPBrightness"},
    {"ui": "EPIJ_MoCo", "filter": "ABWPContrast"},
    {"ui": "EPIJ_ShTo", "filter": "ABWPShadowTonality"},
    {"ui": "EPIJ_HiTo", "filter": "ABWPHighlightTonality"},
    {"ui": "EPIJ_MxOD", "filter": "ABWPMaxOpticalDensity"},
    {"ui": "EPIJ_HiPS", "filter": "ABWPHighlightPointShift"}
  ]
}
```

Types: `t.u8 t.u16 t.u32 t.u64 t.i8 t.i16 t.i32 t.i64 t.ptr t.cstr t.cfstr t.fn t.pad(n)`.
`t.cstr` follows a pointer to text. `t.fn` follows a pointer to a function's name.
`{ until: r => r.id.eq(-1) }` reads until a row matches.

## 8. Settings files

```js name=docs
const ppd = doc.ppd('epson:ppd')
const info = doc.plist('epson:ticket')
report({
  bundle: ppd.value('EPIJMachineBundleName'),
  cyan: info.at('IDInfo', 'EPIJ_Cyan', 'ItemID'),
  inks: ppd.choices('EPIJ_Ink_'),
})
```

```json captured
{
  "bundle": "EP20C0605W.data",
  "cyan": 12,
  "inks": [
    {"value": "1", "label": "Color", "default": true},
    {"value": "3", "label": "Black and White Photo", "default": false},
    {"value": "0", "label": "Grayscale", "default": false}
  ]
}
```

| Kind | Methods |
|---|---|
| `doc.plist`, `doc.json` | `.at(...keys)`, `.keys()`, `.rows()`, `.value()` |
| `doc.ppd` | `.value(name)`, `.choices(option)` |
| `doc.text` | `.capture(/regex/)`, `.has(/regex/)`, `.value()` |
| all | `.sha256()`, `.same(other)` |

## 9. Joining separate facts

```js name=join
const conv = bin('epson:EPConvertManager').arch('arm64')
const lib = bin('epson:ESCPLib').arch('arm64')
const setting = key => v.out(code.call('CSettingManager::GetData', v.any, key), 2)

const menu = conv.data('CERCMUIDataConverter::sUIDataConvertOptionTable')
  .array(struct({ ui: t.cfstr, key: t.cfstr }), { bytes: 0xbb0 })

const command = lib.cls('CESCPRABWPSetting').fns('Set*').flatMap(f => f
  .find(code.call('SetESCPRParameter', v.any, $.id, v.contains(setting($.key))))
  .select(m => ({ key: m.key.string(), byte: m.id.constant().sub(10) })))

report(menu.join(command, { on: 'key' }).sort('byte'))
```

```json captured
[
  {"ui": "EPIJ_CirX", "key": "ABWPCircleX", "byte": 0},
  {"ui": "EPIJ_CirY", "key": "ABWPCircleY", "byte": 4},
  {"ui": "EPIJ_MoGm", "key": "ABWPGamma", "byte": 8},
  {"ui": "EPIJ_Mobr", "key": "ABWPBrightness", "byte": 12},
  {"ui": "EPIJ_MoCo", "key": "ABWPContrast", "byte": 16},
  {"ui": "EPIJ_ShTo", "key": "ABWPShadowTonality", "byte": 20},
  {"ui": "EPIJ_HiTo", "key": "ABWPHighlightTonality", "byte": 24},
  {"ui": "EPIJ_MxOD", "key": "ABWPMaxOpticalDensity", "byte": 28},
  {"ui": "EPIJ_HiPS", "key": "ABWPHighlightPointShift", "byte": 32}
]
```

This connects Epson's menu option to its byte position in the printer command.
It shows, from Epson's own code, that contrast is at byte 16.

## 10. Formulas and proof

```js name=formula
const engine = bin('epson:NativeEngine')
const code_ = engine.fn('ColorChange::GetAppliedGrayScaleImpl')
  .summarize(f => f.out(2, { bytes: 4 }), { inputs: { rgb: v.field(v.arg(1), 0) } })

const gray = sym.fn({ rgb: 24 }, c => {
  const r = c.rgb.shr(16), g = c.rgb.shr(8).and(255), b = c.rgb.and(255)
  return r.mul(30).add(g.mul(59)).add(b.mul(11)).div(100).mul(0x010101)
})

report(code_.equals(gray))
```

```json captured
{"answer": "yes", "basis": "proved", "how": "all 16777216 inputs"}
```

`{ rgb: 24 }` means one 24-bit input, so every possible color was checked.

### Test against the real program

```js name=oracle allow=oracle
const epson = oracle.color('grayscale')
const gray = sym.fn({ rgb: 24 }, c => c.rgb.shr(16).mul(30)
  .add(c.rgb.shr(8).and(255).mul(59)).add(c.rgb.and(255).mul(11)).div(100).mul(0x010101))

report(gray.against(epson).samples(2048, { seeds: [8675309, 314159] }))
```

```json captured
{"answer": "yes", "basis": "tested", "tested": 4096, "mismatches": 0}
```

This runs Epson's program, so it needs `--allow oracle`.

## 11. Claims: collecting evidence

```js name=claim
const conv = bin('epson:EPConvertManager').arch('arm64')
const lib = bin('epson:ESCPLib').arch('arm64')
const setting = key => v.out(code.call('CSettingManager::GetData', v.any, key), 2)

const tone = conv.fn('ConvertFilterABWPGammaParameterValue')
  .summarize(f => f.out(1), { inputs: { menu: v.field(v.arg(1), 0) } })

report(claim('The gamma menu reaches the printer command')
  .step('menu 1 becomes 220', tone.over({ menu: [1] }).one().pick('output'), { expect: 220 })
  .step('220 goes to parameter 18', lib.fn('CESCPRABWPSetting::SetGamma')
    .find(code.call('SetESCPRParameter', v.any, $.id, v.contains(setting('ABWPGamma'))))
    .select(m => m.id.constant()).one(), { expect: 18 })
  .missing('a real Epson print job with this command'))
```

```json captured
{
  "claim": "The gamma menu reaches the printer command",
  "answer": "yes",
  "strength": "static",
  "steps": [
    {"step": "menu 1 becomes 220", "answer": "yes", "basis": "static", "value": 220},
    {"step": "220 goes to parameter 18", "answer": "yes", "basis": "static", "value": 18}
  ],
  "missing": ["a real Epson print job with this command"]
}
```

A claim is as strong as its weakest step. Strongest to weakest:
`proved`, `static`, `tested`, `observed`, `stated`.

### Why should I believe it?

```js name=why
report(bin('epson:ESCPLib').arch('arm64').fn('CESCPRABWPSetting::SetGamma').strings().why())
```

```json captured
{
  "value": ["ABWPGamma"],
  "basis": "static",
  "files": [
    {
      "path": "/Library/Printers/EPSON/InkjetPrinter2/Libraries/ESCPLib.framework/Versions/A/ESCPLib",
      "arch": "arm64",
      "sha256": "baba9247..."
    }
  ],
  "assumptions": ["A1", "A2", "A3", "A4", "A5", "A6", "A11", "A12", "A13", "A14"],
  "not_checked": [],
  "warnings": []
}
```

`not_checked` lists calls that the answer relies on and that binq could not check. For
example, a call to a function in another file gets a `const` pointer. binq then assumes
that the call doesn't write there. A verdict or claim step shows the list too, if it
isn't empty.

Don't want such answers? Put `.strict()` after the question, or run the whole script
with `--strict`. Then they become `unknown`:

```js name=strict
const convert = bin('epson:EPConvertManager').arch('arm64').fn('CERCMColorMode::OnConvertColorMode')
report(convert.calls(code.call('CCFMutableDictionary::SetValue', v.any, $.value)).strict())
```

```json captured
{
  "unknown": "it relies on 4 calls that were not checked, such as the call to CCFDictionary::GetValue at 0x42418, argument 2 (A12: CCFNumber::GetValue: the code of CFNumberGetValue is not in this file)"
}
```

`.why()` covers one question. A value taken out with `run()` is a plain JavaScript value
and has no `.why()`. `binq.py run` lists the unchecked calls behind those values as text
after the results.

## 12. Parameters

```js name=params
const menu = param.choice('menu', [0, 1, 2, 3, 4], { value: 1, label: 'Menu position' })
const tone = bin('epson:EPConvertManager').arch('arm64')
  .fn('ConvertFilterABWPGammaParameterValue')
  .summarize(f => f.out(1), { inputs: { menu: v.field(v.arg(1), 0) } })
report(tone.over({ menu: [menu] }).one())
```

```json captured
{"menu": 1, "output": 220}
```

```sh
binq.py run my-script.js --param menu=3     # change it
binq.py params my-script.js                 # list them as JSON, for a user interface
```

`param.slider(name, {min, max, step, value})`, `param.choice`, `param.toggle`,
`param.text`, `param.file`. Wrong values stop with a clear message.

## 13. Fragments: adding your own words

```js name=fragment
const epson = fragment('epson', {
  setting: key => v.out(code.call('CSettingManager::GetData', v.any, key), 2),
}).extend('Function', parts => ({
  serializes: f => f
    .find(code.call('SetESCPRParameter', v.any, $.id, v.contains(parts.setting($.key))))
    .select(m => ({ id: m.id.constant(), key: m.key.string() })),
}))

const lib = bin('epson:ESCPLib').arch('arm64').use(epson)
report(lib.fn('CESCPRABWPSetting::SetContrast').serializes().one())
```

```json captured
{"id": 26, "key": "ABWPContrast"}
```

`parts` are the pieces that can be swapped. A fragment for another driver reuses
the method and changes one part:

```js
const other = epson.with({ setting: key => v.result(code.call('OtherManager::Get', v.any, key)) })
```

Put a fragment in its own file and use it with `require('./lib/epson.js')`.

## 14. Live lambdas

```js name=live
const names = bin('epson:ESCPLib').arch('arm64').cls('CESCPRABWPSetting').fns('Set*')
report(names.map(live(r => r.name.replace(/^.*::Set|\(\)$/g, '').toLowerCase())).sort())
```

```json captured
[
  "brightness",
  "colorcircle",
  "contrast",
  "gamma",
  "highlightpointshiftmode",
  "highlighttonality",
  "maxopticaldensity",
  "shadowtonality"
]
```

Without `live`, the lambda runs once on a stand-in value and is recorded.
With `live`, it runs on every real row. Live results are never cached.

## 15. Byte layouts

```js name=codec
const level = codec.i32be({ min: -25, max: 25 })
const setb = codec.command('q', 'setb', {
  circleX: codec.i32be(), circleY: codec.i32be(),
  gamma: codec.i32be({ choices: [160, 180, 200, 220, 240], value: 220 }),
  brightness: level, contrast: level, shadow: level, highlight: level,
  density: codec.i32be({ min: -50, max: 50 }),
  highlightPoint: codec.i32be({ choices: [0, 1, 2], value: 0 }),
})
const bytes = setb.encode({ contrast: 10 })
report({ size: bytes.length, hex: bytes.hex(), back: setb.decode(bytes).contrast, offsets: setb.offsets() })
```

```json captured
{
  "size": 46,
  "hex": "1b7124000000736574620000000000000000000000dc000000000000000a00000000000000000000000000000000",
  "back": 10,
  "offsets": {
    "circleX": 0,
    "circleY": 4,
    "gamma": 8,
    "brightness": 12,
    "contrast": 16,
    "shadow": 20,
    "highlight": 24,
    "density": 28,
    "highlightPoint": 32
  }
}
```

### Two theories about the same bytes

```js name=theories
const level = codec.i32be({ min: -25, max: 25 })
const ours = codec.command('q', 'setb', { circleX: codec.i32be(), circleY: codec.i32be(),
  gamma: codec.i32be({ value: 220 }), brightness: level, contrast: level, shadow: level,
  highlight: level, density: codec.i32be(), highlightPoint: codec.i32be() })
const theirs = ours.variant(f => f.remove('contrast').replace('highlightPoint', codec.u64be()))

report({ sameSize: ours.size === theirs.size, firstDifference: ours.diff(theirs),
         test: ours.distinguish(theirs, { change: 'contrast', value: 10 }) })
```

```json captured
{
  "sameSize": true,
  "firstDifference": {"byte": 16, "ours": "contrast", "theirs": "shadow"},
  "test": {
    "bytes": "1b7124000000736574620000000000000000000000dc000000000000000a00000000000000000000000000000000",
    "underOurs": {"contrast": 10},
    "underTheirs": {"shadow": 10}
  }
}
```

`distinguish` names a test print whose result should differ between the theories.

## 16. Editing a print job

```js name=stream
const job = stream.read('tests/fixtures/binq/neutral-header.escpr')
report(job.commands().select(c => ({ name: c.name, at: c.offset })))
```

```json captured
[
  {"name": "q-setq", "at": 116},
  {"name": "q-seti", "at": 135},
  {"name": "j-setj", "at": 155},
  {"name": "p-sttp", "at": 187},
  {"name": "p-setq", "at": 197},
  {"name": "p-setn", "at": 219},
  {"name": "d-bsnd", "at": 230},
  {"name": "p-endp", "at": 248},
  {"name": "j-endj", "at": 259}
]
```

```js
job.before('j-setj', setb.encode({ gamma: 220 }))   // returns a new job
   .after('p-sttp', pageQuality.encode({ lut: 7, gamma: 220, plane: 3 }))
   .preserve('raster')                              // fail if picture bytes change
   .write('artifacts/out.escpr')                    // needs --allow-write artifacts
```

## 17. Talking to the printer

Session steps happen **immediately**, in order.

```js
session('ipps://EPSON5ADBED.local.:631/ipp/print', p => {
  report(p.status())
})
```

```json expected
{ "state": "idle", "reasons": "none", "alert": "idle" }
```

| Method | Needs |
|---|---|
| `p.status()`, `p.jobs()` | `--allow printer-status` |
| `p.print(file, {media, confirm})` | `--allow print`, and `confirm` must return `true` |
| `job.status()`, `job.until(test, {seconds})` | `--allow printer-status` |
| `job.cancel()` | `--allow print` |

## 18. Error messages

| You write | binq says |
|---|---|
| `f.stings()` | `Function has no 'stings'. Did you mean 'strings'?` |
| `lib.fn('SetGama')` | `No function matches 'SetGama' in ESCPLib Closest: ...SetGamma()` |
| `lib.fn('SetGamma')` | `'SetGamma' matches 2 functions Choose one: ...` |
| `bin(x).fn('f')` on a file with two versions | `Choose a processor first: .arch('x86_64') or .arch('arm64')` |
| `r => r.id + 1` | `Operators such as '+' and '<' can't be recorded. Use .add(), ...` |
| `r => r.id === 1` | `The lambda always gives false. '===', '&&' and '!' can't be recorded. ...` |
| `setb.encode({contrast: 80})` | `contrast = 80 is outside -25..25.` |
| `rows.one()` with 3 rows | `Expected 1 row, found 3: ...` |
| an input that nothing depends on | `The input 'x' is never read Check its pattern. ...` |
| `bin('/etc/hosts')` | `Reading /etc/hosts is not allowed. Use --allow-read /etc/hosts` |
| `code.cal('x')` | `code has no 'cal'. Did you mean 'call'?` |

Most errors also give the script's line. QuickJS doesn't know the line of a bare
lookup such as `f.name = 1`, so binq leaves it out there instead of guessing.

## 19. Reference

Every lazy part also has the methods of **Lazy**.

| Part | Methods |
|---|---|
| **Lazy** | `run()` `why()` `plan()` `fingerprint()` `strict()` `expect(value)` `use(fragment)` |
| **Binary** | `arch(name)` `archs()` `info()` `sha256()` `fn(name)` `fns(glob)` `cls(name)` `at(address)` `has(name)` `symbols(glob)` `imports(glob)` `exports(glob)` `strings(glob)` `data(nameOrAddress)` |
| **Function** | `info()` `strings()` `calls(pattern?)` `find(pattern)` `never(pattern)` `neverNamed(pattern)` `always(pattern)` `branches()` `steps()` `summarize(effect, {inputs, assume, limits})` |
| **Class** | `fn(name)` `fns(glob)` `vtable()` |
| **VTable** | `slot(offset)` `entries(count)` `address()` |
| **Rows** | `select` `map` `where` `flatMap` `sort` `unique` `concat` `limit` `keyBy` `join` `join_text` `one` `first` `last` `at` `count` `pick` `includes` `any` `every` |
| **Matches** (also Rows) | `guard()` `resolve(vtable)` `after(pattern)` |
| **Match** (also Value) | `guard()` `guardedBy(pattern)` `arg(n)` |
| **Value**, from code | `constant()` `string()` `text()` `hex()` `is(pattern)` `get(pattern, hole)` |
| **Value**, any | `eq ne lt le gt ge` `add sub mul div mod` `and or xor shl shr not` `startsWith endsWith includes` `concat` `toText` `number` `size` `at` `slice` `keys` `values` `if` `col` `pick` `rows` |
| **Data** | `array(type, {count, bytes or until})` `read(type)` `address()` `offset(n)` |
| **Summary** | `over(domain)` `paths()` `output()` `equals(summaryOrFormula)` |
| **Formula** | `equals(other)` `over(domain)` `against(oracle).samples(n, {seeds})` |
| **Oracle** | `ask(input)` `samples(n, seed)` `image(options)` |
| **Document** | `at(...keys)` `keys()` `rows()` `has(key)` `value()` `sha256()` `same(other)` |
| **PPD** (also Document) | `choices(option)` `constraints()` |
| **Text** (also Document) | `capture(regex)` `all(regex)` `has(textOrRegex)` `between(a, b)` |
| **Claim** | `step(name, part, {expect})` `observed(name, evidence)` `stated(name, source)` `missing(text)` |
| **Stream** | `commands()` `get(name)` `before` `after` `replace` `preserve('raster')` `sha256()` `write(path)` |

| Starting point | Makes |
|---|---|
| `bin(path)` | A Binary |
| `doc.plist` `doc.json` `doc.xml` `doc.ppd` `doc.text` | A Document |
| `doc.list(folder, glob)` | Rows of file names |
| `sym.fn(bits, fn)` | A Formula |
| `oracle.color(mode)` `oracle.engine(command, options)` | An Oracle |
| `stream.read(path)` | A Stream |
| `facts(value)` | A Value made from plain data |
| `param.slider` `choice` `toggle` `text` `file` | A plain value the person may set |
| `codec.command` `codec.layout` | A byte layout |

**Effects** for `summarize`: `f.ret()` `f.out(n)` `f.call(name).arg(n)`
`f.call(name).reached()` `f.vcall(slot)` `f.store(address)`. Options: `{bytes}`
`{signed}` `{float}`. After `arg(n)`: `.deref(bytes, {offset})`.

**Limits** for `summarize`: `{paths: 4000, turns: 3, steps: 20000}`.

**Verdict:** `{ answer, basis, how?, why?, example?, not_checked? }`

### Command line

| Command | Does |
|---|---|
| `binq.py run SCRIPT.js` | Runs a script and prints its reports |
| `binq.py plan SCRIPT.js` | Shows what it would ask, without running it |
| `binq.py params SCRIPT.js` | Lists its parameters |
| `binq.py guide GUIDE.md` | Checks the examples in a guide |
| `binq.py cache` | Shows how many answers are saved. `--clear` removes them |

| Option | Does |
|---|---|
| `--param NAME=VALUE` | Sets a parameter |
| `--swap NAME=PATH` | Reads another file instead of `epson:NAME` |
| `--save FILE`, `--against FILE` | Keeps reports, or compares with kept ones (`run` only) |
| `--allow`, `--allow-read`, `--allow-write` | Gives permissions |
| `--timeout SECONDS` | Changes the time limit |
| `--strict` | Makes answers `unknown` that rely on an unchecked call |
| `--no-cache` | Works everything out again and saves nothing. `BINQ_CACHE=off` does the same |
