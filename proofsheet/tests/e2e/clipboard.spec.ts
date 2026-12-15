import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ElectronApplication, Page } from '@playwright/test';
import { bwTable, grayOf } from '../../src/shared/bwpreview';
import { BW_DEFAULT } from '../../src/shared/catalog';
import { answerOpen, expect, start, test, tilesReady, type Running } from './app';
import { corners, folder, png } from './fixtures';

// The clipboard belongs to the person running the tests (design D7). On Linux the app gets its own X server.
// Elsewhere these tests run only in CI.
const linux = process.platform === 'linux', xvfb = linux && spawnSync('which', ['Xvfb']).status === 0;
test.skip(linux ? !xvfb : !process.env.CI, linux ? 'Needs Xvfb, so that the tests have their own clipboard' : 'Would change your clipboard');

let server: ChildProcess | undefined, display = '';
test.beforeAll(async () => {
  if (!linux) return;
  server = spawn('Xvfb', ['-displayfd', '3', '-nolisten', 'tcp'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe'] });
  display = await new Promise<string>((ok, no) => { let s = ''; server!.stdio[3]!.on('data', (b: Buffer) => { s += b; if (s.includes('\n')) ok(':' + s.trim()); }); server!.on('exit', () => no(new Error('Xvfb ended'))); });
});
test.afterAll(() => { server?.kill(); });
const open = () => start(undefined, linux ? { DISPLAY: display, WAYLAND_DISPLAY: '', XDG_SESSION_TYPE: 'x11' } : {});
const done = async (r: Running) => { await r.app.close(); expect(r.errors, 'console errors').toEqual([]); };

const dir = folder(), W = 600, H = 400, look = corners(W, H);
const photo = png(join(dir, 'Corners.png'), W, H, look), second = png(join(dir, 'Second.png'), 30, 20, () => [10, 120, 200]), text = join(dir, 'notes.txt');
writeFileSync(text, 'not a photo');

// The clipboard, from the app's main part.
const putPng = (app: ElectronApplication, b: Buffer) => app.evaluate(async ({ clipboard, ClipboardItem }, s) => { await clipboard.write([new ClipboardItem({ 'image/png': new Blob([Buffer.from(s, 'base64')], { type: 'image/png' }) })]); }, b.toString('base64'));
const putFiles = (app: ElectronApplication, paths: string[]) => app.evaluate(async ({ clipboard, ClipboardItem }, s) => { await clipboard.write([new ClipboardItem({ 'text/uri-list': new Blob([s]) })]); }, paths.map(p => pathToFileURL(p).href).join('\r\n'));
const putText = (app: ElectronApplication, s: string) => app.evaluate(async ({ clipboard }, t) => { await clipboard.writeText(t); }, s);
const clipPng = (app: ElectronApplication) => app.evaluate(async ({ clipboard }) => { const it = (await clipboard.read()).find(i => i.types.includes('image/png')); return it ? Buffer.from(await (await it.getType('image/png') as Blob).arrayBuffer()).toString('base64') : null; });

/** A PNG's pixels, decoded by the window, as RGB. */
async function pixels(page: Page, b64: string): Promise<{ w: number; h: number; rgb: number[] }> {
  return page.evaluate(async s => {
    const bm = await createImageBitmap(new Blob([Uint8Array.from(atob(s), c => c.charCodeAt(0))]), { colorSpaceConversion: 'none' });
    const c = new OffscreenCanvas(bm.width, bm.height), x = c.getContext('2d')!; x.drawImage(bm, 0, 0);
    const d = x.getImageData(0, 0, bm.width, bm.height).data, rgb: number[] = [];
    for (let i = 0; i < d.length; i += 4) rgb.push(d[i], d[i + 1], d[i + 2]);
    return { w: bm.width, h: bm.height, rgb };
  }, b64);
}
/** How far apart two pictures are: the largest difference of one channel. */
function off(a: { w: number; h: number; rgb: number[] }, w: number, h: number, at: (x: number, y: number) => readonly number[]) {
  expect([a.w, a.h]).toEqual([w, h]);
  let m = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const want = at(x, y); for (let j = 0; j < 3; j++) m = Math.max(m, Math.abs(a.rgb[(y * w + x) * 3 + j] - want[j])); }
  return m;
}
const nothingFocused = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

test('a picture or photo files can be pasted, and text fields keep their paste', async () => {
  const run = await open(), { app, page, data } = run; await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('.hello')).toContainText('Drop or paste files here');

  // A picture, such as a screenshot, becomes a file in the data folder.
  await putPng(app, readFileSync(photo)); await nothingFocused(page); await page.keyboard.press('Control+V');
  await expect(page.locator('#toast')).toHaveText('1 photo imported');
  await expect(page.locator('.ft em')).toHaveText([/^Pasted \d{4}-\d\d-\d\d \d\d-\d\d-\d\d$/]);
  const kept = readdirSync(join(data, 'pasted')); expect(kept).toHaveLength(1);
  expect(off(await pixels(page, readFileSync(join(data, 'pasted', kept[0])).toString('base64')), W, H, look)).toBe(0);
  await expect(page.locator('.ft img')).toHaveCount(1);

  // Files from a file manager: the photos among them, from the strip's menu.
  await putFiles(app, [photo, second, text]);
  await page.locator('#fs').click({ button: 'right', position: { x: 600, y: 30 } });
  await expect(page.locator('.cmenu [role=menuitem]')).toHaveText(['Paste photosCtrl+V']); await page.click('#mPaste');
  await expect(page.locator('#toast')).toHaveText('2 photos imported'); await expect(page.locator('.cmenu')).toHaveCount(0);
  await expect(page.locator('.ft em')).toHaveText([/^Pasted/, 'Corners', 'Second']);
  expect(readdirSync(join(data, 'pasted'))).toHaveLength(1);
  await nothingFocused(page); await page.keyboard.press('Control+V'); await expect(page.locator('#toast')).toHaveText('Already imported');

  // Text is not a photo. This time from the Edit menu, which pastes in the window. In a text field it is pasted as before.
  await putText(app, 'Corners'); await nothingFocused(page); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.paste());
  await expect(page.locator('#toast')).toHaveText('The clipboard has no picture or photo file.');
  await page.click('.mods [data-m=history]'); await page.click('#hq'); await page.keyboard.press('Control+V');
  await expect(page.locator('#hq')).toHaveValue('Corners'); await expect(page.locator('.ft')).toHaveCount(3);

  // A picture pasted onto an empty cell of the page goes there.
  await page.click('.mods [data-m=print]'); await putPng(app, readFileSync(second));
  await page.locator('#page .cellb').first().click({ button: 'right' }); await page.click('#mPaste');
  await expect(page.locator('#page .pl')).toHaveCount(1); await expect(page.locator('#page .pl')).toHaveAttribute('aria-label', /^Pasted /);
  expect(readdirSync(join(data, 'pasted'))).toHaveLength(2);
  await done(run);
});

