---
Title: Diary
Ticket: PROOFSHEET-001
Status: active
Topics:
    - electron
    - printing
    - color-management
    - redux
    - typescript
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Step by step record of building the Proofsheet desktop app"
LastUpdated: 2026-12-02T20:31:24.548726-05:00
WhatFor: "Following what was done, what failed, and why"
WhenToUse: "Before continuing or reviewing the Proofsheet app"
---

# Diary

## Goal

Build Proofsheet, a desktop photo printing app for macOS and Linux, from the imported
design. This diary records what was done, what failed, and what was learned.

## Context

| Thing | Where |
|---|---|
| Imported design (never changed) | `proofsheet/design/` |
| App code | `proofsheet/` |
| Design document | `../design-doc/01-proofsheet-app-design.md` |
| Printing tools the app uses | `tools/`, ticket EPSON-001 |

## Step 1: Import the design, make the ticket, make the diary a rule

The design zip is now in the repository, unchanged. The ticket PROOFSHEET-001 exists with a
design document and this diary. `AGENTS.md` makes a diary mandatory for every agent,
including subagents, which must each keep their own.

I also read the whole prototype (960 lines), its tests, and the six concept screens, and
looked at how the existing printing tools treat color. No app code yet.

### Prompt Context

**User prompt (verbatim):** "make an electorn app (for mac and for linux) using this design ~/Downloads/proofsheet-workspace.zip . Import it all, then implement it by adding all the features. The soft proof requires import ICC when defining / editing the paper profile.

create a new docmgr ticket, study the prototype, write a detailed design doc (see skiills). Then implement, step by step, keep a detailed diary as you go (mandatory, add to AGENTS.md), and all subagents if used should use their own diary as well. Commit at appropriate intervals."

Two more messages came while I was reading: "use redux to manage state i the applciation" and "and typescript".

**Assistant interpretation:** Import the zip unchanged. Make a ticket, a design document and a diary. Then build the app in TypeScript with Redux, with every feature of the design, for macOS and Linux. Soft proof must use a real ICC file that the user imports in the paper editor.

**Inferred user intent:** A real, usable printing app that replaces the mock-up, with a record good enough to review or hand over.

**Commit (code):** the commit that adds this entry — "Import the Proofsheet design and start its ticket"

### What I did

- Unzipped `proofsheet-workspace.zip` outside the repository and checked for links (none).
- Copied its 30 files to `proofsheet/design/`. `diff -r` says they are identical.
- Made the branch `proofsheet` from `fcd35fe` in the worktree. `main` is untouched.
- Added four topics to the docmgr vocabulary and created the ticket and its documents.
- Wrote `AGENTS.md`.
- Read `prototype/index.html` completely, and the text of the six concept screens.
- Checked what the printing tools do with color (`tools/escpr_image.py`).

### Why

A copy that is never changed lets anyone compare the app with the design later.

### What worked

- The import is byte for byte the same as the zip.
- The prototype is compact: one state object, one `setKey` function, and an action table.
  That maps well onto Redux.

### What didn't work

- I tried to run a color package, `lcms-wasm` 1.0.5, outside the project to see whether it
  can open Epson's 759 KB profiles. The run was blocked by the permission check
  ("Permission for this action was denied by the Claude Code auto mode classifier").
  I did not retry. The app will read ICC profiles with its own TypeScript code instead.
- Moving into folders outside the worktree resets my shell to the main checkout, which is
  38 commits behind. I now name the worktree at the start of each command.

### What I learned

| Question | Answer |
|---|---|
| Which design file is current? | `prototype/index.html`. The concept screens are the first idea, "included for reference" |
| Is the prototype's data real? | No. Its README says printers, papers, lots, inks and photos are made up |
| How does the prototype soft proof? | It fakes it with a white, a black and one saturation number per paper. No ICC |
| What does the direct ET-8550 route do with color? | Untagged pictures pass through unchanged as sRGB. Tagged ones are converted to sRGB |
| Can the direct route switch off the printer's own color conversion? | Not known. Epson's Mac driver has "Off (No Color Adjustment)", `EPIJ_CMat=3` |
| Is there a trusted color engine to compare with? | Yes: LittleCMS 2.16 inside Pillow in `.venv` |

