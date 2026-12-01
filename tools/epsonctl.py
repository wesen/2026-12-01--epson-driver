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


def parse_setting(text: str, options: dict[str, object]) -> tuple[str, str]:
    """Validate one PPD `Option=Value` setting and preserve Epson's value."""
    if "=" not in text:
        raise ValueError(f"setting must be Option=Value: {text}")
    name, value = text.split("=", 1)
    option = options.get(name)
    if not isinstance(option, dict):
        raise ValueError(f"unknown Epson option: {name}")
    choices = option["choices"]
    if value not in {choice["value"] for choice in choices}:
        raise ValueError(f"invalid value for {name}: {value}")
    return name, value


def print_plan(queue: str, input_file: Path, settings: list[str], options: dict[str, object]) -> dict[str, object]:
    if not input_file.is_file():
        raise ValueError(f"input file not found: {input_file}")
    selected = dict(parse_setting(item, options) for item in settings)
    lp_args = ["lp", "-d", queue]
    for name, value in selected.items():
        lp_args.extend(["-o", f"{name}={value}"])
    lp_args.append(str(input_file))
    return {"queue": queue, "input": str(input_file), "settings": selected, "lp_args": lp_args, "submission": "not submitted (dry run)"}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ppd", type=Path, default=DEFAULT_PPD)
    parser.add_argument("--profile-dir", type=Path, default=DEFAULT_PROFILE_DIR)
    parser.add_argument("--pretty", action="store_true", help="indent JSON output")
    parser.add_argument("--queue", default="EPSON_ET_8550_Series", help="target queue used only in a print plan")
    parser.add_argument("--input", type=Path, help="image or document for a print plan; never submitted")
    parser.add_argument("--set", dest="settings", action="append", default=[], metavar="OPTION=VALUE", help="validated Epson PPD setting; repeat as needed")
    parser.add_argument("command", choices=("capabilities", "color", "profiles", "plan"))
    args = parser.parse_args()
    if not args.ppd.is_file():
        parser.error(f"PPD not found: {args.ppd}")

    manifest = parse_ppd(args.ppd)
    if args.command == "profiles":
        output: object = {"profiles": installed_profiles(args.profile_dir)}
    elif args.command == "plan":
        if args.input is None:
            parser.error("plan requires --input")
        try:
            output = print_plan(args.queue, args.input, args.settings, manifest["options"])
        except ValueError as exc:
            parser.error(str(exc))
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
