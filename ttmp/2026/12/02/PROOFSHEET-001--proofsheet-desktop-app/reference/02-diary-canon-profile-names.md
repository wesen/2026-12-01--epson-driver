---
Title: Diary (Canon profile names)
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
RelatedFiles:
    - Path: repo://proofsheet/src/shared/defaults.ts
      Note: Uses the names found
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-02T23:39:29.401174-05:00
WhatFor: ""
WhenToUse: ""
---


# Diary (Canon profile names)

**Backfilled** by the main agent from this subagent's record. The subagent could not write files.

## Step 1: Read Canon's page about ICC profiles

The subagent read one web page of Canon and reported what it says. It wrote no code. The run took 11
seconds.

### Prompt Context

**User prompt (verbatim):** The user's request behind it: "set up the default with icc profiles for epson
and canon papers". The main agent's instruction: report "exactly as printed on the page" (1) how
Canon's profile names are built, (2) the table of media types, (3) where the files are on macOS, and
"Do not guess anything that is not on the page."

**Assistant interpretation:** Report what the page says, and what it does not say.

**Inferred user intent:** Know which installed Canon profile belongs to which paper.

**Commit (code):** none by the subagent. Its result was used in 4fb6208.

### What I did

- 02:14:06 UTC, 2026-12-03: one `WebFetch` of
  https://ij.manual.canon/ij/webmanual/ProfessionalPrintLayout/All/CO/EN/DPPG/dppg_2-05.html
- 02:14:15 UTC: the report.

### Why

The main agent needed Canon's paper names for the default papers.

### What worked

The page loaded (HTTP 200). It has **one** table with media types and their ICC profile labels.

### What didn't work

The page has no answer to question 1: it does not describe how names of installed profiles are built.

### What I learned

- The labels show the printer model and the media type.
- "-P" can stand at the end of a media type. For those profiles, the two rendering intents give the same
  print.

### What was tricky to build

Nothing was built.

### What warrants a second pair of eyes

- A picture on the page (`icc_profile_display2.gif`) was not read.

### What should be done in the future

- Look at real Canon profiles on a computer that has them.

### Code review instructions

Compare `CANON_PAPERS` in `proofsheet/src/shared/defaults.ts` with the page.

### Technical details

- Source of this entry: the record of subagent `ab770f3876ddd6b71` (25 lines). The report has 3,655
  characters.
