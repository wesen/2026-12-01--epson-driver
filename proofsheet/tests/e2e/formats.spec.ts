import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { answerOpen, answerSave, expect, test, tilesReady } from './app';
import { folder } from './fixtures';

const python = process.env.PROOFSHEET_PYTHON ?? resolve(import.meta.dirname, '../../../.venv/bin/python'), dir = folder();
const py = (code: string, ...args: string[]) => JSON.parse(execFileSync(python, ['-I', '-c', code, ...args], { maxBuffer: 1 << 28 }).toString() || 'null');

/** Four corner colors. The photos differ only in how they are stored. */
const MAKE = `
import sys, io, json, struct
from PIL import Image, ImageCms, TiffImagePlugin
d = sys.argv[1]
cols = [(200, 60, 40), (60, 180, 70), (50, 70, 190), (120, 120, 120)]
def corners(size=(600, 900)):
    im = Image.new('RGB', size); w, h = size
    for i, c in enumerate(cols): im.paste(c, ((i % 2) * w // 2, (i // 2) * h // 2, (i % 2 + 1) * w // 2, (i // 2 + 1) * h // 2))
    return im
im = corners()
im.save(d + '/plain.jpg', quality=100, subsampling=0); im.save(d + '/webp.webp', lossless=True); im.save(d + '/lzw.tif', compression='tiff_lzw'); im.save(d + '/deflate.tif', compression='tiff_adobe_deflate')
ex = Image.Exif(); ex[0x0112] = 6; im.rotate(90, expand=True).save(d + '/turned.jpg', quality=100, subsampling=0, exif=ex)
im.convert('L').save(d + '/gray.png'); im.convert('RGBA').save(d + '/alpha.png')
# 16 bits per channel, big-endian, no compression
px = im.tobytes(); w, h = im.size; data = b''.join(struct.pack('>H', v * 257) for v in px)
tags = [(256,4,1,w),(257,4,1,h),(258,3,3,None),(259,3,1,1),(262,3,1,2),(273,4,1,None),(277,3,1,3),(278,4,1,h),(279,4,1,len(data)),(284,3,1,1)]
off = 8 + 2 + 12 * len(tags) + 4; b = b'MM\\0*' + struct.pack('>I', 8) + struct.pack('>H', len(tags))
for t, ty, n, v in tags:
    if t == 258: v = off
    if t == 273: v = off + 6
    b += struct.pack('>HHI', t, ty, n) + (struct.pack('>I', v) if ty == 4 or n > 1 else struct.pack('>HH', v, 0))
open(d + '/deep.tif', 'wb').write(b + struct.pack('>I', 0) + struct.pack('>HHH', 16, 16, 16) + data)
# A wide color space. Made here as a matrix profile, so that no file has to be found.
import ctypes
out = {}
from pathlib import Path
for name in ('/System/Library/ColorSync/Profiles/AdobeRGB1998.icc', '/usr/share/color/icc/ghostscript/a98.icc', '/usr/share/color/icc/colord/AdobeRGB1998.icc'):
    if Path(name).exists():
        icc = Path(name).read_bytes(); im.save(d + '/adobe.jpg', quality=100, subsampling=0, icc_profile=icc); im.save(d + '/adobe.tif', icc_profile=icc)
        src = Image.new('RGB', (4, 1)); src.putdata(cols)
        out['adobe'] = [list(p) for p in ImageCms.profileToProfile(src, name, ImageCms.createProfile('sRGB'), renderingIntent=1, outputMode='RGB').getdata()]; break
print(json.dumps(out))`;
const READ = `
import sys, json
from PIL import Image
im = Image.open(sys.argv[1]).convert('RGB'); w, h = im.size
print(json.dumps([list(im.getpixel((int(x * w), int(y * h)))) for y in (.3, .7) for x in (.3, .7)]))`;
const COLS = [[200, 60, 40], [60, 180, 70], [50, 70, 190], [120, 120, 120]];

