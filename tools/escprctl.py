#!/usr/bin/env python3
"""Inspect and patch only the observed ESC/P-R2 `q-setq` color controls.

This is intentionally narrow. It recognizes the 9-byte quality record emitted
by the pinned ET-8550 Linux filter and preserves every other byte of the job.
It does not submit data to a printer.
"""

from __future__ import annotations

import argparse
import json
from dataclasses import dataclass, asdict
from pathlib import Path


QUALITY_HEADER = b"\x1bq\x09\x00\x00\x00setq"
QUALITY_LENGTH = 9
ADJUSTMENT_OFFSETS = {"brightness": 3, "contrast": 4, "saturation": 5}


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


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True, help="complete ESC/P-R2 stream to inspect")
    parser.add_argument("--output", type=Path, help="required only when patching a stream")
    parser.add_argument("--brightness", type=int, help="native q-setq value (-50..50)")
    parser.add_argument("--contrast", type=int, help="native q-setq value (-50..50)")
    parser.add_argument("--saturation", type=int, help="native q-setq value (-50..50)")
    parser.add_argument("command", choices=("inspect", "patch"))
    args = parser.parse_args()
    data = args.input.read_bytes()
    if args.command == "inspect":
        print(json.dumps(asdict(quality_record(data)), sort_keys=True))
        return 0
    if args.output is None:
        parser.error("patch requires --output")
    try:
        output = patch_quality(data, brightness=args.brightness, contrast=args.contrast, saturation=args.saturation)
    except ValueError as exc:
        parser.error(str(exc))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(output)
    print(json.dumps({"input": str(args.input), "output": str(args.output), "quality": asdict(quality_record(output))}, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
