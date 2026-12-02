---
Title: Coding Agent Handoff — Epson Linux CLI and Protocol Investigation
Ticket: EPSON-001
Status: active
Topics:
    - printing
    - reverse-engineering
    - macos
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://tools/eplinux.py
      Note: Portable user-facing CLI and renderer
    - Path: repo://tools/epson_native.py
      Note: Experimental native job workflow
    - Path: repo://tools/escprctl.py
      Note: Recovered printer command records and patches
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/reference/01-diary.md
      Note: Chronological evidence and decisions
ExternalSources: []
Summary: Current state, evidence, files, and next steps for a coding agent.
LastUpdated: 2026-12-02T13:42:24.518693-05:00
WhatFor: ""
WhenToUse: ""
---


# Coding Agent Handoff — Epson Linux CLI and Protocol Investigation

## Purpose and current state

**Snapshot: 2026-12-02, after commit `5daba44`.** The user wants a Linux
command-line photo printing workflow as close as practicable to Epson Print
Layout (EPL) and its ET-8550 driver, including Epson-specific options and
Advanced Black and White (ABW). The objective is not complete. This repository
contains a useful portable renderer, CUPS planning, an experimental native
ESC/P-R2 path, and a substantial research record. Much of Epson's image
processing, exact printer-language behavior, and Linux physical validation
remain to be recovered. A successful individual print does not establish EPL
feature or color-quality parity.

The user explicitly requested a detailed chronological diary, docmgr, and
commits at meaningful intervals. They prefer image-printing progress over
getting stuck on PDF-specific issues. They regard `escpr2-tools` as another
person's reverse-engineering attempt, not an authoritative protocol reference.
The printer's touchscreen is broken, so an on-device confirmation or error
can block a job; remote controls have limitations. They requested a pause of
the active goal after this handoff is finished. Do not resume autonomous work
until the user directs it.

## Read this first

1. [Diary](01-diary.md): authoritative chronological record with commands,
   failures, decisions, and user observations. Start at Steps 140–148; expand
   earlier entries for the feature being changed. The diary is intentionally
   long; do not rely solely on the most recent summary.
2. [Protocol control record map](../analysis/02-escpr2-control-record-map.md):
   detailed byte layouts and evidence boundaries.
3. [ESC/P-R2 and ABW technical guide](../analysis/03-esc-p-r2-commands-and-advanced-black-and-white-technical-guide.md)
   and [full reverse-engineering guide](../analysis/04-reverse-engineering-the-et-8550-a-technical-deep-dive.md):
   textbook-style accounts of the whole investigation, including diagrams and
   provenance. Both predate the most recent physical and ABW results; use the
   diary and this handoff for those.
4. [README](../../../../../../README.md) and [tools README](../../../../../../tools/README.md):
   usage, supported options, and important limitations.

`OPEN_QUESTIONS.md`, `PROGRESS.md`, and the ticket index are useful historical
records but contain older snapshots: for example, the owner has since updated
firmware, and actual Linux-filter-produced ESC/P-R2 jobs have been printed.
Do not assume their earlier status descriptions are current.

## Recent printer observations

These are user observations and reported device states at the time, not a
guarantee of the device's current state. Query it before doing more work.

- Before the firmware update, two physical borderless 4×6 color charts were
  printed using an Epson Linux-filter-generated stream over IPP. The first was
  cropped and had a black smear. The second, with a 5 mm inset, retained the
  labels and looked substantially better; the owner noted a slightly wider
  right margin. The smear was absent in the second photo. Layout work was
  explicitly deferred by the user.
- The owner updated firmware; Web Config subsequently reported `05.55.OP09QA`.
  The printer powered off twice during earlier tests. A paper-out message for
  cassette 2 cleared after the owner reloaded and reseated it. The paper is
  **Letter**, not A4; cassette 2 has plain paper. Earlier the rear feeder held
  glossy 4×6 sheets, but its present contents are unknown.
- After reloading, an ordinary AirPrint Letter control printed successfully;
  the owner described it as reasonably decent, with occasional faint white
  horizontal lines. This does not diagnose the lines or verify the Epson
  native path.
- A native neutral Letter chart, 32,693,629 bytes, advanced very slowly after
  a substantial portion had printed. The owner requested cancellation. IPP
  job 3 reported `canceled` / `job-canceled-by-user`; its upload process
  exited with `server-error-job-canceled`. A photo shows a partial chart and
  an apparent right-side cutoff; its cancellation prevents a conclusion about
  complete-sheet geometry. The user had authorized a neutral versus +25
  contrast comparison, but the second sheet **was not sent**.
- The IPPS connection was established with a 32,849-byte send queue unchanged
  across two checks. This is suggestive of backpressure, not a diagnosis of
  network, firmware, decoding, or printer behavior. Epson PPD compression
  mode 3 produced 32,693,629 bytes; RLE-only mode 1 produced 52,065,200 bytes
  with the same input. Switching to RLE is not a demonstrated fix.

