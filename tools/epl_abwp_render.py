#!/usr/bin/env python3
"""Render an image through Epson Print Layout's Advanced B&W Photo pipeline.

The tool calls only NativeEngine's local ``DecodeImage`` and ``UpdateABWP``
handlers. It writes temporary ARGB buffers outside the source image, saves the
requested output image, and never creates a CUPS job or contacts a printer.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import quote, unquote

from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from epl_colorctl import DEFAULT_ABWP_VALUES, DEFAULT_ENGINE, DEFAULT_PRINTER_QUEUE


def native_call(engine: Path, operation: str, request: dict[str, object]) -> dict[str, object]:
    """Call a local NativeEngine operation and require its JSON success reply."""
    encoded = quote(json.dumps(request, separators=(",", ":")))
    result = subprocess.run(
        [str(engine)], input=f"{operation},{encoded},x\n".encode(), stdout=subprocess.PIPE, stderr=subprocess.PIPE
    )
    if result.returncode:
        raise ValueError(f"NativeEngine {operation} exited {result.returncode}: {unquote(result.stdout.decode()).strip()}")
    try:
        reply = json.loads(unquote(result.stdout.decode()))
    except json.JSONDecodeError as error:
        raise ValueError(f"NativeEngine {operation} returned malformed JSON: {error}") from error
    if not isinstance(reply, dict) or reply.get("RESULT_KEY") != 0:
        raise ValueError(f"NativeEngine {operation} failed: {reply!r}")
    return reply


def abwp_values(args: argparse.Namespace) -> dict[str, int]:
    """Build the complete value object Epson's AIR UI sends to NativeEngine."""
    return {
        "JKEY_ABWP_CIRCLE_X": args.abwp_circle_x,
        "JKEY_ABWP_CIRCLE_Y": args.abwp_circle_y,
        "JKEY_ABWP_GAMMA": args.abwp_gamma,
        "JKEY_ABWP_BRIGHTNESS": args.abwp_brightness,
        "JKEY_ABWP_CONTRAST": args.abwp_contrast,
        "JKEY_ABWP_SHADOW": args.abwp_shadow,
        "JKEY_ABWP_HIGHLIGHT": args.abwp_highlight,
        "JKEY_ABWP_MAX_OD": args.abwp_max_od,
        "JKEY_ABWP_HIGHLIGHT_POINT": args.abwp_highlight_point,
        "JKEY_ABWP_COLORTONING": args.abwp_color_toning,
    }


def image_from_argb(raw_path: Path, width: int, height: int) -> Image.Image:
    """Load the 32-bit ARGB buffer written by NativeEngine into Pillow."""
    payload = raw_path.read_bytes()
    expected = width * height * 4
    if len(payload) != expected:
        raise ValueError(f"NativeEngine wrote {len(payload)} bytes, expected {expected} for {width}x{height} ARGB")
    return Image.frombytes("RGBA", (width, height), payload, "raw", "ARGB")


def save_image(image: Image.Image, output: Path) -> None:
    """Save output in the requested Pillow-supported format."""
    output.parent.mkdir(parents=True, exist_ok=True)
    if output.suffix.lower() in {".jpg", ".jpeg"}:
        image.convert("RGB").save(output)
    else:
        image.save(output)


def parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="input image read by Epson Print Layout's DecodeImage handler")
    parser.add_argument("--output", type=Path, required=True, help="output image path, typically PNG")
    parser.add_argument("--printer-queue", default=DEFAULT_PRINTER_QUEUE, help="Print Layout queue context for UpdateABWP")
    parser.add_argument("--raw-max-size", type=int, default=4096, help="maximum decoded image dimension supplied to Print Layout")
    parser.add_argument("--abwp-circle-x", type=int, default=DEFAULT_ABWP_VALUES["JKEY_ABWP_CIRCLE_X"])
    parser.add_argument("--abwp-circle-y", type=int, default=DEFAULT_ABWP_VALUES["JKEY_ABWP_CIRCLE_Y"])
    parser.add_argument("--abwp-gamma", type=int, default=DEFAULT_ABWP_VALUES["JKEY_ABWP_GAMMA"])
    parser.add_argument("--abwp-brightness", type=int, default=DEFAULT_ABWP_VALUES["JKEY_ABWP_BRIGHTNESS"])
    parser.add_argument("--abwp-contrast", type=int, default=DEFAULT_ABWP_VALUES["JKEY_ABWP_CONTRAST"])
    parser.add_argument("--abwp-shadow", type=int, default=DEFAULT_ABWP_VALUES["JKEY_ABWP_SHADOW"])
    parser.add_argument("--abwp-highlight", type=int, default=DEFAULT_ABWP_VALUES["JKEY_ABWP_HIGHLIGHT"])
    parser.add_argument("--abwp-max-od", type=int, default=DEFAULT_ABWP_VALUES["JKEY_ABWP_MAX_OD"])
    parser.add_argument("--abwp-highlight-point", type=int, default=DEFAULT_ABWP_VALUES["JKEY_ABWP_HIGHLIGHT_POINT"])
    parser.add_argument("--abwp-color-toning", type=int, default=DEFAULT_ABWP_VALUES["JKEY_ABWP_COLORTONING"])
    parser.add_argument("--native-engine", type=Path, default=DEFAULT_ENGINE)
    return parser


def main() -> int:
    args = parser().parse_args()
    if not args.input.is_file():
        parser().error(f"input image is unavailable: {args.input}")
    if not args.native_engine.is_file():
        parser().error(f"NativeEngine is unavailable: {args.native_engine}")
    if args.raw_max_size < 1:
        parser().error("--raw-max-size must be positive")
    try:
        with tempfile.TemporaryDirectory(prefix="epl-abwp-") as directory:
            work = Path(directory)
            decoded = native_call(args.native_engine, "DecodeImage", {
                "JKEY_ORIGINAL_IMAGE_PATH": str(args.input.resolve()),
                "JKEY_COLOR_RAW_IMAGE_PATH": str(work / "color.raw"),
                "JKEY_GRAY_RAW_IMAGE_PATH": str(work / "gray.raw"),
                "JKEY_DST_RAW_IMAGE_PATH": str(work / "decoded.raw"),
                "JKEY_EXIF_JSON_PATH": str(work / "info.json"),
                "JKEY_RAW_MAX_SIZE": args.raw_max_size,
                "JKEY_SRGB_MATCHING": False,
            })
            width = int(decoded["JKEY_RAW_IMAGE_WIDTH"])
            height = int(decoded["JKEY_RAW_IMAGE_HEIGHT"])
            destination = work / "abwp.raw"
            native_call(args.native_engine, "UpdateABWP", {
                "JKEY_GRAY_RAW_IMAGE_PATH": str(work / "gray.raw"),
                "JKEY_DST_RAW_IMAGE_PATH": str(destination),
                "JKEY_RAW_IMAGE_WIDTH": width,
                "JKEY_RAW_IMAGE_HEIGHT": height,
                "JKEY_PAGE_COLOR_TYPE": 2,
                "JKEY_ABWP_VALUE": abwp_values(args),
                "JKEY_SRGB_MATCHING": False,
                "JKEY_PRINTER_QUEUE_NAME": args.printer_queue,
            })
            save_image(image_from_argb(destination, width, height), args.output)
    except (OSError, KeyError, TypeError, ValueError) as error:
        parser().error(str(error))
    print(json.dumps({
        "input": str(args.input),
        "output": str(args.output),
        "operation": ["DecodeImage", "UpdateABWP"],
        "size": {"width": width, "height": height},
        "abwp": abwp_values(args),
        "limitation": "Local Epson Print Layout rendering only; no CUPS job, printer setting, or ESC/P-R record is created.",
    }, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
