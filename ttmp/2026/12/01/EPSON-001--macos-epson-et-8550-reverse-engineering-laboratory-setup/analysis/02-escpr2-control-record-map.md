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
    - Path: repo://tests/test_epl_abwp_render.py
      Note: Fixtures for ARGB conversion and ABW request construction
    - Path: repo://tests/test_epl_air_abwp_analysis.py
      Note: Fixtures for AIR ABW source evidence
    - Path: repo://tests/test_escpage_s04.py
      Note: Locks down recovered S04 frame length, offsets, and CMY sign transform
    - Path: repo://tests/test_escprctl.py
      Note: |-
        Validates q-setq decoding and byte-local patching (commit c78ecce).
        Covers p-setq CMY candidate decoding
    - Path: repo://tests/test_macos_cmy_analysis.py
      Note: Regression coverage for static CMY setter evidence
    - Path: repo://tests/test_macos_color_plane_parity.py
      Note: Checks normalization and decision-boundary extraction
    - Path: repo://tests/test_macos_command_path.py
      Note: Validates the ET-8550 PPD-to-command-manager selector analysis
    - Path: repo://tests/test_pic_driver_bridge_analysis.py
      Note: Fixture coverage for PIC bridge evidence boundaries
    - Path: repo://tests/test_picctl_source.py
      Note: Safety boundary checks for the standalone PIC probe
    - Path: repo://tools/epl_abwp_render.py
      Note: Local DecodeImage to UpdateABWP renderer for ordinary image outputs
    - Path: repo://tools/epl_colorctl.py
      Note: Guarded local NativeEngine color transforms, including verified ABW mode
    - Path: repo://tools/escpage_s04.py
      Note: Offline encoder/decoder for the statically recovered S04 ColorControl frame
    - Path: repo://tools/escprctl.py
      Note: |-
        Inspects and patches only observed q-setq controls (commit c78ecce).
        Decodes structural p-setq records for future CMY differential evidence
    - Path: repo://tools/picctl.c
      Note: Standalone PIC lifecycle plus common and direct PIC3 resolution probes
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/reference/01-diary.md
      Note: Records Step 33 byte-level protocol results.
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/22-capture-linux-escpr2.sh
      Note: Runs the network-isolated native protocol capture harness.
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/24-capture-vendor-escpr.sh
      Note: Loopback-only Epson filter native-stream capture harness
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/25-analyze-macos-cmy-path.py
      Note: Reproducible ARM64 static CMY command-path analysis
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/26-analyze-et8550-command-path.py
      Note: Reproducible ET-8550 PPD, machine bundle, and ESC/P-R Lv5 selection trace
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/29-analyze-et8550-print-quality.py
      Note: Reproducible selected q-setq setter trace from the installed ARM64 driver
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/32-analyze-pic-driver-bridge.py
      Note: Read-only verifier for PIC handoff, setup, plugin lookup, and database boundary
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/33-probe-pic-instance.sh
      Note: Temporary compiler and runner for bounded common/PIC3 probes
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/34-analyze-epl-color-mode-cache.py
      Note: Read-only snapshot differential for Epson Print Layout color-workflow enum
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/35-analyze-epl-air-abwp.py
      Note: Reproducible offline analysis of Print Layout AIR ABW query context
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/48-analyze-color-plane-parity.py
      Note: Mac page and job color-plane decision comparison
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
document uses a pinned Linux-driver artifact and a separate third-party
research project for context:

- Its ET-8550 PPD establishes that the Linux driver targets this printer and
  accepts named media/quality choices.
- `upstream/escpr2-tools` is an independent third-party reverse-engineering
  attempt. It is useful only as a hypothesis generator for frame boundaries
  and field names; its injected records, defaults, and behavioral claims are
  not evidence for the ET-8550.

The installed Epson macOS binary is the evidence source for the selected
ET-8550 CMY serializer. An offline native capture proves the Linux driver's
concrete `q-setq` encoding for brightness, contrast, and saturation. It does
not prove that every field's numeric meaning is identical to the macOS Print
Layout PPD. Linux-generated native streams were submitted directly over IPP:
the neutral baseline entered printer-side processing and the printer later
returned to idle; the contrast variant also entered processing. These status
observations do not establish the appearance or correctness of a physical page.
See diary Steps 35–36 for the exact evidence and limitations.

## Framing

The observed stream framing is:

```text
ESC | class (1 byte) | parameter-length (little-endian u32) | name (4 ASCII bytes) | parameters
```

For example, an observed page-quality record starts `1b 70 0c 00 00 00 73 65
74 71`: `ESC`, class `p`, 12 parameter bytes, name `setq`.

## Direct control mapping

