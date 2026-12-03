---
Title: Proofsheet app design
Ticket: PROOFSHEET-001
Status: active
Topics:
    - electron
    - printing
    - color-management
    - redux
    - typescript
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "How the Proofsheet desktop app is built: screens, data, color, printing, and the order of work"
LastUpdated: 2026-12-02T20:31:24.476345-05:00
WhatFor: "Understanding or extending the app"
WhenToUse: "Before changing app code"
---

# Proofsheet app design

## 1. Short version

Proofsheet is a desktop program for printing photos. It runs on macOS and Linux. It puts
photos on sheets of paper, packs many prints onto few sheets, prints test strips, shows how a
print will look on a given paper, prints, and remembers how every print was made.

| Question | Answer |
|---|---|
| Built with | Electron, TypeScript, React, Redux (Redux Toolkit) |
| Where the design comes from | `proofsheet/design/prototype/index.html`, imported unchanged |
| What is new compared with the prototype | Real photos, real ICC profiles, a paper editor, saved data, real printing |
| How the soft proof works | With an ICC profile that the user imports in the paper editor. No ICC, no soft proof |
| How it prints on the ET-8550 | It runs the tested Python tools in `tools/` |
| How it prints on other printers | Through the system's print service (CUPS) |
| Can it print by accident? | No. Only a click on Print in the print dialog sends a job |

## 2. What must work

The user asked for these things:

| # | Requirement | Source |
|---|---|---|
| R1 | An Electron app for macOS and Linux | user |
| R2 | All features of the design | user |
| R3 | Soft proof needs an ICC profile, imported when a paper is made or edited | user |
| R4 | State is managed with Redux | user |
| R5 | Written in TypeScript | user |
| R6 | Detailed diary, commits along the way | user |

Not part of this work: RAW files, video, cloud sync, editing photos beyond the five print
adjustments, Windows.

## 3. Words used here

| Word | Meaning |
|---|---|
| **Sheet** | One piece of paper to print, with photos placed on it |
| **Cell** | One place for a photo on a sheet that is laid out as a grid |
| **Packed sheet** | A sheet made by Arrange, with prints at free positions |
| **Feeder (source)** | Where the printer takes paper from |
| **Device color** | The numbers a screen or printer takes. The same numbers look different on each device |
| **Lab** | A way to write colors by how people see them. L is lightness, a and b are color |
| **ICC profile** | A file that links a device's numbers to Lab, in both directions |
| **A2B / B2A** | The two directions in a profile: device to Lab / Lab to device |
| **PCS** | "Profile connection space". The shared middle step between two profiles: Lab or XYZ |
| **Gamut** | All colors a device can make |
| **Rendering intent** | What to do with colors outside the gamut. *Relative* clips them. *Perceptual* shifts everything a little |
| **Black point compensation (BPC)** | Scales dark tones so the darkest input becomes the darkest black the paper can show |
| **Soft proof** | Showing on screen how the print will look |
| **ABW** | Epson's Advanced Black & White mode: the printer makes neutral grays itself |
| **CUPS** | The print service on macOS and Linux |
| **Main / preload / renderer** | Electron's three parts: the program with file access, a small guarded bridge, and the window |
| **Redux store** | One object that holds the app's state. It changes only through named actions |
| **Slice** | One part of the store with its own actions |

## 4. The prototype

### 4.1 Screens

```
┌────────────────────────────────────────────────────────────────┐
│ Proofsheet  catalog name        Print│Arrange│Test Strip│History ⚙│
├───────────┬──────────────────────────────────┬─────────────────┤
│ left      │ stage: the sheet / packed sheets │ right           │
│ presets,  │ / the strip / the history table  │ settings panels │
│ queue     ├──────────────────────────────────┤                 │
│           │ bar: position, checks, toggles   │ [Test strip][Print]│
├───────────┴──────────────────────────────────┴─────────────────┤
│ filmstrip: all photos                          [Import photos…] │
└────────────────────────────────────────────────────────────────┘
```

Sizes: top 46 px, left 252 px, right 304 px, filmstrip 128 px. Under 1100 px wide the left side
becomes a drawer. Under 720 px everything is stacked.

