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
RelatedFiles: []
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

This establishes **record ownership and field layout**. It does not yet prove
that every field's numeric meaning is identical to the macOS Print Layout PPD,
nor does it provide a complete, printable raster job.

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
| Brightness (`EPIJ_Brit`) | `p-setq.Brightness`; also `q-setq.Brightness` | `EscprCommandPSetq`, `EscprCommandQSetq` | Field known; macOS scale/selection path unverified |
| Contrast (`EPIJ_Cont`) | `p-setq.Contrast`; also `q-setq.Contrast` | same | Field known; scale unverified |
| Saturation (`EPIJ_Satu`) | `p-setq.Saturation`; also `q-setq.Saturation` | same | Field known; scale unverified |
| Cyan (`EPIJ_Cyan`) | `p-setq.R_Adjustment` is the candidate complement channel | PPD semantics plus `p-setq` RGB fields | Candidate; sign and calibration require a capture |
| Magenta (`EPIJ_Mage`) | `p-setq.G_Adjustment` is the candidate complement channel | same | Candidate; sign and calibration require a capture |
| Yellow (`EPIJ_Yell`) | `p-setq.B_Adjustment` is the candidate complement channel | same | Candidate; sign and calibration require a capture |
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
Brightness:u8
Contrast:u8
Saturation:u8
R_Adjustment:u8
G_Adjustment:u8
B_Adjustment:u8
```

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

## Consequence for the current CLI

The local renderer is a practical AirPrint fallback, but it is not the
protocol-reproduction endpoint. The next protocol milestone is a **capture
and decode**, using the Linux ET-8550 ESC/P-R2 driver through a localhost-only
transport. Differential jobs can then attach observed values to these fields
without sending a guessed ESC/P-R2 stream to the physical printer.

Until that capture exists, `epsonctl` must not claim that its local curves are
byte- or visually-equivalent to Epson Print Layout.
