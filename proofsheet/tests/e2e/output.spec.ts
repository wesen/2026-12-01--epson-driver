import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { DEMO_PAPER_LOOK } from '../../src/shared/demo';
import { makePaper } from '../../src/shared/icc/make';
import { answerOpen, answerSave, expect, start, test, tilesReady, type Running } from './app';
import { corners, folder, png } from './fixtures';

const python = process.env.PROOFSHEET_PYTHON ?? resolve(import.meta.dirname, '../../../.venv/bin/python'), dir = folder(), icc = join(dir, 'm.icc'), photo = join(dir, 'Corners.png');
/** Reads a picture with Pillow, independent of our code. */
const look = (path: string, points: [number, number][]) => JSON.parse(execFileSync(python, ['-I', '-c', `
import sys, json
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
im = Image.open(sys.argv[1]); w, h = im.size
print(json.dumps({'size': im.size, 'mode': im.mode, 'dpi': [float(x) for x in im.info.get('dpi', (0, 0))], 'icc': len(im.info.get('icc_profile') or b''), 'px': [list(im.convert('RGB').getpixel((int(x*(w-1)), int(y*(h-1))))) for x, y in json.loads(sys.argv[2])]}))`, path, JSON.stringify(points)]).toString()) as { size: [number, number]; mode: string; dpi: number[]; icc: number; px: number[][] };
test.beforeAll(() => { png(photo, 900, 1350, corners(900, 1350)); writeFileSync(icc, makePaper('M', DEMO_PAPER_LOOK.rag)); });

async function withPhoto(r: Running) {
  await r.page.setViewportSize({ width: 1440, height: 900 });
  await answerOpen(r.app, [photo]); await r.page.click('#importBtn'); await r.page.locator('.ft').first().dragTo(r.page.locator('.cellb')); await tilesReady(r.page);
  await r.page.selectOption('#jSharp', 'off');
}
async function saveFile(r: Running, path: string, kind: 'TIFF' | 'PDF' = 'TIFF') {
  await r.page.click('#printBtn'); await r.page.click('#dlg >> text=Save as file'); if (kind === 'PDF') await r.page.locator('#dlg').getByText('PDF', { exact: true }).click();
  await answerSave(r.app, path); await r.page.click('#doPrint'); await expect(r.page.locator('.job').last()).toHaveAttribute('data-phase', 'done', { timeout: 40_000 });
}

test('TIFF: exact size, right colors, sRGB embedded, margins white', async ({ run }) => {
  await withPhoto(run); const f = join(dir, 'a.tif'); await saveFile(run, f);
  // 4×6 in at 360 ppi. The photo is 2:3 like the sheet, inside the margins.
  const t = look(f, [[0.005, 0.005], [0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]]);
  expect(t.size).toEqual([1440, 2160]); expect(t.mode).toBe('RGB'); expect(t.dpi.map(Math.round)).toEqual([360, 360]); expect(t.icc).toBeGreaterThan(200);
  expect(t.px).toEqual([[255, 255, 255], [230, 20, 20], [20, 200, 20], [20, 20, 230], [128, 128, 128]]);
  await run.page.locator('[data-panel=job]').getByText('720 ppi').click(); const g = join(dir, 'b.tif'); await saveFile(run, g); expect(look(g, []).size).toEqual([2880, 4320]);
  expect(await run.page.locator('[data-record]').count()).toBe(0); await run.page.click('[data-m=history]'); await expect(run.page.locator('.stage')).toContainText('Nothing printed yet');
});

test('TIFF in the paper’s numbers matches LittleCMS, and carries the paper profile', async ({ run }) => {
  const { page, app } = run; await withPhoto(run);
  await page.click('#cImport'); await answerOpen(app, [icc]); await page.click('#iccImport'); await page.click('#paperSave'); await page.locator('[data-panel=color] .seg').first().getByText('Proofsheet').click();
  const f = join(dir, 'p.tif'); await saveFile(run, f); const t = look(f, [[0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]]); expect(t.icc).toBe(readFileSync(icc).length);
  const want = JSON.parse(execFileSync(python, ['-I', '-c', `
import sys, json
from PIL import Image, ImageCms
im = Image.new('RGB', (4, 1)); im.putdata([(230,20,20),(20,200,20),(20,20,230),(128,128,128)])
print(json.dumps([list(p) for p in ImageCms.profileToProfile(im, ImageCms.createProfile('sRGB'), sys.argv[1], renderingIntent=1, flags=0x2000, outputMode='RGB').getdata()]))`, icc]).toString()) as number[][];
  want.forEach((c, i) => c.forEach((v, k) => expect(Math.abs(v - t.px[i][k]), `patch ${i}: ${c} / ${t.px[i]}`).toBeLessThanOrEqual(2)));
});

