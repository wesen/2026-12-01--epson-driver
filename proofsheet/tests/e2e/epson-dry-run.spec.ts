/**
 * The real tools/epson_print.py, with --dry-run: builds jobs, prints nothing. Needs Docker and
 * Epson's Linux filter. Run with: PROOFSHEET_DRY_RUN=1 npx playwright test epson-dry-run
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { answerOpen, expect, start, test, tilesReady } from './app';
import { folder, png } from './fixtures';

const root = resolve(import.meta.dirname, '../../..'), python = join(root, '.venv/bin/python');
test.skip(!process.env.PROOFSHEET_DRY_RUN, 'set PROOFSHEET_DRY_RUN=1');

/** Compares our page with the picture given to the Epson filter, in the same direction. */
const compare = (page: string, preview: string) => JSON.parse(execFileSync(python, ['-I', '-c', `
import sys, json
from PIL import Image, ImageChops
a = Image.open(sys.argv[1]).convert('RGB'); b = Image.open(sys.argv[2]).convert('RGB'); best = None
for deg in (0, 90, 270):
    r = a.rotate(deg, expand=True)
    if r.size != b.size: continue
    d = ImageChops.difference(r, b); m = max(x[1] for x in d.getextrema())
    if best is None or m < best[1]: best = (deg, m)
print(json.dumps({'page': a.size, 'raster': b.size, 'best': best}))`, page, preview]).toString()) as { page: number[]; raster: number[]; best: [number, number] | null };

for (const [size, label] of [['4x6', '4 × 6'], ['5x7', '5 × 7'], ['8x10', '8 × 10'], ['letter', 'Letter'], ['a4', 'A4']] as const) test(`${label}: the filter gets exactly our pixels`, async () => {
  test.setTimeout(600_000);
  const photo = join(folder(), 'Noise.png'); let s = 5; const rnd = () => (s = (s * 16807) % 2147483647) % 256;
  png(photo, 700, 900, () => [rnd(), rnd(), rnd()]);
  const r = await start(), { page } = r;
  await answerOpen(r.app, [photo]); await page.click('#importBtn'); await page.locator('.ft').first().dragTo(page.locator('.cellb')); await tilesReady(page); await page.selectOption('#pMedia', size); await page.click('#settingsBtn'); await page.click('[data-tab=printers]'); await page.locator('#dlg .lst >> text=Edit…').first().click(); await page.check('#prnPython'); await page.click('#printerSave'); await page.click('text=Done');
  for (const turn of ['Portrait', 'Landscape']) for (const bw of size === '4x6' ? [false, true] : [false]) {
    await page.locator('[data-panel=paper]').getByText(turn).click(); await page.locator('[data-panel=color]').getByText(bw ? 'B&W' : 'Printer', { exact: true }).click();
    await page.click('#printBtn'); await page.check('#pdDry'); await page.click('#doPrint'); const job = page.locator('.job').last(); await expect(job).not.toHaveAttribute('data-phase', /rendering|sending/, { timeout: 300_000 });
    const details = await job.locator('pre').textContent(); expect(await job.getAttribute('data-phase'), details ?? '').toBe('done');
    const work = dirname(/Job built: (\S+)/.exec(details!)![1]), got = compare(join(work, '..', 'page.tif'), existsSync(join(work, 'raster-preview.png')) ? join(work, 'raster-preview.png') : /Preview:\s+(\S+)/.exec(details!)![1]);
    console.log(size, turn, bw ? 'B&W' : 'color', JSON.stringify(got)); expect(got.best?.[1], JSON.stringify(got)).toBe(0);
    await job.locator('[aria-label=Close]').click();
  }
  await r.app.close();
});
