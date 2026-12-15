#!/usr/bin/env python3
"""Make jobs with Epson's whole Linux driver (Docker, no network) and keep only their checksums.

For every quality level of every paper, for plain paper in every feeder and size, and for 1 to 5 copies. The driver gets a
CUPS raster with one page for each copy, as CUPS makes it (cupsManualCopies). One setting of the driver is changed: it packs
pictures with RLE, as Proofsheet does, and not with Epson's closed packing. Nothing is printed.

Run from the repository root, after:
    git submodule update --init upstream/epson-inkjet-printer-escpr2
    docker build --platform linux/amd64 -t epson-escpr2-capture:local containers/escpr2-capture

    python3 01-make-job-hashes.py [folder of epson-inkjet-printer-escpr2]
"""
import hashlib, json, os, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path.cwd(); DRIVER = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / 'upstream/epson-inkjet-printer-escpr2').resolve()
SIZES = {'4x6': (1356, 2076, '4X6FULL'), '5x7': (1716, 2438, '2L'), '8x10': (2796, 3516, '8x10'), 'letter': (2976, 3876, 'Letter'), 'a4': (2892, 4125, 'A4')}
FEEDERS = {'rear': 'RearPaperFeed', 'cassette1': 'Cassette1', 'cassette2': 'Cassette2', 'auto': 'Auto'}
# Our names for the levels. Epson's driver calls them DRAFT, NORMAL and HIGH, and shows other names for them.
LEVELS = {'plain': {'standard': 'PLAIN_DRAFT', 'high': 'PLAIN_NORMAL', 'best': 'PLAIN_HIGH'}, 'ultra-glossy': {'standard': 'PLATINA_DRAFT', 'high': 'PLATINA_NORMAL', 'best': 'PLATINA_HIGH'},
          'velvet-fine-art': {'high': 'VELVET_FINE_HIGH'},
          **{p: {'standard': m + '_NORMAL', 'high': m + '_HIGH'} for p, m in {'premium-glossy': 'PMPHOTO', 'premium-semigloss': 'PSGLOS', 'photo-paper-glossy': 'LCPP', 'matte': 'PMMATT', 'photo-quality-ink-jet': 'SFINE'}.items()}}


def page(w, h):
    """White, with some rows of numbers. The same as feederPage in backend/escpr/feeder_test.go."""
    return b'\xff' * (300 * w) + bytes(i * 7 & 255 for i in range(300 * w, 600 * w)) + b'\xff' * (3 * w * (h - 200))


jobs = [(p, '4x6', 'rear', level, 1) for p in LEVELS for level in LEVELS[p]]
jobs += [('plain', s, f, 'high', 1) for f in FEEDERS for s in SIZES if f != 'cassette1' or s in ('4x6', '5x7')]
jobs += [('plain', '4x6', 'cassette2', 'standard', n) for n in range(1, 6)] + [('premium-glossy', '4x6', 'rear', 'high', n) for n in (2, 3, 4)]
jobs = list(dict.fromkeys(jobs))

RASTER = r'''
#include <cups/raster.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
/* pages.c: width height copies < page of RGB > CUPS raster */
int main(int c, char **v) {
  int w = atoi(v[1]), h = atoi(v[2]), n = atoi(v[3]); size_t size = 3l * w * h; unsigned char *b = malloc(size);
  cups_page_header2_t p; cups_raster_t *r = cupsRasterOpen(1, CUPS_RASTER_WRITE);
  if (fread(b, 1, size, stdin) != size) return 1;
  memset(&p, 0, sizeof p); p.HWResolution[0] = p.HWResolution[1] = 360; p.cupsWidth = w; p.cupsHeight = h; p.cupsBitsPerColor = 8; p.cupsBitsPerPixel = 24;
  p.cupsBytesPerLine = 3 * w; p.cupsColorSpace = CUPS_CSPACE_RGB; p.cupsNumColors = 3; p.NumCopies = 1;
  while (n--) { if (!cupsRasterWriteHeader2(r, &p) || cupsRasterWritePixels(r, b, size) != size) return 2; }
  cupsRasterClose(r); return 0;
}
'''
BUILD = r'''
set -euo pipefail
cp -r /driver /tmp/escpr2; b=$(mktemp -d); cd $b; mkdir -p /tmp/filter /tmp/cups/ppd
/tmp/escpr2/configure --disable-shared --with-cupsfilterdir=/tmp/filter >/tmp/c.log
cp /tmp/escpr2/escprlib/lib/libescpr2_*.a /tmp/escpr2/escprlib/lib/libescpr2.la escprlib/lib/
make -C escprlib/lib all >/tmp/a.log; make -C escprlib libescpr2.la >/tmp/l.log; make -C src epson-escpr2 epson-escpr-wrapper2 >/tmp/f.log
cp src/epson-escpr2 src/epson-escpr-wrapper2 /tmp/filter/; sed 's/^\*ESCPRCompression:.*/*ESCPRCompression: "1, 16, 0"/' /driver/ppd/*ET-8550* > /tmp/cups/ppd/ET8550.ppd; grep -aq '"1, 16, 0"' /tmp/cups/ppd/ET8550.ppd
gcc -w -o /tmp/pages /out/pages.c -lcupsimage -lcups
while read -r n size w h copies options; do
  /tmp/pages $w $h $copies < /out/$size.rgb > /tmp/raster
  (export CUPS_SERVERROOT=/tmp/cups; exec -a ET8550 /tmp/filter/epson-escpr-wrapper2 1 user title 1 "$options" /tmp/raster) > /out/$n.escpr
done < /out/todo
'''
with tempfile.TemporaryDirectory() as out:
    o = Path(out); (o / 'pages.c').write_text(RASTER)
    for s, (w, h, _) in SIZES.items():
        (o / f'{s}.rgb').write_bytes(page(w, h))
    (o / 'todo').write_text(''.join(f'{i} {s} {SIZES[s][0]} {SIZES[s][1]} {n} PageSize={SIZES[s][2]} MediaType={LEVELS[p][level]} InputSlot={FEEDERS[f]} Ink=COLOR Duplex=None\n' for i, (p, s, f, level, n) in enumerate(jobs)))
    r = subprocess.run(['docker', 'run', '--rm', '--network', 'none', '--user', f'{os.getuid()}:{os.getgid()}', '--volume', f'{DRIVER}:/driver:ro', '--volume', f'{out}:/out', 'epson-escpr2-capture:local', 'bash', '-c', BUILD], stderr=subprocess.PIPE, text=True)
    if r.returncode:
        sys.exit(r.stderr[-3000:])
    got = {}
    for i, (p, s, f, level, n) in enumerate(jobs):
        data = (o / f'{i}.escpr').read_bytes(); slot = data.index(b'PP\x03\x00') + 4; q = data.index(b'setq') + 4
        marks, at = [], -1
        while (at := data.find(b'\x1bp\x01\x00\x00\x00setn', at + 1)) >= 0:
            marks.append(data[at + 10])
        assert len(marks) == n, (p, s, f, level, n, marks)
        got[f'{p} {s} {f} {level} {n}'] = hashlib.sha256(data).hexdigest()
        print(f'{p:22} {s:7} {f:10} {level:9} {n} {len(data):9} bytes  PP {data[slot:slot + 3].hex(" ")}  q-setq {data[q:q + 2].hex(" ")}  pages {marks}')
(ROOT / 'proofsheet/backend/escpr/testdata/choices.json').write_text(json.dumps(got, indent=1) + '\n')
print(len(got), 'jobs')
