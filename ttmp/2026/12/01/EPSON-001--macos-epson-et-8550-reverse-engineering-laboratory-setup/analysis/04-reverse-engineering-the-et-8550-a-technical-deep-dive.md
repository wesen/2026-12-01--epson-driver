---
Title: Reverse Engineering the ET-8550 A Technical Deep Dive
Ticket: EPSON-001
Status: active
Topics:
    - printing
    - reverse-engineering
    - macos
DocType: analysis
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://PROGRESS.md
      Note: Initial driver crash and capture history
    - Path: repo://tools/epson_native.py
      Note: Current native printing implementation
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/reference/01-diary.md
      Note: Investigation chronology and evidence
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-02T12:36:41.235003-05:00
WhatFor: ""
WhenToUse: ""
---


# Reverse Engineering the Epson ET-8550: A Technical Deep Dive

**Investigation snapshot: 2026-12-02.** This guide reconstructs the experiments and working software in the repository `/Users/manuel/code/wesen/2026-12-01--epson-driver`. The printer's owner reported completing a firmware update after the initial experiments. The physical print and cancellation observations below predate that update; they should not be silently treated as tests of the new firmware.

A photo printer is a pipeline, not a single protocol endpoint. A photo starts as pixels in a color space. An application chooses layout, media, color handling, and adjustments. A print system converts the result into raster rows and a device-specific stream. A transport delivers that stream to the printer. Each stage can change the result, and a successful operation at one stage says little about the next. This investigation separates those stages so that a Linux implementation can reproduce the useful behavior without assuming that the Mac application, its printer driver, and the printer firmware perform the same work.

The strongest result is physical: an ET-8550 printed a color 4×6 test chart sent as `application/vnd.epson.escpr` over IPP. The first chart clipped edge labels; a second with a 5 mm raster inset retained the bottom labels, although its right margin remained somewhat wider. An independent printer-side cancellation test succeeded. Separately, differential output from Epson's Linux filter located brightness, contrast, and saturation in a native job-quality record. These facts do **not** establish full Epson Print Layout equivalence, accurate ICC color, a working native Advanced B&W job, or a native Linux-host print.

The companion document, **ESC/P-R2 Commands and Advanced Black and White: A Technical Guide**, explains the wire structures and the black-and-white evidence in detail. This document explains how the investigation reached its conclusions, how to repeat the experiments, and where to go next.

## 1. What the project is trying to reproduce

The practical goal is to print photographs from Linux with as much of the ET-8550 and Epson Print Layout workflow as can be justified by evidence. That includes choosing media and source, placing an image, preserving color-profile semantics, adjusting color and monochrome appearance, producing native printer data, observing the printer's job state, and canceling a specific job. It also includes a longer-term goal: understand enough of Epson's proprietary processing and protocol options to reproduce the behavior rather than merely print a roughly similar image.

A successful image print and faithful reproduction are different milestones. A printer may accept a stream while ignoring a field, use a different ink configuration, or produce a visibly plausible image with different color management. A low-resolution preview can match while a full-resolution print differs. The guide therefore labels claims by the boundary they cross.

| Evidence class | What it establishes | What it does not establish |
|---|---|---|
| Public documentation or PPD | Declared choices, media, and interface contracts | Actual private setting values or output bytes |
| Static analysis of installed Epson binary | Code paths, field writes, conditions and call order for that binary | That a specific live job took the path |
| Local dynamic oracle | An app or library returned a value for specified inputs | Printer-side behavior or full-image fidelity |
| Differential native stream | Which bytes changed between controlled filter inputs | That the printer applies the field as intended |
| IPP response and job state | What the printer reports about a request or job | Whether a sheet was correct |
| Physical output and user observation | What came out for a specific device, firmware, media and job | Colorimetric accuracy, other media, or general compatibility |

