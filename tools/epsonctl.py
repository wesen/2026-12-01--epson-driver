#!/usr/bin/env python3
"""Inspect ET-8550 vendor capabilities without submitting a print job.

The Epson macOS PPD contains the canonical integer values used by the vendor
filter.  This utility exposes those choices as JSON so a future renderer and
submitter can validate settings before it hands work to CUPS.
"""

from __future__ import annotations

import argparse
import gzip
import json
import plistlib
import re
import subprocess
import sys
import time
from collections import OrderedDict
from pathlib import Path
from PIL import Image, ImageCms, ImageEnhance


DEFAULT_PPD = Path("/etc/cups/ppd/EPSON_ET_8550_Series.ppd")
DEFAULT_PROFILE_DIR = Path("/Library/Printers/EPSON/InkjetPrinter2/ICCProfiles")
DEFAULT_TICKET_SCHEMA = Path(
    "/Library/Printers/EPSON/InkjetPrinter2/Libraries/EPConvertManager.framework/"
    "Versions/A/Resources/PrintingDataToDisplayInfo.plist"
)
DEFAULT_LAYOUT_CACHE = Path.home() / (
    "Library/Application Support/com.epson.printlayout/Local Store/picStrage/"
    "PRN_EPSON_ET_8550_Series_IK_0.json"
)
TICKET_CHOICES = {
    "EPIJ_PageRegion": {"Letter"},
    "EPIJ_PageSize": {"Letter"},
    "PageSize": {"Letter"},
    "Resolution": {"720x720dpi"},
    "printer-resolution": {"720x720dpi"},
}
PRESETS = {
    "photo-matte-adobe-rgb": [
        "EPIJ_Medi=12", "EPIJ_FdSo=0", "EPIJ_Qual=306", "EPIJ_CMat=0",
        "EPIJ_CCor=6", "EPIJ_OSColMat=1", "EPIJ_PSrc=2", "EPIJ_Size=4",
        "EPIJ_PageSize=Letter", "EPIJ_PageRegion=Letter", "PageSize=Letter",
        "Resolution=720x720dpi", "printer-resolution=720x720dpi",
    ],
}
OPEN_UI = re.compile(r"^\*OpenUI \*(?P<name>[^/:]+)(?:/(?P<label>.+))?: (?P<kind>\S+)$")
DEFAULT = re.compile(r"^\*Default(?P<name>[^:]+): (?P<value>.+)$")


def parse_ppd(path: Path) -> dict[str, object]:
    """Return vendor options and choices while ignoring localized duplicates."""
    options: OrderedDict[str, dict[str, object]] = OrderedDict()
    # macOS installs Epson's PPD either expanded under /etc/cups/ppd or as the
    # vendor's compressed Resources copy. Both describe the same public
    # controls and must produce an identical capability/ticket inventory.
    with path.open("rb") as source:
        payload = source.read()
    if payload.startswith(b"\x1f\x8b"):
        payload = gzip.decompress(payload)
    for line in payload.decode("latin-1").splitlines():
        opened = OPEN_UI.match(line)
        if opened:
            name = opened["name"]
            options[name] = {"label": opened["label"] or name, "kind": opened["kind"], "default": None, "choices": []}
            continue
        default = DEFAULT.match(line)
        if default and default["name"] in options:
            options[default["name"]]["default"] = default["value"]
            continue
        if not line.startswith("*") or "." in line.split(" ", 1)[0]:
            continue
        for name, option in options.items():
            prefix = f"*{name} "
            if line.startswith(prefix):
                rest = line[len(prefix):]
                if "/" not in rest or ': ' not in rest:
                    break
                choice, _body = rest.split(': ', 1)
                value, label = choice.split("/", 1)
                option["choices"].append({"value": value, "label": label})
                break
    return {"ppd": str(path), "options": options}


