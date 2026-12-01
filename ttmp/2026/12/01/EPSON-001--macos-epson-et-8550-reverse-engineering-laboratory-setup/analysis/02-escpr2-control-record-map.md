---
Title: ESC/P-R2 ET-8550 control-record map
Ticket: EPSON-001
Status: active
Topics:
    - printing
    - escpr
    - protocol
DocType: analysis
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://containers/escpr2-capture/Dockerfile
      Note: Builds the offline ARM64 ESC/P-R2 capture image.
    - Path: repo://containers/escpr2-capture/extract_linux_filter_input.c
      Note: Adapts retained CUPS raster input to the Linux Epson filter.
    - Path: repo://tests/test_escprctl.py
      Note: |-
        Validates q-setq decoding and byte-local patching (commit c78ecce).
        Covers p-setq CMY candidate decoding
    - Path: repo://tests/test_macos_cmy_analysis.py
      Note: Regression coverage for static CMY setter evidence
    - Path: repo://tools/escprctl.py
      Note: |-
        Inspects and patches only observed q-setq controls (commit c78ecce).
        Decodes structural p-setq records for future CMY differential evidence
    - Path: repo://tools/escpage_s04.py
      Note: Offline encoder/decoder for the statically recovered S04 ColorControl frame
    - Path: repo://tests/test_escpage_s04.py
      Note: Locks down recovered S04 frame length, offsets, and CMY sign transform
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/reference/01-diary.md
      Note: Records Step 33 byte-level protocol results.
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/22-capture-linux-escpr2.sh
      Note: Runs the network-isolated native protocol capture harness.
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/24-capture-vendor-escpr.sh
      Note: Loopback-only Epson filter native-stream capture harness
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/25-analyze-macos-cmy-path.py
      Note: Reproducible ARM64 static CMY command-path analysis
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-01T18:25:00-05:00
WhatFor: ""
WhenToUse: ""
---







# ESC/P-R2 ET-8550 control-record map

## Scope and evidence level

The ET-8550 advertises `application/vnd.epson.escpr` over IPP. Its matching
Linux ESC/P-R2 PPD is now pinned in the `upstream/epson-inkjet-printer-escpr2`
submodule at commit `e2fb36940ad842ecca8757f8b3a40486f05dd2a3`.

The submodule's bundled API library is a precompiled Linux archive, so this
document uses two independently readable pieces of evidence:

- Its ET-8550 PPD establishes that the Linux driver targets this printer and
  accepts named media/quality choices.
- `upstream/escpr2-tools` supplies a decoder model validated by its author on
  an ET-8550. It defines the frame boundaries and named fields of observed
  ESC/P-R2 records.

This establishes **record ownership and field layout**. An offline native
capture now also proves the Linux driver's concrete `q-setq` encoding for
brightness, contrast, and saturation. It does not yet prove that every field's
numeric meaning is identical to the macOS Print Layout PPD, nor has any of
these native streams been sent to the physical printer.

## Framing

`escpr2-tools` models a command as:

```text
ESC | class (1 byte) | parameter-length (little-endian u32) | name (4 ASCII bytes) | parameters
```

For example, an observed page-quality record starts `1b 70 0c 00 00 00 73 65
74 71`: `ESC`, class `p`, 12 parameter bytes, name `setq`.

## Direct control mapping

