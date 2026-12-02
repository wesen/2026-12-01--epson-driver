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
PHOTO_WRAPPERS = {
    "create": ("_PhotoCreate", "NewCPhotoMan"),
    "source_add": ("_PhotoSrcAdd", "CPMSrcAdd"),
    "sample": ("_PhotoDoSamp", "CPMDoSamp", "HDR_Samp", "HDR_CalcParam"),
    "enhance": ("_PhotoDoEnhance", "CPMDoEnhance"),
    "destination_get": ("_PhotoDestGet", "CPMDestGet"),
    "destroy": ("_PhotoDestroy", "DelCPhotoMan"),
}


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


def function_body(disassembly: str, symbol: str) -> str:
    match = re.search(rf"^{re.escape(symbol)}:\n(.*?)(?=^_[A-Za-z0-9_]+:\n|\Z)", disassembly,
                      re.MULTILINE | re.DOTALL)
    if match is None:
        raise ValueError(f"APF wrapper is absent from disassembly: {symbol}")
    return match.group(0)


def photo_abi_evidence(disassembly: str) -> dict[str, object]:
    """Verify public wrapper roles without claiming the private C struct ABI."""
    missing: dict[str, list[str]] = {}
    for role, required in PHOTO_WRAPPERS.items():
        body = function_body(disassembly, required[0])
        absent = [item for item in required[1:] if item not in body]
        if absent:
            missing[role] = absent
    if missing:
        raise ValueError(f"incomplete APF Photo wrapper evidence: {missing!r}")
    return {
        "manager_creation_is_public": True,
        "source_bitmap_descriptor_and_buffer_are_public": True,
        "sampling_includes_hdr_analysis": True,
        "enhancement_accepts_source_and_destination_bitmaps": True,
        "destination_bitmap_is_retrievable": True,
        "manager_destruction_is_public": True,
        "limitation": "private C struct field layouts, pixel formats, flags, and output ownership remain unrecovered",
    }


def disassemble_x86_64(framework: Path, objdump: str) -> str:
    return subprocess.run([objdump, "--macho", "--arch=x86_64", "--disassemble", str(framework)],
                          check=True, text=True, stdout=subprocess.PIPE).stdout


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ppd", type=Path, default=DEFAULT_PPD)
    parser.add_argument("--framework", type=Path, default=DEFAULT_FRAMEWORK)
    parser.add_argument("--nm", default="nm")
    parser.add_argument("--verify-abi", action="store_true", help="read-only x86_64 wrapper disassembly verification")
    parser.add_argument("--llvm-objdump", default="/opt/homebrew/opt/llvm/bin/llvm-objdump")
    args = parser.parse_args()
    try:
        metadata = ppd_apf_metadata(args.ppd.read_text(encoding="latin-1"))
        if not args.framework.is_file():
            raise ValueError(f"APF framework is unavailable: {args.framework}")
        symbols = subprocess.run([args.nm, "-gU", str(args.framework)], check=True, text=True,
                                 stdout=subprocess.PIPE).stdout
        evidence = framework_evidence(symbols)
        abi = photo_abi_evidence(disassemble_x86_64(args.framework, args.llvm_objdump)) if args.verify_abi else None
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        parser.error(str(error))
    print(json.dumps({
        "ppd": str(args.ppd), "framework": str(args.framework),
        "ppd_apf_metadata": metadata, "framework_evidence": evidence, "photo_abi_evidence": abi,
        "evidence_level": "static PPD and public-framework inspection",
    }, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
