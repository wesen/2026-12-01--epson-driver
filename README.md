# Epson ET-8550 laboratory

## Download Proofsheet

Proofsheet is the desktop app for printing photos. These links always lead to the newest release:

| Computer | Download |
|---|---|
| Mac with Apple chip | [Proofsheet-mac-arm64.dmg](https://github.com/wesen/2026-12-01--epson-driver/releases/latest/download/Proofsheet-mac-arm64.dmg) |
| Linux, Intel or AMD chip | [Proofsheet-linux-x64.tar.gz](https://github.com/wesen/2026-12-01--epson-driver/releases/latest/download/Proofsheet-linux-x64.tar.gz) |

[How to install it](proofsheet/README.md) · [What is in the newest release](https://github.com/wesen/2026-12-01--epson-driver/releases/latest) · [All releases](https://github.com/wesen/2026-12-01--epson-driver/releases)

## About this repository

Reproducible macOS driver and printing investigation. Current ticket: [EPSON-001](ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/index.md).

Start with the ticket diary and setup analysis. Investigation scripts live in the ticket `scripts/` directory. Generated local inventories and captures go in ignored `artifacts/`; commit curated findings, scripts, and hashes rather than proprietary binaries or private print jobs.

Source context: https://chatgpt.com/c/6b0b2be4-46e4-83e9-a20d-aaffcfc53a40 (planning context; protocol claims require independent verification).

**binq**, the JavaScript tool for asking questions about compiled programs, has
its own [README](tools/binqlib/README.md).

## Portability target

The deliverable is intended to run on Linux. The installed macOS driver and
Epson Print Layout are a reference oracle used to observe behavior, recover
settings, and make controlled comparison images; they are not a runtime
dependency of the eventual tool. Keep the project split accordingly:

- portable code should accept ordinary images, explicit ICC profiles, and
  documented Epson ticket/protocol data without loading macOS frameworks;
- macOS-only scripts belong to the investigation harness and must clearly say
  when they call `NativeEngine`, PIC3, CUPS, or installed Epson applications;
- each recovered transform needs fixtures and a standalone implementation
  before it can be called Linux support.

The currently verified `epl_*` renderers intentionally remain macOS oracle
wrappers. Their saved inputs, outputs, parameter schemas, and test fixtures
are the evidence base for reproducing the corresponding algorithms portably.

`python3 tools/epsonctl.py ticket --pretty` cross-references the installed
Epson ticket schema with public PPD options. It reports item IDs, byte lengths,
and declared value maps without generating a job or touching the printer.

## Reproduce inventory

```sh
python3 ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/01-inventory.py
```

The collector only reads host state. CUPS queries may require execution outside the agent sandbox. It records command failures rather than interpreting them as missing printers. It does not print, change queues, or install software.

## Capture work

See [tools/README.md](tools/README.md), [RESEARCH_PLAN.md](RESEARCH_PLAN.md), [PROGRESS.md](PROGRESS.md), and [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md). The two original ChatGPT resources are saved verbatim in [research/sources](research/sources/README.md).

Clone source references with `git submodule update --init --recursive`. Install the locked environment with `UV_CACHE_DIR=artifacts/uv-cache uv sync --locked --python /opt/homebrew/bin/python3.12` on this Mac. Upstream source pins are recorded as Git submodules, not copied into the project.

## Vendor capability manifest

`tools/epsonctl.py` reads the installed Epson PPD without changing CUPS or
printing. It is the machine-readable bridge between the CLI being built here
and the values Epson's own driver accepts:

```sh
uv run python tools/epsonctl.py --pretty color
uv run python tools/epsonctl.py --pretty profiles
uv run python tools/epsonctl.py --pretty --input image.jpg --set EPIJ_Medi=12 --set EPIJ_FdSo=0 --set EPIJ_Qual=306 --set EPIJ_CMat=3 plan
uv run python tools/epsonctl.py --pretty --input image.jpg --preset photo-matte-adobe-rgb plan
```

The color manifest currently includes Epson's color-management mode, matching
mode, tonal adjustments, CMY controls, media/source, and print-quality choices.
`plan` validates settings and prints the exact future `lp` arguments without
submitting a job; the vendor raster filter crash remains under investigation.
`photo-matte-adobe-rgb` is the captured 720 dpi Letter photo ticket, including
the paper-geometry fields that a simple list of color choices omits.

## Local adjustment render

Render an adjusted RGB image before planning or capturing a job:

```sh
uv run python tools/epsonctl.py --input image.jpg --output adjusted.png \
  --brightness 5 --contrast 4 --saturation -3 --cyan 2 \
  --shadows 3 --highlights -2 render
uv run python tools/epsonctl.py --input image.jpg --output matte.png \
  --printer-profile '/Library/Printers/EPSON/InkjetPrinter2/ICCProfiles/EP2006PM1.profiles/Contents/Resources/EPSON ET-8550 L8180 Series Matte.icc' render
```

The renderer implements a documented local RGB adjustment model for the
eight `-25..25` manual controls. Positive shadows or highlights lift their
respective tonal range; negative values darken it. It is not a claim that Epson's proprietary LUT
or Print Layout color output has been reproduced.
`--printer-profile` performs an explicit local ICC transform and embeds the
destination profile in the output. Test a profile-managed output through the
chosen queue before relying on it for color-critical work.

## Epson Print Layout color transforms

The installed Print Layout app also exposes several local, non-printing color
converters through its `NativeEngine`. The guarded wrapper evaluates packed RGB
samples; it does not read an image, create a CUPS job, or contact the printer:

```sh
uv run python tools/epl_colorctl.py 804020 --mode grayscale
uv run python tools/epl_colorctl.py 804020 --mode vibrant
uv run python tools/epl_colorctl.py 804020 --mode abwp --abwp-brightness 10
```

`abwp` is Epson's Advanced B&W Photo transform. It uses the app's recovered
defaults (gamma 220, neutral controls, neutral color toning), calls the local
`EPSON_ET_8550_Series` queue context by default, and accepts the remaining
ABW controls as `--abwp-*` options. It is a preview/color-rendering operation;
it is not a print-setting serializer or an ESC/P-R command generator.

For a complete image, use the app's own local decode and ABW handlers:

```sh
uv run python tools/epl_abwp_render.py photo.jpg --output photo-abw.png \
  --abwp-brightness 10 --abwp-contrast 2
```

The renderer may resize an input to the UI's default maximum raw dimension of
4096; set `--raw-max-size` deliberately if a different preview-size limit is
needed. Its output is an ordinary image for later review or submission through
the chosen queue. It does not make the resulting image protocol-equivalent to
an Epson driver job.

Print Layout's other complete-image color handlers are available through a
separate local renderer:

```sh
uv run python tools/epl_color_render.py photo.jpg --output direct.png --mode direct \
  --direct-intent 2
uv run python tools/epl_color_render.py photo.jpg --output gray.png --mode grayscale
uv run python tools/epl_color_render.py photo.jpg --output standard.png --mode matching \
  --output-profile '/Library/Printers/EPSON/InkjetPrinter2/ICCProfiles/EP2006PM1.profiles/Contents/Resources/EPSON ET-8550 L8180 Series Standard.icc'
```

On this installed app, the direct, grayscale, and ICC-matching routes have
completed on a test image. `film` and `vibrant` send the recovered Print Layout
requests but currently fail during NativeEngine's APF-profile setup; they are
not usable CLI modes yet. Static evidence shows their shared handler uses the
original image path, printer queue, EXIF JSON, embedded profile, and a derived
APF cache path before rendering. The cache schema is still unknown, so do not
invent it. Like the ABW renderer, this tool only writes a local image and
never submits a job.

## Linux-oriented CLI

`tools/eplinux.py` is the portable entry point. It requires Python, Pillow,
and optionally a Linux-installed Epson PPD when vendor settings need
validation. It has no macOS framework or application dependency:

```sh
# See each Print Layout mode's portable support level and recovered boundary.
uv run python tools/eplinux.py modes --pretty

# Inspect the actual Linux driver's available media, quality and other choices.
uv run python tools/eplinux.py capabilities --ppd /etc/cups/ppd/Epson_ET8550.ppd --pretty

# Prepare a neutral grayscale or ICC-managed image for review.
uv run python tools/eplinux.py render --input photo.jpg --output gray.png --mode grayscale
uv run python tools/eplinux.py render --input photo.jpg --output matched.png --mode matching \
  --output-profile /usr/share/color/icc/et8550-matte.icc

# Generate a validated CUPS plan without printing; add --confirm-submit only
# after reviewing the returned `lp_args`.
uv run python tools/eplinux.py plan --queue Epson_ET8550 --ppd /etc/cups/ppd/Epson_ET8550.ppd \
  --input matched.png --set EPIJ_CMat=3 --pretty
```

Direct, Grayscale, and ICC Matching are portable today. Default Advanced B&W
uses a grayscale-indexed RGB lookup recovered from the local ET-8550 Print
Layout helper. It matched 4,096 sampled colors and an untagged 256×256 image
through Epson's image path; profile handling and physical prints are unverified.
Non-default Advanced B&W controls use an approximate local tone model, clearly
marked in the JSON result. Film and Vibrant remain deliberately unavailable: Print
Layout's shared handler requires a proprietary APF cache/transform whose
schema and algorithm have not yet been recovered. `modes` reports that fact so
a Linux rendering result is never misrepresented as a Print Layout match.
Plans reject two-choice PPD constraints when both conflicting choices are
explicitly supplied. Queue defaults and other constraint forms are not checked.
Portable Grayscale uses Epson's recovered integer `(30*R + 59*G + 11*B)//100`
pixel formula. It matched the local Print Layout packed-color helper on 4,096
samples and one untagged 256×256 image; color-profile and physical-print
equivalence remain unverified.
When `PageSize` is specified, the plan also reports its PPD paper dimensions
and imageable rectangle in points, when available. These values do not verify
the printer's physical borderless expansion or image placement.

Calculate a centered fit, in PPD points, without rendering or printing:

```sh
uv run python tools/eplinux.py layout --input photo.jpg --ppd /etc/cups/ppd/Epson_ET8550.ppd --page-size T4X6FULL --pretty
```

Render that centered fit as a page-sized PNG for review with `page --input
photo.jpg --output page.png --ppd /etc/cups/ppd/Epson_ET8550.ppd --page-size
T4X6FULL --dpi 300`. The image retains an embedded ICC profile. CUPS scaling,
color management and physical borderless expansion remain unverified.
Both `layout` and `page` accept `--sizing fill` to crop the centered image to
the imageable area; the default `fit` keeps the whole image visible.

For the experimental native ESC/P-R2 path, build a Letter stream offline and
validate the printer's job attributes using an explicit IPP URI:

```sh
uv run python tools/epson_native.py --input photo.jpg \
  --evidence artifacts/my-job --printer-uri ipp://printer.local:631/ipp/print \
  --validate-printer
```

This path needs Docker, the initialized Epson source submodule, the local
`epson-escpr2-capture:local` image, and CUPS `ipptool`; see
`containers/escpr2-capture/README.md`. Use `--confirm-submit` in place of
`--validate-printer` to submit. Alternatively, validate an existing stream
with `uv run python tools/epson_submit.py job.escpr artifacts/ipp-check
--printer-uri ipp://printer.local:631/ipp/print`; add `--confirm-submit` to
submit. `EPS_PRINTER_URI` can provide the URI. IPP Validate-Job checks job
attributes only and does not validate the stream. A successful Print-Job
response confirms acceptance, not physical output. If a submission fails or
times out, inspect its saved log and printer job state before retrying. Each
IPP operation requires a new evidence directory so its receipt and logs cannot
overwrite an earlier attempt.
When a Print-Job response includes a job URI, the submission receipt records
it even when the operation fails. During an ongoing upload, list active jobs
first to find their URIs; inspect or cancel an exact job with:

```sh
uv run python tools/epson_job.py --printer-uri ipp://printer.local:631/ipp/print --evidence artifacts/jobs-list
uv run python tools/epson_job.py --job-uri ipp://printer.local:631/jobs/42 --evidence artifacts/job-check
uv run python tools/epson_job.py --job-uri ipp://printer.local:631/jobs/42 --evidence artifacts/job-cancel --cancel
```

Each command saves its IPP response and receipt in a new directory. Cancellation
acceptance is distinct from the subsequently reported job state. A physical
ET-8550 job was canceled successfully using this IPP operation; the new CLI
has queried that canceled job and its cancel command has a loopback test.
The native generator supports Letter, `--page-size A4`, `--page-size 4X6FULL`
(bordered 4×6) and `--page-size T4X6FULL` (borderless 4×6). A4 and bordered
4×6 have not yet been physically tested in this path. For a standalone
4×6 stream, pass `--media na_index-4x6_4x6in` to `epson_submit.py` so the
IPP ticket matches the job; use `--media iso_a4_210x297mm` for A4. One
physical borderless test printed in color but
cropped the chart near its edges. To leave space for borderless expansion,
use `--inset-mm 5`; this insets the image inside the raster before the Epson
filter expands it. Physical margins depend on the printer and remain to be
measured; this is not yet Print Layout's full layout support.
The inset comparison retained the bottom labels on a real print, though the
user reported a slightly wider right margin. Use `--sizing fill` to crop the
center of a photo to the available raster instead of fitting the whole image,
and `--rotation 90`, `180`, or `270` for clockwise rotation. Add `--preview`
to save `raster-preview.png` alongside the job evidence. That preview shows
the pre-filter raster, not physical margins or borderless overspray.
The offline filter has been tested in ARM64 and emulated x86-64 Linux
containers for one matching input; a physical Linux host remains untested.

For Epson's Linux driver grayscale mode, add `--ink-mode mono`. The input is
converted locally to one grayscale byte per pixel, and the filter receives
its `MONO` option. An offline 4×6 job produced `q-setq` color/mono 1 and
color plane 4; a physical monochrome print has not been verified. This is
the Linux driver's grayscale mode, not the experimental Advanced B&W job
below; combining `--ink-mode mono` with `--experimental-abw` is not supported.

Prepare an offline native-control comparison from a saved Linux-filter stream:

```sh
uv run python tools/escpr_compare.py --input job.escpr --output-dir artifacts/contrast-pair \
  --control contrast --baseline 0 --variant 25
```

The tool writes two streams and a receipt with hashes and the one differing
byte. It does not submit either job; printer-side effects still require a
controlled physical comparison.

For an existing stream containing a `q-setb` frame, `tools/escprctl.py patch`
accepts `--abw-tone 0..4` for Epson's PPD Tone choices. It changes the gamma
field in each existing frame; it does not create an Advanced B&W job. The
`--abw-gamma` alternative accepts Print Layout's recovered values 160, 180,
200, 220, or 240. The static app-to-PIC-to-PPD mapping agrees with the driver
gamma conversion; a complete live job remains unverified.
`--abw-brightness` and `--abw-contrast` accept values from -25 to 25 and
patch their signed fields in existing B&W frames.

To construct an offline candidate from an observed Linux-filter stream:

```sh
uv run python tools/escpr_abwp_candidate.py --input color.escpr \
  --output candidate-abw.escpr --gamma 220 --brightness 10 --shadow -5
```

This inserts a `q-setb` record at the recovered job-initialization boundary
only when the initial command sequence matches the observed Linux stream.
It does not convert the raster to grayscale or submit it. The resulting job,
its print quality and its relationship to Print Layout remain unverified.

To prepare a controlled offline B&W field comparison using the same source
stream and candidate frame settings:

```sh
uv run python tools/escpr_abwp_compare.py --input color.escpr --output-dir artifacts/bw-shadow-pair \
  --control shadow --baseline 0 --variant 10 --gamma 220
```

The two candidates differ only in the chosen four-byte `q-setb` field. The
receipt records their hashes and offsets. Neither candidate converts the
raster or establishes printer support for this experimental construction.

The same experimental step can be included in the image-to-stream workflow:

```sh
uv run python tools/epson_native.py --input photo.jpg --evidence artifacts/bw-job \
  --experimental-abw --abw-gamma 200 --abw-brightness 10 --abw-shadow -5
```

The JSON result identifies the output as an experimental B&W candidate; the
filter normally processes the original color raster. To compare an alternative,
add `--abw-raster grayscale` to convert the source to grayscale before the
filter. That Pillow conversion is an experimental comparison, not verified
Print Layout behavior. Use a fresh evidence path for a new candidate so
earlier output is not overwritten.

For a Linux Epson PPD, `plan` and `submit` accept `--driver-brightness`,
`--driver-contrast`, and `--driver-saturation` from -25 to 25. These select
driver options and are separate from the local `render` adjustments. The
selected PPD must advertise the values, and their equivalence to Print Layout
controls remains unverified.
For the pinned ET-8550 ESC/P-R2 driver, prior offline differential captures
also map these three options to signed `q-setq` fields. The selected queue's
driver and Print Layout appearance are not verified by that evidence; see the
[control record map](ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/analysis/02-escpr2-control-record-map.md).

Inspect a captured ESC/P-R2 job with `uv run python tools/eplinux.py
inspect-stream --input job.escpr --pretty`. It reports observed `q-setq`,
`p-setq`, and `q-setb` records without changing or submitting the stream.
The pinned Linux baseline has no `p-setq` record, so native CMY patching cannot
be assumed available for that job.

For an existing, compatible captured stream, `patch-quality --input
job.escpr --output adjusted.escpr --driver-contrast 25` writes a separate file
with the observed `q-setq` field changed. It neither creates missing records
nor submits a job; compatibility and physical results remain unverified.

Matching uses `--source-profile` when supplied, otherwise the image's embedded
ICC profile, and falls back to sRGB when neither exists. `--rendering-intent`
selects the ICC intent (0–3); `--no-blackpoint` disables black-point
compensation. Direct output retains an embedded profile. These portable
operations have not yet been shown to match Epson's rendering pixel for pixel.
Transparent image pixels are composited over white. Tagged non-RGB images
must first be converted to RGB with a color-managed tool; the CLI refuses to
attach a non-RGB source profile to converted RGB pixels.

The reverse-engineering harness can verify the installed reference APF backend
without running it:

```sh
uv run python ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/36-analyze-epl-apf.py
```

On this ET-8550 installation, the PPD chooses `ECXVp.framework` APF version
19. Its exported lifecycle is PhotoCreate, PhotoInit, PhotoSrcAdd,
PhotoDoSamp, PhotoDoEnhance, PhotoDestGet, and PhotoDestroy. This proves a
local Epson photo-processing API exists; it does not yet establish its private
argument ABI or make it usable on Linux.

Add `--verify-abi` to statically check the x86_64 wrappers. It establishes
that APF samples the source (including HDR analysis), enhances from a source
bitmap to a destination bitmap, and exposes retrieval/destruction operations.
It does not load or execute the framework.

For a bounded dynamic-link test on this macOS reference machine, compile and
run the standalone C probe:

```sh
mkdir -p artifacts/apf-probe
cc -Wall -Wextra -Werror tools/apf_probe.c -o artifacts/apf-probe/apf_probe
artifacts/apf-probe/apf_probe --call-null-contract
```

The opt-in call supplies three null pointers to `PhotoCreate`. ECXVp returns
status `12` before manager allocation, APF-cache handling, or image processing.
It only proves the public C linkage and early-error contract. Do not extend it
with guessed job, APF-info, or bitmap structures.

## Submission

After reviewing a `plan`, submit an image to a chosen CUPS queue explicitly:

```sh
uv run python tools/epsonctl.py --queue EPSON_ET_8550_Series_2 \
  --input adjusted.png --preset photo-matte-adobe-rgb \
  --confirm-submit --wait-seconds 60 submit
```

`submit` will not invoke `lp` unless `--confirm-submit` is present. The
AirPrint queue is the current working image path; Epson-vendor options are
still being validated through loopback captures before relying on them for a
physical vendor-driver job. With `--wait-seconds`, the CLI reports `completed`
only when CUPS lists that exact job as completed; a failed status query is
reported as `poll-error` rather than inferred as completion.