test('PDF has the exact page size', async ({ run }) => {
  await withPhoto(run); const f = join(dir, 'a.pdf'); await saveFile(run, f, 'PDF'); const t = readFileSync(f, 'latin1'); expect(t.slice(0, 5)).toBe('%PDF-'); expect(t).toMatch(/MediaBox\s*\[\s*0 0 288(\.0+)? 432(\.0+)?\s*\]/);
});

test('a page with crop marks, captions and a strip of text', async ({ run }) => {
  const { page } = run; await withPhoto(run); await page.locator('#rp label', { hasText: 'Captions' }).click(); await page.locator('#rp label', { hasText: 'Crop marks' }).click(); await page.locator('#lM').fill('0.5');
  const f = join(dir, 'marks.tif'); await saveFile(run, f);
  const dark = JSON.parse(execFileSync(python, ['-I', '-c', `
import sys, json
from PIL import Image
im = Image.open(sys.argv[1]).convert('L'); w, h = im.size
px = im.load(); print(json.dumps([min(px[x, y] for x in range(0, int(w*.11)) for y in range(h)), min(px[x, y] for x in range(w) for y in range(int(h*.885), int(h*.918)))]))`, f]).toString()) as number[];
  expect(dark[0]).toBeLessThan(60); expect(dark[1]).toBeLessThan(140);
  await page.click('[data-m=test-strip]'); await page.click('.ft'); await page.click('#stripPrint'); await page.click('#dlg >> text=Save as file'); const s = join(dir, 'strip.tif'); await answerSave(run.app, s); await page.click('#doPrint'); await expect(page.locator('.job').last()).toHaveAttribute('data-phase', 'done'); expect(look(s, []).size).toEqual([2160, 1440]);
});

/** Programs that only write down how they were called. Nothing reaches a real printer. */
function fakes(lp: string, lpstat = 'exit 0') { const d = folder(); for (const [n, s] of [['lp', lp], ['lpstat', lpstat]]) { writeFileSync(join(d, n), `#!/bin/sh\necho "${n} $*" >> "${d}/calls"\n${s}\n`); chmodSync(join(d, n), 0o755); } return { d, calls: () => (existsSync(join(d, 'calls')) ? readFileSync(join(d, 'calls'), 'utf8') : '') }; }

test('system print queue: the right options, copies, and no record when it fails', async () => {
  const f = fakes('for a in "$@"; do p="$a"; done; cp "$p" "$(dirname "$0")/sent.pdf"; echo "request id is TestQ-7 (1 file(s))"', 'case "$*" in -e) echo TestQ;; esac'), r = await start(undefined, { PATH: f.d + delimiter + process.env.PATH }), { page, app } = r;
  await withPhoto(r); await page.click('#settingsBtn'); await page.click('[data-tab=printers]'); await page.click('text=New printer…'); await page.fill('#prnName', 'Queue printer'); await expect(page.locator('#prnQueue')).toContainText('TestQ'); await page.selectOption('#prnQueue', 'TestQ'); await page.fill('#prnOpt', 'MediaType=Glossy'); await page.fill('#prnNoColor', 'Color=Off'); await page.locator('#dlg label', { hasText: 'Rear feeder' }).click(); await page.click('#printerSave'); await page.click('text=Done');
  await page.selectOption('#pPrinter', { label: 'Queue printer' }); await page.click('#printBtn'); await page.fill('#pdN', '2'); await page.click('#doPrint'); await expect(page.locator('#toast')).toHaveText('PS-0001 recorded', { timeout: 30_000 });
  expect(f.calls()).toMatch(/lp -d TestQ -n 2 -t Proofsheet Sheet 1 -o media=Custom\.101\.6x152\.4mm -o print-scaling=none -o MediaType=Glossy \S+page\.pdf/); expect(f.calls()).not.toContain('Color=Off'); expect(readFileSync(join(f.d, 'sent.pdf'), 'latin1').slice(0, 5)).toBe('%PDF-');
  // With Proofsheet color, the driver's color is switched off.
  await page.click('#cImport'); await answerOpen(app, [icc]); await page.click('#iccImport'); await page.click('#paperSave'); await page.locator('[data-panel=color] .seg').first().getByText('Proofsheet').click(); await page.click('#printBtn'); await page.click('#doPrint'); await expect(page.locator('#toast')).toHaveText('PS-0002 recorded', { timeout: 30_000 }); expect(f.calls()).toContain('-o MediaType=Glossy -o Color=Off');
  writeFileSync(join(f.d, 'lp'), '#!/bin/sh\necho "lp: Error - no such queue" >&2; exit 1\n'); await page.click('#printBtn'); await page.click('#doPrint'); await expect(page.locator('.job').last()).toHaveAttribute('data-phase', 'failed', { timeout: 30_000 }); await page.click('[data-m=history]'); await expect(page.locator('[data-record]')).toHaveCount(2); await app.close(); expect(r.errors).toEqual([]);
});

