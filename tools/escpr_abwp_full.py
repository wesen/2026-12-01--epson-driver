#!/usr/bin/env python3
"""Add the full Advanced B&W or color command set to a color job from Epson's Linux filter.

Adds q-setb (our field layout, from the Mac driver) plus the companion commands
that upstream/escpr2-tools sends: m-seti, m-setm, u-chku and p-setq (LUT 7 for B&W,
6 for color). Color jobs get the companions only, without q-setb.
The companions come from that third-party project, not from an Epson capture.
The picture data is not changed. This never prints.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from escpr_abwp_candidate import JOB_START, MAX_HEADER, candidate as add_setb
from escpr_page_quality_candidate import candidate as add_page_quality

ABW_LUT, COLOR_LUT = 7, 6
PAGE_GAMMA = 220
# Paper-size IDs, keyed by setj paper width and height in pixels at 360 dpi.
MEDIA_SIZE_IDS = {(3060, 3960): 1, (2976, 4209): 0, (1440, 2160): 10, (1800, 2522): 28, (2880, 3600): 12}
# Letter, A4, 4x6, 5x7, 8x10. Values from upstream/escpr2-tools.


def build(data: bytes, *, bw: bool = True, **abw: int) -> bytes:
    if abw and not bw:
        raise ValueError('B&W settings need a B&W job')
    job = data[:MAX_HEADER].find(JOB_START)
    if job < 0:
        raise ValueError('job has no setj command')
    body = job + len(JOB_START)
    size = tuple(int.from_bytes(data[body + i:body + i + 4], 'big') for i in (0, 4))
    if size not in MEDIA_SIZE_IDS:
        raise ValueError(f'no paper-size ID known for {size}; build Letter, A4, 4x6, 5x7 or 8x10 at 360 dpi')
    companions = (b'\x1bm\x04\x00\x00\x00seti' + bytes(4)
                  + b'\x1bm\x07\x00\x00\x00setm' + bytes((MEDIA_SIZE_IDS[size], 0, 0, 0x63, 0, 0, 0))
                  + b'\x1bu\x02\x00\x00\x00chku' + b'\x01\x00')
    data, _ = add_page_quality(data, lut=ABW_LUT if bw else COLOR_LUT, gamma=PAGE_GAMMA, duty=0)
    if bw:
        data, _ = add_setb(data, **abw)
    job = data[:MAX_HEADER].find(JOB_START)
    return data[:job] + companions + data[job:]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True, help='new file; existing files are not overwritten')
    for name in ('gamma', 'brightness', 'contrast', 'shadow', 'highlight', 'density', 'circle-x', 'circle-y', 'highlight-point'):
        parser.add_argument('--' + name, type=int, default=220 if name == 'gamma' else 0)
    args = vars(parser.parse_args())
    source, output = args.pop('input'), args.pop('output')
    try:
        result = build(source.read_bytes(), **args)
        with output.open('xb') as handle:
            handle.write(result)
    except (ValueError, OSError) as exc:
        parser.exit(1, f'failed: {exc}\n')
    print(json.dumps({'output': str(output), 'bytes': len(result), **args}))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