### What was tricky to build

Nothing yet.

### What warrants a second pair of eyes

- The import adds 7.3 MB, mostly screenshots, to a public repository.

### What should be done in the future

- Write the design document.

### Code review instructions

- Compare `proofsheet/design/` with the zip: `diff -r`.
- Read `AGENTS.md`.

### Technical details

- Ticket folder: `ttmp/2026/12/02/PROOFSHEET-001--proofsheet-desktop-app/`.

## Step 2: Write and review the design document

The design document describes the screens, the data, the color code, the print routes, and nine
phases of work. A second pass found six weak spots and fixed them.

The biggest change from the prototype: color and output settings now belong to each sheet.

### Prompt Context

**User prompt (verbatim):** same as Step 1.

**Assistant interpretation:** A document that a new person could build the app from.

**Inferred user intent:** Think before coding, and leave the reasons behind.

**Commit (code):** 13a5927 — "Draft the Proofsheet design document"; the review is in cae36ec

### What I did

- Wrote `design-doc/01-proofsheet-app-design.md` (19 sections, 10 decisions).
- Listed every prototype feature with its line numbers (section 4.2).
- Added nine tasks, one per phase.

### Why

The prototype shows what the app should do, not how to make it real.

### What worked

- Listing what is fake in the prototype (section 4.4) showed most of the real work.

### What didn't work

- Nothing failed.

### What I learned

- In the prototype, color settings are global. "Print all" would print every sheet with the
  settings of the last preset used.

### What was tricky to build

Deciding what to do about color on the direct ET-8550 route. It cannot switch off the printer's
own color conversion. Decision D6: the app blocks it and says why, instead of printing wrong colors.

### What warrants a second pair of eyes

- Decisions D6 and D9.

### What should be done in the future

- Answer the open questions in section 16 with test prints, when the user wants to.

### Code review instructions

Read sections 4.4, 8.6 and 11 of the design document.

### Technical details

None.

## Step 3: Project setup and the pure logic (phases 1 and 2, first part)

The project builds with Electron, TypeScript, React and Redux Toolkit. The logic for sheets,
packing, test strips, checks and adjustments is done. It gives the same answers as the
prototype's own code on thousands of random inputs.

### Prompt Context

**User prompt (verbatim):** same as Step 1.

**Assistant interpretation:** Start building, logic first.

**Inferred user intent:** The real app should behave like the design.

**Commit (code):** cae36ec — "Add the Proofsheet project and its sheet, packing and strip logic"

### What I did

- Installed packages with exact versions, none newer than 18 November 2026.
- Wrote `src/shared/` : `units`, `types`, `catalog`, `geometry`, `pack`, `strip`, `adjust`, `checks`, `demo`.
- Wrote `tests/unit/prototype.ts`. It cuts the functions out of the imported HTML file and runs
  them. `same-as-prototype.test.ts` compares.

### Why

Comparing with the running prototype is stronger than tests written from reading it.

### What worked

| Compared | Random cases | Result |
|---|---|---|
| Photo in a box | 2000 | same |
| Sheet layouts and ppi | 800 | same |
| Checks before printing | 400 | same |
| Packing | 300 | same |
| Arrange with random settings | 121 | same |
| Test strips | 300 | same |
| Adjustments on pixels | 60 | same |

### What didn't work

- `npm audit` reports 8 known problems. All are in the packaging tool (`electron-builder`), not in
  code that ships. The critical one (`cross-spawn`) only affects Windows. The fixes are newer than
  my cut-off date.

### What I learned

- The prototype repeats a low-ppi warning for every copy of the same photo. The app shows it once.
  The test removes those repeats before comparing.

