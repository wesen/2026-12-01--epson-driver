# Proofsheet

A desktop app for printing photos, for macOS and Linux. It puts photos on sheets, packs many prints
onto few sheets, prints test strips, shows how a print will look on a paper, prints, and remembers
how every print was made.

## Install (Mac)

Open the DMG and follow "Read me first". The app is not registered with Apple, so macOS must be told
once that it may start: **System Settings → Privacy & Security → Open Anyway**. Then allow it to find
devices on the local network. It needs macOS 13 or newer.

## Printers

| Printer | How | Needs |
|---|---|---|
| Epson ET-8550 | Directly, with the program inside the app | Nothing |
| Any other | The system's print queue | The printer set up on the computer |
| None | Save TIFF or PDF, or only record the print | Nothing |

**No sheet has been printed with the built-in ET-8550 way yet.** Start with one test sheet. The older
Python tools (`tools/epson_print.py`, with Docker) can be chosen in the printer settings.

## Work on it

Needs Node 24 and Go 1.25.

| Command | Does |
|---|---|
| `npm install` | Gets the parts |
| `npm run dev` | Starts the app and reloads changes |
| `npm run build` | Builds the Go program and the app |
| `npm test` | Unit tests, TypeScript and Go |
| `npm run e2e` | Clicks through the real app. Needs `npm run build` first. Never prints |
| `npm run dist:mac` | `release/Proofsheet-<version>-mac-<chip>.dmg` |
| `npm run dist:linux` | AppImage and .deb |

## Where things are

| Folder | What |
|---|---|
| `src/renderer` | The window: screens, Redux store, color worker |
| `src/main` | Electron: windows, menus, dialogs |
| `src/shared` | Logic used by both, and the ICC code |
| `backend` | The Go program: saves the data, reads photos and profiles, writes files, prints |
| `design` | The imported design. Keep it unchanged |
| `tests` | `unit` and `e2e` |

Designs and diaries: `ttmp/2026/12/02/PROOFSHEET-001…` (app) and `PROOFSHEET-002…` (Go, packages).
