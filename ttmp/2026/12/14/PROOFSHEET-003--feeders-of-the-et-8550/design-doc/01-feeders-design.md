---
Title: Feeders design
Ticket: PROOFSHEET-003
Status: active
Topics:
    - printing
    - go
    - electron
    - typescript
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://proofsheet/backend/escpr/settings.go
      Note: Codes and limits of the feeders
    - Path: repo://proofsheet/src/renderer/dialogs/print.tsx
      Note: Asks the printer before printing
    - Path: repo://proofsheet/src/renderer/store/saved.ts
      Note: Changes saved data of version 1
    - Path: repo://proofsheet/src/shared/catalog.ts
      Note: The feeders in the app
    - Path: repo://proofsheet/src/shared/loaded.ts
      Note: What is set on the printer, and when a sheet differs
ExternalSources: []
Summary: Show which paper the ET-8550 has in each feeder, and print from its cassettes
LastUpdated: 2026-12-14T15:15:58.378333025-05:00
WhatFor: Understanding or changing how feeders are chosen, shown and sent
WhenToUse: Before changing feeders in the app or in the print job
---

# Feeders design

## 1. Short version

Proofsheet prints on the ET-8550 only from the rear feeder. The printer has two cassettes as well, and it tells which
paper is set for each feeder. After this work, the app **shows what is loaded** and **prints from all four feeders**
that Epson's driver offers.

| | Today | After |
|---|---|---|
| Feeders to choose | Rear | Rear, Cassette 1, Cassette 2, Printer's choice |
| Feeder in the print job | Always rear | The one of the sheet |
| What is loaded | Not shown | Shown for each feeder, as set on the printer |
| Sheet and loaded paper differ | Not noticed | A warning before printing |

## 2. What must work

| # | Requirement | Source |
|---|---|---|
| R1 | Show which paper each feeder has | user |
| R2 | Print from the cassettes | user |
| R3 | The job says exactly the feeder that the sheet shows. Never another one silently | PROOFSHEET-002, Step 32 |
| R4 | No choice that Epson's driver or the printer does not allow | us |
| R5 | Saved data of today opens, and gets the new feeders | us |
| R6 | No test print without the user's word | AGENTS.md |

