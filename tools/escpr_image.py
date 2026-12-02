#!/usr/bin/env python3
"""Prepare a 720-dpi Letter RGB input for the observed Epson Linux filter.

The filter input begins with its observed two-byte RGB marker, then one
uncompressed row-major RGB byte triplet per pixel. This command never prints.
"""
from __future__ import annotations
import argparse
import json
from pathlib import Path
from PIL import Image, ImageOps

WIDTH, HEIGHT = 5952, 7752
MARKER = b"\x01\x00"


def render_filter_input(source: Path, destination: Path, width: int = WIDTH, height: int = HEIGHT) -> dict[str, object]:
    if width <= 0 or height <= 0:
        raise ValueError("width and height must be positive")
    with Image.open(source) as opened:
        image = ImageOps.exif_transpose(opened).convert("RGB")
        scale = min(width / image.width, height / image.height)
        target = (max(1, round(image.width * scale)), max(1, round(image.height * scale)))
        image = image.resize(target, Image.Resampling.LANCZOS)
        canvas = Image.new("RGB", (width, height), "white")
        canvas.paste(image, ((width - image.width) // 2, (height - image.height) // 2))
        destination.parent.mkdir(parents=True, exist_ok=True)
        with destination.open("wb") as output:
            output.write(MARKER)
            output.write(canvas.tobytes())
    return {"input": str(source), "output": str(destination), "width": width, "height": height,
            "bytes": destination.stat().st_size, "format": "epson-linux-filter-rgb-v1"}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--width", type=int, default=WIDTH)
    parser.add_argument("--height", type=int, default=HEIGHT)
    args = parser.parse_args()
    print(json.dumps(render_filter_input(args.input, args.output, args.width, args.height), sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