| Print Layout/macOS control | ESC/P-R2 record and field | Evidence | Status |
| --- | --- | --- | --- |
| Brightness (`EPIJ_Brit`) | `p-setq.Brightness`; also `q-setq.Brightness` | Selected ET-8550 `CESCPRPageQuality::SetColorOption`, ticket schema, Linux captures | Static serializer writes signed `i8` at p-setq payload 6; runtime frame capture still pending |
| Contrast (`EPIJ_Cont`) | `p-setq.Contrast`; also `q-setq.Contrast` | Selected ET-8550 `CESCPRPageQuality::SetColorOption`, ticket schema, Linux capture | Static serializer writes signed `i8` at p-setq payload 7; runtime frame capture still pending |
| Saturation (`EPIJ_Satu`) | `p-setq.Saturation`; also `q-setq.Saturation` | Selected ET-8550 `CESCPRPageQuality::SetColorOption`, ticket schema, Linux capture | Static serializer writes signed `i8` at p-setq payload 8; runtime frame capture still pending |
| Cyan (`EPIJ_Cyan`) | `p-setq.R_Adjustment` | Selected ET-8550 `CESCPRPageQuality::SetColorOption` | Static driver mapping confirmed: `(-slider) mod 256` |
| Magenta (`EPIJ_Mage`) | `p-setq.G_Adjustment` | Selected ET-8550 `CESCPRPageQuality::SetColorOption` | Static driver mapping confirmed: `(-slider) mod 256` |
| Yellow (`EPIJ_Yell`) | `p-setq.B_Adjustment` | Selected ET-8550 `CESCPRPageQuality::SetColorOption` | Static driver mapping confirmed: `(-slider) mod 256` |
| Shadows (`EPIJ_ShTo`) | `q-setb.ShadowTonality` | Selected-family `CESCPRABWPSetting`; ticket schema | Static serializer writes raw signed `i32` at payload 20; PPD-to-ABWP conversion still unobserved |
| Highlights (`EPIJ_HiTo`) | `q-setb.HighlightTonality` | Selected-family `CESCPRABWPSetting`; ticket schema | Static serializer writes raw signed `i32` at payload 24; PPD-to-ABWP conversion still unobserved |
| Maximum optical density (`EPIJ_MxOD`) | `q-setb.MaxOpticalDensity` | Selected-family `CESCPRABWPSetting`; ticket schema | Static serializer writes raw signed `i32` at payload 28; PPD-to-ABWP conversion still unobserved |
| Gamma/LUT/color matching | `p-setq.GammaCorrect`, `p-setq.LUT` | Selected `CESCPRPageQuality` setters; selected product `HT_Intent` table | Raw wire fields and conditional product rules are known. PPD/app source of each condition remains pending |
| Print density | `p-setq.PrintDuty` | Selected `CESCPRPageQuality::SetPrintDuty` | `PrintDensity` is signed i8 at payload 5. The PPD exposes `EPIJ_IkDt` −50..0; direct setting handoff remains pending |
| Media and quality | `q-setq.MediaTypeID`, `q-setq.PrintQuality` | Selected `CESCPRPrintQuality` serializer; Linux ET-8550 capture | `MediaID`/`PaperSizeID` resolve through Epson's dictionary to raw media byte; `PrintQuality` is raw byte. IDs need capture |
| Color/mono and color plane | `p-setq.ColorMono`, `p-setq.ColorPlane`; `q-setq.ColorMono`, `q-setq.ColorPlane` | decoder fields | Values need capture |

### Color-plane parity in the selected macOS serializers

The installed ARM64 `CESCPRPageQuality::SetColorPlane` and
`CESCPRPrintQuality::SetColorPlane` load `ColorID` and
`RasterCompressType` and have identical 124-byte decision regions after
normalizing three PC-relative calls to the same exception handler. Script
`48-analyze-color-plane-parity.py` checks the normalized bytes against the
observed instruction fingerprint before reporting this static mapping:

| Internal `ColorID` | `RasterCompressType=0` | `=1` | `=2` |
| --- | ---: | ---: | ---: |
| 0 | 2 | 4 | 3 |
| 1 or 3 | 0 | 3 | 3 |

Other values take error paths in the inspected decision region. This is
evidence that the two macOS serializer fields agree **for the same internal
inputs**. It does not show the Linux job and macOS job used those same inputs,
identify a captured `p-setq`, or validate an inserted frame on the printer.

## Exact decoded layouts

### `p-setq` — page quality, 12 parameter bytes

```text
ColorMono:u8
ColorPlane:u8
LUT:u8
GammaCorrect:u16be
PrintDuty:i8
Brightness:i8
Contrast:i8
Saturation:i8
R_Adjustment:u8
G_Adjustment:u8
B_Adjustment:u8
```

## CMY ticket and serializer trace

The installed macOS Epson driver provides a complete model-selected path, not
only a generic library match:

- `EPConvertManager.framework`'s `PSToESCPTicketParameterConvertData.plist`
  maps the generic ticket names `EPCyan`, `EPMagenta`, and `EPYellow` to
  `Cyan`, `Magenta`, and `Yellow`.
