#!/usr/bin/env python3
"""Report the installed ET-8550 macOS driver's selected command family.

Read-only static analysis: it reads the ET-8550 PPD, its selected machine
bundle's binary plist, and (when available) the ARM64 ESCPLib symbol table.
It neither creates a CUPS queue nor opens a network connection.
"""

from __future__ import annotations

import argparse
import gzip
import json
import plistlib
import re
import shutil
import subprocess
from pathlib import Path


DEFAULT_PPD = Path("/Library/Printers/PPDs/Contents/Resources/EPSON ET-8550 Series.gz")
DEFAULT_MACHINE_ROOT = Path("/Library/Printers/EPSON/InkjetPrinter2/Machine")
DEFAULT_LIBRARY = Path("/Library/Printers/EPSON/InkjetPrinter2/Libraries/ESCPLib.framework/Versions/A/ESCPLib")

# Recovered from CJobManager::InitializeCommandManager in Epson 13.51's ARM64
# ESCPLib.  The function dispatches CommandType 3 to Consumer ESC/P-R Lv5;
# S04 is a distinct CommandType 8 branch.  The script also checks the live
# framework retains the two constructor symbols before reporting this map.
MANAGER_BY_COMMAND_TYPE = {
    3: "CConsumerESCPRLv5CommandManager",
    8: "CESCPageS04CommandManager",
}
ACTIVE_PAGE_QUALITY_SYMBOL = "CConsumerESCPRLv5CommandManager::SendPageQualityCommand()"
ACTIVE_PAGE_QUALITY_CLASS = "CESCPRPageQuality::OnInitialize(CSettingManager*)"


def machine_bundle_from_ppd(ppd: bytes) -> str:
    text = ppd.decode("latin-1")
    match = re.search(r'^\*EPIJMachineBundleName:\s*"([^"]+)"', text, re.MULTILINE)
    if not match:
        raise ValueError("EPIJMachineBundleName is missing from PPD")
    return match.group(1)


def command_type_from_machine_info(info: dict[object, object]) -> int:
    try:
        value = info["CommandInfo"]["CommandType"]  # type: ignore[index]
    except (KeyError, TypeError) as error:
        raise ValueError("CommandInfo.CommandType is missing from machine bundle") from error
    if not isinstance(value, int):
        raise ValueError("CommandInfo.CommandType is not an integer")
    return value


def defined_symbols(library: Path, nm: str) -> str | None:
    executable = shutil.which(nm) if Path(nm).name == nm else nm
    if executable is None or not library.is_file():
        return None
    return subprocess.run([executable, "--demangle", "--defined-only", str(library)], check=True,
                          capture_output=True, text=True).stdout


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ppd", type=Path, default=DEFAULT_PPD)
    parser.add_argument("--machine-root", type=Path, default=DEFAULT_MACHINE_ROOT)
    parser.add_argument("--library", type=Path, default=DEFAULT_LIBRARY)
    parser.add_argument("--llvm-nm", default="/opt/homebrew/opt/llvm/bin/llvm-nm")
    args = parser.parse_args()

    with gzip.open(args.ppd, "rb") as source:
        bundle = machine_bundle_from_ppd(source.read())
    info_path = args.machine_root / bundle / "Contents/Resources/PrinterInfo.xml"
    with info_path.open("rb") as source:
        command_type = command_type_from_machine_info(plistlib.load(source))
    manager = MANAGER_BY_COMMAND_TYPE.get(command_type)
    if manager is None:
        raise SystemExit(f"unmapped CommandType {command_type}; inspect current ESCPLib dispatch before inferring a protocol")

    symbols = defined_symbols(args.library, args.llvm_nm)
    result = {
        "ppd": str(args.ppd),
        "machine_bundle": bundle,
        "machine_info": str(info_path),
        "command_type": command_type,
        "command_manager": manager,
        "s04_selected": manager == "CESCPageS04CommandManager",
        "active_page_quality_path": (
            "CESCPRPageQuality p-setq" if manager == "CConsumerESCPRLv5CommandManager" else None
        ),
        "symbol_evidence": None if symbols is None else {
            "selected_manager_present": f"{manager}::" in symbols,
            "s04_manager_present": "CESCPageS04CommandManager::" in symbols,
            "active_sender_present": ACTIVE_PAGE_QUALITY_SYMBOL in symbols,
            "active_page_quality_present": ACTIVE_PAGE_QUALITY_CLASS in symbols,
        },
    }
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
