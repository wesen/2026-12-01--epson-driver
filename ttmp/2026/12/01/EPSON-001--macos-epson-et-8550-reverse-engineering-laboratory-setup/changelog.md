# Changelog

## 2026-12-01

Traced Advanced B&W app color type 2 to intermediate ink value 4 and its
`PIC_DATAINF` storage offsets; see diary Step 114 and script 41.

## 2026-12-01

Verified Epson Print Layout's capability engine reports Advanced B&W available
for Premium Presentation Paper Matte and retains a copied-cache B&W selection;
see diary Step 113 and scripts 31 and 40.

## 2026-12-01

Traced one macOS conversion path that sets `ColorID = 3` and checked local
ET-8550 machine Gestalt data; see diary Step 112 and script 39.

## 2026-12-01

Recovered the macOS Advanced B&W sender's internal ColorID=3 guard and added a
static verifier; see diary Step 111.

## 2026-12-01

Resolved macOS ET-8550 job/page virtual dispatch order, including B&W and page
quality senders; see diary Step 110 and script 38.

## 2026-12-01

Corrected native IPP submission history in the protocol map and recorded the
unresolved macOS quality/ABW command ordering; see diary Step 109.

## 2026-12-01

Saved Epson grayscale reference samples and measured the portable conversion's
one-level differences; see diary Step 108.

## 2026-12-01

Verified native preparation converts an Adobe RGB tagged sample into sRGB;
see diary Step 107 for the profile and color-fidelity limitations.

## 2026-12-01

Validated an ICC-tagged gradient with local cyan adjustment through the offline
Linux Epson filter; see diary Step 106 and its explicit sRGB-only limitation.

## 2026-12-01

Normalized native images before local CMY/tone adjustments so profile and
alpha handling are not bypassed; see diary Step 105.

## 2026-12-01

Added alpha compositing and profile-aware sRGB preparation to native Linux
filter input; see diary Step 104 for the unverified color-space assumption.

## 2026-12-01

Corrected portable alpha compositing and prevented tagged non-RGB inputs from
being relabelled as RGB; see diary Step 103.

## 2026-12-01

Rechecked outstanding job 2944 and fixed exact job-ID matching in the CUPS
polling helper; see diary Step 102.

## 2026-12-01

Validated corrected native photo scaling through the offline Linux Epson
filter and inspected the resulting brightness +10 quality record; see Step 101.

## 2026-12-01

Corrected native Linux filter image preparation to enlarge small photos to fit
the raster; see diary Step 100.

## 2026-12-01

Integrated native q-setq quality patching into the Linux CLI and matched the
independent retained Linux contrast capture; see diary Step 99.

## 2026-12-01

Integrated read-only ESC/P-R2 quality, CMY and ABW record inspection into the
portable CLI; see diary Step 98.

## 2026-12-01

Reconciled earlier Linux `q-setq` differential captures with driver adjustment
plans and corrected the diary's evidence boundary; see Step 97.

## 2026-12-01

Traced Linux Epson adjustment values from CUPS through job attributes into
the driver library; see diary Step 96 and script 37.

## 2026-12-01

Exposed PPD-validated Epson Linux driver brightness, contrast and saturation
controls in portable print plans; see diary Step 95.

## 2026-12-01

Added centered fit/fill selection and imageable-area cropping for page previews;
see diary Step 94.

## 2026-12-01

Rendered the PPD-based centered photo fit as a reviewable PNG page; see diary
Step 93. CUPS sizing and physical output remain unverified.

## 2026-12-01

Added a centered photo fit calculation using Linux PPD imageable bounds; see
diary Step 92. This is a calculation, not a rendered or printed page.

## 2026-12-01

Report selected Linux PPD paper dimensions and imageable bounds; see diary
Step 91.

## 2026-12-01

Enabled Linux ET-8550 paper-size and borderless PPD choices and strict
portable PPD membership validation; see diary Step 90.

## 2026-12-01

Reject explicitly selected conflicting Linux PPD options; see diary Step 89.