### 4.2 Features, and where they are in the prototype

Line numbers are in `proofsheet/design/prototype/index.html`.

| Area | Feature | Lines |
|---|---|---|
| **Print** | Presets: built in and own, apply, save, edit, update with versions and notes, delete | 463-466, 806-814, 864-871 |
| | Queue: select, add, duplicate, remove, previous/next, arrow keys | 467-469, 847-852, 902 |
| | Printer choice, ink levels, low-ink warning | 473-474 |
| | Paper, size, feeder, orientation, roll length, borderless with reasons, handling, box/lot | 476-481 |
| | Layout templates, rows, columns, margins (linked or not), gap, fit/fill, rotate, crop marks, captions | 483-493 |
| | Photo facts (size, ppi), adjustments with remove, to test strip, remove from sheet | 494-502 |
| | Color: app or printer, profile, intent, BPC, soft proof, gamut warning | 504-508 |
| | Print job: quality, ppi, sharpening | 509-510 |
| | Checks before printing | 429-442 |
| | Print dialog with limited edition numbering | 830-838, 873 |
| | Margins guide, drag and drop, click to place, drop files | 524, 853, 916-925 |
| **Arrange** | Choose photos, size per photo or one size, lock sizes | 613-626 |
| | Fit to N sheets; shrink all evenly or biggest first; smallest scale; standard sizes; shrink too-big prints | 583-612 |
| | Packing: easy to cut (guillotine) or tightest (maxrects), rotate, keep order, crop | 544-578 |
| | Send to queue; edit a packed sheet; convert to grid | 860-861, 879 |
| **Test Strip** | Region box (drag, resize) or whole photo; one or two variables; step and count | 659-691 |
| | Blind test, reveal, pick, apply to photo, print strip | 693-711, 880-883 |
| **History** | Search, filter, table, full recipe, what changed since, status, reason, notes | 714-755 |
| | Reprint exactly, reprint with today's settings, open in Test Strip, CSV | 884-888 |
| | Rejecting a print gives its edition number back | 802-805 |
| **General** | Units, settings, toasts, import photos, narrow window layout | 889, 927-931 |

### 4.3 Extra ideas in the concept screens

The zip's README calls these "the first concept". They are not in the prototype. The useful
ones are in this plan:

| Concept screen | Idea | In this plan |
|---|---|---|
| Main | Zoom: fit, 100 %, actual size | yes |
| Main | Print all sheets | yes |
| Proof | "3.8 % of this image is too vivid for this paper" | yes |
| Proof | Compare relative and perceptual side by side | yes |
| Presets | Duplicate, export to file, import | yes |
| History | Export CSV to a file; back label and certificate | yes |
| Main | Time estimate | no: no real data for it |
| Presets | Automatic preset use | no: not described well enough |

### 4.4 What is fake in the prototype

| Fake | Lines | In the app |
|---|---|---|
| Printers P900/P700, papers, lots, inks | 187-217 | Only in the separate **Demo** workspace, marked "Demo" |
| 12 painted photos | 218-276 | Only in the Demo workspace |
| Soft proof from one white, one black, one saturation number | 392-407 | Real ICC math |
| Gamut warning from a saturation limit | 403 | Real: go to the paper and back, measure the difference |
| Printing | 836, 873 | Real routes (section 9) |
| Saved data in the browser | 458 | A JSON file, saved safely |
| Photos shrunk to 1400 px | 930 | Full files are read again for printing |

## 5. How the program is put together

```
            ┌──────────────── renderer (window, sandboxed, no file access) ───────────┐
            │ React views ── dispatch ─▶ Redux store ─▶ selectors ─▶ React views       │
            │                              │  listener middleware                      │
            │                              ▼                                           │
            │  color worker (pixels)   save / load                                     │
            └──────────────┬───────────────┬───────────────────────────────────────────┘
                           │ window.proofsheet (typed calls only)
            ┌──────────────┴───────────────┴── preload (bridge) ──────────────────────┐
            └──────────────┬───────────────────────────────────────────────────────────┘
            ┌──────────────┴── main (Node) ───────────────────────────────────────────┐
            │ workspace file │ photo files │ ICC library │ print routes │ dialogs      │
            └─────────────────────────────────┬───────────────────────────────────────┘
                                              ▼
                       tools/epson_print.py · CUPS lp · TIFF/PDF files
```