The third-party `escpr2-tools` submodule is another researcher's reverse-engineering attempt. Its frames and guesses are useful hypotheses, not Epson's specification and not independent proof of the ET-8550's behavior. The pinned Epson Linux source, its bundled binary library, the installed Mac driver, controlled captures, and physical observations have distinct provenance.

## 2. The systems and their boundaries

The Epson Print Layout application has its own settings and image-processing paths. On macOS, its printing path passes through Apple printing services, Epson conversion and raster components, and a backend. The printer receives a device-language stream, but neither the initial image nor a CUPS raster capture is automatically that stream.

```mermaid
flowchart LR
  I[Photo and embedded ICC profile] --> E[Epson Print Layout settings and preview]
  E --> N[NativeEngine and PIC settings bridge]
  N --> T[macOS print ticket and Epson conversion]
  T --> R[Apple CUPS raster]
  R --> F[Epson rastertoescpII filter]
  F --> B[CUPS backend / IPP]
  B --> P[ET-8550 firmware and print mechanism]
  E --> A[Local APF / image processing]
  A --> E
```

The alternative native experiment keeps the image and geometry under our control, passes packed RGB to Epson's Linux filter in an offline container, then sends its output directly to the physical printer using IPP. The container has no network access; the separate submission process is the only component that contacts the printer. This separation makes it possible to inspect the bytes before a physical test.

```mermaid
flowchart LR
  I[Photo] --> C[RGB preparation and layout at 720 dpi]
  C --> X[Framed raw RGB filter input]
  X --> L[Epson Linux ESC/P-R2 filter in offline container]
  L --> S[Saved native stream and hashes]
  S --> V[Optional IPP Validate-Job]
  V --> J[Explicit IPP Print-Job]
  J --> P[ET-8550]
  P --> O[IPP state plus human inspection]
```

The Linux filter itself is not a complete open reimplementation: the checked-out source uses an Epson-supplied precompiled library. Docker on macOS gives us a Linux execution environment, but a successful container run is not evidence that a native Linux host, all architectures, or all printer settings work. One identical filter input was also run in an emulated x86-64 container and compared with the ARM64 output; that establishes a narrow cross-architecture result, not universal portability.

## 3. Reading the starting materials

Two user-provided ChatGPT research resources were copied verbatim into `research/sources/`. They suggested possible capture paths, prior projects, and terminology, and the repository records their SHA-256 hashes. They are planning inputs, not an authoritative description of the device. In particular, an independent reverse-engineering project can be a useful place to find candidate command names without proving its inserted defaults or device effects.

The investigation pinned three upstream source trees as submodules. At the snapshot, Epson's Linux driver is at `e2fb36940ad842ecca8757f8b3a40486f05dd2a3` (v1.2.24), `escpr2-tools` at `b93bf6a070e3f8030c95334f666981f3d000abeb`, and Gutenprint at `ef2690a47e495c48bf6b61843d262f7e10f348e3`. Pinning matters because a byte offset, option table, or binary instruction is only reproducible against the version from which it was recovered. Generated captures, large raw rasters, printer addresses, and potentially private photographs live under ignored `artifacts/`; curated scripts and analysis live in Git.

The initial inventory recorded the existing Epson and AirPrint queues, printer capabilities, installed applications, drivers, PPDs, and local software. Computer Use exposed Epson settings in Preview and later Epson Print Layout. A PPD, or PostScript Printer Description, is a structured description of a printer driver's choices and filter rules. It can tell a print dialog that `T4X6FULL` is a borderless 4×6 choice and describe an imageable rectangle. It does not prove which private ticket fields the application actually sends, whether the selected filter runs, or which native bytes appear on the wire.

## 4. Build the capture path before interpreting data

A capture system has two independent jobs: convince the application to send a job through the intended path and preserve exactly what the backend sends. The lab first verified a loopback AppSocket sink and a synthetic raw CUPS job: known bytes sent into the queue arrived unchanged at the capture endpoint. This validates the transport fixture for that case. It does not validate the Epson rendering pipeline, which may fail before it reaches the backend.

