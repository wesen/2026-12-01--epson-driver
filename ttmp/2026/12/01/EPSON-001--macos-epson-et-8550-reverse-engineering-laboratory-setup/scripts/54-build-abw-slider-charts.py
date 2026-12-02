#!/usr/bin/env python3
"""Build one labelled gray chart and Advanced B&W job per slider. This never prints.

Writes OURS jobs for our pipeline and EPSON images for Print Layout. Only the label
at the top differs between charts; the 18 gray patches are the same.
"""
import hashlib, json, subprocess, sys
from pathlib import Path
from PIL import Image, ImageCms, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[6]
sys.path.insert(0, str(ROOT / 'tools'))
from binqlib.engine import Job
from escpr_abwp_candidate import JOB_START, MAX_HEADER, candidate as add_setb
from escpr_page_quality_candidate import candidate as add_page_quality

SHEETS = {'1-brightness': ('Brightness +25', {'brightness': 25}, 12), '2-contrast': ('Contrast +25', {'contrast': 25}, 16),
          '3-shadow': ('Shadow Tonality +25', {'shadow': 25}, 20), '4-highlight': ('Highlight Tonality +25', {'highlight': 25}, 24),
          '5-density': ('Max Optical Density -50', {'density': -50}, 28), '6-tone': ('Tone: Light', {'gamma': 160}, 8),
          '7-horizontal': ('Tint: Horizontal +50', {'circle_x': 50}, 0), '8-vertical': ('Tint: Vertical +50', {'circle_y': 50}, 4),
          '9-highlight-point': ('Highlight Point Shift: On (Full Page)', {'highlight_point': 2}, 32)}
LEVELS = [0, 16, 32, 48, 64, 80, 96, 112, 128, 144, 160, 176, 192, 208, 224, 240, 255, 128]
W, H, TOP, GAP = 1356, 2076, 108, 12

def chart(label):
    font = lambda n: ImageFont.load_default(n)
    im = Image.new('RGB', (W, H), 'white'); d = ImageDraw.Draw(im)
    d.text((8, 8), label, fill=0, font=font(54))
    d.text((8, 72), 'ET-8550 gray chart v1', fill=0, font=font(28))
    pw, ph = (W - 2 * GAP) // 3, (H - TOP - 5 * GAP) // 6
    for i, v in enumerate(LEVELS):
        r, c = divmod(i, 3); x, y = c * (pw + GAP), TOP + r * (ph + GAP)
        d.rectangle([x, y, x + pw - 1, y + ph - 1], fill=(v, v, v), outline=(180, 180, 180) if v > 235 else None)
        d.text((x + 10, y + 6), f'{"ABC"[c]}{r + 1}  {v}', fill='white' if v < 128 else 'black', font=font(26))
    return im

only = sys.argv[2:]
out = Path(sys.argv[1]); (out / 'epson-images').mkdir(parents=True)
profile = ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()
for key, (label, settings, offset) in SHEETS.items():
    if only and key not in only: continue
    chart('EPSON  ' + label).save(out / 'epson-images' / f'epson-{key}.png', dpi=(360, 360), icc_profile=profile)
    source = out / f'ours-{key}.png'
    chart('OURS  ' + label).save(source, dpi=(360, 360), icc_profile=profile)
    subprocess.run([sys.executable, str(ROOT / 'tools/epson_native.py'), '--input', str(source), '--evidence', str(out / f'base-{key}'), '--page-size', '4X6FULL',
                    '--media-type', 'PMPHOTO_HIGH', '--input-slot', 'RearPaperFeed', '--resolution', '360'], check=True, capture_output=True)
    raw = (out / f'base-{key}/filter-input.rgb').read_bytes()
    assert raw[-W * H * 3:] == Image.open(source).convert('RGB').tobytes(), 'the pixels changed'
    base = (out / f'base-{key}/filter-output/output.escpr').read_bytes()
    paged, _ = add_page_quality(base, lut=7, gamma=220, duty=0)
    companions = (b'\x1bm\x04\x00\x00\x00seti' + bytes(4) + b'\x1bm\x07\x00\x00\x00setm' + bytes((10, 0, 0, 0x63, 0, 0, 0))
                  + b'\x1bu\x02\x00\x00\x00chku' + b'\x01\x00')
    jobs = []
    for s in ({}, settings):
        data, _ = add_setb(paged, **s)
        at = data[:MAX_HEADER].find(JOB_START); assert at > 0
        jobs.append(data[:at] + companions + data[at:])
    neutral, data = jobs
    start = Job(data).find('q-setb')['offset'] + 10
    changed = [i - start for i in range(len(data)) if data[i] != neutral[i]]
    assert changed and all(offset <= c < offset + 4 for c in changed), changed
    assert Job(data).raster() == Job(base).raster()
    path = out / f'ours-{key}.escpr'
    with path.open('xb') as f: f.write(data)
    print(json.dumps({'sheet': key, 'setting': settings, 'changed_bytes_in_q_setb': changed,
                      'value': data[start + offset:start + offset + 4].hex(), 'sha256': hashlib.sha256(data).hexdigest()[:16]}))