- `PrintingDataToDisplayInfo.plist` lists `EPIJ_Cyan`, `EPIJ_Mage`, and
  `EPIJ_Yell` as one-byte ticket fields, respectively Item IDs 12, 13, and 14,
  with `0_Base = -25`. This encodes the public slider as an offset from its
  lower bound in the private macOS ticket.
- The ET-8550 PPD selects machine bundle `EP20C0605W.data`. Its
  `PrinterInfo.xml` sets `CommandType = 3`; the current ARM64
  `CJobManager::InitializeCommandManager` dispatches that value to
  `CConsumerESCPRLv5CommandManager`, while the S04 manager is a different
  `CommandType = 8` branch.
- The selected manager sends `CESCPRPageQuality`. Its constructor creates an
  `ESC p 0c 00 00 00 setq` frame. Its `SetColorOption` method reads Cyan,
  Magenta, Yellow, Brightness, Saturation, and Contrast and writes absolute
  command bytes 16 through 21.

The ET-8550 macOS driver's concrete CMY transform is therefore
`(-slider) mod 256`: −25 becomes 25, 0 becomes 0, and +25 becomes 231. In
the 22-byte `p-setq` command these are absolute bytes 19, 20, and 21, or
payload offsets 9, 10, and 11: `R_Adjustment`, `G_Adjustment`, and
`B_Adjustment`. This is the selected ESC/P-R Lv5 path, not merely a Linux
decoder convention.

The same selected `SetColorOption` method loads the one-byte Brightness,
Contrast, and Saturation values and passes signed values at absolute command
offsets 16, 17, and 18 (payload offsets 6, 7, and 8). Unlike CMY, these three
values are not negated. `tools/escprctl.py patch` exposes them as
`--page-brightness`, `--page-contrast`, and `--page-saturation`; this only
patches complete, already-present page-quality frames and never creates one.

The remaining selected page-quality setters establish three further raw fields:
`SetLUT` copies `HalftoneIntent` to payload 2, `SetGammaCorrect` copies the
big-endian `HalftoneGamma` u16 to payloads 3–4, and `SetPrintDuty` copies the
signed `PrintDensity` byte to payload 5. The installed conversion plist gives
known generic intent values (Photo `0`, E-RGB `6`, no color adjustment `4`,
and others) and gamma values (150, 180, 220), but their complete PPD/Print
Layout setting path remains a capture target. `escprctl` exposes these only as
raw `--page-lut`, `--page-gamma`, and `--page-print-density` fields.
`scripts/27-analyze-et8550-page-quality.py` rechecks those three setter
instructions in the installed ARM64 driver without running a filter or
contacting the printer.

The selected `EP20C0605W.data` machine bundle adds a more specific product
layer: its `HT_Intent` conversion table has 82 usable rules that conditionally
set `HalftoneIntent`, `HalftoneGamma`, `HalftoneIntent2`, and `OSCmmType`.
For example, every `ERGB=1`, `ICCProfileSpec=0` media rule selects
`HalftoneIntent=6` with gamma `180`; rules with `UIIntent=4`, `6`, and `12`
select LUT values `0`, `6`, and `23` respectively (some rules deliberately
leave gamma unchanged). The PPD exposes color settings, color-correction
modes, gamma, Epson LUT, E-RGB, and density controls, but neither its text nor
the product table alone proves which application action produces each internal
condition. In particular, numeric overlap between `EPIJ_CCor` choices and
`UIIntent` is only a capture/trace hypothesis. `scripts/28-analyze-et8550-halftone-intent.py`
reports the two evidence sets separately to preserve that boundary. Epson's
display-info schema does establish the preceding PPD-to-ticket step:
`EPIJ_CCor=4→@ColorControl 0`, `EPIJ_CCor=6→1`, `EPIJ_CMat=1→2`, and
`EPIJ_CMat=3→4` in ticket item 7. The later ticket-to-condition mapping is
still the untraced stage.

`tools/escprctl.py` patches those fields only in a complete, already-present
`p-setq` record with the recovered slider range and sign. It never submits the
result. `tools/epson_native.py` exposes that patcher through explicit
`--native-cyan`, `--native-magenta`, and `--native-yellow` flags, rejects
mixing local and native CMY, and still needs `--confirm-submit` for the
existing guarded physical route. The current Linux-generated baseline has no
`p-setq`, so the native mode correctly stops with an error rather than
inventing a record from a third-party implementation.

### Retained ESC/Page S04 reference fixture

The universal Epson library also contains an S04 `SetColorControl` command.
`tools/escpage_s04.py` preserves its fully recovered 32-byte
`GS24eps{I K` layout as a separate offline reference. The ET-8550 does not
select that branch, so the fixture is not an ET-8550 submission candidate.

