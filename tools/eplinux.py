#!/usr/bin/env python3
"""Portable Epson Print Layout-inspired image preparation and CUPS planning.

This program runs on Linux with Python and Pillow.  It deliberately does not
load PIC3, NativeEngine, a macOS PPD location, or an Epson app.  Its mode
catalog records what the macOS reference implementation established, while
the renderer marks each portable implementation as exact, approximate, or
unavailable.  `submit` invokes CUPS only with an explicit confirmation flag.
"""

from __future__ import annotations

import argparse
from dataclasses import asdict
import io
import json
import gzip
import re
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageCms, ImageEnhance, ImageOps

sys.path.insert(0, str(Path(__file__).parent))
from epl_grayscale import grayscale_rgb
from epl_abwp import default_abwp_rgb
from epsonctl import parse_ppd, parse_setting, tonal_lut
from escprctl import quality_record, page_quality_records, abwp_records, patch_quality, QUALITY_HEADER


MODE_INFO: dict[str, dict[str, object]] = {
    "direct": {
        "portable_status": "available",
        "implementation": "preserves decoded RGB pixels",
        "reference": "Print Layout uses UpdateDirectColor with direct intent 0=auto, 1=sRGB, 2=Adobe RGB",
    },
    "grayscale": {
        "portable_status": "available",
        "implementation": "floor((30*R + 59*G + 11*B)/100) per RGB pixel",
        "reference": "Matches the inspected packed-color helper and one untagged image fixture; profile and print equivalence remain unverified",
    },
    "matching": {
        "portable_status": "available",
        "implementation": "LittleCMS via Pillow ImageCms with explicit source and output profiles",
        "reference": "Print Layout uses UpdateCMM with profile, intent, and black-point controls",
    },
    "abwp": {
        "portable_status": "approximate",
        "implementation": "observed default RGB lookup; non-default ABW controls use an approximate local tone model",
        "reference": "Default lookup matched the ET-8550 local packed-color helper and one untagged image; other settings and physical output remain unverified",
    },
    "film": {
        "portable_status": "unavailable",
        "implementation": None,
        "reference": "shared UpdateVibrant handler uses the PPD-selected ECXVp.framework APF processor and cache derived from original image, queue, and EXIF context",
    },
    "vibrant": {
        "portable_status": "unavailable",
        "implementation": None,
        "reference": "shared UpdateVibrant handler uses the PPD-selected ECXVp.framework APF processor and cache derived from original image, queue, and EXIF context",
    },
}


def bounded(value: int, name: str, low: int = -25, high: int = 25) -> int:
    if not low <= value <= high:
        raise ValueError(f"{name} must be between {low} and {high}")
    return value


def oriented_rgb(source: Image.Image) -> tuple[Image.Image, bytes | None]:
    """Composite alpha over white; avoid attaching a non-RGB profile to RGB pixels."""
    profile = source.info.get("icc_profile")
    image = ImageOps.exif_transpose(source)
    if profile and image.mode not in {"RGB", "RGBA", "P"}:
        raise ValueError(f"tagged {image.mode} images require an explicit conversion to RGB before use")
    if image.mode in {"RGBA", "LA"} or "transparency" in image.info:
        rgba = image.convert("RGBA")
        white = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
        image = Image.alpha_composite(white, rgba).convert("RGB")
    else:
        image = image.convert("RGB")
    return image, profile


def _apply_common_adjustments(image: Image.Image, args: argparse.Namespace) -> Image.Image:
    """Apply the portable manual controls shared by color and ABW paths."""
    for name in ("brightness", "contrast", "saturation", "cyan", "magenta", "yellow", "shadows", "highlights"):
        bounded(getattr(args, name), name)
    image = ImageEnhance.Brightness(image).enhance(1 + args.brightness / 100)
    image = ImageEnhance.Contrast(image).enhance(1 + args.contrast / 100)
    image = ImageEnhance.Color(image).enhance(1 + args.saturation / 100)
    image = image.point(tonal_lut(args.shadows, args.highlights) * len(image.getbands()))
    offsets = (-round(args.cyan * 255 / 100), -round(args.magenta * 255 / 100), -round(args.yellow * 255 / 100))
    return Image.merge("RGB", [
        channel.point(lambda value, offset=offset: max(0, min(255, value + offset)))
        for channel, offset in zip(image.split(), offsets)
    ])


