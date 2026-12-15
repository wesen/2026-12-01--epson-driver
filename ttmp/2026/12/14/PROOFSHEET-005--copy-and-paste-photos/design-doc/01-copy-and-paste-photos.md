---
Title: Copy and paste photos
Ticket: PROOFSHEET-005
Status: active
Topics:
    - electron
    - typescript
    - go
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://proofsheet/backend/store/pasted.go
      Note: Keeps a pasted picture as a file
    - Path: repo://proofsheet/src/main/clipboard.ts
      Note: Reads file names and pictures from the clipboard
    - Path: repo://proofsheet/src/renderer/color/worker.ts
      Note: 'picture: the copied picture'
    - Path: repo://proofsheet/src/renderer/components/Menu.tsx
      Note: The right-click menu
    - Path: repo://proofsheet/src/renderer/store/thunks/clipboard.ts
      Note: Paste and copy in the window
    - Path: repo://proofsheet/tests/e2e/clipboard.spec.ts
      Note: Tests with their own clipboard
ExternalSources: []
Summary: Paste photos into Proofsheet, and copy photos and pictures out of it
LastUpdated: 2026-12-14T19:48:02.716774226-05:00
WhatFor: How the clipboard is used, and why
WhenToUse: Before changing copy, paste or the context menu
---

# Copy and paste photos

## 1. Short version

| | Today | After |
|---|---|---|
| Bring a photo in | Import, or drag a file | Also paste: Ctrl+V (Cmd+V on a Mac), or "Paste photos" in a menu |
| Take a photo out | Only by printing or saving a page | Right click a photo in the strip at the bottom: "Copy photo". Right click a picture on the page: "Copy picture" or "Copy whole photo". Ctrl+C copies what is selected |

## 2. What must work

| # | Requirement | Source |
|---|---|---|
| R1 | Paste a picture that is on the clipboard, such as a screenshot | user |
| R2 | Paste photo files that were copied in a file manager | us: "paste new images" includes them |
| R3 | Right click a photo in the strip to copy it | user |
| R4 | Right click a picture on the page to copy it | user |
| R5 | Typing and pasting text in fields works as before | us |
| R6 | A pasted picture is still there after the app restarts | us: photos are files |
| R7 | The tests must not change the clipboard of the person who runs them | us |

## 3. What happens

### 3.1 Paste

| On the clipboard | What the app does |
|---|---|
| Photo files, copied in a file manager | They are imported like dropped files. Nothing is copied |
| A picture without a file, such as a screenshot | It is saved as a PNG file in the app's data folder, in `pasted/`, named "Pasted" with date and time. Then it is imported |
| Both | The files |
| Anything else | A message: the clipboard has no photo |

Ctrl+V pastes photos only when no text field has the focus and no dialog is open. Otherwise it pastes text as before.

The window reads the clipboard only for text fields. For photos the main part of the app reads it. Its clipboard knows the
names that file managers use:

| System | File names on the clipboard |
|---|---|
| Linux | `text/uri-list`, `x-special/gnome-copied-files` |
| Mac | `NSFilenamesPboardType`, `public.file-url` |

### 3.2 Copy

| Where | Menu item | What is copied |
|---|---|---|
| Photo in the strip | Copy photo | The whole photo, at full size, without print adjustments |
| Picture on the page | Copy picture | What is on the page: the crop, turned like on the page, with the print adjustments. With Advanced B&W: the grays of the screen preview |
| Picture on the page | Copy whole photo | As "Copy photo" |
| Empty part of the strip | Paste photos | As Ctrl+V |

Ctrl+C copies the selected picture on the page, or else the selected photo in the strip. In a text field it copies text,
as before.

A copied picture is in sRGB, at the photo's own resolution, as PNG. Programs read pictures on the clipboard as sRGB, so a photo
in Adobe RGB is converted. The soft proof is not copied: it is a view, not the picture.

## 4. Decisions

| # | Decision | Why |
|---|---|---|
| D1 | A pasted picture becomes a file in the data folder | Every photo in Proofsheet is a file, and History refers to it. A picture only in memory would be gone after a restart |
| D2 | "Remove" leaves that file, as for every other photo | One rule for all photos. The folder can be emptied by hand |
| D3 | The main part reads the clipboard, not the window | The window sees no file names from a file manager on every system. And the same code serves Ctrl+V and the menu |
| D4 | A menu drawn by the app, not the system's | It looks like the rest of the app, and the tests can click it |
| D5 | The copy is made by the same code that prints | It gets the crop, the turn and the adjustments right. No second way to make a picture |
| D6 | Only a picture goes onto the clipboard, no file name | Electron can not put both on it at the same time |
| D7 | The clipboard tests run in their own X server (`xvfb-run`) on Linux, and put back what was on the clipboard | R7 |

## 5. What changes where

| File | Change |
|---|---|
| `backend/store/photos.go`, `server/files.go` | Save a pasted PNG in `pasted/` |
| `src/main/index.ts`, `src/main/clipboard.ts` | Read files and pictures from the clipboard. Put a picture on it |
| `src/shared/ipc.ts` | `photosPaste`, `imageCopy` |
| `src/renderer/color/worker.ts`, `protocol.ts` | `picture`: a photo or part of it as PNG in sRGB |
| `src/renderer/components/Menu.tsx` | The menu |
| `src/renderer/components/Film.tsx`, `modules/print.tsx`, `components/App.tsx` | Right click, Ctrl+C, Ctrl+V |

## 6. How it is tested

| What | How |
|---|---|
| Saving a pasted PNG | Go test: name, folder, refused when it is not a PNG |
| File names on the clipboard | Unit test of the parsing, with what Linux and a Mac put there |
| Paste and copy in the app | Playwright: a picture and a file on the clipboard, Ctrl+V, the menu, Ctrl+C. The copied picture is compared pixel by pixel |
| Text fields | Ctrl+V into a field pastes text, and imports nothing |

## 7. What turned out differently

| Plan | What was built | Why |
|---|---|---|
| The main part reads the clipboard with Electron's old functions | It uses `clipboard.read()`, which gives items with MIME types. Other formats are named `electron application/osclipboard;format="…"` | Electron 45 has no `availableFormats`, `readImage` or `readBuffer` |
| Tests run in their own X server and put back what was on the clipboard | On Linux they run in their own X server. Elsewhere they run only in CI | Their own X server leaves nothing to put back |
| | A picture larger than 64 megapixels is copied smaller | It takes 256 MB while it is made |
| | An empty cell offers "Paste here" | A dropped file goes onto the cell too |
| | Arrange pages have the menu too | They show pictures as well |
| Ctrl+C copies the selected picture, or else the selected photo | What has the focus first | After a click on a photo in the strip, the page still has a selected cell |

## 8. What stays open

- Pasting file names on a Mac is written from Electron's documentation. It can only be tried on a Mac.
