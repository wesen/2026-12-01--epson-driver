#!/usr/bin/env python3
"""Recover Print Layout's persisted color-mode enum from controlled snapshots.

The script compares four ``picInfo.json`` snapshots made by changing only the
visible Color Settings Type selector in Epson Print Layout, then restoring its
initial selection.  It performs no application automation, printing, ticket
write, or network operation.  The snapshots are caller-provided evidence.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path


COLOR_TYPE_KEY = "JKEY_PAGE_COLOR_TYPE"
CURRENT_SETTINGS_KEY = "JKEY_PRINTER_CURRENTSET"


def read_color_type(path: Path) -> int:
    """Return the persisted page-color enum from one Print Layout snapshot."""
    try:
        document = json.loads(path.read_text())
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError(f"cannot read JSON snapshot {path}: {error}") from error
    if not isinstance(document, dict):
        raise ValueError(f"snapshot {path} is not a JSON object")
    current = document.get(CURRENT_SETTINGS_KEY)
    if not isinstance(current, dict):
        raise ValueError(f"snapshot {path} lacks {CURRENT_SETTINGS_KEY}")
    value = current.get(COLOR_TYPE_KEY)
    if not isinstance(value, int):
        raise ValueError(f"snapshot {path} lacks integer {COLOR_TYPE_KEY}")
    return value


def mode_evidence(printer_manages: int, advanced_bw: int, use_icc: int) -> dict[str, int]:
    """Validate the distinct values observed for Print Layout's three choices."""
    modes = {
        "printer_manages_color": printer_manages,
        "advanced_black_and_white_photo": advanced_bw,
        "use_icc_profile": use_icc,
    }
    if len(set(modes.values())) != len(modes):
        raise ValueError(f"color-mode snapshots are not distinct: {modes!r}")
    return modes


def identical_bytes(before: Path, after: Path) -> bool:
    """Compare two snapshots without claiming why their live UI differed."""
    try:
        return before.read_bytes() == after.read_bytes()
    except OSError as error:
        raise ValueError(f"cannot compare snapshots: {error}") from error


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--printer-manages", type=Path, required=True)
    parser.add_argument("--advanced-bw", type=Path, required=True)
    parser.add_argument("--use-icc", type=Path, required=True)
    parser.add_argument(
        "--restored",
        type=Path,
        help="optional snapshot after restoring Printer Manages Color",
    )
    parser.add_argument(
        "--live-control-before",
        type=Path,
        help="optional snapshot before a single non-persisted live UI control change",
    )
    parser.add_argument(
        "--live-control-after",
        type=Path,
        help="optional snapshot after a single non-persisted live UI control change",
    )
    args = parser.parse_args()
    try:
        modes = mode_evidence(
            read_color_type(args.printer_manages),
            read_color_type(args.advanced_bw),
            read_color_type(args.use_icc),
        )
        restored = None if args.restored is None else read_color_type(args.restored)
        if restored is not None and restored != modes["printer_manages_color"]:
            raise ValueError(
                "restored snapshot does not return to Printer Manages Color: "
                f"{restored!r} != {modes['printer_manages_color']!r}"
            )
        supplied_live_snapshots = (args.live_control_before, args.live_control_after)
        if any(supplied_live_snapshots) and not all(supplied_live_snapshots):
            raise ValueError("supply both --live-control-before and --live-control-after")
        live_control_cache_unchanged = (
            None
            if not all(supplied_live_snapshots)
            else identical_bytes(args.live_control_before, args.live_control_after)
        )
    except ValueError as error:
        parser.error(str(error))
    print(json.dumps({
        "key": COLOR_TYPE_KEY,
        "modes": modes,
        "restoration_verified": restored is not None,
        "live_control_cache_unchanged": live_control_cache_unchanged,
        "evidence_level": "controlled Epson Print Layout UI/cache differential",
        "limitation": (
            "This maps an app-side persisted enum only. It does not establish "
            "a PIC, macOS ticket, ESC/P-R, or physical-print mapping."
        ),
    }, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