`tools/escprctl.py --input STREAM inspect-page` decodes every structural
`p-setq` record and displays its three raw adjustment bytes.
`scripts/25-analyze-macos-cmy-path.py` retains the generic S04 trace;
`scripts/26-analyze-et8550-command-path.py` reproduces why the ET-8550 uses
the ESC/P-R Lv5 path instead.

### Installed ticket schema report

`tools/epsonctl.py ticket --pretty` reads the installed
`PrintingDataToDisplayInfo.plist` and cross-references its `IDInfo` records
with PPD choices. It currently finds 22 ticket-backed control groups. It
reports item IDs, byte lengths, declared base offsets, and enum mappings as
schema facts; it explicitly lists PPD options without a ticket mapping rather
than assigning them a protocol field. This makes the one-byte `-25` bases for
brightness, contrast, saturation, CMY, shadows, and highlights reproducible
without producing a job.

The Linux public header describes brightness, contrast, and saturation as
signed 8-bit job attributes with range `-50..50`. That is compatible with
two's-complement payload bytes, but must be tested against the ET-8550's
macOS `-25..25` UI scale before an encoder transmits values.

### `q-setq` — print quality, 9 parameter bytes

```text
MediaTypeID:u8
PrintQuality:u8
ColorMono:u8
Brightness:i8
Contrast:i8
Saturation:i8
ColorPlane:u8
PaletteSize:u16be
```

The selected `CESCPRPrintQuality` serializer independently verifies this
layout. `SetMediaTypeID` reads `MediaID` and `PaperSizeID`, resolves them with
Epson's `CMICommandMediaDictionary`, and writes its one-byte result as command
parameter 10 (payload 0). `SetPrintQuality` copies the one-byte
`PrintQuality` value as parameter 11 (payload 1). `SetColor` maps `ColorID=0`
to `ColorMono=1` and ColorID 1 or 3 to zero at parameter 12 (payload 2).
`SetColorPlane` derives parameter 16 (payload 6) from `ColorID` and
`RasterCompressType`; the branch exists but its complete semantic mapping is
not yet claimed. `SetPaletteSize` unconditionally writes zero as the big-endian
u16 parameter 17 (payloads 7--8). The read-only
`scripts/29-analyze-et8550-print-quality.py` checks all five selected setter
signatures against the installed binary. This confirms the serializer's byte
layout but does not make media IDs or application input conversions safe to
synthesize.

The selected product table also contains 56 `PrintingMode` rules: each maps
internal `MediaID`, `QualityID`, and `ColorID` conditions to q-setq's
`PrintQuality` byte (and sometimes `HighSpeed` or `NonSkew`). Epson's public
PPD declares numerically matching media, quality, and ink choices. For
example, it calls 12 “Epson Matte,” 306 “High Quality,” and 1 “Color”; the
product rule for that triple sets `PrintQuality=2`. This is useful
configuration evidence, but it is deliberately not treated as proof that the
PPD filter passes every public number unchanged through the ticket path.
`scripts/28-analyze-et8550-halftone-intent.py` reports public choices and the
internal table separately.
The media-dictionary result and application inputs still need a native capture
before the CLI may synthesize a `q-setq` frame.

### Epson Print Layout capability cache

The installed Epson Print Layout application persists an ET-8550 capability
cache at `~/Library/Application Support/com.epson.printlayout/Local
Store/picStrage/PRN_EPSON_ET_8550_Series_IK_0.json`. This is a valuable
application-side source, not a printer-wire capture. It identifies its cached
driver version as 13.51, defaults to media 0, quality 2, and ink 1, lists the
media-specific Epson ICC profiles, and gives a supported media/color/quality
matrix. For example, media 0 supports application quality IDs 0, 1, and 2 for
color ID 1.

Those quality IDs are demonstrably a separate domain from PPD `EPIJ_Qual`
values (the PPD default is 303) and product-table `QualityID` values. The
cache therefore prevents an unsafe shortcut: its value 2 must not be encoded
as q-setq `PrintQuality=2` or assumed to equal a PPD choice. The new
read-only `tools/epsonctl.py layout-cache` command prints the defaults,
media-to-ICC associations, and support matrix with this limitation in its
output.

The installed app's `NativeEngine` supplies the missing structural explanation.
It is an x86_64 bridge running through Rosetta on this host, with Epson PIC
APIs and the public `EPIJ_*` option names. Its media and ink setters convert
the app-side values into PIC data fields. Its quality setter calls
`PrintSettingCacheAccessor::PrintQualityID`, which resolves the current app
quality against the current printer's range before putting the selected result
into PIC data. `scripts/30-analyze-epl-native-bridge.py` reproducibly checks
those calls and assignments. PIC data is still an intermediate interface, not
an ESC/P-R record, so a dynamic trace is required to recover numeric mappings.