## 2026-12-01

Enabled discovery and validation of Linux Epson PPD media/quality choices;
tested against the pinned ET-8550 PPD. See diary Step 88.

## 2026-12-01

Corrected portable CLI submission failure reporting and exit status; see diary
Step 87 and `tests/test_eplinux.py`.

## 2026-12-01

Preserved embedded source profiles in the portable renderer and exposed ICC
rendering intent and black-point compensation; see diary Step 86.

### Related Files

- tools/eplinux.py — Source profile selection and matching controls
- tests/test_eplinux.py — Embedded profile and override tests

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


## 2026-12-01

Step 8: installed Epson Driver and Utilities 13.51 with firmware left untouched; one bounded Print Layout JPEG capture reproduced the pre-backend stall, and fail-safe cleanup restored an empty production queue.

## 2026-12-01

Step 8: installed Epson Driver and Utilities 13.51 with firmware untouched; Print Layout job 2915 reproduced the pre-backend stall and fail-safe cleanup restored the queue.

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/OPEN_QUESTIONS.md — Next diagnostic direction
- /Users/manuel/code/wesen/2026-12-01--epson-driver/PROGRESS.md — 13.51 behavioral comparison


## 2026-12-01

Step 9: instrumented the pre-backend filter chain and identified rastertoescpII 13.51 crashing in CRasterToESCP::InitializeSkipPageSettings (commit 869609e).

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/OPEN_QUESTIONS.md — Skip-page settings investigation
- /Users/manuel/code/wesen/2026-12-01--epson-driver/PROGRESS.md — Direct raster filter crash diagnosis
- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/10-print-layout-filter-diagnostics.py — Bounded diagnostic and crash-report harvesting


## 2026-12-01

Step 10: localized the raster crash to the first skip-page dictionary lookup, `CopyMode`, using a reproducible read-only LLVM analysis script; identified Epson's dormant prefilter debug hook.

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/PROGRESS.md — Static crash localization
- /Users/manuel/code/wesen/2026-12-01--epson-driver/OPEN_QUESTIONS.md — Narrowed repair question
- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/11-analyze-skip-page-settings.py — Read-only symbol and disassembly analyzer


## 2026-12-01

Step 11: established a working RGB image path through the existing ET-8550 AirPrint queue; job 2918 completed and returned the queue to idle. Added a plan-by-default submission script.

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/12-airprint-image.py — Reproducible driverless image submission


## 2026-12-01

Step 12: temporarily replaced the crashing Epson raster filter with a capture stub, obtained a complete 138 MB Print Layout CUPS raster from job 2921, and restored the exact signed Epson 13.51 executable.

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/tools/raster_filter_stub.c — Native capture-stub experiment
- /Users/manuel/code/wesen/2026-12-01--epson-driver/tools/raster_filter_stub.sh — CUPS-sandbox-aware capture filter
- /Users/manuel/code/wesen/2026-12-01--epson-driver/tools/inspect_cups_raster.c — libcups header inspector
- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/14-inspect-captured-raster.sh — Reproducible raster inspection


## 2026-12-01

Step 13: replayed the captured raster through the restored Epson filter with absent, zero, and one `CopyMode` variants; all returned status 148 before output, with loopback-only device access.

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/15-replay-raster-filter.py — Contained offline replay harness

## 2026-12-01

Step 14: traced EPConvertManager's typed CopyMode synthesis and private filter-parameter handoff (commit e10224b)

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/16-analyze-convert-manager.py — Reproducible static framework trace

## 2026-12-01

Step 15: traced rastertoescpII's CUPS-context setting ownership and copy path (commit b9aaccc)

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/17-analyze-raster-setting-handoff.py — Reproducible static receiver-side handoff trace

## 2026-12-01

Step 16: decoded the raster debug hook and documented that it substitutes full CUPS arguments

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/reference/01-diary.md — Debug-hook safety constraint

## 2026-12-01 - Step 17: isolated live CUPS image probe