test('older Python tools: exact pixels and arguments; failed, unclear and done are told apart', async () => {
  const tools = folder(); mkdirSync(join(tools, 'tools')); const script = join(tools, 'tools/epson_print.py'); writeFileSync(script, '');
  const py = join(tools, 'py'), say = (s: string) => { writeFileSync(py, `#!/bin/sh\ncase "$1" in -c) echo 3.12; exit 0;; esac\necho "$*" >> "${tools}/calls"\n${s}\n`); chmodSync(py, 0o755); };
  say('echo "Printed."'); const r = await start(), { page, app } = r; await withPhoto(r);
  await page.click('#settingsBtn'); await page.click('[data-tab=printers]'); await page.locator('#dlg .lst >> text=Edit…').click(); await page.fill('#prnUri', 'ipps://printer.invalid:631/ipp/print'); await page.check('#prnPython'); await page.click('#printerSave'); await page.click('[data-tab=tools]'); await page.locator('[aria-label="Folder of the repository"]').fill(tools); await page.keyboard.press('Enter'); await page.locator('[aria-label="Python program"]').fill(py); await page.keyboard.press('Enter'); await expect(page.locator('#dlg')).toContainText('Python 3.12'); await page.click('text=Done');
  await page.locator('[data-panel=color]').getByText('B&W', { exact: true }).click(); await page.click('#printBtn'); await page.click('#doPrint'); await expect(page.locator('#toast')).toHaveText('PS-0001 recorded', { timeout: 30_000 });
  const call = readFileSync(join(tools, 'calls'), 'utf8').trim(); expect(call).toMatch(/^tools\/epson_print\.py \S+page\.tif --paper premium-glossy --size 4x6 --work \S+job --bw --tone darker --printer ipps:\/\/printer\.invalid:631\/ipp\/print$/);
  const page1 = call.split(' ')[1]; expect(look(page1, []).size).toEqual([1356, 2076]);
  say('echo "Not printed: the printer is busy." >&2; exit 1'); await page.click('#printBtn'); await page.click('#doPrint'); await expect(page.locator('.job').last()).toHaveAttribute('data-phase', 'failed'); await expect(page.locator('.job').last()).toContainText('the printer is busy');
  say('echo "Building the job"; echo "Job built"; echo "Sent as job 4. Waiting..."; echo "Not confirmed: no answer" >&2; exit 1'); await page.click('#printBtn'); await page.click('#doPrint'); await expect(page.locator('.job').last()).toHaveAttribute('data-phase', 'unclear'); await page.click('[data-m=history]'); await expect(page.locator('[data-record]')).toHaveCount(2); await expect(page.locator('#hNotes')).toHaveValue(/Not sure it printed/);
  await page.click('[data-m=print]'); say('echo "Job built"'); await page.click('#printBtn'); await page.check('#pdDry'); await page.click('#doPrint'); await expect(page.locator('.job').last()).toContainText('Nothing was printed'); expect(readFileSync(join(tools, 'calls'), 'utf8').trim().split('\n').at(-1)).toMatch(/--dry-run$/); await page.click('[data-m=history]'); await expect(page.locator('[data-record]')).toHaveCount(2);
  expect(readdirSync(join(tools, 'artifacts/proofsheet')).length).toBe(4); await app.close(); expect(r.errors).toEqual([]);
});
