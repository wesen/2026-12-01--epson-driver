#!/usr/bin/env python3
"""Compare a synthetic image to local Epson and portable grayscale output."""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import subprocess
import sys
from pathlib import Path

ROOT = next(parent for parent in Path(__file__).resolve().parents if (parent / 'tools/epl_color_render.py').is_file())
sys.path.insert(0, str(ROOT / 'tools'))
from PIL import Image
from epl_grayscale import grayscale_rgb


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output-dir', type=Path, required=True, help='new directory for image evidence')
    args = parser.parse_args()
    args.output_dir.mkdir(parents=True, exist_ok=False)
    colors = random.Random(271828).sample(range(1 << 24), 4096)
    image = Image.new('RGB', (64, 64))
    image.putdata([(x >> 16, (x >> 8) & 255, x & 255) for x in colors])
    # The installed decoder rejected the 64x64 source; 256x256 is accepted.
    image = image.resize((256, 256), Image.Resampling.NEAREST)
    source, reference = args.output_dir / 'source.png', args.output_dir / 'epson-gray.png'
    image.save(source)
    command = [sys.executable, str(ROOT / 'tools/epl_color_render.py'), str(source), '--output', str(reference), '--mode', 'grayscale']
    proc = subprocess.run(command, check=False, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60)
    (args.output_dir / 'epson-render.json').write_text(proc.stdout)
    (args.output_dir / 'epson-render.stderr').write_text(proc.stderr)
    proc.check_returncode()
    portable = grayscale_rgb(image)
    portable.save(args.output_dir / 'portable-gray.png')
    with Image.open(reference) as opened:
        rgb = opened.convert('RGB')
        if rgb.size != image.size:
            raise ValueError(f'output dimensions differ: {rgb.size}')
        pixels = list(rgb.getdata())
    expected = portable.tobytes()
    mismatches = sum(pixel != (value, value, value) for pixel, value in zip(pixels, expected))
    result = {'pixels': len(expected), 'distinct_input_samples': len(colors), 'mismatches': mismatches,
              'portable_gray_sha256': hashlib.sha256(expected).hexdigest(),
              'seed': 271828, 'source': '256x256 untagged RGB PNG; 64x64 sample grid expanded before saving, no decoder resize',
              'limitation': 'one local NativeEngine image fixture; not full print equivalence'}
    (args.output_dir / 'comparison.json').write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps(result, sort_keys=True))
    return 1 if mismatches else 0


if __name__ == '__main__':
    raise SystemExit(main())
