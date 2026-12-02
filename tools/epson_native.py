#!/usr/bin/env python3
"""Build an ET-8550 ESC/P-R2 image job; submit only with explicit opt-in."""
from __future__ import annotations
import argparse
import json
import subprocess
import sys
import os
from pathlib import Path
from PIL import ImageOps
from epsonctl import render_image
from escprctl import patch_page_quality
from escpr_image import RESOLUTIONS, prepare_rgb
from epson_submit import send
from escpr_abwp_candidate import candidate as abwp_candidate, validate_options as validate_abwp_options

ROOT = Path(__file__).resolve().parents[1]
IMAGE = ROOT / "tools" / "escpr_image.py"
CAPTURE = ROOT / "ttmp" / "2026" / "12" / "01" / "EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup" / "scripts" / "22-capture-linux-escpr2.sh"
MEDIA_TYPES = ("PLAIN_DRAFT", "PLAIN_NORMAL", "PLAIN_HIGH", "LETTERHEAD_DRAFT", "LETTERHEAD_NORMAL", "LETTERHEAD_HIGH", "SFINE_NORMAL", "SFINE_HIGH",
               "PMMATT_NORMAL", "PMMATT_HIGH", "PLATINA_DRAFT", "PLATINA_NORMAL", "PLATINA_HIGH", "PMPHOTO_NORMAL", "PMPHOTO_HIGH",
               "PSGLOS_NORMAL", "PSGLOS_HIGH", "LCPP_NORMAL", "LCPP_HIGH", "VELVET_FINE_HIGH", "MINIPHOTO_HIGH", "ENV_NORMAL", "ENV_HIGH",
               "THICK1_HIGH", "THICK2_HIGH")
INPUT_SLOTS = ("RearPaperFeed", "Upper", "Lower", "Rear", "DiskTray", "Auto")
# Printable pixels at 720 dpi (every entry is even), and the IPP media name.
PAGE_SIZES = {"Letter": (5952, 7752, "na_letter_8.5x11in"),
              "A4": (5784, 8250, "iso_a4_210x297mm"),
              "2L": (3432, 4876, "na_5x7_5x7in"),
              "8x10": (5592, 7032, "na_govt-letter_8x10in"),
              "4X6FULL": (2712, 4152, "na_index-4x6_4x6in"),
              "T4X6FULL": (2880, 4320, "na_index-4x6_4x6in")}


def adjustment(value: int, name: str) -> int:
    if not -25 <= value <= 25:
        raise ValueError(f"{name} must be between -25 and 25")
    return value


def resolve_cmy_mode(local: tuple[int, int, int], native: tuple[int, int, int]) -> str:
    """Reject accidental double CMY adjustment and name the selected path."""
    if any(local) and any(native):
        raise ValueError("choose either local --cyan/--magenta/--yellow or native --native-cyan/--native-magenta/--native-yellow")
    return "native-p-setq" if any(native) else "local-render" if any(local) else "none"