def _match_profile(image: Image.Image, source_profile: Path | None, output_profile: Path,
                   embedded_profile: bytes | None, intent: int, blackpoint: bool) -> tuple[Image.Image, bytes, str]:
    if not output_profile.is_file():
        raise ValueError(f"output profile not found: {output_profile}")
    if source_profile is not None and not source_profile.is_file():
        raise ValueError(f"source profile not found: {source_profile}")
    if source_profile:
        source = ImageCms.getOpenProfile(str(source_profile))
        source_kind = str(source_profile)
    elif embedded_profile:
        source = ImageCms.getOpenProfile(io.BytesIO(embedded_profile))
        source_kind = "embedded ICC"
    else:
        source = ImageCms.createProfile("sRGB")
        source_kind = "sRGB fallback"
    destination = ImageCms.getOpenProfile(str(output_profile))
    flags = ImageCms.Flags.BLACKPOINTCOMPENSATION if blackpoint else 0
    return (ImageCms.profileToProfile(image, source, destination, renderingIntent=intent,
                                     outputMode="RGB", flags=flags), destination.tobytes(), source_kind)


def render(input_file: Path, output_file: Path, args: argparse.Namespace) -> dict[str, object]:
    """Write a portable image or reject a mode without a recovered algorithm."""
    status = MODE_INFO[args.mode]["portable_status"]
    if status == "unavailable":
        raise ValueError(f"{args.mode} is not portable yet: {MODE_INFO[args.mode]['reference']}")
    if not input_file.is_file():
        raise ValueError(f"input image not found: {input_file}")
    with Image.open(input_file) as source:
        image, embedded_profile = oriented_rgb(source)
    profile_bytes: bytes | None = None
    source_kind = None
    implementation = None
    if args.mode == "grayscale":
        image = grayscale_rgb(image).convert("RGB")
    elif args.mode == "abwp":
        for name in ("abwp_brightness", "abwp_contrast", "abwp_shadow", "abwp_highlight"):
            bounded(getattr(args, name), name)
        gamma = args.abwp_gamma / 100
        if gamma <= 0:
            raise ValueError("abwp_gamma must be positive")
        if (args.abwp_brightness, args.abwp_contrast, args.abwp_shadow, args.abwp_highlight, args.abwp_gamma) == (0, 0, 0, 0, 220):
            image = default_abwp_rgb(image)
            implementation = "observed default ABWP lookup; common adjustments, profiles and physical print remain unverified"
        else:
            image = ImageOps.grayscale(image).convert("RGB")
            image = ImageEnhance.Brightness(image).enhance(1 + args.abwp_brightness / 100)
            image = ImageEnhance.Contrast(image).enhance(1 + (args.abwp_contrast + args.abwp_shadow - args.abwp_highlight) / 100)
            image = image.point([round(255 * (value / 255) ** (1 / gamma)) for value in range(256)] * 3)
            implementation = "approximate local model for non-default ABWP controls"
    image = _apply_common_adjustments(image, args)
    if args.mode == "matching":
        if args.output_profile is None:
            raise ValueError("matching requires --output-profile")
        image, profile_bytes, source_kind = _match_profile(image, args.source_profile, args.output_profile,
                                                          embedded_profile, args.rendering_intent, args.blackpoint)
    elif embedded_profile and args.mode == "direct":
        profile_bytes = embedded_profile
    output_file.parent.mkdir(parents=True, exist_ok=True)
    image.save(output_file, icc_profile=profile_bytes)
    return {
        "input": str(input_file), "output": str(output_file), "mode": args.mode,
        "portable_status": status, "output_profile": str(args.output_profile) if args.output_profile else None,
        "matching_source_profile": source_kind,
        "implementation": implementation,
        "limitation": MODE_INFO[args.mode]["reference"],
    }