| Part | Job | May it touch files? |
|---|---|---|
| `src/shared` | Types and pure functions: units, geometry, packing, checks, ICC math | no |
| `src/main` | Files, dialogs, printing, window | yes |
| `src/preload` | The list of allowed calls | no |
| `src/renderer` | Views, store, color worker | no |

Everything with real logic is in `src/shared` as pure functions. These are easy to test
without a window.

## 6. Data

### 6.1 Rules

- All lengths are whole **micrometres** (1 inch = 25 400). This avoids rounding trouble.
- The store holds only plain JSON. Pixels, thumbnails and profile bytes are kept outside it.
- Every saved thing has an id. A print in History keeps a full copy of its recipe, so later
  edits never change it.

### 6.2 Main types

```ts
type Um = number                                    // micrometres

interface Feeder  { id; name; margin: {t,b,l,r: Um} }
interface Media   { id; label; w: Um; h?: Um; roll?: boolean }
interface Printer { id; name; demo?; route: PrintRoute; maxW: Um; borderlessWidths: Um[];
                    feeders: string[]; blacks: string[]; abw: boolean }
type PrintRoute = { kind:'epson'; uri }             // tools/epson_print.py
                | { kind:'cups'; queue; driverOptions; noColorOptions }
                | { kind:'none' }                   // files only

interface Paper   { id; name; short; surface; black; oba; platen; dry: number;
                    feeds: string[]; sizes: string[]; borderless: boolean;
                    driverName?: string;            // the tool's name, e.g. 'premium-glossy'
                    profiles: Record<PrinterId, PaperProfile>; demo? }

interface PaperProfile {                            // what "Import ICC" stores
  fileId: string                                    // SHA-256 of the file, its name in the library
  description; copyright; version; fileName
  white: [L,a,b]; black: [L,a,b]; intents: ('per'|'rel'|'sat')[]
}

interface Photo   { id; name; path; px:[w,h]; own: PrintSizeId; demo?; space: string; missing? }
interface Sheet   { id; paper; media; source; orient; borderless; rollLen;
                    layout: GridLayout | PackedLayout; cells: (PhotoId|null)[];
                    color: ColorSettings; out: OutputSettings;   // per sheet, see D9
                    preset: {id,v}|null; dirty; lock: Lock|null }
interface HistoryRecord { id:'PS-0001'|'TS-0001'; kind; t; printer; status; reason; notes; sheet;
                    imgs:{id,name,adj}[]; lot; preset; color; out; edition; profile; strip?; job; thumb }
```

### 6.3 Workspaces

