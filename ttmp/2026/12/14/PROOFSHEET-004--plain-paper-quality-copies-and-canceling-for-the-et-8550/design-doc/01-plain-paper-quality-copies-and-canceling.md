---
Title: Plain paper, quality, copies and canceling
Ticket: PROOFSHEET-004
Status: active
Topics:
    - printing
    - frontend
    - backend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://proofsheet/ROADMAP.md
      Note: What is still missing
    - Path: repo://proofsheet/backend/escpr/job.go
      Note: Plain paper without extra commands, copies as repeated pages
    - Path: repo://proofsheet/backend/escpr/settings.go
      Note: Papers, quality levels and feeders
    - Path: repo://proofsheet/backend/printing/printing.go
      Note: Sending, canceling, list of jobs
    - Path: repo://proofsheet/src/renderer/dialogs/printer.tsx
      Note: List of waiting jobs
    - Path: repo://proofsheet/src/renderer/store/thunks/print.ts
      Note: Canceling and records
    - Path: repo://proofsheet/src/shared/catalog.ts
      Note: Levels that the app offers
ExternalSources: []
Summary: Print on plain paper, choose the quality and the number of copies, and cancel a job on the ET-8550
LastUpdated: 2026-12-14T17:07:14.01740563-05:00
WhatFor: Understanding or changing paper types, quality, copies and canceling of the direct connection
WhenToUse: Before changing the print job, or how the app talks to the printer about jobs
---

# Plain paper, quality, copies and canceling

## 1. Short version

The direct connection to the ET-8550 gets four things that Epson's driver has and the app does not.

| | Today | After |
|---|---|---|
| Plain paper | Not possible | A paper like the others. In all four feeders |
| Quality | Always one level | Standard, High, Best. Only the levels that Epson has for the paper |
| Copies | Always 1 | 1 to 99 |
| Canceling | Not possible | A Cancel button while a sheet is made, sent or printed. And a list of the jobs that wait at the printer |

What is still missing after this is in `proofsheet/ROADMAP.md`.

## 2. What must work

| # | Requirement | Source |
|---|---|---|
| R1 | Print on plain paper from the app | user |
| R2 | Choose the quality | user |
| R3 | Print several copies | user |
| R4 | Cancel a job | user |
| R5 | A list of what is still missing | user |
| R6 | Without a new choice, every job stays byte for byte as it is today | us |
| R7 | Never cancel the job of someone else by accident | us |
| R8 | The app says what it knows. It does not say "nothing was printed" when it can't know | PROOFSHEET-002 |
| R9 | No test print without the user's word | AGENTS.md |

Not part of this work: draft or thin paper, letterhead, envelopes, two-sided printing, and canceling in a system print
queue. The system has its own list for that.

## 3. What we know

### 3.1 Plain paper

| Fact | Where from |
|---|---|
| Its number in the job is 0 | Epson's Linux filter 1.2.24, run without a network |
| A job for plain Letter from cassette 2, quality 1, came out of this printer, twice | EPSON-001, Steps 150 and 151 (jobs 4 and 5) |
| Those two jobs were just what Epson's filter writes, without the extra commands that our other jobs have | the same steps |
| They used Epson's closed way to pack the picture. The app packs with RLE, which this printer has printed on Matte | EPSON-001 script 22, PROOFSHEET-002, Step 8 |
| A job for plain Letter **with** the extra commands and Advanced B&W: the printer said "completed", but **no sheet came out** | EPSON-001, Step 161 (job 6) |
| Epson's own software does not allow Advanced B&W on plain paper | EPSON-001, Step 174, the table of papers |
| Not known: which of the two was the cause in job 6 | |
| Not known: if Epson's Mac driver sends the same bytes for plain paper | that driver is not on this computer |

### 3.2 Quality

One byte in the job (`q-setq`, second byte). Epson's driver has these levels. The names are Epson's.

| Paper | Byte 0 | Byte 1 | Byte 2 |
|---|---|---|---|
| Plain | Standard | High | Best Quality |
| Ultra Glossy | Standard | High | Max Quality |
| Premium Glossy, Premium Semigloss, Photo Paper Glossy, Matte, Photo Quality Ink Jet | | Standard | High |
| Velvet Fine Art | | | the only one |

Today the app sends 1 for Ultra Glossy and 2 for the others. That is "High" for every paper but Velvet, which has just
one level.

### 3.3 Copies

Epson's driver says `cupsManualCopies: True`. So the pages are repeated inside one job, and the printer is not asked to
repeat them. Each page starts with how many pages follow, and 2 means "two or more":

| Copies | Byte in `p-setn` of each page |
|---|---|
| 1 | 0 |
| 2 | 1, 0 |
| 3 | 2, 1, 0 |
| 5 | 2, 2, 2, 1, 0 |

A job with more than one page was never sent to this printer.

### 3.4 Canceling

