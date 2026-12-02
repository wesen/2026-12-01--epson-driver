#!/usr/bin/env python3
"""Query Epson Print Layout's non-printing capability handler.

The installed NativeEngine accepts URL-encoded, comma-delimited commands on
stdin.  This helper deliberately permits exactly ``CreatePrintSettingList``:
the engine handler reads the local Print Layout PIC cache and writes the
resolved setting ranges to a caller-selected JSON file.  It never asks the
engine to render or submit a page.

The result is an application/PIC capability report.  It is not proof that any
setting has reached an ESC/P-R stream; use it to enumerate the settings that a
later capture must map to the selected driver's wire protocol.
"""

from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path
from urllib.parse import quote, unquote


COMMAND = "CreatePrintSettingList"
DEFAULT_ENGINE = Path(
    "/Applications/Epson Software/Epson Print Layout.app/Contents/Resources/"
    "NativeApps/Mac/NativeEngine.app/Contents/MacOS/NativeEngine"
)
DEFAULT_PIC_FOLDER = (
    Path.home()
    / "Library/Application Support/com.epson.printlayout/Local Store/picStrage"
)


def load_pic_info(pic_folder: Path) -> dict[str, object]:
    """Load the persisted Print Layout setting selected as query input."""
    path = pic_folder / "picInfo.json"
    try:
        data = json.loads(path.read_text())
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError(f"cannot read Print Layout cache {path}: {error}") from error
    if not isinstance(data, dict) or not isinstance(data.get("JKEY_PRINTER_CURRENTSET"), dict):
        raise ValueError(f"{path} has no JKEY_PRINTER_CURRENTSET object")
    return data


def build_request(pic_info: dict[str, object], pic_folder: Path, output: Path, resolution: int) -> dict[str, object]:
    """Build the exact input shape verified from NativeEngine's handler."""
    if resolution <= 0:
        raise ValueError("resolution must be a positive integer")
    current = pic_info.get("JKEY_PRINTER_CURRENTSET")
    if not isinstance(current, dict):
        raise ValueError("picInfo lacks a JKEY_PRINTER_CURRENTSET object")
    return {
        "JKEY_PRINTER_CHANGED_PARAM": 0,
        "JKEY_PRINTER_CURRENTSET": current,
        "JKEY_PRINTER_PIC_FOLDER": str(pic_folder),
        "JKEY_PRINTER_TARGETRESOLUTION": resolution,
        "JKEY_PRINTER_JSON_PATH": str(output),
    }


def command_line(request: dict[str, object]) -> bytes:
    """Return the sole allowed NativeEngine request, with no print operation."""
    return f"{COMMAND},{quote(json.dumps(request, separators=(',', ':')))},x\n".encode()


def decode_result(encoded: bytes) -> dict[str, object]:
    """Decode NativeEngine's URL-encoded result object."""
    try:
        value = json.loads(unquote(encoded.decode().strip()))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError(f"NativeEngine returned malformed result data: {error}") from error
    if not isinstance(value, dict):
        raise ValueError("NativeEngine result is not a JSON object")
    return value


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--native-engine", type=Path, default=DEFAULT_ENGINE)
    parser.add_argument("--pic-folder", type=Path, default=DEFAULT_PIC_FOLDER)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--resolution", type=int, default=360)
    args = parser.parse_args()

    if not args.native_engine.is_file():
        parser.error(f"NativeEngine is unavailable: {args.native_engine}")
    try:
        pic_info = load_pic_info(args.pic_folder)
        args.output_dir.mkdir(parents=True, exist_ok=True)
        output = args.output_dir / "printer-settings.json"
        request = build_request(pic_info, args.pic_folder, output, args.resolution)
        (args.output_dir / "request.json").write_text(json.dumps(request, indent=2) + "\n")
        result_bytes = subprocess.run(
            [str(args.native_engine)], input=command_line(request), stdout=subprocess.PIPE, check=True
        ).stdout
        (args.output_dir / "result-url-encoded.txt").write_bytes(result_bytes)
        result = decode_result(result_bytes)
        (args.output_dir / "result.json").write_text(json.dumps(result, indent=2) + "\n")
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        parser.error(str(error))

    if result.get("RESULT_KEY") != 0:
        parser.error(f"NativeEngine failed: {result!r}")
    if not output.is_file():
        parser.error(f"NativeEngine returned success but did not write {output}")
    print(json.dumps({"result": result, "settings": str(output)}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
