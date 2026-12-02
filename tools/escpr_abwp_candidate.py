#!/usr/bin/env python3
"""Build an offline experimental B&W candidate from an observed Linux stream.

This inserts a recovered q-setb frame before setj for the exact Linux job
prefix observed in this project. It neither converts the raster to grayscale
nor claims Epson Print Layout equivalence. It never submits a print job.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from escprctl import ABWP_HEADER, ABWP_TONE_GAMMA, QUALITY_HEADER, quality_record, bounded_i32

IMAGE_PROCESSING = b'\x1bq\x0a\x00\x00\x00seti'
JOB_START = b'\x1bj\x16\x00\x00\x00setj'
PAGE_START = b'\x1bp\x00\x00\x00\x00sttp'
MAX_HEADER = 4096


def validate_options(*, gamma: int = 220, brightness: int = 0,
                     contrast: int = 0, shadow: int = 0, highlight: int = 0,
                     density: int = 0, circle_x: int = 0, circle_y: int = 0,
                     highlight_point: int = 0) -> None:
    if gamma not in ABWP_TONE_GAMMA:
        raise ValueError('gamma must be 160, 180, 200, 220, or 240')
    for name, value in [('brightness', brightness), ('contrast', contrast), ('shadow', shadow), ('highlight', highlight)]:
        if not -25 <= value <= 25:
            raise ValueError(f'{name} must be between -25 and 25')
    if not -50 <= density <= 50:
        raise ValueError('density must be between -50 and 50')
    if highlight_point not in (0, 1, 2):
        raise ValueError('highlight point must be 0, 1, or 2')
    bounded_i32(circle_x, 'circle_x')
    bounded_i32(circle_y, 'circle_y')


def candidate(data: bytes, *, gamma: int = 220, brightness: int = 0,
              contrast: int = 0, shadow: int = 0, highlight: int = 0,
              density: int = 0, circle_x: int = 0, circle_y: int = 0,
              highlight_point: int = 0) -> tuple[bytes, int]:
    validate_options(gamma=gamma, brightness=brightness, contrast=contrast, shadow=shadow, highlight=highlight,
                     density=density, circle_x=circle_x, circle_y=circle_y, highlight_point=highlight_point)
    # Restrict anchors to the initial job header, never search compressed raster.
    header = data[:MAX_HEADER]
    quality = quality_record(header)
    if quality.color_mono != 0 or quality.color_plane != 3:
        raise ValueError('expected the observed three-plane color q-setq')
    first = quality.offset + len(QUALITY_HEADER) + 9
    if header[first:first + len(IMAGE_PROCESSING)] != IMAGE_PROCESSING:
        raise ValueError('expected seti immediately after q-setq')
    start = first + len(IMAGE_PROCESSING) + 10
    if header[start:start + len(JOB_START)] != JOB_START or len(header) < start + len(JOB_START) + 22:
        raise ValueError('expected complete setj immediately after seti')
    page = header.find(PAGE_START, start + len(JOB_START) + 22)
    if page < 0:
        raise ValueError('expected a page-start command in the initial job header')
    if ABWP_HEADER in header[:page]:
        raise ValueError('job already contains an Advanced B&W command')
    values = (circle_x, circle_y, gamma, brightness, contrast, shadow, highlight, density, highlight_point)
    payload = b''.join(bounded_i32(value, name).to_bytes(4, 'big', signed=True)
                       for name, value in zip(('circle_x', 'circle_y', 'gamma', 'brightness', 'contrast',
                                               'shadow', 'highlight', 'density', 'highlight_point'), values))
    return data[:start] + ABWP_HEADER + payload + data[start:], start


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True, help='new file; existing files are not overwritten')
    for name, default in [('gamma', 220), ('brightness', 0), ('contrast', 0), ('shadow', 0),
                          ('highlight', 0), ('density', 0), ('circle-x', 0), ('circle-y', 0), ('highlight-point', 0)]:
        parser.add_argument('--' + name, type=int, default=default)
    args = parser.parse_args()
    try:
        data, offset = candidate(args.input.read_bytes(), gamma=args.gamma, brightness=args.brightness,
                                 contrast=args.contrast, shadow=args.shadow, highlight=args.highlight,
                                 density=args.density, circle_x=args.circle_x, circle_y=args.circle_y,
                                 highlight_point=args.highlight_point)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with args.output.open('xb') as output:
            output.write(data)
    except (ValueError, OSError) as exc:
        parser.exit(1, f'candidate creation failed: {exc}\n')
    print(json.dumps({'output': str(args.output), 'bytes': len(data), 'inserted_at': offset,
                      'status': 'experimental offline candidate; raster and physical output unverified'}, sort_keys=True))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