def ticket_schema(path: Path, options: dict[str, object]) -> dict[str, object]:
    """Cross-reference Epson's private ticket fields with public PPD options.

    This reports the installed driver's schema without constructing, modifying,
    or submitting a private ticket.  A ``0_Base`` entry is presented verbatim:
    it is a schema fact, while the complete serializer remains separately
    evidenced by the driver analysis.
    """
    with path.open("rb") as source:
        document = plistlib.load(source)
    id_info = document.get("IDInfo") if isinstance(document, dict) else None
    if not isinstance(id_info, dict):
        raise ValueError("ticket schema is missing IDInfo")

    controls: list[dict[str, object]] = []
    mapped: set[str] = set()
    for ticket_field, entry in id_info.items():
        if not isinstance(ticket_field, str) or not isinstance(entry, dict):
            continue
        option_ids = entry.get("OptionID", {})
        if not isinstance(option_ids, dict):
            continue
        sources: list[dict[str, object]] = []
        for option_name, value_map in option_ids.items():
            if not isinstance(option_name, str) or option_name not in options or not isinstance(value_map, dict):
                continue
            option = options[option_name]
            if not isinstance(option, dict):
                continue
            mapped.add(option_name)
            sources.append({
                "ppd_option": option_name,
                "ppd_default": option.get("default"),
                "ppd_choices": option.get("choices", []),
                "ticket_value_map": value_map,
            })
        if sources:
            controls.append({
                "ticket_field": ticket_field,
                "item_id": entry.get("ItemID"),
                "byte_length": entry.get("ByteLength"),
                "sources": sources,
            })

    return {
        "ticket_schema": str(path),
        "controls": controls,
        "ppd_options_without_ticket_mapping": sorted(
            name for name in options if name.startswith("EPIJ_") and name not in mapped
        ),
        "note": "schema only; unmapped PPD options require separate driver evidence",
    }


def _numeric_key(value: str) -> tuple[int, str]:
    """Sort Epson's numeric IDs while retaining unexpected textual IDs."""
    try:
        return (int(value), value)
    except ValueError:
        return (2**31 - 1, value)


def print_layout_cache(path: Path) -> dict[str, object]:
    """Summarize Epson Print Layout's persisted printer capability cache.

    The cache is an application-side model. Its media, quality, and color IDs
    must not be assumed to equal PPD, ticket, or ESC/P-R values without a
    separate trace.
    """
    document = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(document, dict):
        raise ValueError("Print Layout cache is not a JSON object")
    defaults = document.get("DefaultSettings")
    media_info = document.get("MediaInfo")
    relations = document.get("RelationDatabase")
    if not isinstance(defaults, dict) or not isinstance(media_info, dict) or not isinstance(relations, list):
        raise ValueError("Print Layout cache is missing DefaultSettings, MediaInfo, or RelationDatabase")

    profiles: list[dict[str, str]] = []
    for media_id, metadata in media_info.items():
        if not isinstance(media_id, str) or not isinstance(metadata, dict):
            continue
        profile_sets = metadata.get("ICCProfilePathInfo")
        if not isinstance(profile_sets, list):
            continue
        for profile_set in profile_sets:
            if not isinstance(profile_set, dict):
                continue
            for size_entry in profile_set.values():
                if not isinstance(size_entry, dict):
                    continue
                for profile in size_entry.values():
                    if not isinstance(profile, dict):
                        continue
                    description = profile.get("ICCProfileDescription")
                    profile_path = profile.get("ICCProfilePath")
                    if isinstance(description, str) and isinstance(profile_path, str):
                        profiles.append({"media_id": media_id, "description": description, "path": profile_path})

    qualities: dict[tuple[str, str], set[str]] = {}
    for media_relation in relations:
        if not isinstance(media_relation, dict) or not isinstance(media_relation.get("MediaID"), str):
            continue
        media_id = media_relation["MediaID"]
        sizes = media_relation.get("SupportPaperSizes", [])
        if not isinstance(sizes, list):
            continue
        for size in sizes:
            sources = size.get("SupportPaperSources", []) if isinstance(size, dict) else []
            if not isinstance(sources, list):
                continue
            for source in sources:
                colors = source.get("SupportColors", []) if isinstance(source, dict) else []
                if not isinstance(colors, list):
                    continue
                for color in colors:
                    if not isinstance(color, dict) or not isinstance(color.get("ColorID"), str):
                        continue
                    quality_set = qualities.setdefault((media_id, color["ColorID"]), set())
                    supported = color.get("SupportQualities", [])
                    if not isinstance(supported, list):
                        continue
                    for quality in supported:
                        if isinstance(quality, dict) and isinstance(quality.get("QualityID"), str):
                            quality_set.add(quality["QualityID"])

    return {
        "layout_cache": str(path),
        "cache_version": document.get("CacheVersion"),
        "driver_version": document.get("DriverVersion"),
        "defaults": defaults,
        "media_profiles": sorted(profiles, key=lambda value: _numeric_key(value["media_id"])),
        "supported_quality_by_media_color": [
            {"media_id": media_id, "color_id": color_id,
             "quality_ids": sorted(values, key=_numeric_key)}
            for (media_id, color_id), values in sorted(qualities.items(), key=lambda pair: (_numeric_key(pair[0][0]), _numeric_key(pair[0][1])))
        ],
        "note": (
            "Print Layout cache values are application-side capability IDs; this "
            "report does not infer a PPD, ticket, or ESC/P-R conversion."
        ),
    }