### What was tricky to build

The prototype keeps everything in global variables. Our functions take what they need as
arguments (`Ctx`), so they can be used from Redux selectors.

### What warrants a second pair of eyes

- `fixSheet` in `geometry.ts` goes further than the prototype: it only picks feeders that the
  chosen printer has.

### What should be done in the future

- Update the packaging tool when the fixed versions are two weeks old.

### Code review instructions

`cd proofsheet && npm ci && npx vitest run tests/unit/same-as-prototype.test.ts`

### Technical details

- Electron 45.3.4, electron-vite 6.0.0, Vite 8.3.8, TypeScript 7.0.2, React 19.3.1,
  Redux Toolkit 2.14.0, Vitest 5.1.0, Playwright 1.65.1.

## Step 4: ICC color code, compared with LittleCMS (phase 4)

The app can read ICC profiles, convert colors for a paper, make a soft proof, and find colors a
paper cannot show. It is written in TypeScript. On Epson's nine ET-8550 profiles it gives the same
numbers as LittleCMS, apart from rounding.

### Prompt Context

**User prompt (verbatim):** same as Step 1.

**Assistant interpretation:** The soft proof must be real, from an imported ICC file.

**Inferred user intent:** See on screen what will come out of the printer.

**Commit (code):** the commit that adds this entry

### What I did

- Wrote `src/shared/icc/`: `math`, `profile`, `lut`, `space`, `transform`.
- Wrote `tests/icc/reference.py`, which asks LittleCMS 2.16 (in Pillow) for 976 colors.
- Wrote `tests/unit/littlecms.test.ts`, which compares. It is skipped on computers without
  Epson's profiles.

### Why

Wrong color math can look right on screen. Only numbers show it.

### What worked

Nine profiles × 2 intents × with and without black point compensation:

| What | Result |
|---|---|
| Numbers sent to the printer (0 to 255) | biggest difference 0.5 — just rounding |
| Soft proof on screen | ΔE 0.2 on average, 0.7 at most — also rounding |
| Gamut warning | same for 98.4 to 99.5 % of colors. Ours marks a few more at the edge |
| Fast 33-step table against the exact math | ΔE 0.26 on average, 1.2 at most |

ΔE is the distance between two colors. Under 1 is hardly visible.

### What didn't work

- My first report printed nothing, because the test runner hides console output. The test now
  writes the report to the file named in `REPORT`.

### What I learned

- Epson's Photo Glossy, Premium Glossy, Premium Luster, Premium Semigloss and Ultra Glossy
  profiles hold **the same color table** (A2B1 hash `f1439da5`). That fits the user's finding that
  prints on these settings look almost the same.
- Paper facts from the profiles (Lab lightness, with paper white included):

| Paper | White | Black |
|---|---|---|
| Glossy papers | 97.1 | 3.6 |
| Matte | 96.5 | 12.8 |
| Velvet Fine Art | 97.5 | 13.8 |
| Photo Quality Ink Jet | 94.5 | 14.0 |

- The "Standard" profile has a strange blue white (b = −19.5). It looks like a general profile,
  not a paper.

### What was tricky to build

- Version 2 profiles write Lab in 16 bits with a different scale than version 4.
- LittleCMS reads Lab-to-printer tables in a simpler way (trilinear) than the others
  (tetrahedral). Matching that was needed for equal numbers.
- Black point of a paper: a curve is fitted to the dark end. Without it, shadows differ.

### What warrants a second pair of eyes

- No version 4 paper profile (`mAB`/`mBA`) was available to compare with. That code is tested only
  with profiles we make ourselves (next steps).

### What should be done in the future

- Compare with a real version 4 paper profile.

### Code review instructions

`REPORT=/some/file npx vitest run tests/unit/littlecms.test.ts`, then read the file.

### Technical details

- Gamut warning rule: section 8.4 of the design document.
