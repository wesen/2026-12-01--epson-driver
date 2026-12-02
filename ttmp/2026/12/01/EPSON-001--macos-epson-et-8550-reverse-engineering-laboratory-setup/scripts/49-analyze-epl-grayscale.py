#!/usr/bin/env python3
"""Verify Print Layout's packed grayscale formula statically and dynamically."""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import random
import re
import subprocess
import sys
from pathlib import Path

ROOT = next(parent for parent in Path(__file__).resolve().parents if (parent / 'tools/epl_colorctl.py').is_file())
sys.path.insert(0, str(ROOT / 'tools'))
import epl_colorctl as color

spec = importlib.util.spec_from_file_location('native_bridge', Path(__file__).with_name('30-analyze-epl-native-bridge.py'))
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)
SYMBOL = '__ZN11ColorChange23GetAppliedGrayScaleImplERKiRi'


def analyze_static(disassembly: str) -> None:
    body = bridge.function_body(disassembly, SYMBOL)
    # R*32-R-R, G*59, B*11, and unsigned divide by 100 using reciprocal multiply.
    patterns = [r'shll\s+\$0x5, %edi', r'subl\s+%eax, %edi',
                r'imull\s+\$0x3b, %ecx, %eax', r'leal\s+\(%rsi,%rsi,4\), %ecx',
                r'leal\s+\(%rsi,%rcx,2\), %ecx', r'imulq\s+\$0x51eb851f, %rcx, %rax',
                r'shrq\s+\$0x25, %rax', r'imull\s+\$0x10101, %eax, %eax']
    positions = []
    for pattern in patterns:
        match = re.search(pattern, body)
        if not match:
            raise ValueError(f'grayscale instruction missing: {pattern}')
        positions.append(match.start())
    if positions != sorted(positions) or body.count('subl\t%eax, %edi') != 2:
        raise ValueError('grayscale instruction order or red coefficient changed')
    if any(((n * 0x51eb851f) >> 37) != n // 100 for n in range(25501)):
        raise ValueError('reciprocal division does not match integer division over 8-bit RGB range')


def oracle(colors: list[int], engine: Path) -> dict[str, int]:
    response = subprocess.run([str(engine)], input=color.stdin_for('grayscale', color.request_for(colors, 'grayscale')),
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True, timeout=30)
    return color.decode_reply(response.stdout)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--native-engine', type=Path, default=color.DEFAULT_ENGINE)
    parser.add_argument('--llvm-objdump', default='/opt/homebrew/opt/llvm/bin/llvm-objdump')
    args = parser.parse_args()
    disassembly = bridge.disassemble_x86_64(args.native_engine, args.llvm_objdump)
    analyze_static(disassembly)
    result = []
    for seed in (8675309, 314159):
        samples = random.Random(seed).sample(range(1 << 24), 2048)
        outputs = oracle(samples, args.native_engine)
        actual = []
        mismatches = []
        for packed in samples:
            red, green, blue = packed >> 16, (packed >> 8) & 255, packed & 255
            value = int(outputs[str(packed)])
            gray = value & 255
            expected = (30 * red + 59 * green + 11 * blue) // 100
            if value != gray * 0x010101 or gray != expected:
                mismatches.append({'rgb': f'{packed:06X}', 'actual': value, 'expected_gray': expected})
            actual.append(gray)
        result.append({'seed': seed, 'count': len(samples), 'mismatches': mismatches[:10],
                       'mismatch_count': len(mismatches), 'sha256': hashlib.sha256(bytes(actual)).hexdigest()})
    print(json.dumps({'formula': '(30*R+59*G+11*B)//100', 'static_check': 'matched',
                      'samples': result, 'limitation': 'packed RGB helper, not complete image or print equivalence'}, indent=2))
    if any(item['mismatch_count'] for item in result):
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
