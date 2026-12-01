# Changelog

## 2026-12-01

- Initial workspace created


## 2026-12-01

Bootstrap committed as f854577. Verified native/AirPrint queues and live IPP capabilities; documented reproducible pdftopdf2 13.50 crash and supplied reports; added bounded probes and continuation roadmap.


## 2026-12-01

Step 2 committed as e30a845650494dcfa3e9b2efd5c2313607a10d76. Doctor, Python syntax checks, diff hygiene, and plan-only filter probe passed.


## 2026-12-01

Steps 4–5: verified raw CUPS transport, retained corrected PDF and bounded PNG probes, recorded native stalls and driver 13.51 lead; prioritize images (commit 609f43f).


## 2026-12-01

Step 6: confirmed Print Layout JPEG processing, safely identified its physical queue binding, and added read-only queue comparison tooling (commit c4290d6).

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/08-compare-cups-queues.py — Queue identity evidence


## 2026-12-01

Step 7: redirected the registered Epson queue to loopback, confirmed the 13.50 Print Layout stall persists, distinguished the Print Center crash, and added fail-safe capture orchestration (commit 781a083).

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/09-print-layout-registered-capture.py — Safe registered-queue capture lifecycle

