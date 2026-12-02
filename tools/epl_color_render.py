#!/usr/bin/env python3
"""Render an image with Epson Print Layout's non-ABW color-mode handlers.

The tool invokes only local NativeEngine operations: ``DecodeImage`` followed
by one of ``UpdateColor``, ``UpdateGrayscale``, ``UpdateVibrant``, or
``UpdateCMM``. It writes temporary ARGB buffers and an explicit output image;
it never calls CUPS, creates a print job, or contacts a printer.
"""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from epl_abwp_render import image_from_argb, native_call, save_image
from epl_colorctl import DEFAULT_ENGINE, DEFAULT_PRINTER_QUEUE


MODES = {
    # The AIR constant is named IMAGE_FUNC_UPDATE_COLOR, while NativeEngine's
    # public command-dispatch string is the concrete handler name below.
    "direct": ("UpdateDirectColor", 0),
    "grayscale": ("UpdateGrayscale", 1),
    "matching": ("UpdateCMM", 3),
    "film": ("UpdateVibrant", 4),
    "vibrant": ("UpdateVibrant", 5),
}


def update_request(args: argparse.Namespace, original: Path, color_raw: Path,
                   gray_raw: Path, exif_info: Path, destination: Path,
                   width: int, height: int) -> tuple[str, dict[str, object]]:
    """Build the complete request emitted by Print Layout's AIR frontend."""
    operation, color_type = MODES[args.mode]
    request: dict[str, object] = {
        "JKEY_ORIGINAL_IMAGE_PATH": str(original),
        "JKEY_COLOR_RAW_IMAGE_PATH": str(color_raw),
        "JKEY_GRAY_RAW_IMAGE_PATH": str(gray_raw),
        "JKEY_DST_RAW_IMAGE_PATH": str(destination),
        "JKEY_EXIF_JSON_PATH": str(exif_info),
        "JKEY_RAW_IMAGE_WIDTH": width,
        "JKEY_RAW_IMAGE_HEIGHT": height,
        "JKEY_PAGE_COLOR_TYPE": color_type,
        "JKEY_SRGB_MATCHING": args.srgb_matching,
        "JKEY_PRINTER_QUEUE_NAME": args.printer_queue,
    }
    if args.mode == "direct":
        request["JKEY_DIRECT_INTENT"] = args.direct_intent
    if args.mode == "matching":
        if args.output_profile is None:
            raise ValueError("--output-profile is required for --mode matching")
        request.update({
            "JKEY_CM_OUT_PROFILE_PATH": str(args.output_profile.resolve()),
            "JKEY_CM_RENDERING_INTENT": args.rendering_intent,
            "JKEY_CM_BLACKPOINTREVISION": args.blackpoint_revision,
        })
    return operation, request


def parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="input image read by Epson Print Layout's DecodeImage handler")
    parser.add_argument("--output", type=Path, required=True, help="output image path, typically PNG")
    parser.add_argument("--mode", choices=tuple(MODES), default="direct")
    parser.add_argument("--printer-queue", default=DEFAULT_PRINTER_QUEUE, help="Print Layout queue context")
    parser.add_argument("--raw-max-size", type=int, default=4096, help="maximum decoded image dimension supplied to Print Layout")
    parser.add_argument("--direct-intent", type=int, choices=(0, 1, 2), default=0,
                        help="Print Layout direct-color intent: auto=0, sRGB=1, Adobe RGB=2")
    parser.add_argument("--output-profile", type=Path, help="ICC output profile required for matching mode")
    parser.add_argument("--rendering-intent", type=int, choices=(0, 2, 3), default=0,
                        help="matching-mode rendering intent: perceptual=0, relative=2, absolute=3")
    parser.add_argument("--blackpoint-revision", action=argparse.BooleanOptionalAction, default=True,
                        help="enable the app's matching-mode black-point revision")
    parser.add_argument("--srgb-matching", action="store_true", help="pass ImageVO.sRGBMatching to NativeEngine")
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
    if args.mode == "matching" and (args.output_profile is None or not args.output_profile.is_file()):
        parser().error("--output-profile must name an existing ICC file for --mode matching")
    try:
        with tempfile.TemporaryDirectory(prefix="epl-color-") as directory:
            work = Path(directory)
            decoded = native_call(args.native_engine, "DecodeImage", {
                "JKEY_ORIGINAL_IMAGE_PATH": str(args.input.resolve()),
                "JKEY_COLOR_RAW_IMAGE_PATH": str(work / "color.raw"),
                "JKEY_GRAY_RAW_IMAGE_PATH": str(work / "gray.raw"),
                "JKEY_DST_RAW_IMAGE_PATH": str(work / "decoded.raw"),
                "JKEY_EXIF_JSON_PATH": str(work / "info.json"),
                "JKEY_RAW_MAX_SIZE": args.raw_max_size,
                "JKEY_SRGB_MATCHING": args.srgb_matching,
            })
            width = int(decoded["JKEY_RAW_IMAGE_WIDTH"])
            height = int(decoded["JKEY_RAW_IMAGE_HEIGHT"])
            destination = work / "output.raw"
            operation, request = update_request(
                args, args.input.resolve(), work / "color.raw", work / "gray.raw",
                work / "info.json", destination, width, height,
            )
            native_call(args.native_engine, operation, request)
            save_image(image_from_argb(destination, width, height), args.output)
    except (OSError, KeyError, TypeError, ValueError) as error:
        parser().error(str(error))
    print(json.dumps({
        "input": str(args.input),
        "output": str(args.output),
        "mode": args.mode,
        "operation": ["DecodeImage", operation],
        "size": {"width": width, "height": height},
        "limitation": "Local Epson Print Layout rendering only; no CUPS job, printer setting, or ESC/P-R record is created.",
    }, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