A native macOS print initially stalled without any capture. A standalone `pdftopdf2` test also crashed during initialization. An early fixture mistake complicated interpretation: the system file named `document-letter.pdf` was gzip-compressed despite its suffix. The harness was corrected to decompress and verify a PDF header. This is a general experimental rule: verify the bytes of a fixture before attributing a failure to the component under study.

The user prioritized photographs, so the investigation stopped repeatedly exercising PDFs. Print Layout accepted a real JPEG after rejecting a synthetic PNG, but it targeted the registered Epson queue rather than exposing the copied research queue distinctly. The registered queue was temporarily redirected to a loopback-only sink, with the original URI recorded and restored afterward. Driver 13.50 and, after an authorized upgrade, 13.51 both failed to produce a native capture for the controlled Print Layout job. The attempt established where bytes were **not** observed; it did not establish that the transport itself was defective.

## 5. Localize the macOS crash

The next useful question was which process stopped the pipeline. A capture sink that receives no bytes cannot distinguish a renderer crash from an inactive backend by itself. Bounded jobs and process observation showed `pdftopdf2` exiting normally while Epson's `rastertoescpII` survived for several seconds and then crashed. The crash report for driver 13.51 identified `EXC_BAD_ACCESS` at a null address in `CFDictionaryGetValue`, called through `CCFDictionary::GetValue`, `CRasterToESCP::InitializeSkipPageSettings`, and `CRasterToESCP::PrintOut`.

Static disassembly localized the first lookup to `CopyMode`. Later lookups for page number, collate, and copy-related settings were not reached. This was evidence for the immediate failure, not the entire root cause. The missing string `CopyMode` in the public CUPS option list initially looked relevant. Tracing Epson's conversion framework changed that interpretation: `EPConvertManager.framework` synthesizes typed settings, including a signed 64-bit `CopyMode`, from a wider job dictionary. The raster filter obtains and copies that private dictionary before reading the skip-page setting. Static code shows the intended handoff; it does not prove the object identity or ownership at the failing runtime point. Inserting a literal CUPS option is therefore not a demonstrated repair.

The initial evidence should also not be generalized to every application. A separate conventional image probe survived the filter startup window. A Print Layout job can involve private ticket data not present in an ordinary image submission. In a separate observation, Apple Print Center crashed while updating its job list; that UI crash was not the Epson filter's crash and was not evidence that it caused the zero-byte capture.

## 6. Use a stub to expose the missing boundary

The user asked whether replacing a binary with a stub could expose what the real filter received. The lab backed up Epson's signed filter, temporarily installed a capture stub, and verified restoration of the original binary and signature. Early stub jobs established that the CUPS sandbox could execute the replacement but could not write arbitrary `/private/tmp` files. Writing under the CUPS-provided `TMPDIR` produced a complete input capture.

The captured Print Layout job contained a CUPS raster page, not ESC/P-R2. Its page was 5952×7752 pixels, 720 dpi, packed 8-bit RGB, 24 bits per pixel, with 17,856 bytes per row. The full capture was 138,421,512 bytes including CUPS framing. The raw pixel count alone explains the size:

```text
5952 pixels/row × 7752 rows × 3 bytes/pixel = 138,419,712 bytes
```

The remaining bytes belong to CUPS raster headers and framing. The capture demonstrated that upstream processing could produce a complete image and that the filter received a substantial option ticket. It did not show the native printer stream because the genuine final filter was replaced. The stub technique answers a boundary question without claiming the intercepted data is a later-stage output.

