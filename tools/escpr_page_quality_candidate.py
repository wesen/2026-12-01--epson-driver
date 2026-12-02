#!/usr/bin/env python3
"""Construct an unverified first-page ESC/P-R2 page-quality candidate offline.

The macOS command order suggests inserting p-setq after sttp. The caller must
provide the unknown LUT, gamma and duty values explicitly. No printing occurs.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from escprctl import PAGE_QUALITY_HEADER, QUALITY_HEADER, patch_page_quality, quality_record
from escpr_abwp_candidate import IMAGE_PROCESSING, JOB_START, MAX_HEADER, PAGE_START

PAGE_NUMBER = b'\x1bp\x01\x00\x00\x00setn'


def candidate(data: bytes, *, lut: int, gamma: int, duty: int,
              cyan: int = 0, magenta: int = 0, yellow: int = 0) -> tuple[bytes, int]:
    """Insert an experimental p-setq after the first observed page start."""
    if not 0 <= lut <= 255 or not 0 <= gamma <= 65535 or not -128 <= duty <= 127:
        raise ValueError('LUT, gamma, or duty is outside its wire range')
    if any(not -25 <= value <= 25 for value in (cyan, magenta, yellow)):
        raise ValueError('CMY adjustments must be between -25 and 25')
    header = data[:MAX_HEADER]
    quality = quality_record(header)
    if (quality.color_mono, quality.color_plane) != (0, 3):
        raise ValueError('expected the observed three-plane color q-setq')
    first = quality.offset + len(QUALITY_HEADER) + 9
    if header[first:first + len(IMAGE_PROCESSING)] != IMAGE_PROCESSING:
        raise ValueError('expected seti after q-setq')
    start = first + len(IMAGE_PROCESSING) + 10
    if header[start:start + len(JOB_START)] != JOB_START or len(header) < start + len(JOB_START) + 22:
        raise ValueError('expected complete setj after seti')
    page = start + len(JOB_START) + 22
    if header[page:page + len(PAGE_START)] != PAGE_START:
        raise ValueError('expected page start immediately after setj')
    insertion = page + len(PAGE_START)
    if header[insertion:insertion + len(PAGE_NUMBER) + 1] != PAGE_NUMBER + b'\0':
        raise ValueError('expected page-number zero immediately after page start')
    if PAGE_QUALITY_HEADER in header[:insertion + len(PAGE_NUMBER) + 1]:
        raise ValueError('page quality frame already present')
    payload = bytes((quality.color_mono, quality.color_plane, lut)) + gamma.to_bytes(2, 'big') + bytes((duty & 255,)) + bytes(6)
    frame = PAGE_QUALITY_HEADER + payload
    frame = patch_page_quality(frame, cyan=cyan, magenta=magenta, yellow=yellow)
    return data[:insertion] + frame + data[insertion:], insertion


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    for name in ('lut', 'gamma', 'duty'):
        parser.add_argument('--' + name, type=int, required=True, help='explicit unverified raw wire value')
    for name in ('cyan', 'magenta', 'yellow'):
        parser.add_argument('--' + name, type=int, default=0)
    args = parser.parse_args()
    try:
        data, offset = candidate(args.input.read_bytes(), lut=args.lut, gamma=args.gamma, duty=args.duty,
                                 cyan=args.cyan, magenta=args.magenta, yellow=args.yellow)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with args.output.open('xb') as output:
            output.write(data)
    except (OSError, ValueError) as exc:
        parser.exit(1, f'candidate creation failed: {exc}\n')
    print(json.dumps({'output': str(args.output), 'inserted_at': offset,
                      'status': 'offline experimental first-page candidate; no physical verification'}, sort_keys=True))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
