#!/usr/bin/env python3
"""Inspect ET-8550 vendor capabilities without submitting a print job.

The Epson macOS PPD contains the canonical integer values used by the vendor
filter.  This utility exposes those choices as JSON so a future renderer and
submitter can validate settings before it hands work to CUPS.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import OrderedDict
from pathlib import Path


DEFAULT_PPD = Path("/etc/cups/ppd/EPSON_ET_8550_Series.ppd")
DEFAULT_PROFILE_DIR = Path("/Library/Printers/EPSON/InkjetPrinter2/ICCProfiles")
OPEN_UI = re.compile(r"^\*OpenUI \*(?P<name>[^/]+)/(?P<label>.+): (?P<kind>\S+)$")
DEFAULT = re.compile(r"^\*Default(?P<name>[^:]+): (?P<value>.+)$")


def parse_ppd(path: Path) -> dict[str, object]:
    """Return vendor options and choices while ignoring localized duplicates."""
    options: OrderedDict[str, dict[str, object]] = OrderedDict()
    for line in path.read_text(encoding="latin-1").splitlines():
        opened = OPEN_UI.match(line)
        if opened:
            name = opened["name"]
            options[name] = {"label": opened["label"], "kind": opened["kind"], "default": None, "choices": []}
            continue
        default = DEFAULT.match(line)
        if default and default["name"] in options:
            options[default["name"]]["default"] = default["value"]
            continue
        if not line.startswith("*") or "." in line.split(" ", 1)[0]:
            continue
        for name, option in options.items():
            prefix = f"*{name} "
            if line.startswith(prefix):
                rest = line[len(prefix):]
                if "/" not in rest or not rest.endswith(': ""'):
                    break
                value, label = rest[:-4].split("/", 1)
                option["choices"].append({"value": value, "label": label})
                break
    return {"ppd": str(path), "options": options}


def installed_profiles(directory: Path) -> list[str]:
    if not directory.is_dir():
        return []
    return sorted(str(path) for path in directory.rglob("*.icc") if "ET-8550" in path.name)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ppd", type=Path, default=DEFAULT_PPD)
    parser.add_argument("--profile-dir", type=Path, default=DEFAULT_PROFILE_DIR)
    parser.add_argument("--pretty", action="store_true", help="indent JSON output")
    parser.add_argument("command", choices=("capabilities", "color", "profiles"))
    args = parser.parse_args()
    if not args.ppd.is_file():
        parser.error(f"PPD not found: {args.ppd}")

    manifest = parse_ppd(args.ppd)
    if args.command == "profiles":
        output: object = {"profiles": installed_profiles(args.profile_dir)}
    elif args.command == "color":
        wanted = {"EPIJ_Ink_", "EPIJ_CMat", "EPIJ_CCor", "EPIJ_Gamm", "EPIJ_Brit", "EPIJ_Cont", "EPIJ_Satu", "EPIJ_Cyan", "EPIJ_Mage", "EPIJ_Yell", "EPIJ_ShTo", "EPIJ_HiTo", "EPIJ_OSColMat"}
        output = {"ppd": manifest["ppd"], "options": {key: value for key, value in manifest["options"].items() if key in wanted}, "profiles": installed_profiles(args.profile_dir)}
    else:
        output = manifest
    json.dump(output, sys.stdout, indent=2 if args.pretty else None, sort_keys=False)
    print()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
