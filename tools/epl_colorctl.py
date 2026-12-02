#!/usr/bin/env python3
"""Run Epson Print Layout's pure, in-memory color converters.

This helper allows only NativeEngine's ``GetAppliedGrayScale`` and
``GetAppliedVibrantColor`` operations. They accept packed 24-bit RGB samples
and return packed RGB values. They have no image-path, file-output, queue, or
print-submission input, so they are usable portions of Print Layout's color
behavior for the eventual CLI.
"""

from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path
from urllib.parse import quote, unquote


COMMANDS = {"grayscale": "GetAppliedGrayScale", "vibrant": "GetAppliedVibrantColor"}
DEFAULT_ENGINE = Path(
    "/Applications/Epson Software/Epson Print Layout.app/Contents/Resources/"
    "NativeApps/Mac/NativeEngine.app/Contents/MacOS/NativeEngine"
)


def parse_rgb(value: str) -> int:
    """Parse ``RRGGBB`` or ``#RRGGBB`` into the app's packed RGB integer."""
    text = value.removeprefix("#")
    if len(text) != 6:
        raise ValueError(f"RGB value must have six hexadecimal digits: {value!r}")
    try:
        return int(text, 16)
    except ValueError as error:
        raise ValueError(f"invalid RGB hexadecimal value: {value!r}") from error


def packed_hex(value: int) -> str:
    """Render a packed RGB integer consistently for JSON callers."""
    if not 0 <= value <= 0xFFFFFF:
        raise ValueError(f"packed RGB value outside 24-bit range: {value}")
    return f"#{value:06X}"


def request_for(colors: list[int], mode: str) -> dict[str, object]:
    if not colors:
        raise ValueError("at least one RGB sample is required")
    if mode not in COMMANDS:
        raise ValueError(f"unsupported color mode: {mode}")
    request: dict[str, object] = {"JKEY_CONVERT_SRC_COLOR_LIST": [{"JKEY_CONVERT_SRC_COLOR": color} for color in colors]}
    if mode == "vibrant":
        request["JKEY_SRGB_MATCHING"] = False
    return request


def stdin_for(mode: str, request: dict[str, object]) -> bytes:
    try:
        command = COMMANDS[mode]
    except KeyError as error:
        raise ValueError(f"unsupported color mode: {mode}") from error
    return f"{command},{quote(json.dumps(request, separators=(',', ':')))},x\n".encode()


def decode_reply(data: bytes) -> dict[str, object]:
    try:
        reply = json.loads(unquote(data.decode().strip()))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError(f"NativeEngine returned malformed result data: {error}") from error
    if not isinstance(reply, dict) or reply.get("RESULT_KEY") != 0:
        raise ValueError(f"NativeEngine grayscale conversion failed: {reply!r}")
    converted = reply.get("JKEY_CONVERT_DST_COLOR_INFO")
    if not isinstance(converted, dict):
        raise ValueError("NativeEngine grayscale reply lacks JKEY_CONVERT_DST_COLOR_INFO")
    return converted


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rgb", nargs="+", help="one or more RGB values as RRGGBB or #RRGGBB")
    parser.add_argument("--mode", choices=tuple(COMMANDS), default="grayscale")
    parser.add_argument("--native-engine", type=Path, default=DEFAULT_ENGINE)
    args = parser.parse_args()
    if not args.native_engine.is_file():
        parser.error(f"NativeEngine is unavailable: {args.native_engine}")
    try:
        colors = [parse_rgb(value) for value in args.rgb]
        request = request_for(colors, args.mode)
        reply = decode_reply(subprocess.run(
            [str(args.native_engine)], input=stdin_for(args.mode, request), stdout=subprocess.PIPE, check=True
        ).stdout)
        rows = [
            {"source": packed_hex(source), "converted": packed_hex(int(reply[str(source)]))}
            for source in colors
        ]
    except (OSError, subprocess.CalledProcessError, KeyError, TypeError, ValueError) as error:
        parser.error(str(error))
    print(json.dumps({"engine": str(args.native_engine), "operation": COMMANDS[args.mode], "colors": rows}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