The installed ARM64 PIC frameworks establish the next handoff precisely.
PICCommon's public `PIC_SetToDriver` dispatcher selects a PIC module through
its framework table. The selected PIC3 implementation calls
`CPICSetting::SyncPICDataWithPrintSessionData` and then
`ResetPICDataResult`; it does not invoke an ESC/P-R writer. Thus PIC converts
resolved app settings into macOS print-session/ticket state, from which the
separate `rastertoescpII` stage later consumes configuration. The reproducible
read-only verifier `scripts/32-analyze-pic-driver-bridge.py` checks both
frameworks. This proves the interface boundary, but not a complete ticket or
any printer-language byte mapping.

The PIC3 static contract is granular: its base setting class dispatches ticket
synchronization virtually; the Cacao implementation resolves an individual
print setting by key, fetches its `PIC_DATAINF`, and dispatches that setting's
conversion. The concrete `CCacaoPrintSetting::SetToPrintSessionData` signature
accepts the PIC data plus `PMPrintSession`, `PMPageFormat`, and
`PMPrintSettings`. This identifies a sound future observation point for a
ticket inspector: compare the macOS print settings after setting one named PIC
value, before running `rastertoescpII`. It still does not demonstrate a
specific ET-8550 value or a final printer byte.

The public PIC factory is now dynamically verified as a safe first step on
this host. `tools/picctl.c`, invoked by `scripts/33-probe-pic-instance.sh`,
loads PICCommon with `dlopen`, calls `PIC_CreateInstance` with the `0xA28`
internal version recovered from Print Layout's `NativeEngine`, reports the
opaque handle state, calls `PIC_DisposeInstance`, and exits. The installed
framework returned success and produced a non-null implementation pointer.

The tool also has a deliberately narrow `specify QUEUE` diagnostic mode. It
calls `PIC_PrinterSpecifies` with an opaque, zeroed process-local output buffer
and the API's observed fixed 512-byte name buffer. Native static analysis
shows PICCommon first scans its loaded PIC modules for a module that recognizes
the supplied identifier, then configures the selected module. On this host,
the two live CUPS queue identifiers (`EPSON_ET_8550_Series` and
`EPSON_ET_8550_Series_2`) and Epson's display-model string (`EPSON ET-8550
Series`) all return status `17` with no output bytes changed. This is a
reproducible resolution boundary, not an ESC/P-R result: it does not set PIC
data, synchronize a ticket, run a filter, or submit a printer job. The next
investigation must recover the Epson driver database/plugin context that makes
a PIC module recognize the ET-8550; it must not infer any raw command mapping
from this failure.

Calling PIC3 directly is a useful refinement of that boundary. Its public
factory has the same recovered opaque-handle ABI as PICCommon, so
`picctl pic3 EPSON_ET_8550_Series` can bypass PICCommon's module-selection
scan while still avoiding setters, ticket synchronization, filters, and job
submission. The direct PIC3 probe reaches a later failure, status `100`.
PIC3's error converter maps an unrecognized internal error to that generic
public status, so it does not name the cause. Static verifier evidence makes
the required context concrete: `CPic::PIC_PrinterSpecifies` calls
`CPICSetting::SetupPrinter`; that routine creates a local PrintCore session,
uses `PMPrinterCreateFromPrinterID`, reads printer metadata, resolves a plugin
name, and initializes a printer-plugin accessor. Consequently the next
reproducible task is driver plugin/database setup, not another queue-name
trial or an ESC/P-R synthesis attempt.

The plugin route is now constrained one step further. PIC3 derives a
model-specific plugin name, constructs a candidate local bundle URL relative to
its own installed framework, and tests the bundle's existence. Its common
fallback creates the Cacao database context and then builds printer metadata,
command lists, and plugin settings. The installed ET-8550 PPD independently
contains a private `EPSON.PrintModule.Setting.PrinterName` value,
`EPSON_ET-8550_Series`, which is distinct from both configured queue names;
testing it did not change the common (`17`) or direct PIC3 (`100`) outcomes.
That makes it a verified identifier-domain difference, not a substitute for
the remaining database/plugin initialization.

### Dynamic, non-printing Print Layout capability query

`NativeEngine`'s `CreatePrintSettingList` handler resolves the installed
ET-8550's actual PIC cache into a JSON capability object without using its
`PrintPage` handler. Static analysis establishes its required input: a
`JKEY_PRINTER_CURRENTSET` object, PIC-cache folder, positive target
resolution, and caller-owned `JKEY_PRINTER_JSON_PATH`. The handler writes the
result through `JsonParameter::WriteToFile` after
`PrintSettingConditioner::SetupPrinterSettings` and
`ParameterSetter::SetPrinterParameter`.

`scripts/31-query-epl-settings.py` makes that call reproducible while hard
coding a whitelist of the two statically verified non-printing command names.
A live 360-dpi query returned
`RESULT_KEY: 0` and wrote a resolved setting object. For plain paper it reports
the application-side choices `Standard=2`, `High=1`, and `Best Quality=0`,
with media 0, A4 ID 1, and Auto Select standard ID 131083. It also reports
the currently supported ink modes (CMM, Direct, and Gray). These are stronger
dynamic application/PIC capability facts, but remain a separate value domain:
they do not by themselves establish corresponding PPD values or ESC/P-R
payload bytes.

The second verified handler, `GetMediaParam`, accepts a cache folder, queue,
and app-side media ID, then writes `JKEY_PRINTER_MEDIA_USERDEF_INFO` to a
caller JSON path. A successful dynamic query of media ID 12 returned base-media
ID 12 and the installed `EPSON ET-8550 L8180 Series Matte` ICC profile. That
confirms the application's media-ID-to-profile resolution dynamically, while
still stopping short of claiming a q-setq media byte.

A controlled UI/cache differential now names three values in a further
application-only domain. In the already-open Print Layout UI, changing only
Color Settings → Type from `Printer Manages Color` to `Use ICC Profile`
changed persisted `JKEY_PAGE_COLOR_TYPE` from `0` to `3`. Changing it instead
to `Advanced B&W Photo` set it to `2`; restoring `Printer Manages Color`
returned the whole cache file byte-for-byte to its initial state. The
reproducible snapshot reader in `scripts/34-analyze-epl-color-mode-cache.py`
reports that enum without automating the UI or touching a printer. These codes
select application color workflows—ICC configuration or the UI's Advanced B&W
controls—not ESC/P-R bytes and not PIC3's data format.

Within the Advanced B&W workflow, those individual fine controls do not persist
back to `picInfo.json`. A controlled change of the visible Brightness field
from `0` to `10` changed the Print Layout preview, while the before/after cache
snapshots were byte-identical. Brightness was returned to `0`, then Printer
Manages Color was restored, again yielding the original cache byte-for-byte.
This is a useful negative result: the cache can map workflow selection but is
not the capture point for Advanced B&W slider values. The next observation
must remain in the live NativeEngine/PIC/ticket path.

Static NativeEngine analysis identifies that live app-side boundary. Its
`GetAppliedABWPColor` operation accepts packed RGB samples plus a nested
`JKEY_ABWP_VALUE` object containing circle X/Y, gamma, brightness, contrast,
shadow, highlight, maximum optical density, and highlight-point values. The
AIR frontend supplies one further field, `JKEY_ABWP_COLORTONING`, and its
neutral defaults are circle X/Y 0, gamma 220, brightness/contrast/shadow/
highlight/max-OD 0, highlight-point 0, and color-toning 1. It also always
adds `JKEY_SRGB_MATCHING` and the selected printer queue name. Those two
context fields were absent from the initial direct probe and explained its
status-255 result.

`scripts/35-analyze-epl-air-abwp.py` uses an externally supplied JPEXS FFDec
jar to decompile the installed `PrintLayout.swf` into a temporary directory
and verifies that exact ActionScript request builder. With the recovered
context, `tools/epl_colorctl.py --mode abwp` is a working guarded local
converter; a live sample transformed `#804020` to `#4F4F4F`. This is an
application color-transform route, not the PIC ticket route, an ESC/P-R frame,
or a physical print path.

