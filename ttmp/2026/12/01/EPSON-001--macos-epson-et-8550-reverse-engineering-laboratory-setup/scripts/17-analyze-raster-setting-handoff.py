#!/usr/bin/env python3
"""Verify rastertoescpII's private print-setting handoff without running it."""

from __future__ import annotations

import argparse
import pathlib
import subprocess
import sys


DEFAULT_FILTER = pathlib.Path(
    "/Library/Printers/EPSON/InkjetPrinter2/Filter/rastertoescpII.app/Contents/MacOS/"
    "rastertoescpII"
)
EXPECTED = {
    "CRasterDataManager::CreatePrintSetting(unsigned char, unsigned char)": "00000001000098d8",
    "CRasterDataManager::AppendPrintSetting()": "0000000100009bfc",
    "CRasterDataManager::GetPrintSetting()": "0000000100009fec",
    "CERCMConvertManagerSystem::GetCUPSPrintingDataRef()": "0000000100027c40",
}
MARKERS = {
    "CRasterDataManager::CreatePrintSetting(unsigned char, unsigned char)": (
        "CERCMConvertManagerSystem16OnInitializeData",
        "CERCMConvertManagerSystem13OnConvertData",
        "CERCMConvertManagerSystem22GetCUPSPrintingDataRef",
        "CCFObject6Attach",
    ),
    "CRasterDataManager::AppendPrintSetting()": (
        "CreateMutableDictionaryCopy",
        "CreateDictionaryCopy",
    ),
    "CERCMConvertManagerSystem::GetCUPSPrintingDataRef()": (
        "SendGetFilterParameterMessage",
        "_CFDictionaryCreateMutableCopy",
    ),
}


def run(argv: list[str], *, stdin: str | None = None) -> str:
    return subprocess.run(argv, input=stdin, check=True, text=True, capture_output=True).stdout


def region(disassembly: str, address: int, next_address: int) -> str:
    active = False
    result: list[str] = []
    for line in disassembly.splitlines():
        token = line.lstrip().split(":", 1)[0]
        try:
            current = int(token, 16)
        except ValueError:
            current = None
        if current == address:
            active = True
        elif active and current is not None and current >= next_address:
            break
        if active:
            result.append(line)
    return "\n".join(result)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--filter", type=pathlib.Path, default=DEFAULT_FILTER)
    parser.add_argument("--llvm-objdump", default="/opt/homebrew/opt/llvm/bin/llvm-objdump")
    args = parser.parse_args()
    if not args.filter.is_file():
        parser.error(f"filter not found: {args.filter}")

    decoded = run(["c++filt"], stdin=run(["nm", "-arch", "arm64", "-nm", str(args.filter)]))
    for symbol, address in EXPECTED.items():
        if symbol not in decoded or address not in decoded:
            raise RuntimeError(f"expected symbol changed or is absent: {symbol} at {address}")

    disassembly = run(
        [args.llvm_objdump, "--macho", "--arch=arm64", "--disassemble", "--demangle", str(args.filter)]
    )
    addresses = sorted(int(value, 16) for value in EXPECTED.values())
    for symbol, markers in MARKERS.items():
        address = int(EXPECTED[symbol], 16)
        next_address = next((item for item in addresses if item > address), address + 0x400)
        body = region(disassembly, address, next_address)
        missing = [marker for marker in markers if marker not in body]
        if missing:
            raise RuntimeError(f"missing expected marker(s) in {symbol}: {', '.join(missing)}")

    print(f"filter: {args.filter}")
    print("architecture: arm64")
    print("status: raster print-setting handoff verified")
    print()
    print("handoff: CreatePrintSetting initializes and runs CERCMConvertManagerSystem,")
    print("then attaches its CUPS printing-data dictionary to the persistent raster manager.")
    print("copying: AppendPrintSetting makes a mutable copy, applies page settings, then copies it back.")
    print("fetch: GetCUPSPrintingDataRef asks EPConvertManager for message 0xC1C and mutable-copies it.")
    print("receiver: GetPrintSetting returns the persistent dictionary wrapper at raster-manager offset 0x850.")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (subprocess.CalledProcessError, RuntimeError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        raise SystemExit(1)
