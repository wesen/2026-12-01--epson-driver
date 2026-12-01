# Progress — 2026-12-01

- **Verified:** native Epson/AirPrint queues and live IPP capabilities; Computer Use reaches native Epson settings in Preview.
- **Verified:** pinned escpr2-tools and Gutenprint references; mitmproxy 12.3.1 locked with Python 3.12.
- **Verified:** synthetic mitmproxy integration and real CUPS raw AppSocket job preserve bytes exactly.
- **Observed blocker:** native PDF jobs 2908, 2910, and Preview job 2911 stalled without bytes. All canceled. Raw job 2909 completed.
- **Reproduced:** standalone pdftopdf2 13.50 crashes on initialization, including decompressed, Preview-valid PDF input.
- **Corrected assumption:** the system document-letter.pdf is gzip data despite its name. Fixture scripts now decode and check the PDF header.
- **Cleanup:** capture service stopped, ET8550_Research paused with no pending jobs, original Brother_HL_L2460DW default restored after macOS changed it during Preview printing.

M0 is substantially established. M1 is **not complete**: the transport sink works, but no native Epson stream has yet been captured. This is a TCP fallback, not a full IPP virtual printer.

Image priority: RGB PNG job 2912 also stalled without bytes and was canceled. Script 07 retains the bounded probe. Epson Europe lists 13.51 (20-Nov-2026), newer than installed 13.50; compatibility and fix remain unverified. Further PDF-specific retries deferred.