def build(input_file: Path, evidence: Path, brightness: int, contrast: int, saturation: int,
          cyan: int = 0, magenta: int = 0, yellow: int = 0, shadows: int = 0, highlights: int = 0,
          native_cyan: int = 0, native_magenta: int = 0, native_yellow: int = 0,
          abwp: dict[str, int] | None = None, abw_raster: str = 'color', page_size: str = 'Letter',
          inset_mm: float = 0, sizing: str = 'fit', rotation: int = 0, preview: bool = False,
          ink_mode: str = 'color', resolution: int = 360, keep_white_rows: bool = False) -> Path:
    for name, value in {"brightness": brightness, "contrast": contrast, "saturation": saturation}.items():
        adjustment(value, name)
    raw = evidence / ("filter-input.gray" if ink_mode == 'mono' else "filter-input.rgb")
    output = evidence / "filter-output"
    adjusted = input_file
    local = {"cyan": cyan, "magenta": magenta, "yellow": yellow, "shadows": shadows, "highlights": highlights}
    native = {"cyan": native_cyan, "magenta": native_magenta, "yellow": native_yellow}
    for name, value in local.items():
        adjustment(value, name)
    for name, value in native.items():
        adjustment(value, f"native-{name}")
    resolve_cmy_mode((cyan, magenta, yellow), (native_cyan, native_magenta, native_yellow))
    if abw_raster not in ('color', 'grayscale') or (abwp is None and abw_raster != 'color'):
        raise ValueError('B&W raster must be color or grayscale and requires experimental B&W mode')
    if ink_mode not in ('color', 'mono'):
        raise ValueError('ink mode must be color or mono')
    if ink_mode == 'mono' and abwp is not None:
        raise ValueError('experimental q-setb candidate currently requires color ink mode')
    if abwp is not None:
        validate_abwp_options(**abwp)
        if evidence.exists():
            raise FileExistsError(f'B&W evidence directory already exists: {evidence}; choose a new directory')
    if page_size not in PAGE_SIZES:
        raise ValueError(f'unsupported page size: {page_size}')
    if resolution not in RESOLUTIONS:
        raise ValueError('resolution must be 360 or 720 dpi')
    width, height, _ = PAGE_SIZES[page_size]
    width, height = width * resolution // 720, height * resolution // 720
    if any(local.values()):
        adjusted = evidence / "local-adjusted.png"
        normalized = evidence / "local-source-srgb.png"
        normalized.parent.mkdir(parents=True, exist_ok=True)
        image, _color_space = prepare_rgb(input_file)
        image.save(normalized)
        render_image(normalized, adjusted, cyan=cyan, magenta=magenta, yellow=yellow, shadows=shadows, highlights=highlights)
    if abwp is not None and abw_raster == 'grayscale':
        image, _color_space = prepare_rgb(adjusted)
        adjusted = evidence / 'abwp-grayscale-source.png'
        adjusted.parent.mkdir(parents=True, exist_ok=True)
        ImageOps.grayscale(image).convert('RGB').save(adjusted)
    image_command = [sys.executable, str(IMAGE), "--input", str(adjusted), "--output", str(raw),
                     "--width", str(width), "--height", str(height), "--inset-mm", str(inset_mm),
                     "--sizing", sizing, "--rotation", str(rotation), "--dpi", str(resolution)]
    if preview:
        image_command += ['--preview', str(evidence / 'raster-preview.png')]
    if ink_mode == 'mono':
        image_command += ['--ink-mode', 'mono']
    if keep_white_rows:
        image_command += ['--keep-white-rows', '--report', str(evidence / 'raster.json')]
    subprocess.run(image_command, check=True)
    env = {**os.environ, "EPS_MEDIA_TYPE": os.environ.get("EPS_MEDIA_TYPE", "PMMATT_HIGH"), "EPS_INPUT_SLOT": os.environ.get("EPS_INPUT_SLOT", "RearPaperFeed"), "EPS_PAGE_SIZE": page_size, "EPS_INK": ink_mode.upper(), "EPS_RESOLUTION": str(resolution)}
    subprocess.run([str(CAPTURE), "--filter-input", str(raw), str(output), str(brightness), str(contrast), str(saturation)], check=True, env=env)
    stream = output / "output.escpr"
    if any(native.values()):
        patched = output / "output-native-cmy.escpr"
        patched.write_bytes(patch_page_quality(stream.read_bytes(), **native))
        stream = patched
    if abwp is not None:
        candidate_data, _ = abwp_candidate(stream.read_bytes(), **abwp)
        patched = output / "output-abwp-candidate.escpr"
        with patched.open('xb') as destination:
            destination.write(candidate_data)
        return patched
    return stream


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--evidence", type=Path, required=True, help="directory under this repository")
    parser.add_argument("--brightness", type=int, default=0)
    parser.add_argument("--contrast", type=int, default=0)
    parser.add_argument("--saturation", type=int, default=0)
    parser.add_argument("--media-type", choices=MEDIA_TYPES, default="PMMATT_HIGH")
    parser.add_argument("--input-slot", choices=INPUT_SLOTS, default="RearPaperFeed")
    parser.add_argument("--page-size", choices=PAGE_SIZES, default="Letter", help="output paper size; T4X6FULL is borderless 4x6 inches")
    parser.add_argument("--inset-mm", type=float, default=0, help="inset image inside raster to reduce edge cropping")
    parser.add_argument('--sizing', choices=('fit', 'fill'), default='fit', help='fit entire image or fill and crop')
    parser.add_argument('--rotation', type=int, choices=(0, 90, 180, 270), default=0, help='rotate clockwise in degrees')
    parser.add_argument('--resolution', type=int, choices=RESOLUTIONS, default=360,
                        help='raster dpi; the ET-8550 Linux PPD uses 360 for every media type')
    parser.add_argument('--preview', action='store_true', help='save a pre-filter raster PNG in the evidence directory')
    parser.add_argument('--ink-mode', choices=('color', 'mono'), default='color', help='Linux filter color or monochrome mode')
    for name in ("cyan", "magenta", "yellow", "shadows", "highlights"):
        parser.add_argument(f"--{name}", type=int, default=0, help="local image adjustment (-25..25)")
    parser.add_argument("--native-cyan", type=int, default=0, help="patch proven native p-setq CMY field (-25..25)")
    parser.add_argument("--native-magenta", type=int, default=0, help="patch proven native p-setq CMY field (-25..25)")
    parser.add_argument("--native-yellow", type=int, default=0, help="patch proven native p-setq CMY field (-25..25)")
    parser.add_argument("--experimental-abw", action="store_true", help="insert an experimental q-setb frame; raster behavior is unverified")
    parser.add_argument("--abw-raster", choices=('color', 'grayscale'), default='color',
                        help="experimental source raster for B&W (default: original color)")
    for name in ("gamma", "brightness", "contrast", "shadow", "highlight", "density", "circle-x", "circle-y", "highlight-point"):
        parser.add_argument(f"--abw-{name}", type=int, default=None, help="experimental B&W frame setting")
    printer_action = parser.add_mutually_exclusive_group()
    printer_action.add_argument("--validate-printer", action="store_true", help="validate IPP job attributes without printing")
    printer_action.add_argument("--confirm-submit", action="store_true", help="validate and submit the native stream")
    parser.add_argument("--printer-uri", default=os.environ.get("EPS_PRINTER_URI"), help="explicit ipp:// or ipps:// printer URI")
    args = parser.parse_args()
    if (args.validate_printer or args.confirm_submit) and not args.printer_uri:
        parser.error("--printer-uri (or EPS_PRINTER_URI) is required for printer operations")
    abwp = {name: getattr(args, 'abw_' + name) for name in
            ('gamma', 'brightness', 'contrast', 'shadow', 'highlight', 'density', 'circle_x', 'circle_y', 'highlight_point')}
    if (any(value is not None for value in abwp.values()) or args.abw_raster != 'color') and not args.experimental_abw:
        parser.error("B&W settings require --experimental-abw")
    abwp = {name: value for name, value in abwp.items() if value is not None} if args.experimental_abw else None
    try:
        os.environ["EPS_MEDIA_TYPE"] = args.media_type
        os.environ["EPS_INPUT_SLOT"] = args.input_slot
        stream = build(args.input, args.evidence, args.brightness, args.contrast, args.saturation,
                       args.cyan, args.magenta, args.yellow, args.shadows, args.highlights,
                       args.native_cyan, args.native_magenta, args.native_yellow, abwp=abwp, abw_raster=args.abw_raster, page_size=args.page_size, inset_mm=args.inset_mm, sizing=args.sizing, rotation=args.rotation, preview=args.preview, ink_mode=args.ink_mode, resolution=args.resolution)
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        parser.error(str(exc))
    result = {"stream": str(stream), "submission": "not submitted",
              "page_size": args.page_size, "inset_mm": args.inset_mm, "sizing": args.sizing, "rotation": args.rotation, "ink_mode": args.ink_mode, "resolution": args.resolution,
              "bw_mode": f"experimental native candidate; {args.abw_raster} raster" if args.experimental_abw else "not requested",
              "cmy_mode": resolve_cmy_mode((args.cyan, args.magenta, args.yellow),
                                           (args.native_cyan, args.native_magenta, args.native_yellow))}
    if args.validate_printer or args.confirm_submit:
        try:
            result["ipp"] = send(stream, args.evidence / "submission", args.printer_uri, submit=args.confirm_submit,
                                 media=PAGE_SIZES[args.page_size][2])
        except (ValueError, OSError, subprocess.CalledProcessError) as exc:
            parser.exit(1, f"IPP operation failed: {exc}; inspect {args.evidence / 'submission'} for details\n")
        result["submission"] = result["ipp"]["submission"]
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
