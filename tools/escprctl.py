#!/usr/bin/env python3
"""Inspect observed ESC/P-R2 `setq` records and patch confirmed control bytes.

This is intentionally narrow. It recognizes the 9-byte quality record emitted
by the pinned ET-8550 Linux filter and preserves every other byte of the job.
It also patches all six manual-control bytes in `p-setq`, which the installed
ET-8550 macOS driver's active ESC/P-R Lv5 command manager statically proves.
It does not submit data to a printer.
"""

from __future__ import annotations

import argparse
import json
from dataclasses import dataclass, asdict
from pathlib import Path


QUALITY_HEADER = b"\x1bq\x09\x00\x00\x00setq"
QUALITY_LENGTH = 9
PAGE_QUALITY_HEADER = b"\x1bp\x0c\x00\x00\x00setq"
PAGE_QUALITY_LENGTH = 12
ADJUSTMENT_OFFSETS = {"brightness": 3, "contrast": 4, "saturation": 5}
PAGE_ADJUSTMENT_OFFSETS = {"brightness": 6, "contrast": 7, "saturation": 8}
CMY_OFFSETS = {"cyan": 9, "magenta": 10, "yellow": 11}


@dataclass(frozen=True)
class QualityRecord:
    """The observed ET-8550 Linux-driver `ESC q ... setq` record."""

    offset: int
    media_type_id: int
    print_quality: int
    color_mono: int
    brightness: int
    contrast: int
    saturation: int
    color_plane: int
    palette_size: int


@dataclass(frozen=True)
class PageQualityRecord:
    """A decode of the macOS driver's active ESC/P-R page-quality command."""

    offset: int
    color_mono: int
    color_plane: int
    lut: int
    gamma_correct: int
    print_duty: int
    brightness: int
    contrast: int
    saturation: int
    r_adjustment: int
    g_adjustment: int
    b_adjustment: int


def signed_byte(value: int) -> int:
    return value - 256 if value >= 128 else value


def quality_record(data: bytes) -> QualityRecord:
    """Find exactly one observed q-setq record, rejecting ambiguous streams."""
    offset = data.find(QUALITY_HEADER)
    if offset < 0:
        raise ValueError("observed q-setq header not found")
    second = data.find(QUALITY_HEADER, offset + 1)
    if second >= 0:
        raise ValueError(f"ambiguous q-setq records at offsets {offset} and {second}")
    payload_offset = offset + len(QUALITY_HEADER)
    payload = data[payload_offset:payload_offset + QUALITY_LENGTH]
    if len(payload) != QUALITY_LENGTH:
        raise ValueError("truncated q-setq payload")
    return QualityRecord(
        offset=offset,
        media_type_id=payload[0],
        print_quality=payload[1],
        color_mono=payload[2],
        brightness=signed_byte(payload[3]),
        contrast=signed_byte(payload[4]),
        saturation=signed_byte(payload[5]),
        color_plane=payload[6],
        palette_size=int.from_bytes(payload[7:9], "big"),
    )


def page_quality_records(data: bytes) -> list[PageQualityRecord]:
    """Decode every complete p-setq record without assuming its value semantics."""
    records: list[PageQualityRecord] = []
    offset = data.find(PAGE_QUALITY_HEADER)
    while offset >= 0:
        payload_offset = offset + len(PAGE_QUALITY_HEADER)
        payload = data[payload_offset:payload_offset + PAGE_QUALITY_LENGTH]
        if len(payload) != PAGE_QUALITY_LENGTH:
            raise ValueError(f"truncated p-setq payload at offset {offset}")
        records.append(PageQualityRecord(
            offset=offset,
            color_mono=payload[0],
            color_plane=payload[1],
            lut=payload[2],
            gamma_correct=int.from_bytes(payload[3:5], "big"),
            print_duty=payload[5],
            brightness=signed_byte(payload[6]),
            contrast=signed_byte(payload[7]),
            saturation=signed_byte(payload[8]),
            r_adjustment=payload[9],
            g_adjustment=payload[10],
            b_adjustment=payload[11],
        ))
        offset = data.find(PAGE_QUALITY_HEADER, offset + 1)
    return records


def bounded_adjustment(value: int, name: str) -> int:
    if not -50 <= value <= 50:
        raise ValueError(f"{name} must be between -50 and 50 for the observed Linux ESC/P-R2 record")
    return value