The same NativeEngine has a whole-image, local-only route. `DecodeImage`
reads an ordinary image into Epson ARGB color and grayscale buffers, then
`UpdateABWP` reads the grayscale buffer and writes a caller-selected ARGB
destination. A controlled 256-by-256 gradient completed both calls with
`RESULT_KEY: 0`; the raw destination contained exactly 262,144 bytes and was
converted back to a PNG. `tools/epl_abwp_render.py` makes that pipeline
reproducible, preserves no temporary buffers, and exposes the recovered ABW
controls. It is useful image preprocessing for the working queue, while
remaining separate from PIC tickets and ESC/P-R controls.

### Print Layout's pure grayscale transform

Some Print Layout color modes are applied to image colors before the driver
sees a page, rather than being settings in an ESC/P-R control record.
`ColorChange::GetAppliedGrayScale` is a pure NativeEngine query: it accepts a
JSON list of packed RGB values under `JKEY_CONVERT_SRC_COLOR_LIST` and returns
a source-to-destination packed RGB object under `JKEY_CONVERT_DST_COLOR_INFO`.
Its selected function body has no image-path, image-write, or `PrintPage`
reference. A live five-color probe returned black→black, blue→`#1C1C1C`,
green→`#969696`, red→`#4C4C4C`, and white→white—i.e. the app’s integer
grayscale weights 28, 150, and 76 for blue, green, and red respectively.

`tools/epl_colorctl.py` exposes this exact app operation as a guarded local
CLI. It is evidence for a pre-driver image transformation, not an ESC/P-R
setting and not a claim that every Print Layout color mode works this way.