| Print Layout/macOS control | ESC/P-R2 record and field | Evidence | Status |
| --- | --- | --- | --- |
| Brightness (`EPIJ_Brit`) | `p-setq.Brightness`; also `q-setq.Brightness` | decoder plus native differential captures | `q-setq` confirmed as signed `i8`; Linux `-25`, `0`, and `25` captured. macOS path unverified |
| Contrast (`EPIJ_Cont`) | `p-setq.Contrast`; also `q-setq.Contrast` | decoder plus native differential capture | `q-setq` confirmed at Linux `25`; macOS path unverified |
| Saturation (`EPIJ_Satu`) | `p-setq.Saturation`; also `q-setq.Saturation` | decoder plus native differential capture | `q-setq` confirmed at Linux `25`; macOS path unverified |
| Cyan (`EPIJ_Cyan`) | ESC/Page S04 `SetColorControl` parameter 17 | Installed ARM64 `SetRStrength` setter and serializer | Static driver frame and mapping recovered; ET-8550 runtime selection remains unobserved |
| Magenta (`EPIJ_Mage`) | ESC/Page S04 `SetColorControl` parameter 18 | Installed ARM64 `SetGStrength` setter and serializer | Static driver frame and mapping recovered; ET-8550 runtime selection remains unobserved |
| Yellow (`EPIJ_Yell`) | ESC/Page S04 `SetColorControl` parameter 19 | Installed ARM64 `SetBStrength` setter and serializer | Static driver frame and mapping recovered; ET-8550 runtime selection remains unobserved |
| Shadows (`EPIJ_ShTo`) | `q-setb.ShadowTonality` | `EscprCommandQSetb` | Field known; encoding and scale unverified |
| Highlights (`EPIJ_HiTo`) | `q-setb.HighlightTonality` | same | Field known; encoding and scale unverified |
| Maximum optical density | `q-setb.MaxOpticalDensity` | same | Field known; encoding and scale unverified |
| Gamma/LUT/color matching | `p-setq.GammaCorrect`, `p-setq.LUT` | `EscprCommandPSetq` | Field known; enum values unverified |
| Media and quality | `q-setq.MediaTypeID`, `q-setq.PrintQuality` | `EscprCommandQSetq`; Linux ET-8550 PPD | Record fields known; ET-8550 IDs need capture |
| Color/mono and color plane | `p-setq.ColorMono`, `p-setq.ColorPlane`; `q-setq.ColorMono`, `q-setq.ColorPlane` | decoder fields | Values need capture |

## Exact decoded layouts

### `p-setq` — page quality, 12 parameter bytes

```text
ColorMono:u8
ColorPlane:u8
LUT:u8
GammaCorrect:u16be
PrintDuty:u8
Brightness:i8
Contrast:i8
Saturation:i8
R_Adjustment:u8
G_Adjustment:u8
B_Adjustment:u8
```

## CMY ticket and serializer trace

The installed macOS Epson driver provides stronger evidence than the PPD alone:

- `EPConvertManager.framework`'s `PSToESCPTicketParameterConvertData.plist`
  maps the generic ticket names `EPCyan`, `EPMagenta`, and `EPYellow` to
  `Cyan`, `Magenta`, and `Yellow`.
- `PrintingDataToDisplayInfo.plist` lists `EPIJ_Cyan`, `EPIJ_Mage`, and
  `EPIJ_Yell` as one-byte ticket fields, respectively Item IDs 12, 13, and 14,
  with `0_Base = -25`. This encodes the public slider as an offset from its
  lower bound in the private macOS ticket.
- The ARM64 `ESCPLib.framework` retains named methods
  `CESCPageS04SetColorControl::SetRStrength`, `SetGStrength`, and
  `SetBStrength`. Disassembly proves that they read `Cyan`, `Magenta`, and
  `Yellow`, respectively; load the low byte; negate it; and pass it to
  `CESCPageS04Command::SetESCPageS04Parameter` with parameter IDs 17, 18,
  and 19. The command resource is named `ESCPageS04_SetColorControl.xls`.

The macOS vendor driver's concrete CMY transform is therefore
`(-slider) mod 256`: −25 becomes 25, 0 becomes 0, and +25 becomes 231. This
is an **ESC/Page S04** command path, not a proven `p-setq` path. `p-setq`'s
R/G/B fields remain a structural possibility in the Linux ESC/P-R2 family,
but they are not a safe substitute for this observed macOS driver behavior.

The direct CLI currently produces Linux ESC/P-R2 jobs, so it continues to
render CMY locally. It must not inject S04 parameters into an ESC/P-R2 stream.
The S04 command framing is now recovered from its constructor and shared
serializer. The remaining native milestone is to establish that the ET-8550
selects that macOS command family at runtime.

### ESC/Page S04 `SetColorControl` — 24 parameter bytes

`CESCPageS04SetColorControl::InitializeClass` allocates 24 parameter bytes,
starts the command with `GS`, writes the ASCII length `24`, the signature
`eps{I`, and command ID `K`. The complete static fixture is 32 bytes:

```text
1d 32 34 65 70 73 7b 49 4b ...24 parameter bytes total...
GS  '2''4'  e  p  s  {  I  K
```

The frame has the following recovered offsets. Parameter zero is the `K`
identifier at absolute byte 8; subsequent parameter numbers add directly to
that offset.

| Parameter | Absolute byte | Meaning | Driver behavior |
| ---: | ---: | --- | --- |
| 0 | 8 | ID | `K` |
| 2 | 10 | ColorControlVersion | initialized to `1` |
| 3 | 11 | XBandDataFormatNo | initialized to `1` |
| 14–16 | 22–24 | Brightness, contrast, saturation | signed bytes |
| 17–19 | 25–27 | Cyan, magenta, yellow | `(-slider) mod 256` |
| 21–22 | 29–30 | input gamma | unsigned big-endian 16-bit |

