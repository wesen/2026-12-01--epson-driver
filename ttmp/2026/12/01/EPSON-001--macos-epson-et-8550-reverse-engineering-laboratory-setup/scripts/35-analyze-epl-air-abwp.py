#!/usr/bin/env python3
"""Recover Epson Print Layout's ABW color-query context from its AIR UI.

The installed application stores the ActionScript frontend in ``PrintLayout.swf``.
Use JPEXS FFDec (``ffdec.jar``) to export it into a temporary directory, then
verify the exact values that its Advanced B&W Photo view passes to NativeEngine.
This examines only application files and does not submit a print job.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import tempfile
from pathlib import Path


DEFAULT_SWF = Path("/Applications/Epson Software/Epson Print Layout.app/Contents/Resources/PrintLayout.swf")
ABWP_VO = Path("com/epson/model/vo/AbwpVO.as")
COLOR_LUT_PROXY = Path("com/epson/model/proxy/nativeproc/standard/NPOUpdateColorLUTProxy.as")

EXPECTED_DEFAULTS = {
    "JKEY_ABWP_CIRCLE_X": 0,
    "JKEY_ABWP_CIRCLE_Y": 0,
    "JKEY_ABWP_GAMMA": 220,
    "JKEY_ABWP_BRIGHTNESS": 0,
    "JKEY_ABWP_CONTRAST": 0,
    "JKEY_ABWP_SHADOW": 0,
    "JKEY_ABWP_HIGHLIGHT": 0,
    "JKEY_ABWP_MAX_OD": 0,
    "JKEY_ABWP_HIGHLIGHT_POINT": 0,
    "JKEY_ABWP_COLORTONING": 1,
}


def read_sources(root: Path) -> tuple[str, str]:
    """Read the two decompiled classes that define the ABW color query."""
    if (root / "scripts").is_dir():
        root /= "scripts"
    abwp_path = root / ABWP_VO
    lut_path = root / COLOR_LUT_PROXY
    if not abwp_path.is_file() or not lut_path.is_file():
        raise ValueError(f"FFDec export lacks required files under {root}")
    return abwp_path.read_text(), lut_path.read_text()


def extract_defaults(abwp_source: str) -> dict[str, int]:
    """Translate ActionScript member defaults into the NativeEngine key names."""
    field_names = {
        "JKEY_ABWP_CIRCLE_X": "CircleX",
        "JKEY_ABWP_CIRCLE_Y": "CircleY",
        "JKEY_ABWP_GAMMA": "Gamma",
        "JKEY_ABWP_BRIGHTNESS": "Brightness",
        "JKEY_ABWP_CONTRAST": "Contrast",
        "JKEY_ABWP_SHADOW": "Shadow",
        "JKEY_ABWP_HIGHLIGHT": "Highlight",
        "JKEY_ABWP_MAX_OD": "MaxOd",
        "JKEY_ABWP_HIGHLIGHT_POINT": "HighlightPoint",
        "JKEY_ABWP_COLORTONING": "ColorToning",
    }
    defaults: dict[str, int] = {}
    for key, field in field_names.items():
        match = re.search(rf"private var m_{field}:int = (-?\d+);", abwp_source)
        if not match:
            raise ValueError(f"ABW ActionScript default missing for {key}")
        defaults[key] = int(match.group(1))
    return defaults


def evidence_from_sources(abwp_source: str, lut_source: str) -> dict[str, object]:
    """Verify values and context built by Epson's own ActionScript frontend."""
    defaults = extract_defaults(abwp_source)
    if defaults != EXPECTED_DEFAULTS:
        raise ValueError(f"unexpected Epson ABW defaults: {defaults!r}")
    missing_value_keys = [
        key for key in EXPECTED_DEFAULTS
        if f"abwpVal[NativeProcDefine.{key}]" not in abwp_source
    ]
    if missing_value_keys:
        raise ValueError(f"ABW value object does not set: {missing_value_keys!r}")
    required_lut_terms = (
        "NativeProcDefine.IMAGE_FUNC_GET_ABWPCOLOR",
        "param[NativeProcDefine.JKEY_CONVERT_SRC_COLOR_LIST]",
        "param[NativeProcDefine.JKEY_SRGB_MATCHING] = ImageVO.sRGBMatching",
        "param[NativeProcDefine.JKEY_PRINTER_QUEUE_NAME] = _printerProxy.currentPrinter.queueName",
    )
    missing_lut_terms = [term for term in required_lut_terms if term not in lut_source]
    if missing_lut_terms:
        raise ValueError(f"ABW color query context is incomplete: {missing_lut_terms!r}")
    return {
        "abwp_value_defaults": defaults,
        "query_accepts_packed_rgb_list": True,
        "query_requires_printer_queue_context": True,
        "query_supplies_srgb_matching_context": True,
    }


def export_sources(swf: Path, ffdec_jar: Path, destination: Path) -> Path:
    """Use FFDec only to extract source from the installed SWF."""
    if not swf.is_file():
        raise ValueError(f"Epson Print Layout SWF is unavailable: {swf}")
    if not ffdec_jar.is_file():
        raise ValueError(f"FFDec jar is unavailable: {ffdec_jar}")
    subprocess.run(
        ["java", "-jar", str(ffdec_jar), "-cli", "-export", "script", str(destination), str(swf)],
        check=True,
        stdout=subprocess.DEVNULL,
    )
    return destination / "scripts"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--source-root", type=Path, help="existing FFDec export's scripts directory")
    source.add_argument("--ffdec-jar", type=Path, help="FFDec jar used to export the installed SWF")
    parser.add_argument("--swf", type=Path, default=DEFAULT_SWF)
    args = parser.parse_args()
    try:
        if args.source_root:
            abwp_source, lut_source = read_sources(args.source_root)
        else:
            with tempfile.TemporaryDirectory(prefix="epl-air-") as directory:
                root = export_sources(args.swf, args.ffdec_jar, Path(directory))
                abwp_source, lut_source = read_sources(root)
        evidence = evidence_from_sources(abwp_source, lut_source)
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        parser.error(str(error))
    print(json.dumps({
        "swf": str(args.swf),
        "evidence": evidence,
        "evidence_level": "decompiled Epson Print Layout ActionScript frontend",
        "limitation": "This describes the app-to-NativeEngine request, not ESC/P-R bytes or a print path.",
    }, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