Ran the installed Epson PPD and raster filter through a loopback-only image job; rastertoescpII started without an immediate crash and cleanup verified removal of the temporary queue.

### Related Files

- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/18-cups-loopback-probe.sh — Loopback-only CUPS harness

## 2026-12-01 - Step 18: expose Epson color controls as a CLI manifest

Added a read-only PPD parser and test that expose the installed ET-8550 driver options and paper ICC profiles as JSON for the future CLI.

### Related Files

- tests/test_epsonctl.py — PPD parser validation
- tools/epsonctl.py — Vendor option and ICC capability manifest

## 2026-12-01 - Step 19: add validated Epson print plans

Added a dry-run plan command that validates canonical Epson PPD options and emits exact lp arguments without submitting a job.

### Related Files

- tests/test_epsonctl.py — Planner tests
- tools/epsonctl.py — Non-submitting Epson print planner

## 2026-12-01 - Step 20: prepare normal-image raster comparison capture

Added a loopback-only derived-PPD capture harness; CUPS safely rejected the user-owned stub, documenting the root-owned filter requirement for the next authenticated capture.

### Related Files

- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/19-capture-loopback-raster.sh — Guarded derived-PPD capture harness

## 2026-12-01 - Step 21: capture a full normal-image Apple raster

Captured a complete 20 MB, 6120x7920 Letter Apple raster through a localhost-only trusted-filter harness; proved page size and 720 dpi ticket fields are required alongside Epson photo options.

### Related Files

- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/20-capture-loopback-pwg.sh — Trusted-filter loopback capture harness
- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/21-inspect-apple-raster.py — UNIRAST evidence inspector

## 2026-12-01 - Step 22: add captured high-quality photo preset

Added the non-submitting photo-matte-adobe-rgb CLI preset, encoding the verified Letter and 720 dpi photo ticket alongside Epson media and color settings.

### Related Files

- tests/test_epsonctl.py — Preset validation
- tools/epsonctl.py — Evidence-based high-quality photo print plan

## 2026-12-01 - Step 23: add local image adjustments

Added a test-covered non-printing RGB render stage for the six Epson-style manual adjustment axes, with Pillow pinned in the project environment.

### Related Files

- pyproject.toml — Pillow dependency
- tests/test_epsonctl.py — Renderer tests
- tools/epsonctl.py — Local adjustment renderer

## 2026-12-01 - Step 24: add explicit CUPS submission

Added a tested submit command that invokes only a validated plan and requires --confirm-submit before it may call lp.

### Related Files

- tests/test_epsonctl.py — Submission safety tests
- tools/epsonctl.py — Confirmed plan submission

## 2026-12-01 - Step 25: verify physical CLI image print

Submitted the locally rendered RGB image through the AirPrint queue with epsonctl; job 2926 finished page 1 and the queue returned to idle.

### Related Files

- tools/epsonctl.py — Confirmed render-plan-submit CLI path
- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/reference/01-diary.md — Physical AirPrint verification

## 2026-12-01 - Step 26: add exact-job completion polling

Added optional bounded polling of the exact CUPS job id, with explicit completed, no-longer-active, and timeout states.

### Related Files

- tests/test_epsonctl.py — Polling test
- tools/epsonctl.py — Exact-job CUPS polling

## 2026-12-01 - Step 27: add explicit Epson ICC rendering

Added opt-in source-to-printer ICC transforms with embedded destination profile output, verified locally with the installed ET-8550 Matte profile.

### Related Files

- tests/test_epsonctl.py — ICC renderer tests
- tools/epsonctl.py — ICC-aware local renderer

## 2026-12-01 - Isolate vendor crash and document AirPrint print path

Proved the captured PPD-level Print Layout ticket survives the Epson filter on loopback; the remaining crash is in app-specific private ticket handling. Documented confirmed real AirPrint image job.

### Related Files

- reference/01-diary.md — Steps 28-29 and scripts/18-cups-loopback-probe.sh contain the evidence

