#!/usr/bin/env python3
"""Prepare a 720-dpi RGB input for the observed Epson Linux filter.

The filter input begins with its observed two-byte RGB marker, then one
uncompressed row-major RGB byte triplet per pixel. This command never prints.
"""
from __future__ import annotations
import argparse
import io
import json
import math
from pathlib import Path
from PIL import Image, ImageCms, ImageOps

WIDTH, HEIGHT = 5952, 7752
MARKER = b"\x01\x00"


def prepare_rgb(source: Path) -> tuple[Image.Image, str]:
    """Convert an image to the raw filter's assumed sRGB working space."""
    with Image.open(source) as opened:
        profile = opened.info.get("icc_profile")
        image = ImageOps.exif_transpose(opened)
        if profile and image.mode not in {"RGB", "RGBA", "P"}:
            raise ValueError(f"tagged {image.mode} images require an explicit conversion to RGB before use")
        if image.mode in {"RGBA", "LA"} or "transparency" in image.info:
            rgba = image.convert("RGBA")
            image = Image.alpha_composite(Image.new("RGBA", rgba.size, "white"), rgba).convert("RGB")
        else:
            image = image.convert("RGB")
        if profile:
            image = ImageCms.profileToProfile(image, ImageCms.getOpenProfile(io.BytesIO(profile)),
                                               ImageCms.createProfile("sRGB"), outputMode="RGB")
    return image, "sRGB (embedded ICC converted)" if profile else "assumed sRGB (untagged)"


def render_filter_input(source: Path, destination: Path, width: int = WIDTH, height: int = HEIGHT,
                        inset_mm: float = 0) -> dict[str, object]:
    if width <= 0 or height <= 0:
        raise ValueError("width and height must be positive")
    if not math.isfinite(inset_mm) or inset_mm < 0:
        raise ValueError("inset must be a finite nonnegative number of millimeters")
    inset = round(inset_mm * 720 / 25.4)
    if 2 * inset >= min(width, height):
        raise ValueError("inset leaves no room for the image")
    image, color_space = prepare_rgb(source)
    scale = min((width - 2 * inset) / image.width, (height - 2 * inset) / image.height)
    target = (max(1, round(image.width * scale)), max(1, round(image.height * scale)))
    image = image.resize(target, Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (width, height), "white")
    canvas.paste(image, ((width - image.width) // 2, (height - image.height) // 2))
    destination.parent.mkdir(parents=True, exist_ok=True)
    with destination.open("wb") as output:
        output.write(MARKER)
        output.write(canvas.tobytes())
    return {"input": str(source), "output": str(destination), "width": width, "height": height,
            "bytes": destination.stat().st_size, "format": "epson-linux-filter-rgb-v1",
            "color_space": color_space, "inset_mm": inset_mm, "inset_pixels": inset,
            "limitation": "filter input color-space assumption is not verified against Print Layout"}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--width", type=int, default=WIDTH)
    parser.add_argument("--height", type=int, default=HEIGHT)
    parser.add_argument("--inset-mm", type=float, default=0, help="inset image from each raster edge at 720 dpi")
    args = parser.parse_args()
    print(json.dumps(render_filter_input(args.input, args.output, args.width, args.height, args.inset_mm), sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
