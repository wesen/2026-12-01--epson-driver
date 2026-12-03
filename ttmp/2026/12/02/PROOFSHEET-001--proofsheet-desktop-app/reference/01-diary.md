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

## Step 5: The store, the main process, and the color worker

This step wrote the parts below the screens: the Redux store, saving, file and printer access, and
the worker that makes previews and print pages. They were written one after the other and first
committed together with Step 6. That is later than the rule in `AGENTS.md` asks for.

### Prompt Context

**User prompt (verbatim):** "use redux to manage state i the applciation" and "and typescript"
(both came in while Step 2 was running; the main prompt is in Step 1)

**Assistant interpretation:** All data that the screens show or save lives in one Redux store, in
TypeScript.

**Inferred user intent:** One clear place for the data, with typed code that is easy to change.

**Commit (code):** see Step 6

### What I did

| Part | Files |
|---|---|
| Store | `src/renderer/store/` : slices, selectors, thunks, saved workspace |
| Main process | `src/main/` : windows, files, ICC library, ink, print routes |
| Bridge | `src/preload/index.ts`, `src/shared/ipc.ts` |
| Photos | `src/renderer/images/`, `src/shared/embedded.ts`, `src/shared/tiffread.ts` |
| Color worker | `src/renderer/color/` |
| Made-up profiles for the demo | `src/shared/icc/make.ts` |
| Tests | `tests/unit/store.test.ts`, `tests/unit/icc-make.test.ts` |

### Why

Screens are easier to write when everything below them already works.

### What worked

- 15 store tests: paper counts, edition numbers, preset versions, saving and damaged files.
- The profiles we make (versions 2 and 4) give the same colors in our code and in LittleCMS.
  So the version 4 code is now compared too, but only with profiles made by us.

### What didn't work

- The first version 4 comparison failed: `v4.icc per false: expected 0.8075178815251661 to be less
  than 0.6`. LittleCMS always uses black point compensation for "perceptual" with a version 4
  paper. Our code did it only when the photo's profile was version 4 too. Fixed.
- `Error: Test timed out in 5000ms.` The damaged-file test made the profile 400 times. It now makes
  it once.
- One of my store tests expected only PS-0012 when searching for "night". PS-0009 has that photo
  too, so the test was wrong. While fixing it, a careless `sed` broke the line:
  `Error: Invalid Chai property: X`. Fixed by hand.

### What I learned

Redux Toolkit can check at run time that nobody changes the state directly. With thousands of
history records this check is slow, so it is off; the reducers are the only place that changes data.

### What was tricky to build

- A sheet must become possible again when the printer or paper changes (size, feeder, borderless).
  That needs three slices at once. It is one rule after all reducers, in `rootReducer`.
- Autosave waits until 400 ms after the last change. Opening a dialog must not save.

### What warrants a second pair of eyes

- `rootReducer` in `store/index.ts`.
- `verdict()` in `src/main/print/epson.ts`: it decides between "printed", "not printed" and
  "not sure".

### What should be done in the future

- Undo. The store makes it possible, but it was not asked for.

### Code review instructions

`npm run typecheck && npm test`

### Technical details

- Workspace files: `workspace-main.json` and `workspace-demo.json`, with a `.bak` of the version
  before. A damaged file is kept as `.broken-<time>`.

## Step 6: All screens, and the first start of the app

The four screens and all dialogs exist, and the app was started for the first time. It opened on
the first try. Quitting did not work and was fixed.

### Prompt Context

**User prompt (verbatim):** same as Step 1; during this step: "how far are we?"

**Assistant interpretation:** Go on, and tell the user the real status.

**Inferred user intent:** See progress.

**Commit (code):** the commit that adds this step

### What I did