## 2026-12-01 - Map AirPrint color-control boundary and add tonal controls

Captured contrast, saturation, and cyan options with no upstream raster change; added explicit local shadow and highlight models to epsonctl for the working AirPrint image path.

### Related Files

- tools/epsonctl.py — renderer, tests/test_epsonctl.py:verification, README.md:usage, reference/01-diary.md:Step 30

## 2026-12-01 - Complete CMY color-control boundary evidence

Verified magenta and yellow, joining brightness, contrast, saturation, and cyan: every tested continuous Epson adjustment leaves the upstream AirPrint raster unchanged and must be rendered locally.

### Related Files

- reference/01-diary.md — Step 31 records loopback jobs 2932-2933

## 2026-12-01 - Map ET-8550 controls to ESC/P-R2 records

Pinned the ET-8550 ESC/P-R2 Linux driver source and mapped color, tone, media, and quality controls to p-setq, q-setq, and q-setb protocol fields. Encoder values remain deliberately untransmitted until captured.

### Related Files

- analysis/02-escpr2-control-record-map.md — protocol map; .gitmodules:pinned source; reference/01-diary.md:Step 32

## 2026-12-01

Step 33: captured native ESC/P-R2 q-setq brightness, contrast, and saturation control bytes from the pinned ET-8550 Linux filter in a network-isolated container (commit 8d31ab5).

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/containers/escpr2-capture/Dockerfile — Reproducible isolated build image.
- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/analysis/02-escpr2-control-record-map.md — Differential byte evidence.
- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/22-capture-linux-escpr2.sh — Offline protocol capture harness.

## 2026-12-01

Step 34: added a test-covered native q-setq inspector/patcher and reproduced the independent contrast fixture byte-for-byte (commit c78ecce).

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/tests/test_escprctl.py — Parser and mutation tests.
- /Users/manuel/code/wesen/2026-12-01--epson-driver/tools/escprctl.py — Bounded native control utility.

## 2026-12-01

Step 36: confirmed baseline native job completion and submitted an Epson-filter-identical contrast=25 native fixture to the physical ET-8550.

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/tools/escprctl.py — Exact q-setq contrast mutation.
- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/23-submit-native-escpr.sh — Guarded direct IPP route.

## 2026-12-01

Step 38: added the guarded native image CLI, exposing observed native B/C/S and explicitly local CMY/tone controls.

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/tools/epson_native.py — Public native print CLI.

## 2026-12-01

Step 40: added a loopback-only native Epson filter capture harness, traced the macOS CMY ticket and p-setq candidate fields, and added structural p-setq inspection; native CMY byte scale remains unverified.

### Related Files

- tools/escprctl.py — Structural p-setq decoder
- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/24-capture-vendor-escpr.sh — Loopback-only capture harness

## 2026-12-01

Step 41: statically proved the macOS CMY path targets ESC/Page S04 SetColorControl parameters 17/18/19 with (-slider) mod 256 encoding; corrected the prior p-setq assumption.

### Related Files

- tests/test_macos_cmy_analysis.py — Analyzer regression coverage
- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/25-analyze-macos-cmy-path.py — Native CMY static analyzer

## 2026-12-01 - Recover static S04 CMY frame

Recovered the macOS driver's 32-byte ESC/Page S04 SetColorControl frame and added an offline encoder/decoder with CMY offset regression tests. The ET-8550 runtime family remains unproven, so the tool cannot submit data.

### Related Files

- analysis/02-escpr2-control-record-map.md — Recovered S04 framing and ET-8550 scope
- reference/01-diary.md — Step 42 static serializer trace
- tests/test_escpage_s04.py — Frame and CMY sign regression tests
- tools/escpage_s04.py — Offline static S04 ColorControl fixture encoder and decoder

## 2026-12-01 - Prove selected ET-8550 CMY p-setq path

Traced the ET-8550 PPD machine bundle through CommandType 3 to its ESC/P-R Lv5 manager. The selected CESCPRPageQuality serializer writes CMY to p-setq payload offsets 9 through 11 with the recovered negated-slider encoding; added an offline patcher and static selection analyzer.

