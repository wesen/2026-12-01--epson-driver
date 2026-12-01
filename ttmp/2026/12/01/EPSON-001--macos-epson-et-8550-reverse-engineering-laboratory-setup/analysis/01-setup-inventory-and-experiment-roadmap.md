---
Title: Setup inventory and experiment roadmap
Ticket: EPSON-001
Status: active
Topics:
    - printing
    - reverse-engineering
    - macos
DocType: analysis
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-01T14:08:24.297924-05:00
WhatFor: ""
WhenToUse: ""
---

# Setup inventory and experiment roadmap

## Verified baseline — 2026-12-01

Host: Apple Silicon, macOS 15.7.7 (24G720), Python 3.10.3. Epson Print Layout 1.5.9 and Photo+ 4.0.4.0 are installed. Computer Use can open Print Layout and capture its settings; the app exposes only window/menu elements through accessibility. A coordinate click on the color dropdown produced no visible change, so interactive control of individual settings is not yet verified.

| Queue | Driver evidence | Purpose |
|---|---|---|
| EPSON_ET_8550_Series | Epson PPD, pdftopdf2 → cgpdftoraster → rastertoescpII | Native-driver baseline |
| EPSON_ET_8550_Series_2 | AirPrint PPD, URF/JPEG passthrough | Driverless comparison |

Both queues target the same DNS-SD printer. The existing default remains Brother_HL_L2460DW. No queues were added or changed.

Installed tools include cupsfilter, ipptool, dns-sd, tcpdump, tshark, otool, Homebrew, uv, Wireshark, and Hopper. Ghidra and Frida were not found on PATH; this does not prove they are absent elsewhere. The inventory collector hashed and inspected 137 selected Epson binaries/libraries. Curated versions, PPD hashes, key binary hashes and dependencies are in `../reference/host-baseline.json`; full local results are in ignored `artifacts/inventory/host.json`.

## Live printer evidence

Bonjour resolves EPSON ET-8550 Series to EPSON5ADBED.local.:631, resource `ipp/print`. A Get-Printer-Attributes query passed and returned idle state, model EPSON ET-8550 Series, IPP and IPPS URIs, and these supported formats:

- application/octet-stream
- image/pwg-raster
- image/urf
- image/jpeg
- application/vnd.epson.escpr

Advertised resolutions: 360dpi, 720dpi, 5760x1440dpi, and 1440x720dpi. Media includes 13×19 inches and custom bounds 54×86mm to 329×2000mm. These are advertised capabilities, not experimentally validated print modes. The ESC/P-R MIME type and rastertoescpII filename do not establish the exact native byte protocol.

## Settings available to experiments

Epson PPD exposes EPIJ_Medi (media), EPIJ_Qual (quality), EPIJ_FdSo (source), EPIJ_Ink_ (color), EPIJ_CMat (color settings), EPIJ_CCor (mode), EPIJ_Gamm (gamma), brightness/contrast/saturation/CMY controls, monochrome toning, shadow/highlight tonality and maximum optical density. Numeric enum meanings must be read from the PPD and validated against the application. Generic cupsMarkerName entries include inks for other models and must not be interpreted as ET-8550 ink channels.

## Offline capture result and crash evidence

The planned filter chain resolves successfully, but executing it via standalone cupsfilter produced zero bytes and return code 1 on both sandboxed and unrestricted runs. Epson pdftopdf2 13.50 crashed on signal 11; rastertoescpII exited 148 and cgpdftoraster exited 3. The user supplied the matching native ARM64 crash reports for PIDs 29346 and 29457.

Both reports show EXC_BAD_ACCESS at address 0x20 with x0=0:

```text
PrintParameter::GetPrintModeManager() + 0
CPDFtoPDF::DoThrowPassMode() + 92
CPDFtoPDF::OnInitialize(...) + 136
main + 104
```

This strongly indicates a null object during initialization. Missing normal macOS print-job parameters is a hypothesis, not an established root cause. This result does not show that normal application printing is broken. Full user reports are preserved locally under ignored `artifacts/crashes/`; only the relevant technical findings are tracked.

The offline probe now defaults to listing the chain. `--execute` explicitly reproduces the known crashing experiment and returns nonzero on failure or empty output. No backend is invoked and no physical job was submitted.

## Reproduce and continue

1. Run `scripts/01-inventory.py` from any directory. CUPS queries require normal host access; inspect stderr even when exit status is zero.
2. Run `scripts/03-query-printer.py` for bounded Bonjour discovery and a read-only IPP query to the observed host. Update the host if discovery changes.
3. Run `scripts/02-offline-filter-probe.py` to list the filter chain without triggering the crash.
4. Investigate pdftopdf2 initialization and required print settings using the saved symbols and hashes. Compare a normal application's print-job metadata before attempting another invocation.
5. Implement and validate a capture-only destination, then add a dedicated research queue. Confirm that the application uses it and that its output never reaches the physical printer.
6. Generate deterministic image fixtures and collect one-setting-at-a-time native streams. Protocol decoding and upstream research validation follow successful capture.

The repository and observation tools are ready. Native stream capture, a virtual printer, protocol decoding, and physical experiments remain future work.

## Update after transport milestone

See root PROGRESS.md and diary Step 4. A dedicated unshared native research queue now exists but is paused. Raw CUPS → mitmproxy → file capture is verified; native PDF CLI and Preview submissions stalled and were canceled. The system PDF fixture proved to be gzip-compressed despite its filename; corrected scripts decompress it. A corrected-input standalone retry reproduced the same pdftopdf2 null access, so that failure remains unresolved. No physical jobs were submitted.
