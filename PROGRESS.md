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

Print Layout follow-up: Epson Software Updater confirms Driver and Utilities 13.51 for this installed ET-8550. Firmware OP09QA is separately offered and was left untouched. The driver install reached Epson's license agreement and was canceled without acceptance, so installed filters remain 13.50. Print Layout 1.5.9 rejected the synthetic PNG but loaded an existing JPEG and began sending job 2913. The job targeted the physical `EPSON_ET_8550_Series` queue, which had been disabled first; the job was canceled before the queue was restored. Print Layout did not expose `ET8550_Research` as a distinct destination, and the capture remained empty.

Registered-queue redirect: the production queue's device URI was temporarily changed to the loopback AppSocket endpoint while preserving its name and native PPD. Print Layout job 2914 still remained processing and emitted zero captured bytes, ruling out the copied queue name as the sole cause. The job was purged under a safety hold, then the exact DNS-SD URI was restored and the queue verified enabled/idle. A contemporaneous crash report is for Apple Print Center 12.5, not Epson's filter: SwiftUI trapped in `KEY_TYPE_OF_DICTIONARY_VIOLATES_HASHABLE_REQUIREMENTS` while updating the job list during cancellation.

Driver 13.51 comparison: with the user's authorization, Epson Software Updater installed only Driver and Utilities 13.51 after acceptance of Epson's displayed EULA; firmware OP09QA remained unchecked and was not installed. Both `pdftopdf2` and `rastertoescpII` now report 13.51. Print Layout JPEG job 2915 was submitted while the registered queue pointed only to the loopback capture service. It again remained processing with 187392 spooled bytes and made no backend connection (`transport.flows` stayed zero bytes and no `.prn` was created). The harness was interrupted once the result was established; it disabled the queue, purged job 2915, restored the exact DNS-SD URI, and re-enabled the queue. Final state is enabled/idle with no Epson jobs and Brother as default.

Pre-backend diagnosis: bounded jobs 2916 and 2917 showed that `pdftopdf2` exits normally after roughly 130 ms, while `rastertoescpII` 13.51 survives for about eight seconds and then crashes. The job 2917 report records `EXC_BAD_ACCESS (SIGSEGV)` at null address in `CFDictionaryGetValue`, reached through `CCFDictionary::GetValue(void const*, long long*)`, `CRasterToESCP::InitializeSkipPageSettings()`, and `CRasterToESCP::PrintOut()`. This directly causes the zero-byte backend capture and lingering `job-printing` state. The failure is in Epson's skip-page setting initialization, before printer-language output reaches the backend.