The same CLI now exposes the pure `GetAppliedVibrantColor` handler. Its body
uses Print Layout's `ColorMatchManager`, takes a packed RGB list plus an
explicit `JKEY_SRGB_MATCHING=false` flag, and has no image-path, image-write,
or `PrintPage` reference. A live palette probe produced blue→`#0000F5`,
green→`#75FB4C`, and red→`#EA3323`. This is the application’s actual Vibrant
Color pre-driver transform, with the same boundary as grayscale.

Matching Color is also available through `epl_colorctl.py --mode matching`.
It requires an explicit ICC output-profile path and exposes the app’s rendering
intent, direct intent, sRGB-matching, and black-point-revision inputs. Against
the installed ET-8550 Standard ICC profile, the app transformed red
`#FF0000` to `#E33927`. It is ICC-backed application behavior, still separate
from the driver’s control records.

### `q-setb` — Advanced Black and White / tone settings, 36 parameter bytes

```text
CircleX:u32be
CircleY:u32be
MonoGamma:u32be
MonoBrightness:u32be
MonoContrast:u32be
ShadowTonality:u32be
HighlightTonality:u32be
MaxOpticalDensity:u32be
HighlightPoint:u32be
```

### Advanced Black and White serializer trace

Static ARM64 vtable resolution now establishes the selected Lv5 manager's
dispatch order: job initialization calls print quality, image processing,
mechanical settings, then the ABW sender before job start; page initialization
calls page start, page quality, page image processing, page number, and
thumbnail in that order. Script `38-analyze-command-order.py` reconstructs
the indirect calls. Sender invocation does not prove a command is emitted:
conditions, defaults, and complete real-job bytes remain to be observed.
The inherited `SendABWPSettingCommand` reads internal `ColorID` and initializes
and sends the ABW command only when `ColorID == 3`. This driver-internal guard
does not establish how a Print Layout UI selection maps to that value.

A non-printing `CreatePrintSettingList` query using the current saved settings
and the frontend's media-change code `2` returned media ID 12 (Premium
Presentation Paper Matte) and `JKEY_COLORSETTING_INK_ABWP = 1`. A second query
using a separate copy of the cache, with `JKEY_PAGE_COLOR_TYPE = 2` and the
frontend's color-change code `6`, retained that media and color type and again
returned ABWP availability 1. An initialization query using code `0` instead
returned media ID 0 and ABWP availability 0. This confirms application-side
capability behavior for the tested configuration, not the eventual driver
`ColorID`, CUPS ticket bytes, or an actual `q-setb` command.

Static x86_64 NativeEngine analysis adds the next app-side step: frontend
`kColorABWP = 2` is read from `JKEY_PAGE_COLOR_TYPE` by
`ParameterConditioner::ParseInkSetting`. The function's jump table maps type
2 to intermediate ink-setting value 4, stored in `CurrentPrinterSettingInfo`
at offset `0xe0`. `CPICPrinterSettingWrapper::SetInkParamToPICDataInf` reads
that field and writes its integer value at offset `0x2d0` of `PIC_DATAINF`,
setting a presence byte at `0x2d8`. Script `41-analyze-epl-ink-mapping.py`
verifies this chain against the installed binary. In the installed ARM64
PIC3 slice, `CPICDataInfo::SetDataInfo` associates offset `0x2d0` with the
item named `Ink`. The `CCacaoInkSetting::CreateSettingData` jump table maps
input 4 to numeric identifier `0x496e6b5f` (the four characters `Ink_`) and
value 3. This agrees with the installed PPD's `EPIJ_Ink_` choice 3, labeled
Black and White Photo, but the actual selected plugin, ticket handoff and
driver `ColorID` remain unverified. Script `42-analyze-pic3-ink-mapping.py`
now verifies the same offset, item name, and input-4-to-`Ink_`-3 conversion
in the installed x86_64 PIC3 slice, matching the architecture of the app-side
trace. This is static evidence for that class, not a live ET-8550 ticket.

The installed x86_64 EPIJOpener's generic `CDataManager::SetData` converts
numeric IDs with `DataIDToVendorCupsKeyCFString`, formats numeric values as
signed decimal, and passes both strings in a message to Epson's data manager.
For identifier `0x496e6b5f` and value 3, those conversion functions yield
`EPIJ_Ink_` and `"3"`; script `43-analyze-opener-ink-key.py` checks the
relevant code. This connects the independently observed name and value at the
generic API level; it does not prove that the live ET-8550 session takes this
path or that the resulting PM ticket or internal `ColorID` has been observed.

The installed ARM64 EPConvertManager `sUIDataConvertOptionTable` pairs
`EPIJ_Ink_` with `ColorID` and pairs nine `EPIJ_` B&W controls with their
`ABWP...` filter keys. `OnSetupFilterParameter` enumerates available options,
reads a present vendor option, parses its integer, calls a virtual value
converter and stores the result under the paired filter key. The base and
PDF converter vtables select the same value converter; its named special
cases are `ABWPGamma`, `HalftoneGamma`, `ClearInk`, and `CommandType`, so
`ColorID` is unchanged on that path. Thus an available, present `EPIJ_Ink_`
value `"3"` maps to integer `ColorID=3` on the inspected static path. Script
`44-analyze-ui-filter-table.py` checks the Mach-O table, code and vtables. It
does not prove runtime selection or a complete job.