### Related Files

- analysis/02-escpr2-control-record-map.md — Corrected native CMY mapping
- reference/01-diary.md — Step 43 evidence trail
- scripts/26-analyze-et8550-command-path.py — Model-selected manager analyzer
- tests/test_escprctl.py — CMY offset and sign regression tests
- tools/escprctl.py — Offline p-setq CMY patcher

## 2026-12-01 - Expose guarded native CMY image mode

Added explicit native p-setq CMY flags to the offline ESC/P-R image builder. Native and local CMY modes are mutually exclusive, and the existing explicit physical-submission guard remains unchanged.

### Related Files

- reference/01-diary.md — Step 44 CLI integration record
- tests/test_epson_native.py — Native/local double-adjustment guard
- tools/epson_native.py — Explicit native p-setq CMY builder mode

## 2026-12-01

Documented native CMY evidence boundary and missing Linux p-setq frame

### Related Files

- analysis/02-escpr2-control-record-map.md — third-party research boundary
- reference/01-diary.md — Step 45 offline finding and correction

## 2026-12-01

Expose installed Epson ticket-schema mappings in CLI

### Related Files

- analysis/02-escpr2-control-record-map.md — ticket mapping status
- pyproject.toml — repository test discovery
- reference/01-diary.md — Step 46 ticket schema evidence
- tools/epsonctl.py — read-only ticket command

## 2026-12-01

Recover all six macOS page-quality slider encodings

### Related Files

- analysis/02-escpr2-control-record-map.md — page-quality control map
- reference/01-diary.md — Step 47 serializer proof
- tests/test_escprctl.py — all six manual controls
- tools/escprctl.py — offline p-setq patcher

## 2026-12-01

Recover native Advanced Black and White control frame

### Related Files

- analysis/02-escpr2-control-record-map.md — corrected setb layout
- reference/01-diary.md — Step 48 ABW trace
- tests/test_escprctl.py — ABW serializer layout coverage
- tools/escprctl.py — q-setb inspection and raw patching

## 2026-12-01

Recover raw ET-8550 page-quality fields

### Related Files

- tools/escprctl.py — Offline p-setq raw-field patcher
- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/27-analyze-et8550-page-quality.py — Read-only installed-driver analyzer

## 2026-12-01

Map ET-8550 product halftone rules

### Related Files

- analysis/02-escpr2-control-record-map.md — Conditional LUT and gamma evidence boundary
- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/28-analyze-et8550-halftone-intent.py — Read-only selected-product rule analyzer

## 2026-12-01

Map color controls into Epson ticket

### Related Files

- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/28-analyze-et8550-halftone-intent.py — PPD-to-ticket evidence

## 2026-12-01

Record loopback native capture failure

### Related Files

- reference/01-diary.md — Step 51 loopback-only capture evidence

## 2026-12-01

Repair native loopback capture harness

### Related Files

- tests/test_vendor_capture_harness.py — Capture safety semantics
- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/24-capture-vendor-escpr.sh — Bounded local-only native capture

## 2026-12-01

Capture stalled Epson filter process evidence

### Related Files

- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/24-capture-vendor-escpr.sh — In-harness process snapshot and safe sampling

## 2026-12-01

Record privileged filter-sampling boundary

### Related Files

- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/24-capture-vendor-escpr.sh — Opt-in noninteractive root sample attempt

## 2026-12-01

Read compressed Epson PPD capabilities

### Related Files

- tests/test_epsonctl.py — Compressed PPD capability coverage
- tools/epsonctl.py — Compressed vendor PPD support

## 2026-12-01

Confirm selected q-setq setter path

### Related Files

- analysis/02-escpr2-control-record-map.md — Selected media quality serializer evidence
- reference/01-diary.md — Step 56 q-setq static trace

## 2026-12-01

Add reproducible selected q-setq static verifier

## 2026-12-01

