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
