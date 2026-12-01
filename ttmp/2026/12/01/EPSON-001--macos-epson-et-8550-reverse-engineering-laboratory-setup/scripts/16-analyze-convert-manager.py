#!/usr/bin/env python3
"""Locate Epson's private CopyMode synthesis path without executing a filter.

This is a read-only static analysis helper for the installed arm64 Epson 13.51
EPConvertManager framework.  It verifies the symbol addresses and extracts
the small disassembly regions which show that the framework, rather than CUPS,
creates the typed ``CopyMode`` value consumed by rastertoescpII.
"""

from __future__ import annotations

import argparse
import pathlib
import re
import subprocess
import sys


DEFAULT_FRAMEWORK = pathlib.Path(
    "/Library/Printers/EPSON/InkjetPrinter2/Libraries/EPConvertManager.framework/"
    "Versions/A/EPConvertManager"
)
EXPECTED_SYMBOLS = {
    "CERCMGetFilterParameter::OnOperation()": "000000000002866c",
    "CERCMCopyMode::OnConvertCopySetting(CERCMFilterParameter*)": "000000000003ccb0",
    "CERCMRasterToESCPFilterConvertManagerSystem::UpdateCopyMode(CERCMFilterParameter*)": "000000000004293c",
    "SendMessageToConvertManager": "0000000000028924",
}
REQUIRED_MARKERS = {
    "CERCMGetFilterParameter::OnOperation()": (
        "_CFDictionaryCreateCopy",
        "GetCUPSPrintingDataRef",
    ),
    "CERCMCopyMode::OnConvertCopySetting(CERCMFilterParameter*)": (
        'Objc cfstring ref: @"CopyMode"',
        "CCFMutableDictionary8SetValueEPKvx",
    ),
    "CERCMRasterToESCPFilterConvertManagerSystem::UpdateCopyMode(CERCMFilterParameter*)": (
        'Objc cfstring ref: @"CopyMode"',
        "mov\tw2, #0x3",
    ),
}


def run(argv: list[str]) -> str:
    return subprocess.run(argv, check=True, text=True, capture_output=True).stdout


def function_slice(disassembly: str, function: str) -> str:
    label = f"__Z{function}:" if function.startswith("N") else None
    # The demangled function heading is unavailable as a direct search key in
    # Mach-O output, so derive slices from the known arm64 entry addresses.
    address = int(EXPECTED_SYMBOLS[function], 16)
    next_addresses = sorted(
        int(value, 16) for value in EXPECTED_SYMBOLS.values() if int(value, 16) > address
    )
    limit = next_addresses[0] if next_addresses else address + 0x400
    lines = []
    active = False
    for line in disassembly.splitlines():
        match = re.match(r"\s*([0-9a-f]+):", line)
        if match:
            current = int(match.group(1), 16)
            if current == address:
                active = True
            elif active and current >= limit:
                break
        if active:
            lines.append(line)
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--framework", type=pathlib.Path, default=DEFAULT_FRAMEWORK)
    parser.add_argument("--llvm-objdump", default="/opt/homebrew/opt/llvm/bin/llvm-objdump")
    args = parser.parse_args()

    if not args.framework.is_file():
        parser.error(f"framework not found: {args.framework}")
    if not pathlib.Path(args.llvm_objdump).is_file():
        parser.error(f"llvm-objdump not found: {args.llvm_objdump}")

    nm = run(["nm", "-arch", "arm64", "-nm", str(args.framework)])
    demangled = run(["c++filt"],) if False else ""
    # c++filt is a filter, not an argument-taking decoder on macOS.
    decoded = subprocess.run(["c++filt"], input=nm, check=True, text=True, capture_output=True).stdout
    for symbol, address in EXPECTED_SYMBOLS.items():
        if address not in decoded or symbol not in decoded:
            raise RuntimeError(f"expected symbol changed or is absent: {symbol} at {address}")

    disassembly = run(
        [args.llvm_objdump, "--macho", "--arch=arm64", "--disassemble", "--demangle", str(args.framework)]
    )
    print(f"framework: {args.framework}")
    print("architecture: arm64")
    print("status: symbols and static conversion markers verified")
    print()
    print("CopyMode generation:")
    print("  producer: CERCMCopyMode::OnConvertCopySetting")
    print("  representation: signed 64-bit value (CCFMutableDictionary::SetValue(..., long long))")
    print("  inputs: HardwareOption, paper/cut mode, PMCopies, PMCopyCollate, printer gestalt")
    print("  later adjustment: raster converter can force CopyMode=3 for uncollated hardware-copy jobs")
    print()
    print("Filter-parameter handoff:")
    print("  CERCMGetFilterParameter copies the converter's CUPS printing-data dictionary.")
    print("  Therefore a literal CUPS CopyMode token is not the authoritative source.")
    print()
    for function, markers in REQUIRED_MARKERS.items():
        region = function_slice(disassembly, function)
        missing = [marker for marker in markers if marker not in region]
        if missing:
            raise RuntimeError(f"missing expected marker(s) in {function}: {', '.join(missing)}")
        print(f"verified: {function} ({EXPECTED_SYMBOLS[function]})")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (subprocess.CalledProcessError, RuntimeError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        raise SystemExit(1)
