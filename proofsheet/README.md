# Proofsheet

A desktop app for printing photos, for macOS and Linux. It puts photos on sheets, packs many prints
onto few sheets, prints test strips, shows how a print will look on a paper, prints, and remembers
how every print was made.

## Install (Mac)

Download [the newest DMG](https://github.com/wesen/2026-12-01--epson-driver/releases/latest/download/Proofsheet-mac-arm64.dmg) (Apple chip).
Open the DMG and follow "Read me first". The app is not registered with Apple, so macOS must be told
once that it may start: **System Settings → Privacy & Security → Open Anyway**. Then allow it to find
devices on the local network. It needs macOS 13 or newer.

## Install (Linux, Intel or AMD chip)

Download [the newest `.tar.gz`](https://github.com/wesen/2026-12-01--epson-driver/releases/latest/download/Proofsheet-linux-x64.tar.gz). Then:

```
tar -xzf Proofsheet-linux-x64.tar.gz
cd Proofsheet-<version>-linux-x64
./proofsheet
```

If it says that the "SUID sandbox helper" is not set up (Ubuntu 24.04 and others), do this once in that
folder: `sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox`

It needs the usual desktop libraries (GTK 3, NSS, ALSA, GBM). GitHub's test starts the app on Linux
and prints to a pretend printer. **It has not been tried on a Linux computer with a real screen and printer yet.**

## Copy and paste

| To | Do |
|---|---|
| Bring in a screenshot or another picture | Copy it, then Ctrl+V (⌘V on a Mac) in Proofsheet. It is kept as a PNG file in the app's data folder, in `pasted/` |
| Bring in photo files | Copy them in the file manager, then Ctrl+V. They stay where they are |
| Put a photo on an empty cell | Right click the cell → **Paste here** |
| Copy a whole photo | Right click it in the strip at the bottom → **Copy photo**, or click it and press Ctrl+C |
| Copy a picture as the page shows it | Right click it on the page → **Copy picture**, or click it and press Ctrl+C. Cropped and turned as there, with the print adjustments, and with Advanced B&W in its grays |

Copied pictures are PNG in sRGB, at the photo's own resolution, up to 64 megapixels. The soft proof is not copied. Text
fields keep Ctrl+C and Ctrl+V for text. Removing a pasted photo leaves its file in `pasted/`. Pasting files from the Finder
on a Mac has not been tried.

## Printers

| Printer | How | Needs |
|---|---|---|
| Epson ET-8550 | Directly, with the program inside the app | Nothing |
| Any other | The system's print queue | The printer set up on the computer |
| None | Save TIFF or PDF, or only record the print | Nothing |

**One sheet has been printed with the Go program (Matte, 4×6, B&W).** It still has to be compared. The older
Python tools (`tools/epson_print.py`, with Docker) can be chosen in the printer settings.

### Feeders of the ET-8550

| Feeder | Sizes | Not for |
|---|---|---|
| Rear feeder | 4×6, 5×7, 8×10, Letter, A4 | |
| Cassette 1 | 4×6, 5×7 | Velvet Fine Art |
| Cassette 2 | 4×6, 5×7, 8×10, Letter, A4 | Velvet Fine Art |
| Printer's choice | All of these | |

The app shows which paper is **set on the printer** for each feeder. The printer does not look at the paper itself. If a
sheet differs, there is a warning before printing. **No sheet has been printed from a cassette with this app yet.**

### Paper, quality and copies on the ET-8550

| Paper | Quality |
|---|---|
| Plain paper, Ultra Glossy | Standard, High, Best |
| Premium Glossy, Premium Semigloss, Photo Paper Glossy, Matte, Photo Quality Ink Jet | Standard, High |
| Velvet Fine Art | One level |

These are the levels of Epson's own driver. High is the normal one. One job can have up to 99 copies. Epson does not allow
Advanced B&W on plain paper. **No sheet of plain paper, no other level than High, and no job with copies has been printed
with this app yet.** The jobs are equal to those of Epson's Linux driver.

### Canceling on the ET-8550

| When | What happens |
|---|---|
| The sheet is being made | Nothing is printed |
| The sheet is being sent or printed | The printer is asked to stop. The card says how many pages it reports. A sheet that it already took may still come out |
| Later, or the job is from another program | Printer settings → **Waiting jobs…** lists all jobs at the printer. Each can be canceled |

Only printed pages are written into History. **A cancel from this app has not been tried with the real printer yet.**

What is still missing: [ROADMAP.md](ROADMAP.md).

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
| `npm run dist:linux` | `release/Proofsheet-<version>-linux-x64.tar.gz` |

## Packages made by GitHub

`.github/workflows/proofsheet.yml` runs the type check, the unit tests and the Go tests, makes the Mac and Linux
packages, and tries each one with a pretend printer.

| When | What happens with the packages |
|---|---|
| Pull request, or a change on `main` | They stay with the run for 30 days. Nothing is published |
| Tag `v1.2.3` | They are published as release 1.2.3, and the download links lead to it. The tag sets the version |

To publish: `git tag v1.2.3 && git push origin v1.2.3`. If a test fails on one computer, nothing is published.

### Signing the Mac app with an Apple Developer account

With these five secrets on GitHub, the app for a version tag is signed with the certificate and checked by Apple.
macOS then opens it without "Open Anyway". Without them, it is built without a name, as before.

| Secret | What is in it |
|---|---|
| `MAC_CERTIFICATE` | The "Developer ID Application" certificate with its private key: a `.p12` file, as base64 |
| `MAC_CERTIFICATE_PASSWORD` | The password of the `.p12` file |
| `APPLE_API_KEY` | The App Store Connect team key: the text of the `.p8` file |
| `APPLE_API_KEY_ID` | Its Key ID |
| `APPLE_API_ISSUER` | Its Issuer ID |

Only version tags get them. Pull requests and `main` never do. Anyone can read the account's name in a signed app.


## Where things are

| Folder | What |
|---|---|
| `src/renderer` | The window: screens, Redux store, color worker |
| `src/main` | Electron: windows, menus, dialogs |
| `src/shared` | Logic used by both, and the ICC code |
| `backend` | The Go program: saves the data, reads photos and profiles, writes files, prints |
| `design` | The imported design. Keep it unchanged |
| `tests` | `unit` and `e2e` |

Designs and diaries: `ttmp/2026/12/02/PROOFSHEET-001…` (app) and `PROOFSHEET-002…` (Go, packages),
`ttmp/2026/12/14/PROOFSHEET-003…` (feeders) and `PROOFSHEET-004…` (plain paper, quality, copies, canceling).