def installed_profiles(directory: Path) -> list[str]:
    if not directory.is_dir():
        return []
    return sorted(str(path) for path in directory.rglob("*.icc") if "ET-8550" in path.name)


def parse_setting(text: str, options: dict[str, object]) -> tuple[str, str]:
    """Validate one PPD `Option=Value` setting and preserve Epson's value."""
    if "=" not in text:
        raise ValueError(f"setting must be Option=Value: {text}")
    name, value = text.split("=", 1)
    if value in TICKET_CHOICES.get(name, set()):
        return name, value
    option = options.get(name)
    if not isinstance(option, dict):
        raise ValueError(f"unknown Epson option: {name}")
    choices = option["choices"]
    if value not in {choice["value"] for choice in choices}:
        raise ValueError(f"invalid value for {name}: {value}")
    return name, value


def print_plan(queue: str, input_file: Path, settings: list[str], options: dict[str, object], preset: str | None = None) -> dict[str, object]:
    if not input_file.is_file():
        raise ValueError(f"input file not found: {input_file}")
    if preset is not None and preset not in PRESETS:
        raise ValueError(f"unknown preset: {preset}")
    selected = dict(parse_setting(item, options) for item in PRESETS.get(preset, []) + settings)
    lp_args = ["lp", "-d", queue]
    for name, value in selected.items():
        lp_args.extend(["-o", f"{name}={value}"])
    lp_args.append(str(input_file))
    return {"queue": queue, "input": str(input_file), "preset": preset, "settings": selected, "lp_args": lp_args, "submission": "not submitted (dry run)"}


def bounded_adjustment(value: int, name: str) -> int:
    if not -25 <= value <= 25:
        raise ValueError(f"{name} must be between -25 and 25")
    return value


def tonal_lut(shadows: int, highlights: int) -> list[int]:
    """Build a predictable local tone curve for the Epson-style controls.

    Positive shadow values lift darker tones most; positive highlight values
    lift lighter tones most.  The controls are intentionally local models,
    since the vendor filter's proprietary transform is unavailable.
    """
    bounded_adjustment(shadows, "shadows")
    bounded_adjustment(highlights, "highlights")
    return [max(0, min(255, round(
        value + shadows * 255 / 100 * (1 - value / 255) ** 2
        + highlights * 255 / 100 * (value / 255) ** 2
    ))) for value in range(256)]


