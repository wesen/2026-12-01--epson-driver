#!/usr/bin/env python3
"""Read Epson's installed ARM64 CMY setters without running the print filter.

This reports the native ESC/Page S04 color-control parameter selected by each
macOS CMY setting.  It only copies a Mach-O slice into a temporary directory
for disassembly; it never creates a CUPS queue or contacts a printer.
"""
from __future__ import annotations

import argparse
import json
import plistlib
import re
import shutil
import subprocess
import tempfile
from pathlib import Path


DEFAULT_LIBRARY = Path(
    "/Library/Printers/EPSON/InkjetPrinter2/Libraries/ESCPLib.framework/"
    "Versions/A/ESCPLib"
)
DEFAULT_TICKET = Path(
    "/Library/Printers/EPSON/InkjetPrinter2/Libraries/EPConvertManager.framework/"
    "Versions/A/Resources/PrintingDataToDisplayInfo.plist"
)
SETTERS = {
    "cyan": ("EPIJ_Cyan", "Cyan", "__ZN26CESCPageS04SetColorControl12SetRStrengthEv"),
    "magenta": ("EPIJ_Mage", "Magenta", "__ZN26CESCPageS04SetColorControl12SetGStrengthEv"),
    "yellow": ("EPIJ_Yell", "Yellow", "__ZN26CESCPageS04SetColorControl12SetBStrengthEv"),
}


def function_body(disassembly: str, symbol: str) -> str:
    match = re.search(rf"^{re.escape(symbol)}:\n(.*?)(?=^\S.*:\n|\Z)", disassembly, re.MULTILINE | re.DOTALL)
    if match is None:
        raise ValueError(f"setter symbol not found in ARM64 disassembly: {symbol}")
    return match.group(0)


def setter_evidence(disassembly: str, symbol: str) -> tuple[str, int, bool]:
    body = function_body(disassembly, symbol)
    setting = re.search(r'Objc cfstring ref: @"([^"]+)"', body)
    parameter = re.search(r"mov\tw1, #0x([0-9a-f]+)", body)
    if setting is None or parameter is None:
        raise ValueError(f"incomplete setter evidence for {symbol}")
    return setting.group(1), int(parameter.group(1), 16), "\tneg\tw8, w8" in body


def ticket_evidence(ticket_path: Path, option: str) -> dict[str, int]:
    with ticket_path.open("rb") as stream:
        ticket = plistlib.load(stream)
    entry = ticket["IDInfo"][option]
    option_map = entry["OptionID"][option]
    return {
        "item_id": entry["ItemID"],
        "byte_length": entry["ByteLength"],
        "base": option_map["0_Base"],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--library", type=Path, default=DEFAULT_LIBRARY)
    parser.add_argument("--ticket", type=Path, default=DEFAULT_TICKET)
    parser.add_argument("--llvm-objdump", default="/opt/homebrew/opt/llvm/bin/llvm-objdump")
    args = parser.parse_args()
    if not args.library.is_file() or not args.ticket.is_file():
        parser.error("installed Epson library or ticket plist is unavailable")
    if not Path(args.llvm_objdump).is_file() and shutil.which(args.llvm_objdump) is None:
        parser.error("llvm-objdump is unavailable; pass --llvm-objdump PATH")

    with tempfile.TemporaryDirectory(prefix="epson-cmy-static-") as temporary:
        arm64 = Path(temporary) / "ESCPLib.arm64"
        subprocess.run(["lipo", str(args.library), "-thin", "arm64", "-output", str(arm64)], check=True)
        disassembly = subprocess.run(
            [args.llvm_objdump, "--macho", "--arch=arm64", "--disassemble", str(arm64)],
            check=True,
            text=True,
            stdout=subprocess.PIPE,
        ).stdout

    controls = {}
    for name, (option, expected_setting, symbol) in SETTERS.items():
        setting, parameter_id, negates_low_byte = setter_evidence(disassembly, symbol)
        if setting != expected_setting:
            raise ValueError(f"{symbol} reads {setting!r}, expected {expected_setting!r}")
        controls[name] = {
            "ppd_option": option,
            "private_setting": setting,
            "escpage_s04_parameter_id": parameter_id,
            "serializer_transform": "(-slider) mod 256" if negates_low_byte else "unrecognized",
            "ticket": ticket_evidence(args.ticket, option),
        }
    print(json.dumps({"controls": controls, "evidence_level": "static installed-driver analysis"}, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
