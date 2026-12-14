# Roadmap

What the direct connection to the ET-8550 cannot do yet. Plain paper, quality, copies and canceling are done, see
[PROOFSHEET-004](../ttmp/2026/12/14/PROOFSHEET-004--plain-paper-quality-copies-and-canceling-for-the-et-8550/index.md).

"Needs a Mac" means: the answer is in Epson's Mac driver, which is not in this repository.

## Missing

| What | What we know | What it needs | Effort |
|---|---|---|---|
| **Printing with your own ICC profiles** | We do not know the command that turns off the printer's own color conversion. Epson's Mac driver has the choice "Off (No Color Adjustment)". Until then the app blocks "Proofsheet" color for this connection | Needs a Mac: print jobs with and without that choice, compared | Large |
| Epson Luster paper | The printer has it. Epson's Linux driver does not | Needs a Mac: the number `Media` in the driver's `CmdData/*.cmd`. Then one test sheet | Small |
| Larger and other sizes: 13×19, A3, Legal, A5 and more | Epson's Linux driver lists them | Size table, comparison with Epson's filter, one test sheet per new size | Medium |
| Borderless | Epson's Linux driver has it. An early 4×6 test was cut off at the edges, and a second one with 5 mm inside looked better | How far the printer enlarges the page, then test sheets | Medium |
| Two-sided printing | Epson's driver allows it only on plain paper, Matte and Photo Quality Ink Jet | The app has no idea of a back side. The back must be turned around, as Epson's filter does | Medium |
| Letterhead, envelopes, stickers, thick paper | Epson's Linux driver lists them for this printer | A paper entry each, as for plain paper. Thick paper needs the manual feed | Small to medium |
| Manual rear feed and disc tray | The printer lists both. Epson's Linux driver does not list them for this printer | The feeder number from a Mac, and care: the paper path is different | Medium, less certain |

Photo work gains most from the first line. It is also the hardest.

## Small things

| What | Note |
|---|---|
| One clear message when a demo paper meets a real printer | Today there are three red ones |
| Canceling in a system print queue | The system has its own list for it |
| The quality choice (High, Max) for system print queues | It is only written into History. The queue's own options decide |
| First start on Linux | Electron's download and its sandbox helper need two steps by hand, which the README does not describe |

## Waiting for a test sheet

| What | Ticket |
|---|---|
| Cassette 1 with 4×6 photo paper | PROOFSHEET-003 |
| Cassette 2 with plain Letter paper | PROOFSHEET-003 and 004 |
| A job with two copies | PROOFSHEET-004 |
| Canceling a job that is being printed | PROOFSHEET-004 |
