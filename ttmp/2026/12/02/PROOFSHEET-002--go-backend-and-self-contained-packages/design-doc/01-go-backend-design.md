---
Title: Go backend design
Ticket: PROOFSHEET-002
Status: active
Topics:
    - go
    - printing
    - electron
    - packaging
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://proofsheet/backend/escpr/job.go
      Note: Builds print jobs
    - Path: repo://tools/epson_print.py
      Note: The Python tool it replaces
ExternalSources: []
Summary: A Go program inside the app does the ET-8550 printing, so that nothing else has to be installed
LastUpdated: 2026-12-02T23:01:29.788864-05:00
WhatFor: Understanding or extending the Go backend and the packages
WhenToUse: Before changing proofsheet/backend or the packaging
---


# Go backend design

## 1. Short version

Proofsheet can print on the Epson ET-8550 today, but only on a computer with this repository,
Python and Docker. After this work, **everything needed is inside the app**. A Go program takes over
the printing. It is one file, and the app starts it by itself.

| | Today | After |
|---|---|---|
| To install | Repository, Python, Docker, `ipptool` | One app |
| Who builds the print job | Python, plus Epson's filter in Docker | Go |
| Who talks to the printer | `ipptool` | Go |
| Who draws the page | The app window (TypeScript) | The app window, unchanged |

## 2. What must work

| # | Requirement | Source |
|---|---|---|
| R1 | A DMG that can be sent to someone, who installs nothing else | user |
| R2 | Printing from a Linux computer | user |
| R3 | Go backend, in the style of chromobench | user |
| R4 | ET-8550 first | user |
| R5 | Same picture and settings as the Python tools | us |
| R6 | Nothing prints without a click on Print | PROOFSHEET-001 |

Not part of this work: other Epson printers, Windows, an Apple signing certificate.

## 3. Words used here

| Word | Meaning |
|---|---|
| **Job** | The bytes sent to the printer for one page |
| **ESC/P-R** | The printer's command language |
| **Frame** | One command: `ESC`, a class letter, a length, a 4-letter name, data |
| **RLE** | Simple packing. "Red, 50 times" instead of 50 red pixels |
| **RHV2** | Epson's other packing. Its program is closed and runs only on Linux |
| **IPP** | The network language of printers. It runs over HTTP |
| **mDNS** | How a computer finds `.local` names and printers on the home network |

## 4. How it works today

```
window ── bands of pixels ──> Electron main ── page.tif ──> epson_print.py
                                                              │ Docker: Epson's filter packs (RHV2)
                                                              │ add paper and B&W commands
                                                              └ ipptool ──> printer
```

| Part | File | Lines |
|---|---|---|
| Collects the page | `src/main/print/jobs.ts` | 78 |
| Starts Python, reads its answer | `src/main/print/epson.ts` | 63 |
| Ink levels with `ipptool` | `src/main/ink.ts` | 49 |
| Saving, photos, profiles | `workspace.ts`, `photos.ts`, `profiles.ts` | 158 |
| Opening photos, colors, drawing | `src/renderer/color`, `images`, `src/shared/icc` | about 1,000 |

Docker is needed for one reason: the packing is in `libescpr2_*.a`, a closed library for Linux.

## 5. The new picture

```
window ──IPC──> Electron main ──HTTP on 127.0.0.1, with a token──> proofsheet-backend (Go)
                (windows, menus,                                     │ builds the job (RLE)
                 file dialogs)                                       └ IPP ──> printer
```

The window still has no network. Only Electron's main part talks to Go.

### 5.1 Start and stop

1. Main makes a random token and starts `proofsheet-backend serve`. The token goes in by stdin, so
   that it is not visible in the list of programs.
2. Go listens on `127.0.0.1`, on a free port, and writes one line: `{"port":51234}`.
3. Main sends the token with every request. Go also checks the `Host` header, as chromobench does.
4. When main ends, stdin closes. Go finishes a job that is **already being sent**, then stops.

### 5.2 Requests

