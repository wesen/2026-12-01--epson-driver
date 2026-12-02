#!/usr/bin/env python3
"""Prepare an offline experimental q-setb control comparison; never print."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from escpr_abwp_candidate import candidate
from escprctl import ABWP_HEADER, ABWP_OFFSETS, abwp_records

FIELDS = {'brightness': 'brightness', 'contrast': 'contrast',
          'shadow': 'shadow_tonality', 'highlight': 'highlight_tonality',
          'density': 'max_optical_density'}
FRAME_SIZE = len(ABWP_HEADER) + 36


def prepare(stream: Path, output_dir: Path, *, control: str, baseline: int = 0,
            variant: int = 10, gamma: int = 220) -> dict:
    if control not in FIELDS:
        raise ValueError('unsupported Advanced B&W control')
    if baseline == variant:
        raise ValueError('baseline and variant must differ')
    original = stream.read_bytes()
    first, first_offset = candidate(original, gamma=gamma, **{control: baseline})
    second, second_offset = candidate(original, gamma=gamma, **{control: variant})
    if first_offset != second_offset or len(first) != len(second):
        raise ValueError('candidate frame positions do not match')
    if first[:first_offset] + first[first_offset + FRAME_SIZE:] != original:
        raise ValueError('baseline did not preserve the source stream')
    if second[:second_offset] + second[second_offset + FRAME_SIZE:] != original:
        raise ValueError('variant did not preserve the source stream')
    field_offset = first_offset + len(ABWP_HEADER) + ABWP_OFFSETS[FIELDS[control]]
    if first[:field_offset] != second[:field_offset] or first[field_offset + 4:] != second[field_offset + 4:]:
        raise ValueError('comparison differs outside the selected four-byte field')
    if first[field_offset:field_offset + 4] == second[field_offset:field_offset + 4]:
        raise ValueError('selected field is unchanged')
    first_record, = abwp_records(first[:first_offset + FRAME_SIZE])
    second_record, = abwp_records(second[:second_offset + FRAME_SIZE])
    if (getattr(first_record, FIELDS[control]), getattr(second_record, FIELDS[control])) != (baseline, variant):
        raise ValueError('decoded comparison values do not match requested values')
    result = {'source': str(stream), 'control': control, 'gamma': gamma, 'frame_offset': first_offset,
              'field_offset': field_offset, 'baseline_value': baseline, 'variant_value': variant,
              'baseline_bytes': first[field_offset:field_offset + 4].hex(),
              'variant_bytes': second[field_offset:field_offset + 4].hex(), 'bytes': len(first),
              'source_sha256': hashlib.sha256(original).hexdigest(),
              'baseline_sha256': hashlib.sha256(first).hexdigest(),
              'variant_sha256': hashlib.sha256(second).hexdigest(),
              'status': 'experimental inserted q-setb; raster and physical behavior unverified'}
    output_dir.mkdir(parents=True, exist_ok=False)
    (output_dir / 'baseline.escpr').write_bytes(first)
    (output_dir / 'variant.escpr').write_bytes(second)
    (output_dir / 'comparison.json').write_text(json.dumps(result, indent=2, sort_keys=True) + '\n')
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, required=True)
    parser.add_argument('--output-dir', type=Path, required=True)
    parser.add_argument('--control', choices=tuple(FIELDS), required=True)
    parser.add_argument('--baseline', type=int, default=0)
    parser.add_argument('--variant', type=int, default=10)
    parser.add_argument('--gamma', type=int, default=220)
    args = parser.parse_args()
    try:
        print(json.dumps(prepare(args.input, args.output_dir, control=args.control,
                                 baseline=args.baseline, variant=args.variant, gamma=args.gamma), sort_keys=True))
    except (OSError, ValueError) as exc:
        parser.exit(1, f'B&W comparison preparation failed: {exc}\n')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