Map selected product media and quality rules

## 2026-12-01

Inspect Epson Print Layout capability cache

## 2026-12-01

Trace Epson Print Layout PIC settings bridge

## 2026-12-01

Query Epson Print Layout capability resolver without printing

### Related Files

- analysis/02-escpr2-control-record-map.md — Dynamic PIC capability evidence boundary
- scripts/31-query-epl-settings.py — Guarded NativeEngine CreatePrintSettingList capability query

## 2026-12-01

Resolve Print Layout media profile without printing

### Related Files

- scripts/30-analyze-epl-native-bridge.py — Static media-query verification
- scripts/31-query-epl-settings.py — Whitelisted media capability query

## 2026-12-01

Expose Print Layout grayscale transform without printing

### Related Files

- scripts/30-analyze-epl-native-bridge.py — Static grayscale-query boundary
- tools/epl_colorctl.py — Guarded in-memory Print Layout grayscale CLI

## 2026-12-01

Expose Print Layout Vibrant Color transform without printing

### Related Files

- scripts/30-analyze-epl-native-bridge.py — Static Vibrant Color query boundary
- tools/epl_colorctl.py — Guarded in-memory Vibrant Color CLI

## 2026-12-01

Expose Print Layout Matching Color transform without printing

### Related Files

- scripts/30-analyze-epl-native-bridge.py — Static Matching Color query boundary
- tools/epl_colorctl.py — Guarded ICC-backed Matching Color CLI

## 2026-12-01

Record Advanced Black and White parameter boundary

### Related Files

- reference/01-diary.md — ABW NativeEngine validation evidence

## 2026-12-01

Reconfirm local-only native filter capture boundary

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/reference/01-diary.md — Step 67 records the PIC API discovery and bounded no-stream capture
- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/24-capture-vendor-escpr.sh — Loopback-only native stream capture harness

## 2026-12-01

Verify PIC-to-macOS ticket handoff

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/tests/test_pic_driver_bridge_analysis.py — Unit tests for dispatcher and ticket-sync evidence
- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/32-analyze-pic-driver-bridge.py — Reproducible PICCommon/PIC3 static bridge verifier

## 2026-12-01

Map PIC per-setting ticket conversion contract

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/analysis/02-escpr2-control-record-map.md — Documents the ticket-inspector observation point
- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/32-analyze-pic-driver-bridge.py — Verifier now checks the per-setting Cacao ticket conversion contract

## 2026-12-01

Probe standalone PIC lifecycle safely

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/tools/picctl.c — Minimal direct PIC factory/disposal harness
- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/33-probe-pic-instance.sh — Reproducible temporary-build runner

## 2026-12-01

Recovered Epson Print Layout’s PIC factory version, bounded standalone printer resolution, and recorded the ET-8550 module-recognition boundary before ticket conversion.

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/tools/picctl.c — Version-corrected PIC lifecycle and resolver probe
- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/reference/01-diary.md — Detailed Step 71 evidence and review guidance

## 2026-12-01

Probed PIC3 directly, proved its local PrintCore/plugin setup boundary, and preserved the generic unresolved status as an evidence-backed limitation.

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/tools/picctl.c — Explicit PIC3 direct-resolution mode
- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/reference/01-diary.md — Detailed Step 72 result
- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/32-analyze-pic-driver-bridge.py — PIC3 setup-path static verifier

## 2026-12-01

Verified PIC3’s local plugin lookup and EPIJ/Cacao database fallback; recorded the ET-8550 PPD-private identifier as a distinct unresolved name domain.

### Related Files

- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/reference/01-diary.md — Detailed Step 73 evidence
- /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/32-analyze-pic-driver-bridge.py — Static plugin/database fallback verifier

## 2026-12-01

Step 74: recovered Print Layout color-workflow cache enum through a reversible UI/cache differential

### Related Files

- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/34-analyze-epl-color-mode-cache.py — Snapshot-only Epson Print Layout color-mode analyzer

## 2026-12-01