def explicit_conflicts(ppd: Path, selected: dict[str, str]) -> list[str]:
    """Find two-choice PPD conflicts among explicit settings only."""
    payload = ppd.read_bytes()
    if payload.startswith(b"\x1f\x8b"):
        payload = gzip.decompress(payload)
    pattern = re.compile(r'^\*(?:UIConstraints|NonUIConstraints):\s+\*(\S+)\s+(\S+)\s+\*(\S+)\s+(\S+)\s*$')
    conflicts = []
    for line in payload.decode("latin-1").splitlines():
        match = pattern.match(line)
        if match:
            a, av, b, bv = match.groups()
            if selected.get(a) == av and selected.get(b) == bv:
                conflicts.append(f"{a}={av} conflicts with {b}={bv}")
    return conflicts


def paper_geometry(ppd: Path, page_size: str) -> dict[str, object] | None:
    """Read the selected PPD's physical and imageable bounds in points."""
    payload = ppd.read_bytes()
    if payload.startswith(b"\x1f\x8b"):
        payload = gzip.decompress(payload)
    fields: dict[str, list[float]] = {}
    pattern = re.compile(r'^\*(PaperDimension|ImageableArea)\s+(\S+?)(?:/[^:]*)?:\s*"([^"]+)"\s*$')
    for line in payload.decode("latin-1").splitlines():
        match = pattern.match(line)
        if match and match.group(2) == page_size:
            try:
                values = [float(value) for value in match.group(3).split()]
            except ValueError:
                continue
            if len(values) == (2 if match.group(1) == "PaperDimension" else 4):
                fields[match.group(1)] = values
    if len(fields) != 2:
        return None
    return {"units": "points", "paper_size": fields["PaperDimension"],
            "imageable_bounds": fields["ImageableArea"],
            "note": "PPD geometry; physical borderless expansion and positioning are not verified"}


def layout_fit(input_file: Path, ppd: Path, page_size: str, sizing: str = "fit") -> dict[str, object]:
    """Calculate centered aspect-preserving placement in PPD coordinates."""
    geometry = paper_geometry(ppd, page_size)
    if geometry is None:
        raise ValueError(f"missing PPD geometry for {page_size}")
    with Image.open(input_file) as source:
        image = ImageOps.exif_transpose(source)
        width, height = image.size
    left, bottom, right, top = geometry["imageable_bounds"]
    if width <= 0 or height <= 0 or right <= left or top <= bottom:
        raise ValueError("invalid image or imageable dimensions")
    if sizing not in {"fit", "fill"}:
        raise ValueError("sizing must be fit or fill")
    scale = (min if sizing == "fit" else max)((right - left) / width, (top - bottom) / height)
    placed_width, placed_height = width * scale, height * scale
    x = left + (right - left - placed_width) / 2
    y = bottom + (top - bottom - placed_height) / 2
    return {"input": str(input_file), "page_size": page_size, "sizing": sizing, "geometry": geometry,
            "image_pixels": [width, height], "placement_points": [x, y, placed_width, placed_height],
            "coordinate_system": "PPD points, origin at bottom left",
            "limitation": "calculation only; no page is rendered or submitted"}


def render_page(input_file: Path, output_file: Path, ppd: Path, page_size: str, dpi: int, sizing: str = "fit") -> dict[str, object]:
    """Render the calculated fit as an RGB PNG page for inspection."""
    if not 36 <= dpi <= 1200:
        raise ValueError("dpi must be between 36 and 1200")
    if output_file.suffix.lower() != ".png":
        raise ValueError("page output must be PNG")
    layout = layout_fit(input_file, ppd, page_size, sizing)
    page_width, page_height = layout["geometry"]["paper_size"]
    x, y, width, height = layout["placement_points"]
    page_size_px = (round(page_width * dpi / 72), round(page_height * dpi / 72))
    if min(page_size_px) < 1 or page_size_px[0] * page_size_px[1] > 100_000_000:
        raise ValueError("page dimensions exceed supported pixel count")
    with Image.open(input_file) as source:
        photo, profile = oriented_rgb(source)
        target = (max(1, round(width * dpi / 72)), max(1, round(height * dpi / 72)))
        if target[0] * target[1] > 100_000_000:
            raise ValueError("resized image exceeds supported pixel count")
        photo = photo.resize(target, Image.Resampling.LANCZOS)
    page = Image.new("RGB", page_size_px, "white")
    origin = (round(x * dpi / 72), round((page_height - y - height) * dpi / 72))
    if sizing == "fill":
        left, bottom, right, top = layout["geometry"]["imageable_bounds"]
        bounds = (round(left * dpi / 72), round((page_height - top) * dpi / 72),
                  round(right * dpi / 72), round((page_height - bottom) * dpi / 72))
        crop = photo.crop((bounds[0] - origin[0], bounds[1] - origin[1],
                           bounds[2] - origin[0], bounds[3] - origin[1]))
        page.paste(crop, bounds[:2])
    else:
        page.paste(photo, origin)
    output_file.parent.mkdir(parents=True, exist_ok=True)
    page.save(output_file, dpi=(dpi, dpi), icc_profile=profile)
    return {**layout, "output": str(output_file), "dpi": dpi, "page_pixels": list(page_size_px),
            "image_origin_pixels": list(origin), "image_size_pixels": list(target),
            "limitation": "PNG page preview; CUPS scaling, color management and borderless expansion are not verified"}