`tools/escpage_s04.py` reproduces and validates this frame completely
offline. For example, `--cyan 25 --magenta -25 --yellow 0` produces CMY bytes
`e7 19 00` at absolute offsets 25–27. This is a fixture generator, not a
submission tool: no S04 frame is accepted as an ET-8550 command until the
model-family selection is captured or otherwise established.

`tools/escprctl.py --input STREAM inspect-page` decodes every structural
`p-setq` record and displays its three raw adjustment bytes. It has no CMY
patch mode. `scripts/25-analyze-macos-cmy-path.py` independently reproduces
the macOS S04 evidence from the installed driver without starting a filter.

The Linux public header describes brightness, contrast, and saturation as
signed 8-bit job attributes with range `-50..50`. That is compatible with
two's-complement payload bytes, but must be tested against the ET-8550's
macOS `-25..25` UI scale before an encoder transmits values.

### `q-setq` — print quality, 9 parameter bytes

```text
MediaTypeID:u8
PrintQuality:u8
ColorMono:u8
Brightness:u8
Contrast:u8
Saturation:u8
ColorPlane:u8
PaletteSize:u16be
```

### `q-setb` — Advanced Black and White / tone settings, 36 parameter bytes

```text
CircleX:u32be
CircleY:u32be
MonoGamma:u32be
MonoBrightness:u32be
ShadowTonality:u32be
HighlightTonality:u32be
MaxOpticalDensity:u32be
HighlightPoint:u64be
```

## Offline native differential capture

`scripts/22-capture-linux-escpr2.sh` builds the pinned ARM64 Linux filter in
the local `epson-escpr2-capture:local` Docker image and runs it with
`--network none`. The source is copied to a temporary container directory and
the only input is the captured 720-dpi, 5952-by-7752 RGB Print Layout raster
from job 2921. It writes the complete ESC/P-R2 stream only to ignored local
evidence under `artifacts/`; it cannot contact the printer.

The filter invocation uses the ET-8550 model, `PMMATT_HIGH` quality, matte
media, rear feed, and compression values from the Linux PPD. The neutral
stream is 5,291,745 bytes, SHA-256
`1b7556f9de71a1891f62f60161a4335112156dabdff85aae2ef96774eaa051b1`.
Its first quality record is:

```text
ESC q 09 00 00 00 setq 05 02 00 00 00 00 03 00 00
                         ^  ^  ^  ^  ^  ^  ^
              media=5 ---+  |  |  |  |  |  color-plane=3
                 quality=2 --+  |  |  |  +-- saturation
                    mono=0 ----+  |  +----- contrast
                              brightness
```

The following captures differ from the neutral stream in exactly one byte:

| Linux filter arguments | Absolute zero-based stream byte | Neutral to observed byte | Meaning |
| --- | ---: | --- | --- |
| `25 0 0` | 129 | `00` to `19` | brightness `+25` |
| `0 25 0` | 130 | `00` to `19` | contrast `+25` |
| `0 0 25` | 131 | `00` to `19` | saturation `+25` |
| `-25 0 0` | 129 | `00` to `e7` | brightness `-25` as two's-complement signed byte |

The decoder displays `e7` as unsigned 231, but the paired negative differential
capture establishes that the wire representation is signed two's-complement.
This is a native ESC/P-R2 field mapping, not an AirPrint raster inference.

## Consequence for the current CLI

The local renderer is a practical AirPrint fallback, but it is not the
protocol-reproduction endpoint. The next protocol milestone is to capture the
remaining color/tone variables and implement a parser/encoder only for fully
observed records. A complete generated job must then be checked against a
controlled native fixture before it is submitted through the printer's
advertised `application/vnd.epson.escpr` route.

`tools/escprctl.py` is the first deliberately narrow protocol utility. It
locates exactly one observed `q-setq` header, reports its signed brightness,
contrast, and saturation fields, and can patch selected values in a complete
captured stream. It rejects missing/duplicate records and `-50..50` out-of-
range values, writes no printer data, and preserves every nonselected byte.
Patching neutral `contrast=25` produced a byte-for-byte match to the
independent Linux-filter contrast fixture.

`epsonctl` must not claim that its local curves are
byte- or visually-equivalent to Epson Print Layout.
