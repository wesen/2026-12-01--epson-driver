#!/usr/bin/env python3
"""Compare default portable and local Epson ABWP on a synthetic RGB image."""
import argparse
import hashlib
import json
import random
import subprocess
import sys
from pathlib import Path

from PIL import Image

ROOT = next(p for p in Path(__file__).resolve().parents if (p / 'tools/eplinux.py').is_file())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output-dir', type=Path, required=True)
    args = parser.parse_args()
    args.output_dir.mkdir(parents=True, exist_ok=False)
    values = random.Random(271828).sample(range(1 << 24), 4096)
    image = Image.new('RGB', (64, 64))
    image.putdata([(v >> 16, (v >> 8) & 255, v & 255) for v in values])
    image = image.resize((256, 256), Image.Resampling.NEAREST)
    source = args.output_dir / 'source.png'
    reference = args.output_dir / 'epson.png'
    portable = args.output_dir / 'portable.png'
    image.save(source)
    for label, command in (
        ('epson', [sys.executable, str(ROOT / 'tools/epl_abwp_render.py'), str(source), '--output', str(reference)]),
        ('portable', [sys.executable, str(ROOT / 'tools/eplinux.py'), 'render', '--mode', 'abwp', '--input', str(source), '--output', str(portable)]),
    ):
        result = subprocess.run(command, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60)
        (args.output_dir / f'{label}.json').write_text(result.stdout)
        (args.output_dir / f'{label}.stderr').write_text(result.stderr)
        result.check_returncode()
    with Image.open(reference) as image_ref, Image.open(portable) as image_port:
        ref, port = image_ref.convert('RGB'), image_port.convert('RGB')
        if ref.size != image.size or port.size != image.size:
            raise ValueError(f'unexpected image dimensions: {ref.size}, {port.size}')
        mismatch = sum(a != b for a, b in zip(ref.getdata(), port.getdata()))
        digest = hashlib.sha256(ref.tobytes()).hexdigest()
    result = {'pixels': 65536, 'distinct_inputs': 4096, 'seed': 271828,
              'mismatches': mismatch, 'reference_sha256': digest,
              'source': 'untagged RGB PNG, expanded before save; no decoder resize',
              'limitation': 'one local image, default ABWP, not physical print equivalence'}
    (args.output_dir / 'comparison.json').write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps(result))
    return int(mismatch != 0)


if __name__ == '__main__':
    raise SystemExit(main())