| Request | Does | Can use ink or paper |
|---|---|---|
| `GET /api/health` | Says it is there | no |
| `GET`, `PUT /api/workspace?name=` | Reads or saves the user's data | no |
| `GET`, `PUT /api/workspace/current` | Which data was open last | no |
| `POST /api/photos`, `/photos/exist`, `/photos/read` | Photo files | no |
| `GET`, `PUT /api/thumb?key=` | Small pictures | no |
| `GET /api/profiles`, `GET`, `PUT /api/profile`, `POST /api/profile/import` | Color profiles | no |
| `POST /api/file` body: pixels | Writes a TIFF or PDF | no |
| `GET /api/queues` | The system's print queues | no |
| `POST /api/queue` body: pixels | Prints through a system queue | **yes** |
| `GET /api/printer/discover` | Printers on the home network | no |
| `POST /api/printer/state` `{uri}` | State, warnings, ink levels | no |
| `POST /api/print` body: pixels | Builds the job and prints. With `dryRun`, only builds | **yes** |
| `POST /api/printer/nozzle-check` `{uri}` | One pattern sheet | **yes** |
| `POST /api/printer/clean` `{uri}` | Cleans the head once | **yes** |

A page's settings are in the header `X-Proofsheet-Spec`, as JSON in base64. They are checked first, with
`POST /api/print/check`, `/api/queue/check` or `/api/file/check`.

Answers look like today's: `{"state": "done" | "failed" | "unclear", "message", "details"}`.
*Unclear* means that something may have printed. It is never repeated automatically.

### 5.3 A print, step by step

```
read the settings and check every one
read exactly width × height × 3 bytes        -- fewer: stop, nothing was sent
turn a sideways page by 90 degrees
build the job in memory
dry run: stop here
take the printer lock                        -- one job at a time
ask the printer: idle? no jobs waiting? paper?
Validate-Job                                 -- checks the ticket, prints nothing
Print-Job                                    -- from here on, errors are "unclear"
ask for the job every 5 s, at most 5 min
completed and 1 page  -> done
anything else         -> unclear, with what the printer said
```

## 6. The job

Found with Epson's filter in RLE mode (see the diary of PROOFSHEET-001, Step 10).

| Order | Frame | Holds | Where it comes from |
|---|---|---|---|
| 1 | head | Start text, REMOTE1 settings, `ESCPR` | Epson's filter |
| 2 | `q-setq` | Paper number, quality, plane | Epson's filter; paper numbers 25 and 29 from the Mac driver |
| 3 | `q-seti` | Packing: 0 for RLE | Epson's filter |
| 4 | `m-seti`, `m-setm`, `u-chku` | Companions, paper size number | `escpr_abwp_full.py` |
| 5 | `q-setb` | Advanced B&W, only for B&W | `escpr_abwp_candidate.py` |
| 6 | `j-setj` | Size, margins, print direction | Epson's filter |
| 7 | `p-sttp`, `p-setq`, `p-setn` | Page start, color table, page number | filter and Python tools |
| 8 | `d-dsnd` × rows | The picture | RLE |
| 9 | `p-endp`, `j-endj`, tail | The end | Epson's filter |

The order of 4 and 5 is the order in which the Python tools write them. The tests check it.

**RLE rules.** A run of 2 to 129 equal pixels is the byte `257 − n` and one pixel. Other pixels, 1 to
128, are the byte `n − 1` and the pixels. The last pixel of a row is always alone unless it is in a
run. White rows are left out. A row that gets no smaller is sent as it is.

Example: five red pixels and one blue one become `FC ff 00 00` and `00 00 00 ff`.

**What differs from the jobs of the Python tools:**

| Field | Python (RHV2) | Go (RLE) | Why |
|---|---|---|---|
| `q-setq` byte 7, `p-setq` byte 2 (plane) | 3 | 0 | Epson's filter writes 0 in RLE mode. `p-setq` repeats it |
| `q-seti` byte 1 | 1 | 0 | same |
| Picture | `d-bsnd` | `d-dsnd` | same |

The plane in `p-setq` is our conclusion: in all known jobs it equals the one in `q-setq`. **Nobody
has printed an RLE job with these commands yet.**

**Highlight Point "On"** needs the photo's place inside `d-bsnd`. RLE has no such place. The app
does not offer it with the built-in printing. "Off" and "Full page" stay.

## 7. Talking to the printer

IPP is a small binary format inside an HTTP POST. Go's own libraries do HTTP and TLS. We write the
IPP part.

- `ipps://` printers have certificates that they made themselves. Nobody can check those, so we
  accept them. `ipptool` does the same today. The picture is encrypted, but we can't be sure who
  receives it. That is usual for printing at home.
- `.local` names: Go on Linux does not ask the system's mDNS service. So the backend asks the network
  itself.
- **Finding printers:** it asks for `_ipps._tcp` and `_ipp._tcp` and lists what answers. The person
  picks a name instead of typing an address.

## 8. The packages