For the inspected ARM64 path, the `EPIJ_MoGm` Tone choices 0, 1, 2, 3, and
4 convert to `ABWPGamma` values 240, 220, 200, 180, and 160 respectively.
The installed PPD labels those choices Darkest, Darker, Dark, Normal, and
Light. `CESCPRABWPSetting::SetGamma` reads `ABWPGamma` and passes it to
command parameter 18. Script `45-analyze-abwp-tone.py` resolves the real
jump table and checks the serializer. `tools/escprctl.py --abw-tone` can
patch the corresponding gamma value in an existing `q-setb` frame; this does
not construct a complete B&W job or independently prove the app handoff.

Static x86_64 app and PIC3 evidence now connects the discrete gamma values to
the PPD choices: `SetABWPToneSetting` maps gamma 160, 180, 200, 220, 240
to PIC Tone 1, 2, 3, 4, 5, and PIC3's `CCacaoExtendedABWPTone` table maps
those values to `EPIJ_MoGm` choices 4, 3, 2, 1, 0. Those choices map back to
the original gamma via the ARM64 driver conversion above. Script
`46-analyze-epl-tone-handoff.py` checks the app branches and the PIC table.
The exported frontend takes the selected Tone item's gamma into `AbwpVO`, but
the actual plugin selection, ticket contents and end-to-end job are still
unobserved. `escprctl.py --abw-gamma` patches the corresponding existing frame.

Script `47-analyze-abwp-direct.py` traces the app's B&W brightness,
contrast, shadow, highlight, and maximum optical density fields to PIC3
direct-value classes, their `EPIJ_` identifiers and the ARM64 serializer
setters. PIC3 checks the runtime range before passing the value to its
opener; the filter table maps those vendor keys to `ABWP...` keys without
the gamma-specific conversion. This supports direct signed values on that
static path, conditional on option availability and runtime selection.
`escprctl.py` can patch brightness and contrast, as well as the previously
supported raw tonal fields, only in existing `q-setb` frames.

The captured Linux baseline begins with `q-setq`, `q-seti`, then `j-setj`.
The installed macOS `CESCPRJobStart::InitializeClass` constructs `j-setj`,
and the selected manager invokes its ABWP sender before job start. The new
offline `tools/escpr_abwp_candidate.py` inserts `q-setb` immediately before
`j-setj` only for the observed sequence, and keeps all original bytes. This
combines evidence from different drivers; neither acceptance by the printer
nor the correctness of retaining the Linux color raster has been established.

The installed `EPConvertManager` framework has one separate path that sets
`ColorID` to 3: when `HalftoneIntent == 7` and the machine's Gestalt setting
`CopyMonochromeAdjustmentToABWP` equals 1, it also copies `HalftoneGamma`,
`Brightness`, and `Contrast` to `ABWPGamma`, `ABWPBrightness`, and
`ABWPContrast`. The locally installed ET-8550 A and W machine bundles have no
such key in their `GestaltInfo` dictionaries. The checker in
`scripts/39-analyze-abwp-colorid.py` verifies the code and the A-bundle data;
it does not verify runtime state or exclude other ways to set `ColorID`.

The selected ET-8550 Lv5 command manager derives from
`CConsumerESCPRLv1CommandManager`, which owns the ABW sender. The installed
`CESCPRABWPSetting::InitializeClass` constructs a 46-byte command:
`ESC q 24 00 00 00 setb` plus a 36-byte payload. Its setter methods place
signed 32-bit shadow tonality, highlight tonality, and maximum optical density
at absolute offsets 30, 34, and 38—payload offsets 20, 24, and 28.

`tools/escprctl.py inspect-abwp` decodes this frame and its `patch` mode can
change the three raw signed fields with `--abw-shadow-tonality`,
`--abw-highlight-tonality`, and `--abw-max-optical-density`. These are
intentionally raw names: the installed schema proves the corresponding PPD
sliders but the private conversion from `EPIJ_ShTo`, `EPIJ_HiTo`, and
`EPIJ_MxOD` to `ABWP*` settings has not yet been captured.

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

`tools/escprctl.py` is the deliberately narrow protocol utility. It locates
exactly one observed `q-setq` header for brightness/contrast/saturation and
can patch selected values in a complete stream. It also patches every complete
`p-setq` CMY triple using the model-selected macOS driver mapping. It rejects
missing/ambiguous records and out-of-range values, writes no printer data, and
preserves every nonselected byte. Patching neutral `contrast=25` produced a
byte-for-byte match to the independent Linux-filter contrast fixture.

`epsonctl` must not claim that its local curves are
byte- or visually-equivalent to Epson Print Layout.