def inspect_stream(input_file: Path) -> dict[str, object]:
    """Inspect known records without altering the captured job."""
    data = input_file.read_bytes()
    quality = asdict(quality_record(data)) if QUALITY_HEADER in data else None
    return {"input": str(input_file), "bytes": len(data), "q_setq": quality,
            "p_setq": [asdict(record) for record in page_quality_records(data)],
            "q_setb": [asdict(record) for record in abwp_records(data)],
            "limitation": "structural inspection only; absence of a record does not prove a job is valid or invalid"}


def plan(queue: str, input_file: Path, settings: list[str], ppd: Path | None) -> dict[str, object]:
    if not input_file.is_file():
        raise ValueError(f"input file not found: {input_file}")
    options: dict[str, object] | None = None
    if ppd is not None:
        if not ppd.is_file():
            raise ValueError(f"PPD not found: {ppd}")
        options = parse_ppd(ppd)["options"]
    if settings and options is None:
        raise ValueError("--set requires --ppd so Epson values can be validated")
    selected = {}
    for item in settings:
        name, value = parse_setting(item, options or {})
        option = (options or {}).get(name)
        if not isinstance(option, dict) or value not in {choice["value"] for choice in option["choices"]}:
            raise ValueError(f"option value not present in supplied PPD: {name}={value}")
        selected[name] = value
    if ppd is not None:
        conflicts = explicit_conflicts(ppd, selected)
        if conflicts:
            raise ValueError("PPD constraint: " + "; ".join(conflicts))
    lp_args = ["lp", "-d", queue]
    for name, value in selected.items():
        lp_args.extend(["-o", f"{name}={value}"])
    lp_args.append(str(input_file))
    return {"queue": queue, "input": str(input_file), "settings": selected, "lp_args": lp_args,
            "submission": "not submitted (dry run)", "ppd": str(ppd) if ppd else None,
            "constraint_check": "explicit settings only; queue defaults are not checked",
            "driver_adjustment_evidence": (
                "Pinned ET-8550 ESC/P-R2 offline captures map these controls to signed q-setq bytes; "
                "this plan does not verify the selected queue uses that driver or matches Print Layout"
                if any(name in selected for name in ("Brightness", "Contrast", "Saturation")) else None),
            "paper_geometry": paper_geometry(ppd, selected["PageSize"]) if ppd and "PageSize" in selected else None}


