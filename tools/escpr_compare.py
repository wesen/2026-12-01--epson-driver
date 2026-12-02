#!/usr/bin/env python3
"""Prepare a one-field q-setq differential pair; never submit to a printer."""
from __future__ import annotations

import argparse
import hashlib
import json
from dataclasses import asdict
from pathlib import Path

from escprctl import ADJUSTMENT_OFFSETS, QUALITY_HEADER, patch_quality, quality_record


def prepare(stream: Path, output_dir: Path, *, control: str, baseline: int = 0, variant: int = 25) -> dict:
    if control not in ADJUSTMENT_OFFSETS:
        raise ValueError('control must be brightness, contrast, or saturation')
    if baseline == variant:
        raise ValueError('baseline and variant must differ')
    original = stream.read_bytes()
    initial = quality_record(original)
    first = patch_quality(original, **{control: baseline})
    second = patch_quality(original, **{control: variant})
    offset = initial.offset + len(QUALITY_HEADER) + ADJUSTMENT_OFFSETS[control]
    if len(first) != len(second) or first[:offset] != second[:offset] or first[offset + 1:] != second[offset + 1:]:
        raise ValueError('comparison streams differ outside the selected byte')
    if first[offset] == second[offset]:
        raise ValueError('selected byte is unchanged')
    result = {
        'source': str(stream), 'control': control, 'offset': offset,
        'baseline_value': baseline, 'variant_value': variant,
        'baseline_byte': first[offset], 'variant_byte': second[offset],
        'bytes': len(first), 'source_quality': asdict(initial),
        'baseline_sha256': hashlib.sha256(first).hexdigest(),
        'variant_sha256': hashlib.sha256(second).hexdigest(),
        'status': 'prepared offline; physical behavior unverified',
    }
    output_dir.mkdir(parents=True, exist_ok=False)
    (output_dir / 'baseline.escpr').write_bytes(first)
    (output_dir / 'variant.escpr').write_bytes(second)
    (output_dir / 'comparison.json').write_text(json.dumps(result, indent=2, sort_keys=True) + '\n')
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, required=True)
    parser.add_argument('--output-dir', type=Path, required=True, help='new evidence directory')
    parser.add_argument('--control', choices=tuple(ADJUSTMENT_OFFSETS), required=True)
    parser.add_argument('--baseline', type=int, default=0)
    parser.add_argument('--variant', type=int, default=25)
    args = parser.parse_args()
    try:
        print(json.dumps(prepare(args.input, args.output_dir, control=args.control,
                                 baseline=args.baseline, variant=args.variant), sort_keys=True))
    except (OSError, ValueError) as exc:
        parser.exit(1, f'comparison preparation failed: {exc}\n')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
