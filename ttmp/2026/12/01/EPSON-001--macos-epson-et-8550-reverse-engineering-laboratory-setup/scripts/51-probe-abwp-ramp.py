#!/usr/bin/env python3
"""Compare the local Epson ABWP packed-color oracle with a neutral ramp.

This reads the locally installed NativeEngine and printer queue context; it
does not send jobs. The resulting table is evidence, not a print profile.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import subprocess
import sys
from pathlib import Path

ROOT = next(p for p in Path(__file__).resolve().parents if (p / 'tools/epl_colorctl.py').is_file())
sys.path.insert(0, str(ROOT / 'tools'))
import epl_colorctl as color


def oracle(colors: list[int], engine: Path, queue: str) -> list[int]:
    request = color.request_for(colors, 'abwp', printer_queue=queue)
    result = subprocess.run([str(engine)], input=color.stdin_for('abwp', request),
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True, timeout=60)
    values = color.decode_reply(result.stdout)
    return [int(values[str(item)]) for item in colors]


def gray(rgb: int) -> int:
    return (30 * (rgb >> 16) + 59 * ((rgb >> 8) & 255) + 11 * (rgb & 255)) // 100


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--native-engine', type=Path, default=color.DEFAULT_ENGINE)
    parser.add_argument('--printer-queue', default=color.DEFAULT_PRINTER_QUEUE)
    args = parser.parse_args()
    ramp = oracle([v * 0x010101 for v in range(256)], args.native_engine, args.printer_queue)
    samples = random.Random(314159).sample(range(1 << 24), 2048)
    actual = oracle(samples, args.native_engine, args.printer_queue)
    held_out = random.Random(8675309).sample(range(1 << 24), 2048)
    held_out_values = oracle(held_out, args.native_engine, args.printer_queue)
    mismatches = [(f'{sample:06X}', f'{value:06X}', f'{ramp[gray(sample)]:06X}')
                  for sample, value in zip(samples, actual) if value != ramp[gray(sample)]]
    print(json.dumps({'ramp': [f'{v:06X}' for v in ramp],
                      'ramp_sha256': hashlib.sha256(b''.join(v.to_bytes(3, 'big') for v in ramp)).hexdigest(),
                      'nonneutral_ramp_count': sum(v != (v & 255) * 0x010101 for v in ramp),
                      'samples': len(samples), 'seed': 314159,
                      'gray_lut_mismatches': len(mismatches), 'first_mismatches': mismatches[:10],
                      'held_out_seed': 8675309, 'held_out_count': len(held_out),
                      'held_out_sha256': hashlib.sha256(b''.join(v.to_bytes(3, 'big') for v in held_out_values)).hexdigest(),
                      'held_out_mismatches': sum(v != ramp[gray(s)] for s, v in zip(held_out, held_out_values)),
                      'limitation': 'packed-color helper only; no image-pipeline or physical-print equivalence'}, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