def patch_quality(data: bytes, *, brightness: int | None = None,
                  contrast: int | None = None, saturation: int | None = None) -> bytes:
    """Return an identical stream except for selected, observed signed bytes."""
    record = quality_record(data)
    requested = {"brightness": brightness, "contrast": contrast, "saturation": saturation}
    if all(value is None for value in requested.values()):
        raise ValueError("at least one q-setq adjustment is required")
    output = bytearray(data)
    payload_offset = record.offset + len(QUALITY_HEADER)
    for name, value in requested.items():
        if value is not None:
            output[payload_offset + ADJUSTMENT_OFFSETS[name]] = bounded_adjustment(value, name) & 0xff
    return bytes(output)


def bounded_page_adjustment(value: int, name: str) -> int:
    if not -25 <= value <= 25:
        raise ValueError(f"{name} must be between -25 and 25 for the macOS Epson page-quality control")
    return value


def patch_page_quality(data: bytes, *, brightness: int | None = None,
                       contrast: int | None = None, saturation: int | None = None,
                       cyan: int | None = None,
                       magenta: int | None = None, yellow: int | None = None) -> bytes:
    """Patch proven macOS fields in every complete `p-setq` record.

    The selected ET-8550 macOS serializer stores brightness, contrast, and
    saturation as signed values at command offsets 16–18 (payload 6–8). It
    stores CMY at command offsets 19–21 (payload 9–11) as
    ``(-slider) mod 256``. Applying every record keeps a multi-page stream
    internally consistent.
    """
    adjustments = {"brightness": brightness, "contrast": contrast, "saturation": saturation}
    cmy = {"cyan": cyan, "magenta": magenta, "yellow": yellow}
    requested = {**adjustments, **cmy}
    if all(value is None for value in requested.values()):
        raise ValueError("at least one p-setq adjustment is required")
    records = page_quality_records(data)
    if not records:
        raise ValueError("macOS p-setq record not found")
    output = bytearray(data)
    for record in records:
        payload_offset = record.offset + len(PAGE_QUALITY_HEADER)
        for name, value in adjustments.items():
            if value is not None:
                output[payload_offset + PAGE_ADJUSTMENT_OFFSETS[name]] = bounded_page_adjustment(value, name) & 0xff
        for name, value in cmy.items():
            if value is not None:
                output[payload_offset + CMY_OFFSETS[name]] = (-bounded_page_adjustment(value, name)) & 0xff
    return bytes(output)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True, help="complete ESC/P-R2 stream to inspect")
    parser.add_argument("--output", type=Path, help="required only when patching a stream")
    parser.add_argument("--brightness", type=int, help="native q-setq value (-50..50)")
    parser.add_argument("--contrast", type=int, help="native q-setq value (-50..50)")
    parser.add_argument("--saturation", type=int, help="native q-setq value (-50..50)")
    parser.add_argument("--page-brightness", type=int, help="macOS p-setq brightness (-25..25)")
    parser.add_argument("--page-contrast", type=int, help="macOS p-setq contrast (-25..25)")
    parser.add_argument("--page-saturation", type=int, help="macOS p-setq saturation (-25..25)")
    parser.add_argument("--cyan", type=int, help="macOS p-setq cyan slider (-25..25)")
    parser.add_argument("--magenta", type=int, help="macOS p-setq magenta slider (-25..25)")
    parser.add_argument("--yellow", type=int, help="macOS p-setq yellow slider (-25..25)")
    parser.add_argument("command", choices=("inspect", "inspect-page", "patch"))
    args = parser.parse_args()
    data = args.input.read_bytes()
    if args.command == "inspect":
        print(json.dumps(asdict(quality_record(data)), sort_keys=True))
        return 0
    if args.command == "inspect-page":
        print(json.dumps([asdict(record) for record in page_quality_records(data)], sort_keys=True))
        return 0
    if args.output is None:
        parser.error("patch requires --output")
    try:
        has_quality = any(value is not None for value in (args.brightness, args.contrast, args.saturation))
        has_page_quality = any(value is not None for value in (
            args.page_brightness, args.page_contrast, args.page_saturation,
            args.cyan, args.magenta, args.yellow,
        ))
        if not has_quality and not has_page_quality:
            raise ValueError("at least one q-setq or p-setq adjustment is required")
        output = data
        if has_quality:
            output = patch_quality(output, brightness=args.brightness, contrast=args.contrast, saturation=args.saturation)
        if has_page_quality:
            output = patch_page_quality(
                output, brightness=args.page_brightness, contrast=args.page_contrast,
                saturation=args.page_saturation, cyan=args.cyan, magenta=args.magenta,
                yellow=args.yellow,
            )
    except ValueError as exc:
        parser.error(str(exc))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(output)
    result = {"input": str(args.input), "output": str(args.output)}
    if has_quality:
        result["quality"] = asdict(quality_record(output))
    if has_page_quality:
        result["page_quality"] = [asdict(record) for record in page_quality_records(output)]
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