For portable reading, CUPS provides `cupsRasterOpen`, `cupsRasterReadHeader2`, and `cupsRasterReadPixels`; its [Raster API](https://openprinting.github.io/cups/doc/api-raster.html) explains why applications should use the library instead of assuming one raster version. The repository's `containers/escpr2-capture/extract_linux_filter_input.c` reads one page and checks 8-bit, three-channel, packed RGB before emitting the Linux filter's input framing. The two initial bytes are total page count `1` and page number `0`; subsequent bytes are RGB pixels. Epson's filter source reads both bytes in separate places. Treating the second as a pixel would shift all channels.

## 7. Establish an independent working print path

An AirPrint image job through an existing driverless queue reached completed state, demonstrating a practical image path even while the Print Layout vendor-filter failure remained. That path does not prove that Epson-specific vendor options or Print Layout's color transforms were honored. A local Python renderer can apply its own RGB adjustments before AirPrint, but its formulas are an explicit model, not a recovered Epson look-up table.

The more relevant protocol route used Epson's pinned Linux filter offline. The capture script takes a known RGB raster and a fixed set of job parameters, runs the filter in a Docker container with `--network none`, and saves the resulting ESC/P-R2 stream and hashes. A separate IPP client validates attributes and, only when requested, submits a stream. This isolates generation from transport and prevents an offline experiment from unexpectedly reaching a printer.

The printer advertised `application/vnd.epson.escpr`. A direct IPP `Validate-Job` checks attributes such as document format and media; it does not parse the native stream and does not print. A `successful-ok` response to `Print-Job` confirms a request was accepted. It is not a physical output measurement. The lab records responses, job IDs and job URIs, polls the exact job, and asks for a physical observation. The relevant [IPP model and job state semantics](https://datatracker.ietf.org/doc/html/rfc8011) distinguish pending, processing, canceled, aborted, and completed states.

## 8. A controlled byte differential

To map a printer control, generate multiple jobs from the same image and hold everything except one input constant. The baseline Epson Linux-filter stream used the same captured 720-dpi RGB raster, ET-8550 model, media, quality, paper source, and compression settings as the variants. The observed job-quality record began:

```text
1b 71 09 00 00 00 73 65 74 71  05 02 00 00 00 00 03 00 00
ESC q  length=9             setq  media quality mono B  C  S plane palette
```

A brightness +25 filter run differed from neutral at absolute byte 129; contrast +25 differed at byte 130; saturation +25 at byte 131. A brightness −25 input changed byte 129 to `e7`, the two's-complement representation of −25. An independently generated contrast fixture matched a patch of the neutral stream at that byte. That is strong evidence of the Linux filter's wire encoding. It does not show that a particular macOS slider writes the same job-level record or that the printer visibly applies the field.

The distinction between a *byte field* and an *effect* matters. Changing a single byte while preserving the raster gives a clean physical comparison, but an absent visual difference would still need interpretation: the field might be ignored for that mode, applied elsewhere, constrained by media, masked by the chart, or implemented with a small effect. Record the streams and hashes before submitting so an observation can be related to the actual bytes.

## 9. The first real native color print

After the printer was restarted, it reported idle, accepted jobs, and advertised 4×6 media. The first physical native chart used a Gutenprint sample image containing photographs and grayscale and color patches. The pipeline produced a 2880×4320 RGB input at 720 dpi and a 13,737,893-byte native stream. The stream's SHA-256 was `073852782c3fa345273e4451d0fd7c0f74674f614f5496b7d8c2eb9964e79d33`. The selected Linux filter settings were `T4X6FULL`, `PMPHOTO_HIGH`, and `RearPaperFeed`.

The printer accepted the IPP ticket without substitutions, reported one completed impression, and the owner confirmed that the glossy chart printed and that its colors looked good. The sheet also cropped the title, edge labels and bottom of the chart; its margins appeared uneven. A localized dark smear crossed the yellow patch. The photograph and the user's report are stronger evidence than the IPP status for these details, but they do not identify the smear's cause.

The Epson filter's borderless output area was 3024×4544 for a 2880×4320 paper input. The filter scales the raster to this larger area, providing a plausible mechanism for edge loss. The follow-up inserted 5 mm of white space at the input raster boundary; the resulting physical chart retained the title and lower primary-color labels. The owner reported a somewhat wider right margin. In the follow-up photograph the earlier black smear was not visible on the yellow patches. These results establish a useful mitigation for this device and test image, not exact centering or a general color profile.

## 10. Cancellation, a separate physical experiment

The next planned test was a pair of Letter charts, neutral and native `q-setq` contrast +25. The printer's media report said Letter; the owner confirmed there was enough. The two generated 32,693,629-byte streams differed only at byte 130. The first job appeared as printer job 3, processing and job-printing, but no sheet had moved while the upload remained open. The owner asked to cancel it as an experiment.

An explicit IPP `Cancel-Job` sent to the known job URI returned `successful-ok`. Subsequent `Get-Job-Attributes` reported `canceled`, `job-canceled-by-user`, and zero impressions completed; the printer later reported idle, accepting jobs, and zero queued jobs. The owner observed the printer cycle and the light stop blinking. The upload returned `server-error-job-canceled`. The delay before cancellation remains unexplained; the experiment did not establish that the job would never have printed. The contrast pair was not physically compared before the firmware update.

`tools/epson_job.py` now lists active jobs by printer URI, queries an exact job URI, and can issue an explicit cancellation. The listing matters because a long-running upload may not yet have returned its job URI to the submitter. The CLI does not select a job to cancel automatically. It stores operation responses in a fresh evidence directory and distinguishes acceptance of cancellation from a subsequently observed terminal state.

## 11. Recovering app, driver and printer settings

A user-facing adjustment travels through several representations. A Print Layout slider belongs to the application. A PIC data structure may carry the setting into an Epson plugin. A CUPS option and a typed internal driver setting may encode it again. A serializer may write a field in a native control record. Finally, the printer may or may not apply that field in a given raster mode. Recovering one edge does not prove the whole chain.

The lab combined PPD inspection, property-list and product-table analysis, `nm`, `lipo`, `llvm-objdump`, and small reproducible scripts. On the installed ET-8550 Mac path, static analysis selected the consumer ESC/P-R level-5 command manager. Its page-quality serializer maps the CMY sliders into three native `p-setq` fields with `(-slider) mod 256`: +25 becomes `e7`. Brightness, contrast and saturation have their own signed fields. Epson's Linux-generated job, however, did not include a `p-setq` record. The ordinary patcher correctly refuses to alter a missing record. An offline experimental constructor can insert a candidate using explicit raw LUT, gamma and density values, but neither those values nor the resulting frame have been verified in a complete physical job.

This is why the analysis records both an internal mapping and its limits. A well-supported serializer field is useful, but filling in the rest of a page-quality frame with zeros and calling it an Epson job would be an unsupported leap. The companion protocol report provides the exact field offsets, endianness, and experiments needed to close this gap.

## 12. PIC, PIC3, NativeEngine and APF

PIC is an Epson software interface in the Mac print workflow, not firmware running on the printer. The investigation traced application values into `PIC_DATAINF`, PIC3 item classes, vendor keys, and driver-side filter settings. The selected process architecture matters: Epson Print Layout's NativeEngine is x86-64 under Rosetta while other installed Epson frameworks have ARM64 slices. A result from one slice is not automatically evidence that every other slice behaves identically. Where the same mapping was checked on both PIC3 slices, the report says so.

The app's local image-processing layer is separate from its ticket and printer command layer. The NativeEngine can answer a packed-RGB grayscale request, and the observed examples were black→black, red→`#4C4C4C`, green→`#969696`, blue→`#1C1C1C`, and white→white. The recovered weights are 76, 150, and 28 for red, green, and blue, with integer behavior to validate at boundaries. Matching Color was also probed with a specific Epson Standard ICC profile; one red input returned `#E33927`. These results describe the application transform under the tested parameters and profile, not the printer's ink output.

Advanced B&W has an app-side image path as well. A controlled local sequence used `DecodeImage`, which produced color and grayscale ARGB buffers, and `UpdateABWP`, which expected the grayscale buffer for the observed workflow. A 256×256 gradient with brightness +10 produced a 256×256 output. Passing a color buffer under the gray path succeeded but preserved color, demonstrating that the name of the buffer is not sufficient evidence of its content. This preview/output path does not prove that a physical print uses the identical pixels or that a `q-setb` frame is sent.

APF is another local image-processing boundary. The ET-8550 PPD names APF version 19 and `ECXVp.framework`; static analysis found public functions including `PhotoCreate`, `PhotoSrcAdd`, `PhotoDoSamp`, `PhotoDoEnhance`, `PhotoDestGet`, and `PhotoDestroy`. Sampling calls into HDR-related helpers in one path. A small C probe independently loaded the framework and resolved eight symbols; `PhotoCreate(NULL, NULL, NULL)` returned status 12, matching the inspected null branch. This proves bounded native linkage, not a complete C ABI or an image enhancement algorithm. The structures, pixel format, ownership, mode flags, and golden full-image output remain unresolved. Film and Vibrant are therefore not represented as fully implemented portable modes.

## 13. What the current CLI can and cannot do

| Component | Present behavior | Boundary |
|---|---|---|
| `tools/eplinux.py` | Portable mode catalog, PPD capabilities, local grayscale/ICC processing and planning | Portable Advanced B&W is an approximation; Film/Vibrant unavailable |
| `tools/epson_native.py` | Prepare RGB, call the offline Epson Linux filter, optionally validate or submit native IPP | Uses Epson binary library and Docker; not a clean-room codec |
| `tools/escprctl.py` | Inspect known records and patch existing supported fields | Does not prove printer behavior or safely synthesize arbitrary records |
| `tools/escpr_abwp_candidate.py` | Insert a structurally recovered `q-setb` in a checked Linux prefix | Experimental; no verified complete B&W print |
| `tools/escpr_page_quality_candidate.py` | Construct first-page `p-setq` candidate with explicit raw values | Defaults and printer effect not established; offline research only |
| `tools/epson_submit.py` and `epson_job.py` | IPP validation, explicit submission, active job listing, status and targeted cancellation | IPP acceptance is not physical output; URI may arrive late |
| `tools/epl_*` | Mac-side NativeEngine oracle probes and image rendering | Require installed Epson application/frameworks; not Linux runtime |

The native path supports Letter, A4, bordered 4×6, and borderless 4×6 geometry. Only the borderless 4×6 color path has the described physical confirmation. A4 and bordered 4×6 were generated offline, and the interrupted Letter comparison did not complete. Layout options and a raster preview are useful for reproducing the test; they do not compensate for unknown physical feed alignment or prove Print Layout's layout model.

Source ICC profiles are handled explicitly. The native raster preparation converts embedded RGB ICC profiles to sRGB and composites transparency on white. Untagged images are assumed sRGB. A tagged CMYK input is rejected rather than silently reinterpreted. These are deliberate implementation choices; they are not proof of Epson's internal color-management pipeline. Color-critical parity would require paired profile-aware reference outputs and measurements on specified media, with double color management ruled out.

## 14. Reproducing the investigation safely and usefully

Start with a clean checkout and initialized submodules. Use a new evidence directory for each run. Inspect the job and capture scripts before running them: scripts that operate CUPS queues or submit jobs have different consequences from local disassembly or an offline Docker build. The examples use the repository's `uv` environment and require the described Epson source and container image.

```sh
git submodule update --init --recursive
UV_CACHE_DIR=artifacts/uv-cache uv sync --locked
UV_CACHE_DIR=artifacts/uv-cache uv run python tools/eplinux.py modes --pretty
UV_CACHE_DIR=artifacts/uv-cache uv run python tools/escprctl.py inspect \
  --input artifacts/physical-photo-test/20261202-01/filter-output/output.escpr
```

The last path is a local ignored artifact and exists only on the original machine if retained. For reproducibility on another machine, regenerate a fixture using the pinned filter and a licensed test image, record the exact input hash, PPD choice, image dimensions, architecture, and output hash. Do not include private photographs, printer credentials, firmware, or Epson proprietary binaries in a public fixture by accident.

A small research workflow is: (1) identify the application control; (2) trace its declared option and internal setting; (3) isolate one variable; (4) capture the nearest stable boundary; (5) compare bytes and pixels; (6) test a complete job; (7) compare physical output; and (8) update the evidence level. A negative result needs the same care as a success: a missing backend stream after a filter crash is not a negative test of the printer protocol.

## 15. Next experiments and open questions

The highest-value next physical experiment is the neutral versus +25 contrast pair using the **same image bytes** and one differing `q-setq` byte. The printer firmware has since been updated by the owner, so any new result belongs to a new firmware state. Verify actual page output and retain both sheets in known order; printer completion alone is insufficient. A shorter or lower-data-rate fixture could help distinguish a slow transfer from a paper/source issue, but changing image content or media between the paired runs would weaken the contrast comparison.

To recover native CMY, obtain a real Mac `p-setq` frame from a functioning vendor path or instrument the selected serializer with a known settings object. Compare neutral and single-slider variants while preserving LUT, gamma, print duty, plane, and raster mode. Confirm the page command's placement and interaction with `q-setq` on a real job. The current candidate constructor is useful for inspection only; its explicit raw values prevent an unverified choice from masquerading as a default.

For Advanced B&W, collect a complete Mac job with known Print Layout tone, a neutral control, one changed slider, and known media. Compare `q-setb`, `p-setq`, `q-setq`, and raster data independently. Run a 2×2 test of color versus grayscale input and presence versus absence of the candidate B&W command if the user chooses to spend the media; compare printed color and neutral ramps, not only job states. This would help determine which work is done in the application, driver, and printer without assuming the device performs all grayscale conversion.

For a usable Linux product, verify on a real Linux host, define a stable installation and dependency story, provide reproducible profile and media handling, retain exact source/build versions, and build visual and colorimetric fixtures. Continue keeping proprietary components as a locally installed reference unless their distribution terms permit otherwise. Progress toward Linux does not require claiming that every image mode is already equivalent to Print Layout.

## References and evidence

| Source | What it supports |
|---|---|
| Project diary: `ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/reference/01-diary.md` | Chronological commands, failures, experimental conditions, and physical feedback |
| Protocol map: `ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/analysis/02-escpr2-control-record-map.md` | Detailed serializer and command-path evidence |
| `PROGRESS.md`, `OPEN_QUESTIONS.md` | Historical checkpoints; later diary entries supersede their older status |
| `research/sources/README.md` | Provenance and hashes of the two user-provided planning resources |
| `upstream/epson-inkjet-printer-escpr2` | Pinned Epson Linux driver source, ET-8550 PPD, bundled binary library |
| `upstream/escpr2-tools` | Independent reverse-engineering attempt; hypothesis source only |
| `upstream/gutenprint/samples/profile.jpg` | The color test chart used for the physical 4×6 experiments |
| `tools/escprctl.py`, `tools/epson_native.py`, `tools/epson_job.py` | Executable inspectors, native pipeline, and IPP job operations |
| [Epson ET-8500/ET-8550 user guide](https://files.support.epson.com/docid/cpd5/cpd59879/helpcontents.html) | Supported print and paper settings |
| [Epson Mac color options](https://files.support.epson.com/docid/cpd5/cpd59879.pdf#page=132) | Public ColorSync and Epson color-control descriptions |
| [CUPS raster API](https://openprinting.github.io/cups/doc/api-raster.html) and [filter/backend API](https://openprinting.github.io/cups/doc/api-filter.html) | Raster and process boundaries |
| [RFC 8011](https://datatracker.ietf.org/doc/html/rfc8011) | IPP request and job-state semantics |