| | macOS | Linux |
|---|---|---|
| File | `Proofsheet-<version>-<chip>.dmg` | AppImage, and .deb |
| Go program | `Contents/Resources/bin/proofsheet-backend` | `resources/bin/proofsheet-backend` |
| Signed | "Ad hoc": valid, but without a name | not needed |

Without an Apple developer certificate, macOS blocks the first start of a downloaded app. The person
opens **System Settings → Privacy & Security → Open Anyway**, once. The README says how. macOS also
asks once if Proofsheet may find devices on the local network. It must be allowed.

## 9. Decisions

| # | Decision | Why | Not chosen |
|---|---|---|---|
| D1 | Go does everything that is not a window, dialog or picture | Small, testable without Electron | Rewriting the color code: it works and is checked |
| D2 | HTTP on `127.0.0.1` with a token | As in chromobench. Easy to test with any client | stdin/stdout messages: harder to debug |
| D3 | RLE packing | Open, simple, same bytes as Epson's filter in that mode | RHV2: closed. Docker: can't be packed in |
| D4 | Only Go's standard library | Nothing to download, small program | IPP and mDNS libraries |
| D5 | The Python route stays until a test print is good | Proven on paper | Deleting it now |
| D6 | The built-in way is the default, and the print dialog says that it is untested on paper | The DMG has nothing else | Hiding it |
| D7 | First printing, then packages, then saving and photos | The DMG needs only the first two | Everything at once |

## 10. Files

```
proofsheet/backend/
  go.mod
  main.go                 serve: token, port, stop
  escpr/  rle.go job.go settings.go maintenance.go   + tests, testdata/jobs.json (checksums only)
  ipp/    message.go client.go                        + tests
  mdns/   message.go find.go                          + tests
  printing/ printing.go   the steps of section 5.3    + tests with a fake printer
  store/  workspaces.go photos.go profiles.go         + tests
  icc/    icc.go        checks color profiles         + tests, fuzzing
  pages/  pages.go      TIFF and PDF                  + tests
  queue/  queue.go      lp, lpstat                    + tests with fake programs
  server/ server.go files.go   token, Host check, requests   + tests
proofsheet/src/main/backend.ts   starts Go, sends requests
proofsheet/electron-builder.yml
```

## 11. Order of work

| Phase | What | Done when |
|---|---|---|
| 1 | Build jobs in Go | Same as Epson's filter (35 jobs) and the Python tools (130 command sets) |
| 2 | IPP, printer state, print steps | Tests against a fake printer pass. Reading the real printer's state works |
| 3 | Server, and the app uses it | All old app tests and new ones pass, without Docker and Python |
| 4 | Find printers on the network | The ET-8550 shows up in the list |
| 5 | Packages | A DMG starts on this Mac and builds a job, with no Docker, Python or repository |
| 6 | Saving, photos, profiles, TIFF, PDF, print queues in Go | Same tests pass. Main keeps windows, menus, dialogs (with their small text files), which photos may be read, and the older Python route |
| 7 | One test print, **when the user says so** | The sheet looks like one from the Python tools |

## 12. Tests

| Test | Against |
|---|---|
| 35 complete jobs (7 papers × 5 sizes), byte for byte | Epson's filter, RLE mode |
| 130 command sets (color, one-direction, B&W, B&W with all sliders) | Python tools. Go builds these with the RHV2 fields, only for the test |
| Unpack what we packed | The original pixels. Random pages |
| Print steps | A fake printer: busy, no paper, lost connection before, during and after sending |
| Server | No token, wrong token, wrong Host, too few pixels |

The reference jobs are made by `scripts/01-make-job-hashes.py`. Only checksums are committed.

## 13. Risks

| Risk | What we do |
|---|---|
| The printer refuses RLE, or prints it differently | One test print before relying on it. The Python route stays |
| An RLE job is bigger (59 % more in one earlier test), so sending takes longer | Accept |
| The app quits while sending | Go finishes sending first (5.1) |
| A wrong paper number | The same table as the Python tools, checked by tests |

## 14. Open questions

| Question | Until it is answered |
|---|---|
| Does the other person have an ET-8550? | Other printers work through the system's print queue |
| Is their Mac an Apple chip or Intel? | Build for both, if Electron for Intel may be downloaded |

## 15. References

- `tools/epson_print.py`, `tools/epson_submit.py`, `tools/escpr_abwp_full.py`
- chromobench: `bridge/internal/guard`, `bridge/internal/server`, `apps/desktop/package.json`
- PROOFSHEET-001: design, and diary Step 10
