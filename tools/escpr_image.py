#!/usr/bin/env python3
"""Prepare 360-dpi (PPD default) or 720-dpi color or monochrome input for Epson's Linux filter.

The input begins with page count and page number bytes, then uncompressed
row-major RGB triplets or one grayscale byte per pixel. This never prints.
"""
from __future__ import annotations
import argparse
import io
import json
import math
from pathlib import Path
from PIL import Image, ImageCms, ImageOps
from epl_grayscale import grayscale_rgb

WIDTH, HEIGHT = 2976, 3876  # Letter printable area at 360 dpi
RESOLUTIONS = (360, 720)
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
                        inset_mm: float = 0, sizing: str = 'fit', rotation: int = 0,
                        preview: Path | None = None, ink_mode: str = 'color', dpi: int = 360,
                        keep_white_rows: bool = False) -> dict[str, object]:
    if width <= 0 or height <= 0:
        raise ValueError("width and height must be positive")
    if not math.isfinite(inset_mm) or inset_mm < 0:
        raise ValueError("inset must be a finite nonnegative number of millimeters")
    if dpi not in RESOLUTIONS:
        raise ValueError("resolution must be 360 or 720 dpi")
    inset = round(inset_mm * dpi / 25.4)
    if 2 * inset >= min(width, height):
        raise ValueError("inset leaves no room for the image")
    if sizing not in {'fit', 'fill'}:
        raise ValueError('sizing must be fit or fill')
    if rotation not in {0, 90, 180, 270}:
        raise ValueError('rotation must be 0, 90, 180, or 270 degrees clockwise')
    if ink_mode not in {'color', 'mono'}:
        raise ValueError('ink mode must be color or mono')
    image, color_space = prepare_rgb(source)
    if rotation:
        image = image.transpose({90: Image.Transpose.ROTATE_270, 180: Image.Transpose.ROTATE_180,
                                 270: Image.Transpose.ROTATE_90}[rotation])
    available = (width - 2 * inset, height - 2 * inset)
    if sizing == 'fill':
        image = ImageOps.fit(image, available, method=Image.Resampling.LANCZOS, centering=(0.5, 0.5))
    else:
        scale = min(available[0] / image.width, available[1] / image.height)
        target = (max(1, round(image.width * scale)), max(1, round(image.height * scale)))
        image = image.resize(target, Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (width, height), "white")
    left, top = (width - image.width) // 2, (height - image.height) // 2
    if keep_white_rows:
        # Epson's Linux library leaves out white rows. One almost-white pixel keeps a row of the photo in.
        row = b'\xff' * (3 * image.width)
        for y in range(image.height):
            if image.crop((0, y, image.width, y + 1)).tobytes() == row:
                image.putpixel((0, y), (254, 254, 254))
    canvas.paste(image, (left, top))
    if ink_mode == 'mono':
        canvas = grayscale_rgb(canvas)
    if preview is not None:
        preview.parent.mkdir(parents=True, exist_ok=True)
        canvas.save(preview, format='PNG')
    destination.parent.mkdir(parents=True, exist_ok=True)
    with destination.open("wb") as output:
        output.write(MARKER)
        output.write(canvas.tobytes())
    return {"input": str(source), "output": str(destination), "width": width, "height": height,
            "bytes": destination.stat().st_size, "format": f"epson-linux-filter-{'gray' if ink_mode == 'mono' else 'rgb'}-v1",
            "color_space": color_space, "dpi": dpi, "inset_mm": inset_mm, "inset_pixels": inset,
            "sizing": sizing, "photo_rect": [left, top, image.width, image.height], "rotation": rotation, "ink_mode": ink_mode, "preview": str(preview) if preview else None,
            "limitation": "filter input color-space assumption is not verified against Print Layout"}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--width", type=int, default=WIDTH)
    parser.add_argument("--height", type=int, default=HEIGHT)
    parser.add_argument("--inset-mm", type=float, default=0, help="inset image from each raster edge")
    parser.add_argument("--dpi", type=int, choices=RESOLUTIONS, default=360)
    parser.add_argument('--sizing', choices=('fit', 'fill'), default='fit')
    parser.add_argument('--rotation', type=int, choices=(0, 90, 180, 270), default=0, help='clockwise rotation in degrees')
    parser.add_argument('--preview', type=Path, help='save the pre-filter raster as a PNG')
    parser.add_argument('--ink-mode', choices=('color', 'mono'), default='color')
    parser.add_argument('--keep-white-rows', action='store_true', help='make the Epson library send white rows of the photo')
    parser.add_argument('--report', type=Path, help='also save the result as JSON')
    args = parser.parse_args()
    result = json.dumps(render_filter_input(args.input, args.output, args.width, args.height, args.inset_mm, args.sizing, args.rotation,
                                            args.preview, args.ink_mode, args.dpi, args.keep_white_rows), sort_keys=True)
    if args.report:
        args.report.write_text(result + '\n')
    print(result)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