For the canceled attempt, local ignored evidence is under
`artifacts/escpr-contrast-test/20261202-letter/`: `reproducible-pair/`,
`neutral-after-airprint/`, `neutral-user-cancel/`, `default-compression-offline/`,
and `rle-only-offline/`. The baseline SHA-256 is
`be4426e1a87ff4f0b90cd618208e1b93ea2ba4343237c36856e456993b10c3fc`;
the contrast stream is
`4d1492dcdffeabe9d1ff43f93839c284402cb06c52c4b2577b76a68dbbe3746c`.
Those local artifacts are ignored by Git and will not exist in a clean clone.
Never assume job IDs remain unique after a printer restart or resend an
ambiguous job without inspecting current job state.

## Implementation and evidence map

| Area | Important files | State and limitation |
|---|---|---|
| Portable CLI | `tools/eplinux.py`, `tests/test_eplinux.py` | Modes, RGB rendering, ICC matching, page calculations, PPD capabilities/planning, CUPS submission, and inspection/patching of existing records. PPD constraint validation only considers explicit two-choice constraints. |
| Default grayscale | `tools/epl_grayscale.py`, `tests/test_epl_grayscale_reference.py`, scripts 49–50 | Epson's observed integer `(30R + 59G + 11B)//100` matched two 2,048-color sets and one untagged full image; profile and print equivalence remain open. |
| Default ABW preview | `tools/epl_abwp.py`, `tests/test_epl_abwp_reference.py`, scripts 51–52 | Default ET-8550 EPL ABW matched the grayscale-indexed RGB lookup on 4,096 sampled colors and all 65,536 pixels of one untagged synthetic image. Five lookup entries are not perfectly neutral. Non-default slider behavior uses an explicitly approximate model. Neither preview result proves native printer ABW. |
| Mac oracle | `tools/epl_colorctl.py`, `tools/epl_color_render.py`, `tools/epl_abwp_render.py` | Calls the locally installed Print Layout NativeEngine. Mac-only investigation code, not a Linux runtime dependency. Some decoder dimensions and APF paths fail. |
| Native job generation | `tools/epson_native.py`, `tools/escpr_image.py`, `containers/escpr2-capture/`, script 22 | Builds a full raster and uses pinned Epson Linux filter in network-disabled Docker. Requires local Docker image and architecture-specific prebuilt Epson library. Offline ARM64 and emulated x86-64 outputs matched for one input; native Linux host and all modes are not validated. |
| IPP submission and jobs | `tools/epson_submit.py`, `tools/epson_job.py`, `tools/ipp-tests/` | Explicit printer URI, ticket validation, job submission, listing, query, and exact-job cancellation; each operation requires a fresh evidence directory. A job acceptance or counter alone is not proof of physical output. |
| `q-setq` controls | `tools/escprctl.py`, `tools/escpr_compare.py`, script 37 | Brightness, contrast, saturation mapped by controlled Linux-filter byte differentials; changing bytes is not physical validation of effect. |
| Native CMY | `tools/escpr_page_quality_candidate.py`, `tools/escprctl.py`, scripts 27–29, 48 | Mac serializer evidence for `p-setq`, including CMY sign inversion. The tested Linux stream lacks `p-setq`; candidate insertion and its LUT/gamma/duty defaults remain unverified. |
| Native ABW | `tools/escpr_abwp_candidate.py`, `tools/escpr_abwp_compare.py`, scripts 39–47 | Mac static analysis recovered a 36-byte `q-setb` layout and some UI-to-gamma mapping. Candidate insertion into Linux jobs is experimental, not a captured Mac job or a verified physical print. |
| External projects | `.gitmodules`, `upstream/epson-inkjet-printer-escpr2`, `upstream/gutenprint`, `upstream/escpr2-tools` | Pinned references. Epson's filter source uses a precompiled library. Third-party reverse engineering supplies hypotheses, not proof. |
| Capture and driver crash | `tools/capture_only.py`, `tools/raster_filter_stub.*`, scripts 01–21 | Capture harness and Mac native-driver investigation. The vendor filter crashed at `InitializeSkipPageSettings` / `CFDictionaryGetValue` before backend bytes; no complete authentic Mac EPL job has been captured. Binary/runtime observations are version-specific. |

## Protocol findings and confidence

The observed record prefix is `ESC`, a class byte, a four-byte **little-endian**
payload length, a four-character command, and payload. Do not assume that
searching compressed raster data for those bytes alone is a safe full parser.

- `q-setq`: nine-byte job-quality payload; observed signed-byte brightness,
  contrast and saturation at payload offsets 3, 4, and 5. Identical Linux
  source streams with one control changed show a one-byte differential.
- `p-setq`: statically recovered 12-byte page-quality payload in the selected
  Mac driver; fields include plane, LUT, big-endian gamma, duty, brightness,
  contrast, saturation, and three CMY-derived values. Static sign inversion
  exists for CMY. A complete authentic Mac job and the right neutral values
  for insertion into a Linux stream have not been captured.