test('photos and pictures can be copied with the menu and with Ctrl+C', async () => {
  const run = await open(), { app, page } = run; await page.setViewportSize({ width: 1440, height: 900 });
  await answerOpen(app, [photo]); await page.click('.hello >> text=Import photos…'); await expect(page.locator('#toast')).toHaveText('1 photo imported');
  await page.locator('.ft').first().dragTo(page.locator('.cellb')); await tilesReady(page);
  // The page turns the wide photo for the tall Letter sheet: what was at the bottom left is now at the top left.
  const turned = (x: number, y: number) => look(y, H - 1 - x);
  // The clipboard is emptied before each copy, so the picture there is the new one.
  const copied = async (msg: string) => { let b: string | null = null; await expect.poll(async () => (b = await clipPng(app))).not.toBeNull(); await expect(page.locator('#toast')).toHaveText(msg); return pixels(page, b!); };

  // The whole photo, from the strip.
  await page.locator('.ft').first().click({ button: 'right' });
  await expect(page.locator('.cmenu [role=menuitem]')).toHaveText(['Copy photoCtrl+C', 'Paste photosCtrl+V']);
  await page.click('#mCopy'); expect(off(await copied('Corners copied'), W, H, look)).toBe(0);

  // The picture on the page, turned like there.
  await putText(app, ''); await page.locator('#page .pl').click({ button: 'right' });
  await expect(page.locator('.cmenu [role=menuitem]')).toHaveText(['Copy pictureCtrl+C', 'Copy whole photo', 'Paste photosCtrl+V']);
  await page.click('#mCopyPic'); expect(off(await copied('Picture of Corners copied'), H, W, turned)).toBeLessThanOrEqual(1);

  // Ctrl+C: what has the focus. With Advanced B&W, the grays of the screen preview.
  await page.locator('[data-panel=color]').getByText('B&W', { exact: true }).click();
  const gray = bwTable(BW_DEFAULT), bw = (x: number, y: number) => { const [r, g, b] = turned(x, y), v = grayOf(r, g, b); return [...gray.slice(v * 3, v * 3 + 3)]; };
  await putText(app, ''); await page.locator('#page .pl').click(); await page.keyboard.press('Control+C');
  expect(off(await copied('Picture of Corners copied'), H, W, bw)).toBeLessThanOrEqual(1);
  await putText(app, ''); await page.locator('.ft').first().click(); await page.keyboard.press('Control+C');
  expect(off(await copied('Corners copied'), W, H, look)).toBe(0);

  // The menu: Escape closes it and gives the focus back. So does a click beside it.
  await page.locator('.ft').first().click({ button: 'right' }); await expect(page.locator('#mCopy')).toBeFocused();
  await page.keyboard.press('ArrowDown'); await expect(page.locator('#mPaste')).toBeFocused();
  await page.keyboard.press('Escape'); await expect(page.locator('.cmenu')).toHaveCount(0); await expect(page.locator('.ft').first()).toBeFocused();
  await page.locator('.ft').first().click({ button: 'right' }); await page.mouse.click(700, 300); await expect(page.locator('.cmenu')).toHaveCount(0);

  // A print on a page of Arrange.
  await page.click('.mods [data-m=arrange]'); await page.locator('.ft').first().click();
  await putText(app, ''); await page.locator('.pg [data-photo]').first().click({ button: 'right' }); await page.click('#mCopyPic');
  const a = await copied('Picture of Corners copied'); expect(a.w * a.h).toBeGreaterThan(1000);
  await done(run);
});