def submit(print_plan: dict[str, object], confirmed: bool) -> dict[str, object]:
    if not confirmed:
        raise ValueError("submit requires --confirm-submit")
    result = subprocess.run(print_plan["lp_args"], text=True, capture_output=True, check=False)
    return {**print_plan, "submission": "submitted" if result.returncode == 0 else "failed", "returncode": result.returncode,
            "stdout": result.stdout, "stderr": result.stderr}


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser(description=__doc__)
    result.add_argument("command", choices=("modes", "capabilities", "render", "layout", "page", "inspect-stream", "patch-quality", "plan", "submit"))
    result.add_argument("--pretty", action="store_true")
    result.add_argument("--input", type=Path)
    result.add_argument("--output", type=Path)
    result.add_argument("--mode", choices=tuple(MODE_INFO), default="direct")
    result.add_argument("--source-profile", type=Path)
    result.add_argument("--output-profile", type=Path)
    result.add_argument("--rendering-intent", type=int, choices=(0, 1, 2, 3), default=0)
    result.add_argument("--blackpoint", action=argparse.BooleanOptionalAction, default=True)
    result.add_argument("--queue", default="EPSON_ET_8550_Series")
    result.add_argument("--ppd", type=Path, help="optional Linux Epson PPD used to validate --set values")
    result.add_argument("--page-size", help="PPD page-size choice for layout")
    result.add_argument("--dpi", type=int, default=300, help="page image resolution")
    result.add_argument("--sizing", choices=("fit", "fill"), default="fit", help="fit the whole image or fill and crop")
    result.add_argument("--set", dest="settings", action="append", default=[], metavar="OPTION=VALUE")
    result.add_argument("--confirm-submit", action="store_true")
    for name in ("brightness", "contrast", "saturation"):
        result.add_argument(f"--driver-{name}", type=int, choices=range(-25, 26),
                            help=f"Epson Linux driver {name} setting (-25..25), distinct from local rendering")
    for name in ("brightness", "contrast", "saturation", "cyan", "magenta", "yellow", "shadows", "highlights"):
        result.add_argument(f"--{name.replace('_', '-')}", type=int, default=0)
    for name, default in (("abwp_brightness", 0), ("abwp_contrast", 0), ("abwp_shadow", 0), ("abwp_highlight", 0), ("abwp_gamma", 220)):
        result.add_argument(f"--{name.replace('_', '-')}", type=int, default=default)
    return result


def main() -> int:
    args = parser().parse_args()
    if args.command not in {"plan", "submit", "patch-quality"} and any(
        getattr(args, f"driver_{name}") is not None for name in ("brightness", "contrast", "saturation")
    ):
        parser().error("--driver-* adjustments apply only to plan or submit")
    try:
        if args.command == "modes":
            output: object = {"modes": MODE_INFO}
        elif args.command == "capabilities":
            if args.ppd is None:
                parser().error("capabilities requires --ppd")
            output = parse_ppd(args.ppd)
        elif args.command == "render":
            if args.input is None or args.output is None:
                parser().error("render requires --input and --output")
            output = render(args.input, args.output, args)
        elif args.command == "layout":
            if args.input is None or args.ppd is None or args.page_size is None:
                parser().error("layout requires --input, --ppd and --page-size")
            output = layout_fit(args.input, args.ppd, args.page_size, args.sizing)
        elif args.command == "page":
            if args.input is None or args.output is None or args.ppd is None or args.page_size is None:
                parser().error("page requires --input, --output, --ppd and --page-size")
            output = render_page(args.input, args.output, args.ppd, args.page_size, args.dpi, args.sizing)
        elif args.command == "inspect-stream":
            if args.input is None:
                parser().error("inspect-stream requires --input")
            output = inspect_stream(args.input)
        elif args.command == "patch-quality":
            if args.input is None or args.output is None:
                parser().error("patch-quality requires --input and --output")
            if args.input.resolve() == args.output.resolve():
                raise ValueError("patch-quality output must differ from input")
            patched = patch_quality(args.input.read_bytes(), brightness=args.driver_brightness,
                                    contrast=args.driver_contrast, saturation=args.driver_saturation)
            args.output.write_bytes(patched)
            output = {"input": str(args.input), "output": str(args.output), "bytes": len(patched),
                      "q_setq": asdict(quality_record(patched)), "submission": "not submitted",
                      "limitation": "patches an existing observed quality record; printer compatibility is not established"}
        else:
            if args.input is None:
                parser().error(f"{args.command} requires --input")
            settings = list(args.settings)
            for name in ("brightness", "contrast", "saturation"):
                value = getattr(args, f"driver_{name}")
                if value is not None:
                    option = name.capitalize()
                    if any(item.split("=", 1)[0] == option for item in settings):
                        raise ValueError(f"{option} specified by both --set and --driver-{name}")
                    settings.append(f"{option}={value}")
            print_plan = plan(args.queue, args.input, settings, args.ppd)
            output = submit(print_plan, args.confirm_submit) if args.command == "submit" else print_plan
    except (OSError, ValueError) as error:
        parser().error(str(error))
    json.dump(output, sys.stdout, indent=2 if args.pretty else None, sort_keys=True)
    print()
    return 1 if args.command == "submit" and output["returncode"] != 0 else 0


if __name__ == "__main__":
    raise SystemExit(main())