test('every kind of photo prints in the right colors and the right way up', async ({ run }) => {
  const { page, app } = run, made = py(MAKE, dir) as { adobe?: number[][] };
  const names = ['plain.jpg', 'webp.webp', 'lzw.tif', 'deflate.tif', 'deep.tif', 'turned.jpg', 'alpha.png', 'gray.png', ...(made.adobe ? ['adobe.jpg', 'adobe.tif'] : [])];
  await page.setViewportSize({ width: 1440, height: 900 }); await answerOpen(app, names.map(n => join(dir, n))); await page.click('#importBtn'); await expect(page.locator('#toast')).toHaveText(`${names.length} photos imported`);
  await page.selectOption('#jSharp', 'off');
  const ids = await page.locator('.ft').evaluateAll(e => e.map(x => [(x as HTMLElement).dataset.photo!, x.querySelector('em')!.textContent!]));
  for (const [i, n] of names.entries()) {
    await page.locator('.ft').nth(i).dragTo(page.locator('#page [data-cell="0"]')); await expect(page.locator(`#page [data-photo="${ids[i][0]}"]`)).toHaveCount(1); await tilesReady(page);
    const f = join(dir, `out-${i}.tif`); await answerSave(app, f); await page.click('#printBtn'); await page.click('#dlg >> text=Save as file'); await page.click('#doPrint'); await expect(page.locator('.job').last()).toHaveAttribute('data-phase', 'done'); await page.locator('.job [aria-label=Close]').first().click();
    const got = py(READ, f) as number[][], gray = (c: number[]) => { const v = Math.round(0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]); return [v, v, v]; };
    const want = n.startsWith('adobe') ? made.adobe! : n === 'gray.png' ? COLS.map(gray) : COLS;
    want.forEach((c, k) => c.forEach((v, j) => expect(Math.abs(v - got[k][j]), `${n}, corner ${k}: wanted ${c}, got ${got[k]}`).toBeLessThanOrEqual(2)));
  }
});

test('a 13 × 19 page at 720 ppi: no seams between bands', async ({ run }) => {
  test.setTimeout(300_000);
  const { page, app } = run; py(`
import sys
from PIL import Image
w, h = 4000, 6000
g = Image.new('L', (1, h)); g.putdata([int(20 + 215 * y / h) for y in range(h)])
Image.merge('RGB', [g.resize((w, h)), g.resize((w, h)).transpose(1), g.resize((w, h))]).save(sys.argv[1], quality=95)`, join(dir, 'big.jpg'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('#settingsBtn'); await page.click('[data-tab=printers]'); await page.click('text=New printer…'); await page.fill('#prnName', 'Files'); await page.selectOption('#prnRoute', 'none'); await page.click('#printerSave'); await page.click('text=Done'); await page.selectOption('#pPrinter', { label: 'Files' });
  await page.selectOption('#pMedia', '13x19'); await answerOpen(app, [join(dir, 'big.jpg')]); await page.click('#importBtn'); await page.locator('.ft').first().dragTo(page.locator('.cellb')); await tilesReady(page);
  await page.locator('[data-panel=job]').getByText('720 ppi').click(); await page.selectOption('#jSharp', 'high');
  const f = join(dir, 'big.tif'); await answerSave(app, f); const t0 = Date.now(); await page.click('#printBtn'); await page.click('#dlg >> text=Save as file'); await page.click('#doPrint'); await expect(page.locator('.job').last()).toHaveAttribute('data-phase', 'done', { timeout: 240_000 });
  console.log('13×19 at 720 ppi:', ((Date.now() - t0) / 1000).toFixed(1), 's');
  const r = py(`
import sys, json
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
im = Image.open(sys.argv[1]); w, h = im.size
col = [im.getpixel((w // 2, y))[0] for y in range(h)]
ys = [y for y in range(h) if col[y] < 250]; a, b = ys[0] + 20, ys[-1] - 20
d = [col[y + 1] - col[y] for y in range(a, b)]
edge = [abs(d[y - a]) for y in range(256, h, 256) for y in (y - 2, y - 1, y) if a <= y < b]; rest = [abs(x) for i, x in enumerate(d) if (i + a) % 256 not in (254, 255, 0)]
print(json.dumps({'size': [w, h], 'edgeMax': max(edge), 'edgeMean': sum(edge) / len(edge), 'restMax': max(rest), 'restMean': sum(rest) / len(rest)}))`, f) as { size: number[]; edgeMax: number; edgeMean: number; restMax: number; restMean: number };
  console.log(JSON.stringify(r)); expect(r.size).toEqual([9360, 13680]); expect(r.edgeMax).toBeLessThanOrEqual(r.restMax); expect(r.edgeMean).toBeLessThan(r.restMean * 1.5 + 0.02);
});