Not part of this work: the manual rear feed and the disc tray (Epson's driver does not list them for this printer),
borderless, larger sizes, plain paper, and the nozzle check (it stays in the rear feeder).

## 3. What we know

### The codes

From Epson's Linux driver 1.2.24, run offline (PROOFSHEET-002, Step 33). They are the three bytes of the `PP` command.

| Feeder | Name in Epson's driver | `PP` | Name in the printer's answers |
|---|---|---|---|
| Rear feeder | `RearPaperFeed` | `00 01 00` | `rear` |
| Cassette 1 | `Cassette1` | `00 01 01` | `photo` |
| Cassette 2 | `Cassette2` | `00 01 02` | `main` |
| Printer's choice | `Auto` | `00 01 ff` | `auto` |

Why cassette 2 is `main`: an AirPrint job for `main` found no paper, and the printer's screen said "cassette 2"
(EPSON-001, Step 143). Cassette 1 is then `photo`: only one is left, and it takes only small sizes.

A job with the code of cassette 2 has printed before (EPSON-001, Step 150), but the diary does not say where the sheet
came from. The code of cassette 1 has **not** been tried.

### What goes into which feeder

From the printer's own table (`media-col-database`, read with `scripts/01-feeder-limits.py`). Only sizes that the app can print:

| Feeder | 4×6, 5×7 | 8×10, Letter, A4 | Velvet Fine Art |
|---|---|---|---|
| Rear feeder | yes | yes | yes |
| Cassette 1 | yes | **no** | **no** |
| Cassette 2 | yes | yes | **no** |

Epson's driver file says the same about Velvet Fine Art: `*UIConstraints: *InputSlot Cassette1 *MediaType VELVET_FINE_HIGH`.

### What is loaded

The printer answers `media-col-ready`: for each feeder a size and a paper type. This is what someone **set on the
printer's screen**. The printer does not look at the paper. So the app may warn, but must not refuse to print.

**The touchscreen of our printer is broken** (EPSON-001, Step 143). When a job wants paper that is not there, the printer
waits for a tap on "Next" that nobody can give. Then the job must be canceled from a computer. So the warning must
come before printing, and must be easy to see.

## 4. Design

```
printer ── media-source-supported, media-col-ready ──> Go: Status.ready ──> app: "Cassette 2: Letter, plain paper"
sheet.source ──> PageSpec.feeder ──> Go: Job.Feeder ──> PP 00 01 02
```

### Go

| Part | Change |
|---|---|
| `escpr` | `Job.Feeder`: `rear`, `cassette1`, `cassette2`, `auto`. It **must** be set. The table holds the code, the sizes, and if Velvet Fine Art may go in |
| `ipp` | Reads collections (values inside values), which were skipped until now |
| `printing` | `Status.Ready`: a list of feeder, paper type, and size, with the printer's own names |

An empty feeder is refused, not taken as "rear". This is how the choice got lost before without a message.

### App

| Part | Change |
|---|---|
| Catalog | New feeders `et-cassette1`, `et-cassette2`. `auto` gets its meaning for the direct route. A feeder may have a list of sizes |
| Papers | Epson's papers may use all four feeders. Velvet Fine Art: rear and printer's choice. Canon's papers stay as they are: nobody told us what fits. The user can change it in the paper editor |
| Feed list | A feeder that can't take the size or the paper is shown, but can't be chosen |
| Printer panel | One line for each feeder with its paper, after the printer was read |
| Print dialog | Reads the printer when it opens, so that the warning is not about yesterday's paper |
| Checks | Error: the feeder can't take the size. Warning: the printer has another paper set, or none |
| Older Python tools | Rear feeder only. Anything else is an error, not a silent rear print |

### Saved data

The version goes from 1 to 2. Opening version 1 adds the feeders to the catalog, to printers with the direct route, and
to Epson papers whose feeders were never changed. An older app refuses version 2. That is wanted: it would print a
"Cassette 1" sheet from the rear feeder.

### Comparing the paper type

The printer has three names for glossy paper, and we do not know which belongs to which Epson paper. So the app compares
**kinds** (glossy, semigloss, luster, matte, fine art, coated, plain) and warns only when the kinds differ.

## 5. Decisions

| Decision | Instead of | Why |
|---|---|---|
| A wrong paper is a warning | An error | The setting on the printer may be old. The user can see the paper |
| Sizes of a feeder are in the catalog | A rule in the code for the ET-8550 | The check, the list and the repair of sheets use the same data |
| Only four feeders | Also manual and disc | Epson's driver does not list them for this printer |
| The app's names are the numbers on the cassettes | "Main" and "Photo" | They are printed on the printer and shown on its screen |

## 6. Tests

| What | How |
|---|---|
| The codes | Complete jobs equal those of Epson's filter, for each feeder (checksums, made by `scripts/02-make-feeder-hashes.py`) |
| Limits | Go and the app refuse Letter in cassette 1 and Velvet Fine Art in both |
| Reading | The fake printer answers like the real one |
| Whole way | Click test: choose a cassette, print to the fake printer, look at the `PP` bytes |
| Old data | A version 1 file opens and has the new feeders |
| Real printer | Reading only. Then **two sheets, when the user says so** |

## 7. Open

- Cassette 1 on the real printer.
- What the printer does when a job asks for a size that is not set for the feeder. It probably asks on its screen,
  which is broken. So the test sheets must match what is set.
- **Plain paper.** Cassette 2 of our printer has plain paper, but the app has no setting for it. Every sheet from there
  would be sent as a photo paper, and gets the warning. Epson's Linux driver has plain paper (`PLAIN_NORMAL`). Which
  number the Mac driver sends is not written down here.
- Epson Premium Luster, which is set for the rear feeder, has no setting in the direct route either. Canon Luster is
  sent as semigloss.
- The app can't cancel a job that waits. `tools/epson_job.py` can.