def render_image(input_file: Path, output_file: Path, brightness: int = 0, contrast: int = 0,
                 saturation: int = 0, cyan: int = 0, magenta: int = 0, yellow: int = 0,
                 shadows: int = 0, highlights: int = 0,
                 source_profile: Path | None = None, printer_profile: Path | None = None) -> dict[str, object]:
    """Render deterministic local adjustments; this is not Epson's proprietary LUT."""
    values = {"brightness": brightness, "contrast": contrast, "saturation": saturation,
              "cyan": cyan, "magenta": magenta, "yellow": yellow,
              "shadows": shadows, "highlights": highlights}
    for name, value in values.items():
        bounded_adjustment(value, name)
    with Image.open(input_file) as source:
        image = source.convert("RGB")
        image = ImageEnhance.Brightness(image).enhance(1 + brightness / 100)
        image = ImageEnhance.Contrast(image).enhance(1 + contrast / 100)
        image = ImageEnhance.Color(image).enhance(1 + saturation / 100)
        tone = tonal_lut(shadows, highlights)
        image = image.point(tone * len(image.getbands()))
        offsets = (-round(cyan * 255 / 100), -round(magenta * 255 / 100), -round(yellow * 255 / 100))
        channels = [channel.point(lambda value, offset=offset: max(0, min(255, value + offset)))
                    for channel, offset in zip(image.split(), offsets)]
        image = Image.merge("RGB", channels)
        profile_bytes = None
        if printer_profile is not None:
            if not printer_profile.is_file():
                raise ValueError(f"printer profile not found: {printer_profile}")
            source = ImageCms.getOpenProfile(str(source_profile)) if source_profile else ImageCms.createProfile("sRGB")
            destination = ImageCms.getOpenProfile(str(printer_profile))
            image = ImageCms.profileToProfile(image, source, destination, outputMode="RGB")
            profile_bytes = destination.tobytes()
        output_file.parent.mkdir(parents=True, exist_ok=True)
        image.save(output_file, icc_profile=profile_bytes)
    return {"input": str(input_file), "output": str(output_file), "adjustments": values,
            "source_profile": str(source_profile) if source_profile else "sRGB",
            "printer_profile": str(printer_profile) if printer_profile else None,
            "note": "local RGB adjustment; not a claim of Epson LUT equivalence"}


def wait_for_job(job_id: str, timeout_seconds: int) -> dict[str, object]:
    """Poll CUPS for one job without treating disappearance as success.

    macOS ``lpstat`` accepts destinations after ``-o`` but not job IDs.  List
    the selected job class and match the returned records instead, so an
    invalid query cannot make an in-flight job look as though it vanished.
    """
    deadline = time.monotonic() + timeout_seconds
    while True:
        active = subprocess.run(["lpstat", "-W", "not-completed", "-o"], text=True, capture_output=True, check=False)
        if active.returncode != 0:
            return {"job_id": job_id, "status": "poll-error"}
        if not any(line.split() and line.split()[0] == job_id for line in active.stdout.splitlines()):
            completed = subprocess.run(["lpstat", "-W", "completed", "-o"], text=True, capture_output=True, check=False)
            if completed.returncode != 0:
                return {"job_id": job_id, "status": "poll-error"}
            found = any(line.split() and line.split()[0] == job_id for line in completed.stdout.splitlines())
            return {"job_id": job_id, "status": "completed" if found else "no-longer-active"}
        if time.monotonic() >= deadline:
            return {"job_id": job_id, "status": "timeout"}
        time.sleep(1)


