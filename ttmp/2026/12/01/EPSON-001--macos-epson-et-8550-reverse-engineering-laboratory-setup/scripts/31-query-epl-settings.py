#!/usr/bin/env python3
"""Query Epson Print Layout's non-printing capability handler.

The installed NativeEngine accepts URL-encoded, comma-delimited commands on
stdin.  This helper deliberately permits only the statically verified
``CreatePrintSettingList`` and ``GetMediaParam`` handlers: they read the local
Print Layout PIC cache and write resolved setting ranges to a caller-selected
JSON file.  It never asks the engine to render or submit a page.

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


COMMANDS = {
    "settings": "CreatePrintSettingList",
    "media": "GetMediaParam",
}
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


def build_request(pic_info: dict[str, object], pic_folder: Path, output: Path, resolution: int, changed_param: int = 0) -> dict[str, object]:
    """Build the exact input shape verified from NativeEngine's handler."""
    if resolution <= 0:
        raise ValueError("resolution must be a positive integer")
    if changed_param not in range(7):
        raise ValueError("changed_param must be between 0 and 6")
    current = pic_info.get("JKEY_PRINTER_CURRENTSET")
    if not isinstance(current, dict):
        raise ValueError("picInfo lacks a JKEY_PRINTER_CURRENTSET object")
    return {
        "JKEY_PRINTER_CHANGED_PARAM": changed_param,
        "JKEY_PRINTER_CURRENTSET": current,
        "JKEY_PRINTER_PIC_FOLDER": str(pic_folder),
        "JKEY_PRINTER_TARGETRESOLUTION": resolution,
        "JKEY_PRINTER_JSON_PATH": str(output),
    }


def build_media_request(pic_info: dict[str, object], pic_folder: Path, output: Path, media_id: int) -> dict[str, object]:
    """Build the cache/queue/media request used by ``GetMediaParam``."""
    current = pic_info.get("JKEY_PRINTER_CURRENTSET")
    if not isinstance(current, dict):
        raise ValueError("picInfo lacks a JKEY_PRINTER_CURRENTSET object")
    queue = current.get("JKEY_PRINTER_QUEUE_NAME")
    if not isinstance(queue, str) or not queue:
        raise ValueError("current setting lacks JKEY_PRINTER_QUEUE_NAME")
    return {
        "JKEY_PRINTER_PIC_FOLDER": str(pic_folder),
        "JKEY_PRINTER_PRINTER_NAME": current.get("JKEY_PRINTER_PRINTER_NAME", ""),
        "JKEY_PRINTER_QUEUE_NAME": queue,
        "JKEY_PRINTER_MEDIA_ID": media_id,
        "JKEY_PRINTER_JSON_PATH": str(output),
    }


def command_line(operation: str, request: dict[str, object]) -> bytes:
    """Return one of two statically verified, non-printing NativeEngine calls."""
    try:
        command = COMMANDS[operation]
    except KeyError as error:
        raise ValueError(f"unsupported operation: {operation}") from error
    return f"{command},{quote(json.dumps(request, separators=(',', ':')))},x\n".encode()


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
    parser.add_argument("--operation", choices=tuple(COMMANDS), default="settings")
    parser.add_argument("--media-id", type=int, help="Epson app-side media ID, for --operation media")
    parser.add_argument("--resolution", type=int, default=360)
    parser.add_argument("--changed-param", type=int, choices=range(7), default=0,
                        help="app change code: 0 initialize, 1 printer, 2 media, 3 size, 4 source, 5 quality, 6 color")
    args = parser.parse_args()

    if not args.native_engine.is_file():
        parser.error(f"NativeEngine is unavailable: {args.native_engine}")
    try:
        pic_info = load_pic_info(args.pic_folder)
        args.output_dir.mkdir(parents=True, exist_ok=True)
        if args.operation == "settings":
            output = args.output_dir / "printer-settings.json"
            request = build_request(pic_info, args.pic_folder, output, args.resolution, args.changed_param)
        else:
            if args.media_id is None:
                parser.error("--media-id is required for --operation media")
            output = args.output_dir / "media-settings.json"
            request = build_media_request(pic_info, args.pic_folder, output, args.media_id)
        (args.output_dir / "request.json").write_text(json.dumps(request, indent=2) + "\n")
        result_bytes = subprocess.run(
            [str(args.native_engine)], input=command_line(args.operation, request), stdout=subprocess.PIPE, check=True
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