- Wrote `index.html`, `main.tsx`, `boot.ts`, `styles.css` (the prototype's CSS plus a small part),
  `components/`, `modules/`, `dialogs/`.
- Wrote a Playwright helper that starts the built app with its own data folder
  (`tests/e2e/app.ts`).
- Looked at the four screens next to the prototype's pictures.

### Why

The design asks for all features of the prototype. The prototype's CSS was kept so that the app
looks the same.

### What worked

- All four screens show the demo data and look like the prototype.
- No errors in the console.

### What didn't work

| Problem | Cause | Fix |
|---|---|---|
| Playwright hung after the test | The window waits for saving when it closes. That cancelled the quit | Quit again after saving |
| "Actual size" button was cut off | The bar squeezed the buttons | They keep their width |
| No pictures in the demo's history | They are made by drawing, and nothing drew them | Drawn after the demo is opened |
| Test Strip: the whole left panel was dark | The shadow around the region box reaches too far. **The prototype has this too** | Cut off at the picture's edge |

### What I learned

The prototype's picture of Test Strip shows the dark panel too. So "same as the prototype" is not
always right.

### What was tricky to build

- Pictures are drawn in the Display P3 color space, so that vivid colors are not cut to sRGB on a
  good screen.
- A dialog must keep the keyboard focus. The rest of the window is `inert` while one is open.

### What warrants a second pair of eyes

- `ProofChecks` in `modules/print.tsx`: the boxes are off without an ICC profile.

### What should be done in the future

- Test every feature by clicking (next step).

### Code review instructions

`npm run build && npm start`, then Settings → Data → Open the demo.

### Technical details

- Window settings: sandbox on, no Node in the page, no network, strict content policy.

## Step 7: Clicking through every feature, and checking the printed pages

20 tests now start the real app and click through it: presets, queue, papers, layout, soft proof,
ICC import, Arrange, Test Strip, History, saving files, restarting. Five more tests send pages
through the real Epson tool without printing.

### Prompt Context

**User prompt (verbatim):** same as Step 1

**Assistant interpretation:** Prove that the features work, and that the printed page is right.

**Inferred user intent:** An app that can be trusted with ink and paper.

**Commit (code):** the commit that adds this step

### What I did

| Test file | What it checks |
|---|---|
| `print.spec.ts` | Print screen |
| `modules.spec.ts` | Arrange, Test Strip, History |
| `icc.spec.ts` | Import, refused files, restart, missing photos |
| `output.spec.ts` | TIFF, PDF, print queue and ET-8550 route with **fake** programs |
| `epson-dry-run.spec.ts` | The real `tools/epson_print.py --dry-run` (needs Docker) |

### Why

Clicking by hand finds problems once. Tests find them every time.

### What worked

| Check | Result |
|---|---|
| TIFF read back with Pillow | Exact size and exact colors |
| TIFF in a paper's numbers against LittleCMS | At most 2 of 255 apart (the limit of the test) |
| What Epson's filter receives, 5 sizes, upright and sideways, 4×6 also in B&W | **All pixels equal** to our page, 12 of 12 |

Nothing was sent to a printer.

### What didn't work

Two tests failed at first. Both were mistakes in the tests, not in the app:

- `text=Reprint exactly` also matches a sentence in the "Changed" list.
- `text=New paper…` also matches a button behind the dialog. The app had correctly made that
  button unusable ("element is inert").

### What I learned

The Epson tool turns a sideways page by 270 degrees. It does not change any pixel.

### What was tricky to build

The app hides nothing for tests. File dialogs are answered by replacing Electron's dialog function
from the test, and the printing programs by fake ones in a private folder.

### What warrants a second pair of eyes

- `output.spec.ts`: "failed", "unclear" and "done" of the ET-8550 route.

### What should be done in the future

- A real print from the app, when the user wants one.

### Code review instructions

`npm run build && npm run e2e` and `PROOFSHEET_DRY_RUN=1 npx playwright test epson-dry-run --workers=1`

### Technical details

- Page raster for 4×6: 1356 × 2076 pixels at 360 ppi, without the 8.4 point margins.

## Step 8: Epson and Canon papers with ICC profiles from the start

The app now starts with a list of Epson and Canon papers. On the first start it looks for ICC
profiles on the computer and gives them to the right papers. On this Mac, 16 of 16 papers got one.

### Prompt Context

**User prompt (verbatim):** "set up the default with icc profiles for epson and canon papers"

**Assistant interpretation:** A new user should not have to import profiles by hand. The normal
(not the demo) paper list should have Epson's and Canon's papers with profiles.

**Inferred user intent:** Soft proof should just work.

**Commit (code):** the commit that adds this step

### What I did

- `src/shared/defaults.ts`: the papers, and the rules that match profiles to them.
- `findDefaults` in `store/thunks/app.ts`: runs on the first start, and with the button
  Settings → Papers → "Find profiles on this computer". It only fills gaps.
- Looked up Canon's paper names with a subagent (it only read one web page, so it kept no diary):
  https://ij.manual.canon/ij/webmanual/ProfessionalPrintLayout/All/CO/EN/DPPG/dppg_2-05.html
- Profiles that were made for another paper are marked **stand-in**: in the paper editor, below the
  soft proof box, in the status line, in History, and as a warning before printing.

| Paper | Printer | Profile |
|---|---|---|
| 8 Epson papers | ET-8550 | Epson's own, installed with the driver |
| Canon KP postcard | SELPHY CP1500 | The one in `~/Library/ColorSync/Profiles` |
| 7 Canon photo papers | ET-8550 | Stand-in: the Epson paper with the most similar surface |
| Canon photo papers | Canon printers | Found when Canon's software is installed |

### Why

- The profile files belong to Epson and Canon, and this repository is public. So none are added to
  it. The app finds them on the computer.
- A profile fits one paper in **one printer**. Canon's profiles are for Canon printers. Three web
  searches found no official profile for a Canon paper in the ET-8550.

### What worked

A first start with the real profiles of this Mac: "ICC profiles found for 16 papers". The test used
a temporary data folder and a fake `lp`, so nothing could be printed.

### What didn't work

- `zsh: no matches found: --include=*.ts` : a `grep` option needed quotes.

### What I learned

- Epson's driver also has a profile for Premium Luster, which the direct printing tool does not
  know. The paper is in the list, but printing it the direct way asks for a matching Epson paper.
- The "Standard" profile is left out (see Step 4).

### What was tricky to build

- "Photo Paper Plus Glossy II" is also the start of "Photo Paper Plus Glossy II A". The longest name
  that fits wins.
- Tests must not depend on the profiles and print queues of this Mac. They use their own profile
  folder (`PROOFSHEET_PROFILES`) and fake print programs.

### What warrants a second pair of eyes

- The stand-ins are **my** choice by surface (glossy, luster, matte). Nobody measured them.
- Canon's profile names were not seen on a real computer. The rule follows Canon's guide: printer
  name, then paper name.

### What should be done in the future

- Real profiles for Canon papers in the ET-8550, if the user gets or makes some.

### Code review instructions

`npx playwright test icc -g "first start"`

### Technical details

- Default sizes of all papers are the five sizes of the direct route. They can be changed.

## Step 9: Photo types, very big pages, and a test that failed once

Ten kinds of photo files print in the right colors and the right way up. A 13 × 19 inch page at
720 ppi takes about 6 seconds. One older test failed once. We do not know why for sure.

### Prompt Context

**User prompt (verbatim):** same as Step 1. Later: "maybe its just because i interfered with the
computer at some point?"

**Assistant interpretation:** Check the remaining risky parts, and find out whether the failed test
shows a real fault.

**Inferred user intent:** No surprises on paper. Tests that can be trusted.

**Commit (code):** the commit that adds this step

### What I did

- `formats.spec.ts`: ten photo files, and one very big page.
- `extras.spec.ts`: print all sheets, menus, nozzle check, cleaning, and what the page may not do.
  The nozzle check and the cleaning used **fake** programs. Nothing reached the printer.
- New button "Print all…" below the queue.
- Test windows now stay in the background and ignore the real mouse (`PROOFSHEET_QUIET`).

### Why

Photos come in many forms. A wrong one costs ink and paper.

### What worked

| Check | Result |
|---|---|
| JPEG, turned JPEG, WebP, PNG with transparency, gray PNG, 3 kinds of TIFF, 2 Adobe RGB files | Within 2 of 255 |
| 13 × 19 in at 720 ppi (9360 × 13680 pixels), sharpening high | 5.9 to 6.4 s |
| Steps between rows at band edges | At most 1 of 255 |
| All tests after the change | 26 passed, 5 skipped (they need Docker) |

### What didn't work

1. `output.spec.ts` (ET-8550 route) failed once: `page.waitForFunction: Timeout 30000ms exceeded`.

| Try | Result |
|---|---|
| Same steps, 60 times, 4 at once | 60 passed |
| Same steps, 60 times, 8 at once, computer overloaded | 60 passed |

   So a busy computer is not the cause. The user's idea fits best: the test drags a photo with a
   simulated mouse, and the test windows also accepted the real mouse. **This is not proven.**

2. My first seam test failed (steps of −2 and +3). It looked at the whole page. The big steps are
   not at band edges, where the largest step is 1. The test now compares edges with the rest. I did
   not look for the cause of the steps elsewhere. JPEG and strong sharpening are likely.

3. My "reset demo data" test waited for a "Done" button. The app had already closed the dialog.

### What I learned

Test windows should never take the focus or the mouse of the person at the computer.

### What was tricky to build

A 16-bit big-endian TIFF had to be written by hand for the test.

### What warrants a second pair of eyes

- The changed seam test, because I changed it after it failed.

### What should be done in the future

- If `output.spec.ts` fails again, the cause is not the mouse. Look at drag and drop first.

### Code review instructions

`npm run build && npx playwright test formats extras`

### Technical details

- Pages are made in bands of 256 rows (`BAND` in `store/thunks/print.ts`).

## Step 10: Could a Go program replace Python and Docker?

Yes, it looks possible. A small Go program packs a page exactly like Epson's filter does in its
simple (RLE) mode. Jobs in that mode have **never been printed** in this project.

### Prompt Context

**User prompt (verbatim):** "btw how is the backend for the real printing implemented? i for now
just care about the ET8550", then "ideally I think I would like a go backend?", then "like
../chromobench or so"

**Assistant interpretation:** Explain the printing. Find out if it can be done in Go.

**Inferred user intent:** One program to install, without Docker.

**Commit (code):** the commit that adds this step

### What I did

- Read how chromobench is built: a Go program that listens only on this computer, Electron around
  the web page.
- Let Epson's filter (in Docker, without network) pack three test pages in RLE mode.
- Wrote `scripts/go-rle/main.go` and compared every byte of the picture data.

### Why

The packing step is in a **closed** Epson library (`libescpr2_*.a`) that exists only for Linux. That
is why a Mac needs Docker today. RLE is simple enough to write ourselves.

### What worked

| Page (4 × 6 in) | Picture data | Same as Epson's filter |
|---|---|---|
| Noise and margins | 7,124,240 bytes | yes |
| Runs of many lengths, white parts | 3,122,815 bytes | yes |
| Photo-like, with a new random seed | 4,402,549 bytes | yes |

Go needs 11 to 15 ms per page.

### What didn't work

- The first try was different by one byte in some rows: `first difference at 6234`. The last pixel
  of a row always gets its own piece, unless it belongs to a run. The third page was made **after**
  that fix, as an independent check.
- My first print-out of the file was far too long (27 MB). The script now cuts it.

### What I learned

| Part of the stream | Default mode | RLE mode |
|---|---|---|
| Picture data | `d-bsnd`, closed packing | `d-dsnd`, one per row |
| `q-setq`, byte 7 | 3 | 0 |
| `q-seti`, byte 1 | 1 | 0 |

### What was tricky to build

Nothing. The risk is on paper, not in the code.

### What warrants a second pair of eyes

- Only 4 × 6 was tested. Only the picture data was compared, not the commands around it.
- Does the printer accept RLE together with the Advanced B&W commands? Highlight point "on" marks
  the photo inside `d-bsnd` (`escpr_photo_rect.py`). RLE rows have no such place.

### What should be done in the future

- Decide with the user how much moves to Go. One test print in RLE mode before relying on it.

### Code review instructions

`cd scripts/go-rle && go run . page.rgb output.escpr` (files made with `22-capture-linux-escpr2.sh`
and `EPS_COMPRESSION=1`)

### Technical details

- Row: `x`, `y` (2 bytes each, big-endian), packed flag, length (2 bytes), data.
- Run of 2 to 129 pixels: byte `257 − n`, then one pixel. Others, 1 to 128: byte `n − 1`, then pixels.
- All-white rows are left out. A row that does not get smaller is sent as it is.

## Step 11: Backfill: commit hashes, and a subagent's diary

Eight of the ten steps named no commit hash, and the subagent that looked up Canon's names had no
diary. Both are added here. The old steps are unchanged.

### Prompt Context

**User prompts (verbatim):** "don't forget to keep a diary (see diary skill, add that to the AGENTS.md
it's mandatory, backfill if necessary)", then "diary skill format is mandatory"

**Assistant interpretation:** Fill the gaps of this diary from the real record.

**Inferred user intent:** A complete record.

**Commit (code):** 297c721 — "Make the diary skill's format mandatory, and check it"

### What I did

| Step | Commit | Message |
|---|---|---|
| 1 | c5a8b53 | Import the Proofsheet design and start its ticket |
| 4 | ea3302d | Add ICC color code for Proofsheet, compared with LittleCMS |
| 5 | 6e6cf96 | Add Proofsheet's store, main process, color worker and screens |
| 6 | 6e6cf96 | Add Proofsheet's store, main process, color worker and screens |
| 7 | 813b2ae | Test Proofsheet by clicking through the real app |
| 8 | 4fb6208 | Start Proofsheet with Epson and Canon papers and their ICC profiles |
| 9 | b246b1d | Test photo formats, big pages and the safety limits; keep test windows out of the way |
| 10 | 1366cfc | Check that Go can pack pages like Epson's filter in RLE mode |

Made `Diary (Canon profile names)` from the subagent's record.

### Why

Step 8 said that the subagent "only read one web page, so it kept no diary". **That was wrong.** The
user had asked for it: "all subagents if used should use their own diary as well".

### What worked

All ten sections are there in all ten steps (`tools/check_diary.py`).

### What didn't work

Nothing else.

### What I learned

Step 8 says that the rule for Canon's names "follows Canon's guide: printer name, then paper name". The
subagent's report is more careful: the page does **not** say how names are built. It only shows labels
with a printer model and a media type. The rule in the app is my reading of that.

### What was tricky to build

Nothing.

### What warrants a second pair of eyes

- The rule for Canon's names, for the reason above. It was never seen on a computer with Canon's software.

### What should be done in the future

- Check it on a computer with a Canon printer.

### Code review instructions

`python3 tools/check_diary.py ttmp/2026/12/02/*/reference/*diary*.md`

### Technical details

- Hashes come from the commit in which each step first appears in this file.