There are two separate workspaces, each with its own file: **main** (real data) and **demo**
(the prototype's made-up data). Settings switches between them. The demo can never mix with
real history.

Saved as `workspace-main.json` and `workspace-demo.json` in the app's data folder.

```
save:  write to a temporary file → flush → rename over the old file. Keep one .bak copy.
load:  parse → check version → fill in missing parts → use.
       If the file is broken: keep it as .broken, use .bak, tell the user.
```

## 7. Redux store

### 7.1 Slices

| Slice | Holds | Saved? |
|---|---|---|
| `ui` | module, selection, open dialog, toasts, collapsed panels, zoom, guides, soft proof, gamut warning | partly |
| `settings` | units, catalog name, tools folder, default edition size | yes |
| `catalog` | printers, papers, media, feeders | yes |
| `photos` | photos and their order | yes |
| `sheets` | queue of sheets, current sheet, color and output of each sheet | yes |
| `presets` | presets with versions | yes |
| `adjustments` | per photo: list of {op, v, from} | yes |
| `lots` | paper boxes: lot, what is left | yes |
| `editions` | per photo: size, used and released numbers | yes |
| `arrange` | Arrange settings | yes |
| `strip` | Test Strip settings | yes |
| `history` | records, counters | yes |
| `jobs` | running print jobs | no |
| `devices` | ink levels, system print queues, profile load state | no |

### 7.2 Rules

1. Views never change state. They dispatch actions.
2. Actions are named after what happened: `sheets/photoPlaced`, `presets/versionSaved`.
3. Anything that touches files or the printer is a **thunk** (`createAsyncThunk`).
4. Anything computed (layout, checks, packing result) is a **selector** (`createSelector`).
5. One action may be answered by several slices. Example: `history/statusChanged` to
   "rejected" makes `editions` give the number back.
6. A listener saves the workspace 400 ms after the last change. When the window closes, main
   waits (at most 2 s) until the last save is done.
7. Pixels never go into the store. They live in `images/cache.ts`, keyed by photo id.

### 7.3 Why these rules matter: one print, step by step

```
click Print ─▶ thunk printSheet(sheetId, {edition})
   1. selectors: layout + checks. Any error → stop, nothing is used up
   2. dispatch jobs/started                (a job row is shown)
   3. render the page in bands  ─▶ main writes the file
   4. main sends it by the chosen route
   5a. ok      ─▶ dispatch history/recorded → lots −1 sheet, editions take numbers
   5b. failed  ─▶ dispatch jobs/failed      → nothing recorded as printed, no number used
   5c. unclear ─▶ dispatch history/recorded with job.state = 'unclear' and a clear message
```

## 8. Color

### 8.1 The path of a pixel

```
photo file ─▶ decode without color change ─▶ adjust (5 print adjustments) ─▶ sharpen (print only)
                                                  │
     photo's own profile (embedded ICC, or sRGB)  ▼
                                             Lab (PCS)
                        ┌─────────────────────────┼─────────────────────────┐
                        ▼                         ▼                         ▼
                  normal view               soft proof                    print
                  PCS → screen       PCS → paper → PCS → screen     PCS → paper numbers
```

The photo is decoded without color change so that its embedded profile can be used exactly once.

### 8.2 ICC code

Own TypeScript code in `src/shared/icc/`:

| Part | Reads |
|---|---|
| `profile.ts` | Header, tag table, text tags (`desc`, `mluc`, `cprt`), `wtpt`, matrix and curve tags |
| `lut.ts` | `mft1`, `mft2` (version 2), `mAB`, `mBA` (version 4), curves and parametric curves |
| `interp.ts` | 3D table lookup: tetrahedral |
| `transform.ts` | Builds a chain: source → PCS → (paper → PCS) → screen, with intent and BPC |
| `gamut.ts` | Gamut check |
| `builtin.ts` | sRGB, Display P3, Adobe RGB, ProPhoto as math |

Limits, stated to the user when they matter: the source and paper profile must be RGB or (source
only) gray. Pixels are 8 bits per channel.

### 8.3 Soft proof

```
forward = PCS → paper numbers         B2A0 (perceptual) or B2A1 (relative), BPC if chosen
back    = paper numbers → PCS         A2B1
paper white and black: multiply XYZ by the profile's media white (wtpt)
screen  = PCS → Display P3
```

Multiplying by the media white makes the paper look slightly yellow, blue or gray next to the
app's neutral background, as real paper does. The sheet's own background uses the same white.

For speed, the whole chain is baked into a 33×33×33 table in a worker. Screen pixels are looked
up in that table. Printing uses the exact chain without that table's shortcut where it matters:
a 65×65×65 table with 16-bit values. A test measures how far the tables are from the exact chain.

### 8.4 Gamut warning

A color is outside the gamut if going to the paper and back changes it clearly:

```
lab1 = roundtrip(lab0)      d1 = distance(lab0, lab1)
lab2 = roundtrip(lab1)      d2 = distance(lab1, lab2)     // error of the profile itself
outside if d1 >= 5 and (d2 < 5 ? true : d1/d2 > 5)
```

This is the same idea LittleCMS uses. With BPC on, `lab0` is first scaled, so deep shadows
are not all marked. Marked pixels are drawn as pink stripes, as in the prototype. The bar shows
the share: "3.8 % of this photo is too vivid for this paper".

### 8.5 Importing an ICC profile (paper editor)

```
Paper editor ─▶ "Import ICC profile…" ─▶ file dialog        or ─▶ "Installed profiles" list
     main: read (max 16 MB) ─▶ SHA-256 ─▶ copy to profiles/<sha>.icc
     renderer: parse ─▶ check ─▶ show facts ─▶ user saves the paper
```

Checks and what the user is told:

| Found | Message |
|---|---|
| Not an ICC file (no `acsp`) | "This is not an ICC profile." |
| Class is not `prtr` | "This is a profile for a screen, not for a paper." |
| Color space is CMYK or gray | "This is a CMYK profile. Proofsheet sends RGB to the printer." |
| No A2B1/A2B0 or B2A | "This profile can't be used for a soft proof: … is missing." |
| Damaged tables | "This profile is damaged." |
| Fine | Description, maker, version, white, black, intents, a swatch of white and black |

Without a profile, the Soft proof and Gamut warning boxes are off, with a link
"Import an ICC profile for this paper…".

A profile belongs to a **paper and a printer together**, because the same paper looks different
in another printer.

### 8.6 Who handles color

| Mode | What is sent | Needs |
|---|---|---|
| **Proofsheet** | Paper numbers, made with the ICC profile. The printer must not change them | ICC profile, and a route that can switch off the printer's color |
| **Printer** | sRGB. The printer's driver does the rest | nothing |
| **Advanced B&W** | sRGB, plus tone, brightness, contrast, shadows, highlights, density, tint | a printer with ABW |

Known gap: the direct ET-8550 route cannot yet switch off the printer's own color conversion.
Sending paper numbers through it would change colors twice. So with that route, "Proofsheet"
mode is blocked by a check, with the reason and the ways out: use Printer, use the system print
queue, or save a file.

## 9. Printing

### 9.1 Routes

| Route | How | Checked on paper? |
|---|---|---|
| **ET-8550 direct** | Renders the printable area at 360 ppi and runs `tools/epson_print.py` | The tool: yes, 4×6 B&W on four papers. From this app: not yet |
| **System print queue** | Writes a PDF with exact page size and runs `lp` | no |
| **File** | TIFF or PDF, 360 or 720 ppi, profile embedded | not needed |

Print dialog choices: Print, Save as file…, Record only (writes to History without printing;
for prints made elsewhere).

### 9.2 ET-8550 direct

- Sizes: 4×6, 5×7, 8×10, Letter, A4. Rear feeder. No borderless.
- Papers: the seven names in `tools/epson_print.py` (`PAPERS`).
- Margin on each side: 8.4 points (0.1167 in), from the tool's table of printable pixels.
- The app renders exactly the tool's printable pixel count, so the tool's "fit" step does not
  resample. A test checks this with `--dry-run`.
- The page is turned by the tool when it is wider than tall.
- Always 360 ppi. The panel shows this instead of the ppi choice.
- The tool's own checks (printer idle, paper loaded) stay in force.
- Run with a list of arguments, never through a shell.

### 9.3 Rendering a page

Pages can be large: 13×19 inches at 720 ppi is 128 million pixels. The renderer works in bands
of 512 rows:

```
for each band:
   fill white
   for each photo that touches the band: draw its part from the full file
   adjust → sharpen → convert to paper or sRGB
   draw crop marks and captions
   send the band to main, which appends it to the file
```

TIFF: 8-bit RGB, Deflate strips, resolution tags, ICC tag. PDF: one Deflate image at the exact
page size.

### 9.4 Ink levels and printer tools

Ink is read with `ipptool` (marker levels). If that program is missing the panel says "Ink levels
not available". Reading is done when the printer panel is opened and on a click, not on a timer.

Settings → Printer: "Nozzle check…" and "Clean print head…". Each asks first and says what it
uses up.

## 10. Calls between window and main

Every call is typed in `src/shared/ipc.ts`. Main checks every argument.

| Call | Does |
|---|---|
| `workspace.load(name)` / `save(name, json)` | Load and save |
| `photos.choose()` / `read(path)` / `stat(path)` | Pick files, read bytes of a photo in the workspace |
| `profiles.import()` / `installed()` / `importPath(p)` / `read(id)` | ICC library |
| `print.begin(spec)` / `band(id, bytes)` / `finish(id)` / `cancel(id)` | Send a page |
| `print.queues()` / `ink(printer)` / `tool(name)` | Printers |
| `files.save(name, data)` / `open(kind)` | CSV, presets, certificates |

Safety settings: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, a strict
content policy, no navigation, no new windows, no network.

## 11. Decisions

### D1 React and Redux Toolkit
- **Context:** Redux and TypeScript are required. The view library is open.
- **Options:** React; Svelte; plain DOM like the prototype.
- **Decision:** React with `react-redux`.
- **Why:** It is what Redux is made for. The prototype redraws everything on each change;
  React keeps focus and scroll positions.
- **Consequence:** The prototype's HTML strings become components. Its CSS is kept.
- **Status:** accepted

### D2 Own ICC code
- **Options:** LittleCMS as WebAssembly (`lcms-wasm`); Python with Pillow; own TypeScript.
- **Decision:** own TypeScript.
- **Why:** Running the WebAssembly package was not permitted. A Python helper would be needed on
  every computer just to show a preview. The needed part of ICC is small.
- **Consequence:** We must prove it is right. Tests compare it with LittleCMS 2.16 (in `.venv`).
- **Status:** accepted

### D3 ICC belongs to paper + printer
- **Options:** one per paper; one per paper and printer.
- **Decision:** one per paper and printer, as in the prototype (`profile: {p900, p700}`).
- **Status:** accepted

### D4 Use the Python tools for the ET-8550
- **Options:** rewrite the job code in TypeScript; call the tools.
- **Decision:** call the tools.
- **Why:** They are tested on real paper.
- **Consequence:** This route needs the repository, Python and Docker on the computer. The other
  routes do not.
- **Status:** accepted

### D5 Two workspaces
- **Options:** start with fake data as the prototype does; start empty; both.
- **Decision:** start empty and real. The demo is a separate workspace.
- **Why:** Fake ink levels or history next to real ones would mislead.
- **Status:** accepted

### D6 Proofsheet color is blocked on the direct route
- **Options:** allow with a warning; block.
- **Decision:** block, with the ways out named.
- **Why:** The result would be wrong every time, not just sometimes.
- **Status:** accepted until someone finds the printer's "no color change" setting

### D7 8 bits per channel
- **Why:** The browser's decoder and the Epson filter are 8-bit.
- **Consequence:** 16-bit TIFFs are reduced when read. Color tables still use more precision inside.
- **Status:** accepted

### D8 Package versions at least two weeks old
- **Why:** Several packages were published today. New versions are the usual way bad code arrives.
- **Decision:** install with `npm install --before=<date>`, exact versions, lock file committed.
- **Status:** accepted

### D9 Color and output settings belong to a sheet
- **Context:** In the prototype they are global. Then "print all sheets" would print every sheet
  with the settings of the last preset used.
- **Decision:** each sheet has its own. Soft proof and gamut warning stay global, they only
  change the view.
- **Why:** The concept screen says "For sheet 1", and the strip panel says "with the color and
  output settings of the sheet it tests".
- **Status:** accepted

### D10 No soft proof for Advanced B&W
- **Why:** The paper's ICC profile describes color printing, not ABW. A proof from it would be
  wrong.
- **Consequence:** In ABW mode the soft proof box is off and says why. The photo is shown gray.
- **Status:** accepted

## 12. Files

```
proofsheet/
  package.json  electron.vite.config.ts  tsconfig.json  vitest.config.ts  electron-builder.yml
  design/                     imported, never changed
  src/shared/   units.ts types.ts catalog.ts demo.ts geometry.ts pack.ts strip.ts checks.ts
                adjust.ts sharpen.ts recipe.ts csv.ts ipc.ts icc/*.ts
  src/main/     index.ts workspace.ts photos.ts profiles.ts files.ts ink.ts
                print/{jobs,tiff,pdf,epson,cups}.ts
  src/preload/  index.ts
  src/renderer/ index.html main.tsx styles.css
                store/{index,persist,selectors}.ts store/slices/*.ts store/thunks/*.ts
                color/{worker,client}.ts images/{cache,decode,paint}.ts
                components/*.tsx modules/{print,arrange,strip,history}/*.tsx dialogs/*.tsx
  tests/        unit/*.test.ts  e2e/*.spec.ts  icc/compare.py
```

## 13. Order of work

| Phase | Result | Done when |
|---|---|---|
| 1 Shell | Window opens on the store, type check and tests run | `npm run check` passes |
| 2 Logic | Units, geometry, packing, strips, checks as pure functions | Results equal the prototype's own functions |
| 3 Store | All slices, thunks, saving, demo workspace | Store tests pass |
| 4 ICC | Profile reading, transforms, gamut | Close to LittleCMS on real ET-8550 profiles |
| 5 Views | Print, Arrange, Test Strip, History, dialogs | The prototype's own test steps pass in the app |
| 6 Paper editor | ICC import, soft proof, gamut warning on screen | End-to-end test imports a profile and sees the sheet change |
| 7 Printing | Rendering, TIFF, PDF, three routes, jobs | Dry run through the Epson tool, pixel for pixel |
| 8 Extras | Zoom, compare, gamut share, preset files, certificate, tools | Tests |
| 9 Packages | macOS and Linux builds | The Linux build starts and passes a smoke test |

## 14. Tests

| Kind | What | How |
|---|---|---|
| Same as the prototype | Layout, packing, strips | Run the prototype's functions and ours on many random inputs, compare |
| Color | Transforms vs LittleCMS | `tests/icc/compare.py`, distance in Lab (ΔE) |
| Store | Everything that counts something: paper boxes, edition numbers, preset versions | Vitest |
| Files | TIFF and PDF readable by other programs | Pillow, `sips`, `qpdf` if present |
| Whole app | All four screens, dialogs, import, proof | Playwright driving Electron, with fake print tools |
| Safety | No test reaches a printer | Tests use a fake tools folder; the direct route needs an explicit URI |

The app's own tests never print.

## 15. Risks

| Risk | What is done |
|---|---|
| Wrong color math looks plausible | Compare with LittleCMS on real profiles |
| Printing twice | One job at a time per printer; unclear jobs are never retried automatically |
| Losing history | Safe saving, `.bak` copy |
| Huge images use up memory | Bands; small copies on screen; a limited cache |
| Photos moved or deleted | Marked "Missing photo"; relink |
| Demo data taken for real | Separate workspace, "Demo" label in the top bar |

## 16. Open questions

1. How does one switch off the ET-8550's color conversion in a direct job? Needed for R3-quality
   prints without the Mac driver.
2. Do `EPIJ_CMat=3` and `AP_ColorMatchingMode=AP_ApplicationColorMatching` together give an
   unchanged print through the Mac driver? Needs a test print and the user.
3. Should the app be signed for macOS? Needs the user's developer account.

## 17. For a new person

1. Read sections 3, 5 and 8.
2. `cd proofsheet && npm ci && npm run dev`.
3. Open the demo workspace from Settings. Click through the four screens.
4. Read `src/shared/geometry.ts`, then `src/renderer/store/slices/sheets.ts`.
5. Run `npm test` and `npm run e2e`.
6. Read the diary from the last step backwards.

## 18. References

- `proofsheet/design/README.md`, `proofsheet/design/prototype/index.html`
- `tools/epson_print.py`, `tools/epson_native.py` (printable pixels), `tools/escpr_image.py` (color)
- EPSON-001 diary
- ICC.1:2010 (profile version 4) and ICC.1:2001-04 (version 2) specifications

## 19. Review notes (second pass)

What was wrong in the first draft, and what changed:

| Found | Change |
|---|---|
| Color settings were global, so "print all" would be wrong | Decision D9 |
| Nothing said what soft proof does in ABW mode | Decision D10 |
| "Saves once when closing" did not say how | 7.2 rule 6 |
| Pixels in the store were only forbidden in section 6 | 7.2 rule 7 |
| The ppi choice means nothing on the direct route | 9.2 |
| "Money-like things" was unclear | 14: "everything that counts something" |