| Fact | Where from |
|---|---|
| The printer takes Cancel-Job, also while the data is still on its way | EPSON-001, Step 133 (job 3) |
| It then says `canceled`, but the connection that sends the data can stay open | the same step |
| The number of the job is known only at the end of the sending. Before that, the list of jobs shows it | EPSON-001, Step 134 |
| The printer takes a job name. Today we send none, and it shows "untitled" | asked with Validate-Job, which does not print |
| The touch screen of this printer is broken. A job that waits for a tap can be ended only from a computer | EPSON-001, Step 143 |

## 4. Decisions

| # | Decision | Why |
|---|---|---|
| D1 | Plain paper goes out exactly as Epson's filter writes it, without our extra commands | Its commands are known to come out, and it can be compared byte for byte. Together with RLE they were never printed |
| D2 | No Advanced B&W on plain paper | Epson does not allow it, and our one try gave no sheet |
| D3 | Three names for quality: `standard`, `high`, `best`. A paper offers only the ones it has. The normal one is `high` | `high` is what every job has today (R6). The names are Epson's |
| D4 | When a paper does not have the chosen level, `high` is used, and shown | Every paper has it, and nothing is hidden |
| D5 | Copies are repeated pages in one job, like Epson's driver does it | One job can be canceled as a whole. And it can be compared with Epson's |
| D6 | The page is kept once in memory, however many copies there are | 99 copies of a Letter page would be gigabytes |
| D7 | Every job gets a name of its own: "Proofsheet" and a random number. While the data is on its way, the app finds its job by this name | R7 |
| D8 | The connection is never just cut. First the printer must accept the cancel | What it does with half a job is not known |
| D9 | The result of a canceled print says how many pages the printer reports. Only printed pages go into History, and count as used paper | R8 |
| D10 | The list of waiting jobs is in the printer settings. Each job has its own Cancel button, with its name and owner | A stuck job must be removable after the app was closed too. And R7 |
| D11 | Saved data becomes version 3: plain paper is added once to existing data | If it was added whenever it is missing, nobody could delete it |

## 5. How canceling works

| When | What happens | What the app says |
|---|---|---|
| The page is being made | The app stops. Nothing has left the computer | Canceled. Nothing was printed. |
| The printer is being asked if it is ready | The same | The same |
| The data is on its way | Find the job by its name, cancel it, then stop sending. If it is not in the list yet, look again every 2 seconds | Canceled, and how many pages the printer reports |
| The printer prints | Cancel the job by its number, then watch it until it has ended | The same |
| The job ends before the cancel arrives | Nothing more | The normal result |
| The printer does not answer | Try again as long as the job is watched | Not confirmed |

Parts: the window calls `pageCancel`, which exists already for pages that are being made. After the page was handed over,
it goes to `POST /api/print/cancel` with the id of the print. The Go program cancels only the job with that id.

The list: `POST /api/printer/jobs` reads it, `POST /api/printer/cancel-job` cancels one number.

## 6. What changes where

| File | Change |
|---|---|
| `backend/escpr/settings.go`, `job.go` | Plain paper, levels, copies, page marks |
| `backend/ipp/client.go` | Job name, list of jobs, Cancel-Job, documents in parts |
| `backend/printing/printing.go` | Canceling, several pages, the list |
| `backend/server/server.go` | Three new addresses |
| `src/shared/catalog.ts`, `defaults.ts`, `loaded.ts`, `checks.ts` | Plain paper and the levels |
| `src/renderer/store/saved.ts` | Version 3 |
| `src/renderer/modules/print.tsx`, `dialogs/print.tsx` | Quality, copies |
| `src/renderer/components/Jobs.tsx`, `store/thunks/print.ts` | Cancel button |
| `src/renderer/dialogs/printer.tsx` | The list of jobs |

The older Python tools stay as they are. With them, the app refuses plain paper, other levels than High, and more than one
copy, because they would silently print something else.

## 7. How it is tested

| What | How |
|---|---|
| Plain paper, every level, 1 to 5 copies | Whole jobs compared with Epson's filter, by checksum |
| Today's jobs do not change | The old checksums stay in the tests |
| Canceling | A fake printer, at each moment of the table in part 5 |
| The app | Playwright with the fake printer |
| The real printer | Reading only: Validate-Job and the list of jobs. A test print only when the user says so |

## 8. What turned out differently

| Plan | What was built | Why |
|---|---|---|
| | While several copies are being sent, the printed pages are asked for and shown | The first ones come out long before the last one is sent |
| | A card of a print that failed or is unclear has a button to the list of jobs | There the list is needed most |
| | The app limits how much data the system takes at once | Linux took 3 MB at once, and the card said "sent" too early |
| Paper compared with what is set: letterhead and thin paper count as plain | They do not | The job says plain paper, and the printer has other names for those |

## 9. What stays open

- One plain Letter sheet from cassette 2, then one job with two copies, and one cancel while it prints. All use paper.
- If Epson's Mac driver sends other bytes for plain paper.
