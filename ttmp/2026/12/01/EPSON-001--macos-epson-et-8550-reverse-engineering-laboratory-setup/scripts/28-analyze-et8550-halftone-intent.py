#!/usr/bin/env python3
"""Report selected ET-8550 product tables for p-setq and q-setq fields.

This is a read-only static analysis of Epson's installed ET-8550 PPD and
machine-bundle ``ConvertTable.xml``.  The output deliberately separates PPD
choice labels from the internal conditions used by the product's ``HT_Intent``
table: the installed files establish both facts, but do not by themselves prove
which application action supplied each internal condition.
"""

from __future__ import annotations

import argparse
import gzip
import json
import plistlib
import re
from pathlib import Path


DEFAULT_PPD = Path("/Library/Printers/PPDs/Contents/Resources/EPSON ET-8550 Series.gz")
DEFAULT_TABLE = Path(
    "/Library/Printers/EPSON/InkjetPrinter2/Machine/EP20C0605W.data/"
    "Contents/Resources/ConvertTable.xml"
)
DEFAULT_DISPLAY_INFO = Path(
    "/Library/Printers/EPSON/InkjetPrinter2/Libraries/EPConvertManager.framework/"
    "Versions/A/Resources/PrintingDataToDisplayInfo.plist"
)
COLOR_OPTIONS = ("EPIJ_CMat", "EPIJ_CCor", "EPIJ_Gamm", "EPIJ_UEpL", "EPIJ_ERGB", "EPIJ_IkDt")
PRINTING_OPTIONS = ("EPIJ_Medi", "EPIJ_Qual", "EPIJ_Ink_")


def ppd_choices(ppd: str, option: str) -> dict[str, str]:
    """Return the numeric choices and English labels declared for one PPD UI."""
    choices: dict[str, str] = {}
    pattern = re.compile(rf"^\*{re.escape(option)}\s+(\S+)/(.*?):\s*\"\"\s*$", re.MULTILINE)
    for value, label in pattern.findall(ppd):
        choices[value] = label.replace("<2E>", ".")
    return choices


def halftone_rules(table: dict[object, object]) -> list[dict[str, object]]:
    try:
        entries = table["HT_Intent"]["ConvertTable"]  # type: ignore[index]
    except (KeyError, TypeError) as error:
        raise ValueError("HT_Intent.ConvertTable is missing from the machine ConvertTable") from error
    if not isinstance(entries, list):
        raise ValueError("HT_Intent.ConvertTable is not a list")
    rules = []
    for index, entry in enumerate(entries):
        if not isinstance(entry, dict):
            continue
        matching = entry.get("MatchingParam")
        set_params = entry.get("ConvertParam", {}).get("SetParam") if isinstance(entry.get("ConvertParam"), dict) else None
        if not isinstance(matching, dict) or not isinstance(set_params, dict):
            continue
        if not ({"HalftoneIntent", "HalftoneGamma"} & set(set_params)):
            continue
        rules.append({
            "index": index,
            "when": dict(sorted(matching.items())),
            "sets": {key: set_params[key] for key in ("HalftoneIntent", "HalftoneGamma", "HalftoneIntent2", "OSCmmType") if key in set_params},
        })
    return rules


def printing_mode_rules(table: dict[object, object]) -> list[dict[str, object]]:
    """Extract the selected product's internal quality-byte conversion rules.

    Epson's table maps internal ``MediaID``, ``QualityID``, and ``ColorID`` to
    a q-setq ``PrintQuality`` byte.  It does not establish whether a PPD
    choice reaches those internal values without another conversion step.
    """
    try:
        entries = table["PrintingMode"]["ConvertTable"]  # type: ignore[index]
    except (KeyError, TypeError) as error:
        raise ValueError("PrintingMode.ConvertTable is missing from the machine ConvertTable") from error
    if not isinstance(entries, list):
        raise ValueError("PrintingMode.ConvertTable is not a list")
    rules = []
    for index, entry in enumerate(entries):
        if not isinstance(entry, dict):
            continue
        matching = entry.get("MatchingParam")
        converted = entry.get("ConvertParam")
        set_params = converted.get("SetParam") if isinstance(converted, dict) else None
        if not isinstance(matching, dict) or not isinstance(set_params, dict):
            continue
        if "PrintQuality" not in set_params:
            continue
        rules.append({
            "index": index,
            "when": {
                key: matching[key]
                for key in ("MediaID", "QualityID", "ColorID")
                if key in matching
            },
            "sets": {
                key: set_params[key]
                for key in ("PrintQuality", "HighSpeed", "NonSkew")
                if key in set_params
            },
        })
    return rules


def color_control_ticket(display_info: dict[object, object]) -> dict[str, object]:
    """Extract the direct PPD-value-to-``@ColorControl`` ticket mapping."""
    try:
        entry = display_info["IDInfo"]["@ColorControl"]  # type: ignore[index]
        option_id = entry["OptionID"]  # type: ignore[index]
    except (KeyError, TypeError) as error:
        raise ValueError("IDInfo.@ColorControl.OptionID is missing from display info") from error
    if not isinstance(entry, dict) or not isinstance(option_id, dict):
        raise ValueError("IDInfo.@ColorControl has an invalid shape")
    return {
        "item_id": entry.get("ItemID"), "byte_length": entry.get("ByteLength"),
        "ppd_value_to_ticket_value": {
            option: dict(sorted(values.items())) for option, values in sorted(option_id.items())
            if option in {"EPIJ_CMat", "EPIJ_CCor"} and isinstance(values, dict)
        },
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ppd", type=Path, default=DEFAULT_PPD)
    parser.add_argument("--convert-table", type=Path, default=DEFAULT_TABLE)
    parser.add_argument("--display-info", type=Path, default=DEFAULT_DISPLAY_INFO)
    args = parser.parse_args()
    try:
        with gzip.open(args.ppd, "rt", encoding="latin-1") as stream:
            ppd = stream.read()
        with args.convert_table.open("rb") as stream:
            table = plistlib.load(stream)
        with args.display_info.open("rb") as stream:
            display_info = plistlib.load(stream)
        rules = halftone_rules(table)
    except (OSError, plistlib.InvalidFileException, ValueError) as error:
        parser.error(str(error))
    print(json.dumps({
        "evidence_level": "static selected-product configuration",
        "machine_convert_table": str(args.convert_table),
        "color_control_ticket": color_control_ticket(display_info),
        "ppd_color_controls": {option: ppd_choices(ppd, option) for option in COLOR_OPTIONS},
        "ppd_printing_controls": {option: ppd_choices(ppd, option) for option in PRINTING_OPTIONS},
        "halftone_rules": rules,
        "printing_mode_rules": printing_mode_rules(table),
        "interpretation": (
            "Rules map internal matching conditions to p-setq HalftoneIntent and "
            "HalftoneGamma or q-setq PrintQuality values. PPD labels are reported "
            "separately; application choice-to-condition mapping requires an "
            "additional trace or capture."
        ),
    }, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
