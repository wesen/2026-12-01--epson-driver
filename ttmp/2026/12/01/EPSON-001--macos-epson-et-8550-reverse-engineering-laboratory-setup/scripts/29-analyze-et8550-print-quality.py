#!/usr/bin/env python3
"""Verify selected ET-8550 ``q-setq`` setters in Epson's installed ARM64 library.

This read-only verifier extracts the ARM64 slice to a temporary directory,
disassembles it, and checks the setting names, parameter IDs, and byte-width
instructions used by ``CESCPRPrintQuality``.  It never invokes a filter,
creates a queue, or contacts a printer.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path


DEFAULT_LIBRARY = Path(
    "/Library/Printers/EPSON/InkjetPrinter2/Libraries/ESCPLib.framework/"
    "Versions/A/ESCPLib"
)

SETTERS = {
    "media_type": {
        "symbol": "__ZN18CESCPRPrintQuality14SetMediaTypeIDEv",
        "settings": ("MediaID", "PaperSizeID"),
        "parameter_id": 10,
        "payload_offset": 0,
        "encoding": "u8",
        "required": (
            "__ZN25CMICommandMediaDictionary19GetMICommandMediaIDEiiPi",
            "ldurb\tw2,",
        ),
    },
    "print_quality": {
        "symbol": "__ZN18CESCPRPrintQuality15SetPrintQualityEv",
        "settings": ("PrintQuality",),
        "parameter_id": 11,
        "payload_offset": 1,
        "encoding": "u8",
        "required": ("ldrb\tw2,",),
    },
    "color_mono": {
        "symbol": "__ZN18CESCPRPrintQuality8SetColorEv",
        "settings": ("ColorID",),
        "parameter_id": 12,
        "payload_offset": 2,
        "encoding": "u8",
        "required": ("cbz\tw8,", "cmp\tw8, #0x3", "mov\tw2, #0x0", "mov\tw2, #0x1"),
    },
    "color_plane": {
        "symbol": "__ZN18CESCPRPrintQuality13SetColorPlaneEv",
        "settings": ("ColorID", "RasterCompressType"),
        "parameter_id": 16,
        "payload_offset": 6,
        "encoding": "u8",
        "required": ("and\tw2, w8, #0xff",),
    },
    "palette_size": {
        "symbol": "__ZN18CESCPRPrintQuality14SetPaletteSizeEv",
        "settings": (),
        "parameter_id": 17,
        "payload_offset": 7,
        "encoding": "u16be",
        "required": ("mov\tw2, #0x0",),
    },
}


def function_body(disassembly: str, symbol: str) -> str:
    match = re.search(
        rf"^{re.escape(symbol)}:\n(.*?)(?=^\S.*:\n|\Z)",
        disassembly,
        re.MULTILINE | re.DOTALL,
    )
    if match is None:
        raise ValueError(f"setter symbol not found in ARM64 disassembly: {symbol}")
    return match.group(0)


def setter_evidence(disassembly: str, definition: dict[str, object]) -> dict[str, object]:
    """Validate one setter and return only its public recovered layout."""
    body = function_body(disassembly, str(definition["symbol"]))
    found_settings = tuple(re.findall(r'Objc cfstring ref: @"([^"]+)"', body))
    if found_settings != definition["settings"]:
        raise ValueError(
            f"{definition['symbol']} reads {found_settings!r}, "
            f"expected {definition['settings']!r}"
        )
    parameter = re.search(r"mov\tw1, #0x([0-9a-f]+)", body)
    if parameter is None or int(parameter.group(1), 16) != definition["parameter_id"]:
        raise ValueError(f"{definition['symbol']} uses a different parameter ID")
    missing = [needle for needle in definition["required"] if needle not in body]
    if missing:
        raise ValueError(f"incomplete setter evidence for {definition['symbol']}: {missing!r}")
    return {
        key: value
        for key, value in definition.items()
        if key not in {"symbol", "required"}
    }


def disassemble_arm64(library: Path, objdump: str) -> str:
    if not library.is_file():
        raise ValueError(f"installed Epson library is unavailable: {library}")
    if not Path(objdump).is_file() and shutil.which(objdump) is None:
        raise ValueError("llvm-objdump is unavailable; pass --llvm-objdump PATH")
    with tempfile.TemporaryDirectory(prefix="epson-print-quality-static-") as temporary:
        arm64 = Path(temporary) / "ESCPLib.arm64"
        subprocess.run(["lipo", str(library), "-thin", "arm64", "-output", str(arm64)], check=True)
        return subprocess.run(
            [objdump, "--macho", "--arch=arm64", "--disassemble", str(arm64)],
            check=True,
            text=True,
            stdout=subprocess.PIPE,
        ).stdout


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--library", type=Path, default=DEFAULT_LIBRARY)
    parser.add_argument("--llvm-objdump", default="/opt/homebrew/opt/llvm/bin/llvm-objdump")
    args = parser.parse_args()
    try:
        disassembly = disassemble_arm64(args.library, args.llvm_objdump)
        fields = {
            name: setter_evidence(disassembly, definition)
            for name, definition in SETTERS.items()
        }
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        parser.error(str(error))
    print(json.dumps({
        "frame": "ESC q 09 00 00 00 setq",
        "fields": fields,
        "evidence_level": "static installed-driver analysis",
    }, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
