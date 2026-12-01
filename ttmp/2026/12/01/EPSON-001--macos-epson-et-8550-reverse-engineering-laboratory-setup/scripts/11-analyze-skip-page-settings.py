#!/usr/bin/env python3
"""Extract the settings read by Epson's skip-page initialization routine.

This is a read-only static analysis helper for the installed rastertoescpII
binary.  It uses the symbol table and LLVM disassembler already present on the
machine; it does not execute the filter or contact the printer.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
from pathlib import Path


DEFAULT_BINARY = Path(
    "/Library/Printers/EPSON/InkjetPrinter2/Filter/"
    "rastertoescpII.app/Contents/MacOS/rastertoescpII"
)
DEFAULT_OBJDUMP = Path("/opt/homebrew/opt/llvm/bin/llvm-objdump")
FUNCTION = "CRasterToESCP::InitializeSkipPageSettings()"
MANGLED_FUNCTION = "__ZN13CRasterToESCP26InitializeSkipPageSettingsEv"


def run(*args: str) -> str:
    return subprocess.run(args, check=True, text=True, capture_output=True).stdout


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--binary", type=Path, default=DEFAULT_BINARY)
    parser.add_argument("--objdump", type=Path, default=DEFAULT_OBJDUMP)
    parser.add_argument(
        "--crash-symbol-offset",
        type=lambda value: int(value, 0),
        default=0x3C,
        help="offset reported for InitializeSkipPageSettings (default: 0x3c)",
    )
    args = parser.parse_args()

    symbols = run("nm", "-nm", str(args.binary))
    match = re.search(
        r"^([0-9a-fA-F]+).*InitializeSkipPageSettings", symbols, re.MULTILINE
    )
    if not match:
        raise SystemExit(f"symbol not found in {args.binary}")
    start = int(match.group(1), 16)

    disassembly = run(
        str(args.objdump), "--macho", "--disassemble", "--demangle", str(args.binary)
    )
    # llvm-objdump's Mach-O mode currently leaves local C++ labels mangled even
    # with --demangle, while still annotating calls and CFString references.
    header = f"{MANGLED_FUNCTION}:"
    try:
        body = disassembly.split(header, 1)[1].split("\n_", 1)[0]
    except IndexError as exc:
        raise SystemExit(f"function disassembly not found: {FUNCTION}") from exc

    instructions: list[dict[str, object]] = []
    keys: list[dict[str, object]] = []
    pending_key: str | None = None
    for line in body.splitlines():
        insn = re.match(
            r"^([0-9a-fA-F]+):\s+(?:[0-9a-fA-F]{2}\s+){4}(.+)$", line
        )
        if not insn:
            continue
        address = int(insn.group(1), 16)
        text = insn.group(2).strip()
        instructions.append({"address": f"0x{address:x}", "offset": address - start, "text": text})
        string_ref = re.search(r'Objc cfstring ref: @"([^"]+)"', text)
        if string_ref:
            pending_key = string_ref.group(1)
        if pending_key and "__ZN13CCFDictionary8GetValue" in text:
            keys.append(
                {
                    "key": pending_key,
                    "call_address": f"0x{address:x}",
                    "return_offset": address + 4 - start,
                }
            )
            pending_key = None

    crash_offset = args.crash_symbol_offset
    matching_key = next(
        (item["key"] for item in keys if item["return_offset"] == crash_offset), None
    )
    result = {
        "binary": str(args.binary),
        "function": FUNCTION,
        "function_address": f"0x{start:x}",
        "crash_symbol_offset": crash_offset,
        "matching_setting_lookup": matching_key,
        "setting_lookups": keys,
        "instructions": instructions,
    }
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