- `q-setb`: Mac ABW serializer uses nine big-endian 32-bit words, including
  circle coordinates, gamma, brightness, contrast, shadow, highlight,
  maximum optical density, and highlight-point shift. The frame alone does
  **not** establish whether or where the printer converts RGB to monochrome.
- App preview conversion, driver settings, raster data, printer interpretation,
  and physical appearance are different layers. PIC/PIC3 and APF run on the
  computer; they are not printer firmware. APF Film/Vibrant cache/transform
  remains unresolved; the portable CLI reports these modes unavailable.

See the protocol guide for offsets, examples, version-specific static evidence,
and uncertainty. A printer-accepted job is not necessarily equivalent to a
Print Layout job.

## Setup, validation, and safe commands

The repository requires Python 3.12, `uv`, Pillow, and other locked dependencies;
`pyproject.toml` declares the lock. The original Mac used:

```sh
git submodule update --init --recursive
UV_CACHE_DIR=artifacts/uv-cache uv sync --locked --python /opt/homebrew/bin/python3.12
UV_CACHE_DIR=artifacts/uv-cache uv run pytest -q
UV_CACHE_DIR=artifacts/uv-cache uv run python tools/eplinux.py modes --pretty
docmgr doctor --ticket EPSON-001 --stale-after 30
```

On Linux select an installed Python 3.12 rather than the Mac-specific path.
At commit `5daba44`, the full suite passed **230 tests** on the Mac. Tests and
local oracle results do not substitute for end-to-end Linux hardware proof.
Scripts 51 and 52 require the original Mac application and queue context;
script 52 takes a fresh `--output-dir` and neither script prints. Native
filter capture script 22 uses `--network none`; see the container README.

Review `tools/epson_native.py --help`, `tools/epson_submit.py --help`, and
`tools/epson_job.py --help` before using them. `Validate-Job` checks IPP
attributes, not the ESC/P-R2 bytes. Sending, canceling, power-cycling, or
changing device settings affects the real printer: use the user's current
instructions, inspect the existing queue and the physical setup, and record
the job identity and physical result. Do not print experimental `q-setb` or
`p-setq` candidates as if they were proven jobs.

## Recommended next steps after the user resumes

1. **Recheck the printer and diagnose slow native transfer.** Confirm it is
   idle, paper source/size, and physical state. Design a small, controlled
   native job with measured stream size and capture job status, elapsed time,
   and transport behavior. Compare with a normal AirPrint control and the
   earlier successful 4×6 native job, controlling one factor at a time. First
   determine whether the bottleneck follows stream size, media/source, IPP
   transport, or specific native raster/decoder behavior. Do not claim a root
   cause from the static send queue or the aborted page.
2. **Finish the authorized protocol comparison when feasible.** Use one
   reproducible neutral stream and a +25 `q-setq` contrast stream differing
   only in that field; preserve receipts, job states, hashes, and owner
   observations. Avoid overlapping or blindly retrying incomplete jobs.
3. **Improve real EPL fidelity.** Probe each ABW slider separately against
   NativeEngine across ramps and held-out colors, then validate candidate
   models on full images, profile variants, and practical combinations.
   Preserve the distinction between approximate and observed transforms.
   Investigate APF/Film/Vibrant only with reproducible input/context.
4. **Capture a genuine Mac vendor job.** Resolve the 13.51 raster filter's
   invalid dictionary handoff or instrument its serializer with legitimate
   settings. Compare `q-setb`, `p-setq`, raster framing, plane, media and
   feature settings to Linux output. Avoid repeating already documented
   identical crash probes or assuming a different backend repairs a crash
   before backend output.
5. **Exercise the portable CLI on a real Linux system.** Install dependencies
   and the chosen Epson driver/PPD, validate capabilities and CUPS options,
   compare ICC behavior, and print controlled photos. Integrate recovered
   controls into an ergonomic end-to-end interface only as their semantics are
   substantiated. Test mono, ABW and color paths independently.
6. **Maintain the evidence trail.** Use docmgr and the diary skill, keep
   investigation scripts in the ticket `scripts/` directory, test substantive
   changes at appropriate boundaries, and commit curated code and findings.
   Avoid committing proprietary binaries, credentials, private photos, or
   large generated jobs; `artifacts/` is ignored and local-only.

## Additional context

The two user-supplied planning resources are in `research/sources/`. The user
also asked for textbook-style vault reports in `~/code/wesen/go-go-golems/go-go-parc`;
those were written and locally committed (`e9b1660b`, `6969e6dd`) during the
investigation. The original vault push was rejected by automatic approval
review; do not assume the reports were published to a remote. Project-side
guides are committed here. For detailed actions, failures, physical feedback,
and environment-specific commands, follow the diary rather than reconstructing
the history from old root-level summaries.