Step 75: proved Advanced B&W brightness is live Print Layout state, not a persisted cache value

### Related Files

- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/34-analyze-epl-color-mode-cache.py — Snapshot comparison for workflow persistence and live-control negative evidence

## 2026-12-01

Step 76: recovered NativeEngine Advanced B&W live JSON schema and recorded its incomplete direct-query boundary

### Related Files

- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/30-analyze-epl-native-bridge.py — Static verifier for Advanced B&W live schema

## 2026-12-01

Recovered Epson Print Layout Advanced B&W Photo UI request context from its AIR frontend; added a verified, local-only NativeEngine ABW color-conversion mode and reproducible source analysis.

### Related Files

- tools/epl_colorctl.py — verified ABW local transform
- ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/35-analyze-epl-air-abwp.py — AIR frontend evidence

## 2026-12-01

Recovered Epson Print Layout whole-image Advanced B&W Photo pipeline and added a local DecodeImage-to-UpdateABWP renderer for photo preprocessing.

### Related Files

- tests/test_epl_abwp_render.py — ARGB and request fixtures
- tools/epl_abwp_render.py — verified local image pipeline

## 2026-12-01

Submitted the recovered Advanced B&W image once to the ET-8550 AirPrint queue; job 2944 is still processing, not verified complete. Corrected macOS CUPS exact-job polling so invalid `lpstat` job-ID queries cannot masquerade as completion.

### Related Files

- tools/epsonctl.py — Correct CUPS list-and-match job polling
- tests/test_epsonctl.py — Active, completed, and error polling coverage
- reference/01-diary.md — Physical submission and device-state evidence

## 2026-12-01

Added a standalone bounded C probe that resolves ECXVp's public Photo API and
verifies the statically recovered `PhotoCreate(NULL, NULL, NULL)` status-12
contract without constructing APF data or processing an image.

### Related Files

- tools/apf_probe.c — Independent dynamic-link and null-contract probe
- reference/01-diary.md — Step 85 execution evidence and ABI safety boundary

## 2026-12-01

Recovered ECXVp's public APF photo-processing lifecycle through static wrapper
analysis: source bitmap input, HDR sampling/analysis, enhancement to a
destination bitmap, retrieval, and cleanup. Kept private ABI details explicit
as unresolved.

### Related Files

- scripts/36-analyze-epl-apf.py — Optional static Photo wrapper/ABI verifier
- tests/test_epl_apf_analysis.py — Wrapper-role evidence tests
- reference/01-diary.md — Step 84 public lifecycle and limitations

## 2026-12-01

Identified the ET-8550 APF backend as the PPD-selected local
`ECXVp.framework` photo processor (version 19), with a statically verified
Photo processing lifecycle and driver-data-generated APF cache boundary.

### Related Files

- scripts/36-analyze-epl-apf.py — Static PPD/framework APF verifier
- tests/test_epl_apf_analysis.py — Metadata and public-export fixtures
- tools/eplinux.py — Portable mode catalog now names the APF dependency
- reference/01-diary.md — Step 83 framework identity and limitations

## 2026-12-01

Built the initial Linux-oriented Epson Print Layout CLI, with portable
Direct/Grayscale/ICC rendering, approximate Advanced B&W, PPD-validated CUPS
planning, and explicit Film/Vibrant APF limitations. Recovered the shared
Film/Vibrant native image-handler boundary through reproducible static checks.

### Related Files

- tools/eplinux.py — Portable render, plan, and guarded-submit CLI
- tests/test_eplinux.py — Portable behavior and safety-boundary coverage
- scripts/30-analyze-epl-native-bridge.py — APF image-handler verifier
- reference/01-diary.md — Step 82 implementation and evidence

## 2026-12-01

Set Linux as the product implementation target; documented macOS Epson
components as a conformance and reverse-engineering harness rather than a
runtime dependency.

### Related Files

- README.md — Portability target and macOS-oracle boundary
- reference/01-diary.md — Step 81 decision, migration layers, and evidence
  requirements

