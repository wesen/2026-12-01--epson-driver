#!/usr/bin/env python3
"""Read-only verifier for Epson Print Layout's ET-8550 APF backend.

The PPD identifies the APF framework selected for this printer.  This script
checks that metadata and the public Photo API without loading the framework,
creating an APF cache, running image enhancement, or contacting a printer.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
from pathlib import Path


DEFAULT_PPD = Path("/etc/cups/ppd/EPSON_ET_8550_Series.ppd")
DEFAULT_FRAMEWORK = Path(
    "/Library/Printers/EPSON/InkjetPrinter2/APF/ECXVp.framework/Versions/A/ECXVp"
)
METADATA = re.compile(r'^\*(EPIJAPF(?:Version|FrameworkName)):\s+"([^"]+)"\s*$', re.MULTILINE)
REQUIRED_PHOTO_EXPORTS = (
    "_PhotoCreate", "_PhotoCreateJob", "_PhotoInit", "_PhotoSrcAdd",
    "_PhotoDoSamp", "_PhotoDoEnhance", "_PhotoDestGet", "_PhotoDestroy",
)


def ppd_apf_metadata(text: str) -> dict[str, str]:
    """Return APF fields published by an Epson PPD, if present."""
    result = dict(METADATA.findall(text))
    missing = {"EPIJAPFVersion", "EPIJAPFFrameworkName"} - result.keys()
    if missing:
        raise ValueError(f"PPD lacks APF metadata: {sorted(missing)!r}")
    return result


def framework_evidence(symbols: str) -> dict[str, object]:
    """Check only the exported processing lifecycle, not its private ABI."""
    missing = [symbol for symbol in REQUIRED_PHOTO_EXPORTS if symbol not in symbols]
    if missing:
        raise ValueError(f"APF framework lacks expected Photo exports: {missing!r}")
    return {
        "photo_api_lifecycle_exported": True,
        "lifecycle": [symbol.removeprefix("_Photo") for symbol in REQUIRED_PHOTO_EXPORTS],
        "limitation": "export names establish a local photo-processing API, not its argument ABI or a portable algorithm",
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ppd", type=Path, default=DEFAULT_PPD)
    parser.add_argument("--framework", type=Path, default=DEFAULT_FRAMEWORK)
    parser.add_argument("--nm", default="nm")
    args = parser.parse_args()
    try:
        metadata = ppd_apf_metadata(args.ppd.read_text(encoding="latin-1"))
        if not args.framework.is_file():
            raise ValueError(f"APF framework is unavailable: {args.framework}")
        symbols = subprocess.run([args.nm, "-gU", str(args.framework)], check=True, text=True,
                                 stdout=subprocess.PIPE).stdout
        evidence = framework_evidence(symbols)
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        parser.error(str(error))
    print(json.dumps({
        "ppd": str(args.ppd), "framework": str(args.framework),
        "ppd_apf_metadata": metadata, "framework_evidence": evidence,
        "evidence_level": "static PPD and public-framework inspection",
    }, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
