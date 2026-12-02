#!/usr/bin/env python3
"""Compare the macOS page and job color-plane decision code, read-only."""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import re
from pathlib import Path

SOURCE = Path(__file__).with_name('29-analyze-et8550-print-quality.py')
spec = importlib.util.spec_from_file_location('epson_quality', SOURCE)
quality = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(quality)


def decision_bytes(body: str) -> bytes:
    """Extract the branch region after ColorID/raster-compression loads."""
    lines = body.splitlines()
    start = next((i for i, line in enumerate(lines) if re.search(r'ldr\s+w8, \[sp, #0xc\]', line)), None)
    end = next((i for i, line in enumerate(lines) if re.search(r'and\s+w2, w8, #0xff', line)), None)
    if start is None or end is None or end <= start:
        raise ValueError('color-plane decision boundary not found')
    blob = bytearray()
    for line in lines[start:end + 1]:
        match = re.match(r'\s*[0-9a-f]+:\s+((?:[0-9a-f]{2}\s+){4})', line)
        if not match:
            raise ValueError('unexpected instruction format in decision region')
        if '\tbl\t__ZN10CException5ThrowEi' in line:
            # PC-relative call encodings differ; both calls target the same function.
            blob.extend(b'\0' * 4)
        else:
            blob.extend(bytes.fromhex(match.group(1)))
    return bytes(blob)


def analyze(disassembly: str) -> dict:
    symbols = ['__ZN17CESCPRPageQuality13SetColorPlaneEv', '__ZN18CESCPRPrintQuality13SetColorPlaneEv']
    bodies = [quality.function_body(disassembly, symbol) for symbol in symbols]
    for body in bodies:
        for setting in ('ColorID', 'RasterCompressType'):
            if f'Objc cfstring ref: @"{setting}"' not in body:
                raise ValueError(f'missing setting {setting}')
    page, job = map(decision_bytes, bodies)
    if page != job:
        raise ValueError('page and job color-plane decision instructions differ')
    digest = hashlib.sha256(page).hexdigest()
    if digest != '4026e8cdf736cfb3c50bc22b4139590ae020c8538e5a7111b8053b604314cd66':
        raise ValueError('decision instructions changed; review before interpreting mapping')
    return {'matching_decision_bytes_after_normalizing_exception_calls': len(page), 'settings': ['ColorID', 'RasterCompressType'],
            'normalized_sha256': digest,
            'mapping': {'ColorID=0': {'0': 2, '1': 4, '2': 3},
                        'ColorID=1 or 3': {'0': 0, '1': 3, '2': 3}},
            'evidence_level': 'static equality of the selected macOS decision blocks; runtime inputs not observed',
            'limitation': 'does not prove a Linux stream and Mac job use the same inputs or that synthesized frames print'}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--library', type=Path, default=quality.DEFAULT_LIBRARY)
    parser.add_argument('--llvm-objdump', default='/opt/homebrew/opt/llvm/bin/llvm-objdump')
    args = parser.parse_args()
    try:
        print(json.dumps(analyze(quality.disassemble_arm64(args.library, args.llvm_objdump)), indent=2, sort_keys=True))
    except (OSError, ValueError) as exc:
        parser.exit(1, f'analysis failed: {exc}\n')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
