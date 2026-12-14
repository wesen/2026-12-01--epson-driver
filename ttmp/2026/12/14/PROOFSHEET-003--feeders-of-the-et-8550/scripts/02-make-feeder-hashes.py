#!/usr/bin/env python3
"""Make complete jobs for each feeder with Epson's filter (Docker, no network) and keep only their checksums.

Nothing is printed. Run from the repository root, after:
    git submodule update --init upstream/epson-inkjet-printer-escpr2
    docker build --platform linux/amd64 -t epson-escpr2-capture:local containers/escpr2-capture

    python3 02-make-feeder-hashes.py [folder of epson-inkjet-printer-escpr2]
"""
import hashlib, json, os, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path.cwd(); DRIVER = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / 'upstream/epson-inkjet-printer-escpr2').resolve()
SIZES = {'4x6': (1356, 2076, '4X6FULL'), '5x7': (1716, 2438, '2L'), '8x10': (2796, 3516, '8x10'), 'letter': (2976, 3876, 'Letter'), 'a4': (2892, 4125, 'A4')}
FEEDERS = {'rear': 'RearPaperFeed', 'cassette1': 'Cassette1', 'cassette2': 'Cassette2', 'auto': 'Auto'}
PAPERS = {'premium-glossy': 'PMPHOTO_HIGH', 'velvet-fine-art': 'VELVET_FINE_HIGH'}
allowed = lambda feeder, paper, size: not (feeder == 'cassette1' and size not in ('4x6', '5x7')) and not (feeder.startswith('cassette') and paper == 'velvet-fine-art')


def page(w, h):
    """White, with some rows of numbers. The same as feederPage in backend/escpr/feeder_test.go."""
    return b'\xff' * (300 * w) + bytes(i * 7 & 255 for i in range(300 * w, 600 * w)) + b'\xff' * (3 * w * (h - 200))


jobs = [(f, p, s) for f in FEEDERS for p in PAPERS for s in SIZES if allowed(f, p, s)]
with tempfile.TemporaryDirectory() as out:
    for s, (w, h, _) in SIZES.items():
        (Path(out) / f'{s}.rgb').write_bytes(b'\x01\x00' + page(w, h))
    (Path(out) / 'todo').write_text(''.join(f'{f} {p} {s} {SIZES[s][0]} {SIZES[s][1]} {SIZES[s][2]} {PAPERS[p]} {FEEDERS[f]}\n' for f, p, s in jobs))
    script = r'''
set -euo pipefail
cp -r /driver /tmp/escpr2; b=$(mktemp -d); cd $b
/tmp/escpr2/configure --disable-shared >/tmp/c.log
cp /tmp/escpr2/escprlib/lib/libescpr2_*.a /tmp/escpr2/escprlib/lib/libescpr2.la escprlib/lib/
make -C escprlib/lib all >/tmp/a.log; make -C escprlib libescpr2.la >/tmp/l.log; make -C src epson-escpr2 >/tmp/f.log
while read feeder paper size w h name media slot; do
  src/epson-escpr2 "EPSON ET-8550 Series" $w $h 360 COLOR $name $media None $slot 0 0 0 Off 1 16 0 < /out/$size.rgb > /out/$feeder-$paper-$size.escpr
done < /out/todo
'''
    subprocess.run(['docker', 'run', '--rm', '--network', 'none', '--user', f'{os.getuid()}:{os.getgid()}', '--volume', f'{DRIVER}:/driver:ro', '--volume', f'{out}:/out', 'epson-escpr2-capture:local', 'bash', '-c', script], check=True, stderr=subprocess.DEVNULL)
    got = {}
    for f, p, s in jobs:
        data = (Path(out) / f'{f}-{p}-{s}.escpr').read_bytes(); i = data.index(b'PP\x03\x00') + 4
        got[f'{f} {p} {s}'] = hashlib.sha256(data).hexdigest()
        print(f'{f:10} {p:16} {s:7} {len(data):9} bytes  PP {data[i:i + 3].hex(" ")}')
(ROOT / 'proofsheet/backend/escpr/testdata/feeders.json').write_text(json.dumps(got, indent=1) + '\n')
print(len(got), 'jobs')