## 2026-12-01

Recovered and ran Epson Print Layout's complete-image Direct, Grayscale, and ICC Matching handlers locally; added a CLI renderer and isolated the remaining Film/Vibrant APF-runtime dependency.

### Related Files

- tools/epl_color_render.py — Local Print Layout whole-image color renderer
- tests/test_epl_color_render.py — Recovered handler/context schema coverage
- reference/01-diary.md — Dynamic evidence, limitation, and continuation plan

## 2026-12-01

Make offline filter runner portable across Docker hosts and record PIC3 ink mapping evidence

## 2026-12-01

Add portable native IPP validation and submission with loopback integration coverage

## 2026-12-01

Verify x86_64 PIC3 Advanced BW ink mapping and document remaining ticket gap

## 2026-12-01

Trace numeric PIC ink setting to Epson vendor key in the x86_64 opener

## 2026-12-01

Preserve existing IPP evidence when checking unfinished print jobs

## 2026-12-01

Recover Epson vendor option to ColorID and Advanced BW filter setting mappings

## 2026-12-02

Recover Epson B&W Tone choice gamma mapping and patch existing q-setb frames

## 2026-12-02

Trace Print Layout gamma through PIC Tone and support app gamma in existing-frame patcher

## 2026-12-02

Trace direct B&W adjustments and patch brightness and contrast in existing q-setb frames

## 2026-12-02

Build inspectable offline Advanced BW stream candidates from observed Linux job headers

## 2026-12-02

Integrate experimental offline B&W candidate into image-to-native workflow

## 2026-12-02

Add explicit grayscale raster candidate and record printer status

## 2026-12-02

Validate pinned Epson filter under emulated x86-64 Linux against ARM64 output

## 2026-12-02

Add 4x6 borderless native workflow and submit one real color baseline chart

## 2026-12-02

Record successful physical 4x6 color test, cropping, and add adjustable raster inset

## 2026-12-02

Add offline A4 and bordered 4x6 support; submit inset comparison chart

## 2026-12-02

Record improved inset print; add fill, rotation and raster preview to native workflow

## 2026-12-02

Prepare isolated q-setq contrast physical comparison and check paper readiness

## 2026-12-02

Verify cancellation of live Letter job; add offline page-quality candidate experiment

## 2026-12-02

Add exact IPP job status and cancellation commands and preserve returned job identity

## 2026-12-02

List active IPP jobs and expose exact URIs during uploads

## 2026-12-02

Write textbook reports for the investigation and ESC/P-R2 B&W; record firmware update and interrupted Letter attempt

## 2026-12-02

Recover matching Mac page and job color-plane decision table

## 2026-12-02

Add reproducible single-control native stream comparison pairs

## 2026-12-02

Prepare isolated experimental Advanced B&W field comparison streams

## 2026-12-02

Add and validate Epson Linux native monochrome input mode

## 2026-12-02

Record printer power interruption and normal AirPrint control job

## 2026-12-02

Investigate cassette 2 paper-out prompt and cancel waiting AirPrint job

## 2026-12-02

Verify physical Letter AirPrint after reloading cassette 2

## 2026-12-02

Recover Print Layout grayscale arithmetic and validate portable image rendering

## 2026-12-02

Recorded the resumed native Letter comparison and slow physical progress after the AirPrint control.

## 2026-12-02

Canceled the slow native job at user request and compared RLE and advertised compression offline.

## 2026-12-02

Recovered the default Advanced B&W preview lookup from local Epson samples and integrated it into the portable CLI.

## 2026-12-02

Created current coding-agent handoff with evidence, file map, printer state, and next steps; user requested goal pause.

## 2026-12-02

Steps 150-151: default native raster to 360 dpi; full Letter page printed; contrast +25 page sent; reviewed ABW command set


## 2026-12-02

Steps 176-189: paper types and sizes, Mac paper numbers, one-direction printing, nozzle check and head cleaning commands; binq merged to main; diary backfilled

