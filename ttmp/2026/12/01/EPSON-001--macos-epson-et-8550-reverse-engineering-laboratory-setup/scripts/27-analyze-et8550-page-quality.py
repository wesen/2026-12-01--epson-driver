#!/usr/bin/env python3
"""Verify selected ET-8550 p-setq setters in Epson's installed ARM64 library.

The script is read-only: it copies the ARM64 slice to a temporary directory
for disassembly and prints the recovered private-setting-to-wire map.  It does
not invoke the filter, create a queue, or contact a printer.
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
    "lut": {
        "symbol": "__ZN17CESCPRPageQuality6SetLUTEv",
        "setting": "HalftoneIntent", "parameter_id": 12,
        "payload_offset": 2, "encoding": "u8", "load": "ldrb",
    },
    "gamma_correct": {
        "symbol": "__ZN17CESCPRPageQuality15SetGammaCorrectEv",
        "setting": "HalftoneGamma", "parameter_id": 13,
        "payload_offset": 3, "encoding": "u16be", "load": "ldrh",
    },
    "print_duty": {
        "symbol": "__ZN17CESCPRPageQuality12SetPrintDutyEv",
        "setting": "PrintDensity", "parameter_id": 15,
        "payload_offset": 5, "encoding": "i8", "load": "ldrsb",
    },
}


def function_body(disassembly: str, symbol: str) -> str:
    match = re.search(
        rf"^{re.escape(symbol)}:\n(.*?)(?=^\S.*:\n|\Z)",
        disassembly, re.MULTILINE | re.DOTALL,
    )
    if match is None:
        raise ValueError(f"setter symbol not found in ARM64 disassembly: {symbol}")
    return match.group(0)


def setter_evidence(disassembly: str, definition: dict[str, object]) -> dict[str, object]:
    body = function_body(disassembly, str(definition["symbol"]))
    setting = re.search(r'Objc cfstring ref: @"([^"]+)"', body)
    parameter = re.search(r"mov\tw1, #0x([0-9a-f]+)", body)
    load = str(definition["load"])
    if setting is None or parameter is None or f"\t{load}\tw2," not in body:
        raise ValueError(f"incomplete setter evidence for {definition['symbol']}")
    if setting.group(1) != definition["setting"]:
        raise ValueError(f"{definition['symbol']} reads {setting.group(1)!r}")
    if int(parameter.group(1), 16) != definition["parameter_id"]:
        raise ValueError(f"{definition['symbol']} uses a different parameter ID")
    return {key: value for key, value in definition.items() if key not in {"symbol", "load"}}


def disassemble_arm64(library: Path, objdump: str) -> str:
    if not library.is_file():
        raise ValueError(f"installed Epson library is unavailable: {library}")
    if not Path(objdump).is_file() and shutil.which(objdump) is None:
        raise ValueError("llvm-objdump is unavailable; pass --llvm-objdump PATH")
    with tempfile.TemporaryDirectory(prefix="epson-page-quality-static-") as temporary:
        arm64 = Path(temporary) / "ESCPLib.arm64"
        subprocess.run(["lipo", str(library), "-thin", "arm64", "-output", str(arm64)], check=True)
        return subprocess.run(
            [objdump, "--macho", "--arch=arm64", "--disassemble", str(arm64)],
            check=True, text=True, stdout=subprocess.PIPE,
        ).stdout


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--library", type=Path, default=DEFAULT_LIBRARY)
    parser.add_argument("--llvm-objdump", default="/opt/homebrew/opt/llvm/bin/llvm-objdump")
    args = parser.parse_args()
    try:
        disassembly = disassemble_arm64(args.library, args.llvm_objdump)
        fields = {name: setter_evidence(disassembly, definition) for name, definition in SETTERS.items()}
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        parser.error(str(error))
    print(json.dumps({"frame": "ESC p 0c 00 00 00 setq", "fields": fields,
                      "evidence_level": "static installed-driver analysis"}, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