def submit_plan(plan: dict[str, object], confirmed: bool, wait_seconds: int = 0) -> dict[str, object]:
    """Submit a previously validated plan only after an explicit CLI opt-in."""
    if not confirmed:
        raise ValueError("submit requires --confirm-submit")
    result = subprocess.run(plan["lp_args"], text=True, capture_output=True, check=False)
    output = {**plan, "submission": "submitted", "returncode": result.returncode,
              "stdout": result.stdout, "stderr": result.stderr}
    match = re.search(r"request id is (\S+)", result.stdout)
    if wait_seconds > 0 and result.returncode == 0 and match:
        output["completion"] = wait_for_job(match.group(1), wait_seconds)
    return output


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ppd", type=Path, default=DEFAULT_PPD)
    parser.add_argument("--profile-dir", type=Path, default=DEFAULT_PROFILE_DIR)
    parser.add_argument("--ticket-schema", type=Path, default=DEFAULT_TICKET_SCHEMA,
                        help="installed Epson PrintingDataToDisplayInfo.plist for the ticket command")
    parser.add_argument("--layout-cache", type=Path, default=DEFAULT_LAYOUT_CACHE,
                        help="saved Epson Print Layout printer-capability JSON for layout-cache")
    parser.add_argument("--pretty", action="store_true", help="indent JSON output")
    parser.add_argument("--queue", default="EPSON_ET_8550_Series", help="target queue used only in a print plan")
    parser.add_argument("--input", type=Path, help="image or document for a print plan; never submitted")
    parser.add_argument("--output", type=Path, help="output image for render")
    parser.add_argument("--source-profile", type=Path, help="optional source ICC profile for render")
    parser.add_argument("--printer-profile", type=Path, help="optional output ICC profile for render")
    parser.add_argument("--confirm-submit", action="store_true", help="allow the submit command to invoke lp")
    parser.add_argument("--wait-seconds", type=int, default=0, help="after submit, poll this job for at most N seconds")
    parser.add_argument("--preset", choices=tuple(PRESETS), help="verified Epson/CUPS ticket preset for a print plan")
    parser.add_argument("--set", dest="settings", action="append", default=[], metavar="OPTION=VALUE", help="validated Epson PPD setting; repeat as needed")
    for name in ("brightness", "contrast", "saturation", "cyan", "magenta", "yellow", "shadows", "highlights"):
        parser.add_argument(f"--{name}", type=int, default=0, help="local RGB adjustment (-25..25) for render")
    parser.add_argument("command", choices=("capabilities", "color", "profiles", "ticket", "layout-cache", "plan", "render", "submit"))
    args = parser.parse_args()
    if not args.ppd.is_file():
        parser.error(f"PPD not found: {args.ppd}")

    manifest = parse_ppd(args.ppd)
    if args.command == "render":
        if args.input is None or args.output is None:
            parser.error("render requires --input and --output")
        try:
            output = render_image(args.input, args.output, args.brightness, args.contrast, args.saturation,
                                  args.cyan, args.magenta, args.yellow, args.shadows, args.highlights,
                                  args.source_profile, args.printer_profile)
        except (ValueError, OSError) as exc:
            parser.error(str(exc))
    elif args.command == "profiles":
        output: object = {"profiles": installed_profiles(args.profile_dir)}
    elif args.command == "ticket":
        try:
            output = ticket_schema(args.ticket_schema, manifest["options"])
        except (OSError, ValueError, plistlib.InvalidFileException) as exc:
            parser.error(str(exc))
    elif args.command == "layout-cache":
        try:
            output = print_layout_cache(args.layout_cache)
        except (OSError, ValueError, json.JSONDecodeError) as exc:
            parser.error(str(exc))
    elif args.command in {"plan", "submit"}:
        if args.input is None:
            parser.error(f"{args.command} requires --input")
        try:
            plan = print_plan(args.queue, args.input, args.settings, manifest["options"], args.preset)
            output = submit_plan(plan, args.confirm_submit, args.wait_seconds) if args.command == "submit" else plan
        except ValueError as exc:
            parser.error(str(exc))
    elif args.command == "color":
        wanted = {"EPIJ_Ink_", "EPIJ_CMat", "EPIJ_CCor", "EPIJ_Gamm", "EPIJ_Brit", "EPIJ_Cont", "EPIJ_Satu", "EPIJ_Cyan", "EPIJ_Mage", "EPIJ_Yell", "EPIJ_ShTo", "EPIJ_HiTo", "EPIJ_OSColMat"}
        output = {"ppd": manifest["ppd"], "options": {key: value for key, value in manifest["options"].items() if key in wanted}, "profiles": installed_profiles(args.profile_dir)}
    else:
        output = manifest
    json.dump(output, sys.stdout, indent=2 if args.pretty else None, sort_keys=False)
    print()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
