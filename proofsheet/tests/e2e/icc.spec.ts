import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bwTable, grayOf } from '../../src/shared/bwpreview';
import { BW_DEFAULT } from '../../src/shared/catalog';
import type { BwSettings } from '../../src/shared/types';
import { DEMO_PAPER_LOOK } from '../../src/shared/demo';
import { makePaper, makeSrgb } from '../../src/shared/icc/make';
import { answerOpen, expect, start, test, tilesReady } from './app';
import { corners, folder, png, ramp } from './fixtures';

const dir = folder(), matte = join(dir, 'My matte.icc'), gloss = join(dir, 'gloss v2.icc'), screen = join(dir, 'screen.icc'), text = join(dir, 'text.icc'), cut = join(dir, 'cut.icc');
test.beforeAll(() => {
  writeFileSync(matte, makePaper('My Matte Paper', DEMO_PAPER_LOOK.rag)); writeFileSync(gloss, makePaper('Gloss Two', DEMO_PAPER_LOOK.luster, 'v2')); writeFileSync(screen, makeSrgb());
  writeFileSync(text, 'not a profile, just text '.repeat(40)); writeFileSync(cut, makePaper('x', DEMO_PAPER_LOOK.rag).subarray(0, 9000));
  png(join(dir, 'Corners.png'), 600, 400, corners(600, 400)); png(join(dir, 'Ramp.png'), 300, 200, ramp(300), makeSrgb());
});

test('a new paper gets an ICC profile, and soft proof starts working', async ({ run }) => {
  const { page, app } = run; await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('.hello')).toContainText('Start with your photos');
  await answerOpen(app, [join(dir, 'Corners.png'), join(dir, 'Ramp.png')]); await page.click('.hello >> text=Import photos…'); await expect(page.locator('#toast')).toHaveText('2 photos imported');
  await page.locator('.ft').first().dragTo(page.locator('.cellb')); await tilesReady(page);
  // Without a profile: off, with a way out.
  await expect(page.locator('#tP')).toBeDisabled(); await expect(page.locator('#cProof')).toBeDisabled(); await expect(page.locator('[data-panel=color]')).toContainText('Needs an ICC profile for this paper.');
  await page.click('#cImport'); await expect(page.locator('#dlg')).toContainText('Edit paper');
  // Files that can't be used say why.
  for (const [f, msg] of [[text, /not an ICC profile/], [screen, /for a screen, not for a paper/], [cut, /shorter than it says|damaged/]] as const) { await answerOpen(app, [f]); await page.click('#iccImport'); await expect(page.locator('#iccError')).toHaveText(msg); }
  await answerOpen(app, null); await page.click('#iccImport'); await expect(page.locator('#iccError')).toHaveCount(0);
  await answerOpen(app, [matte]); await page.click('#iccImport'); await expect(page.locator('.facts')).toContainText('My Matte Paper'); await expect(page.locator('.facts')).toContainText('My matte.icc'); await expect(page.locator('.facts')).toContainText('Relative, Perceptual');
  await page.click('#paperSave'); await expect(page.locator('#tP')).toBeEnabled();
  const color = () => page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('#page canvas.tile')!; return [...c.getContext('2d', { colorSpace: 'display-p3' })!.getImageData(c.width * .2 | 0, c.height * .2 | 0, 1, 1).data].slice(0, 3); });
  const before = await color(); await page.check('#tP'); await expect.poll(color).not.toEqual(before);
  expect(await page.locator('#page').evaluate(e => getComputedStyle(e).backgroundColor)).toMatch(/rgb\(2[34]\d/);
  await page.check('#tW'); await expect(page.locator('[data-panel=image]')).toContainText(/\d % of it is too vivid/);
  // Advanced B&W: no proof.
  await page.locator('[data-panel=color]').getByText('B&W', { exact: true }).click(); await expect(page.locator('#tP')).toBeDisabled(); await expect(page.locator('[data-panel=color]')).toContainText('Not for Advanced B&W'); await page.locator('[data-panel=color]').getByText('Printer', { exact: true }).click();
  // Proofsheet color is blocked on the direct route.
  await page.locator('[data-panel=color] .seg').first().getByText('Proofsheet').click(); await expect(page.locator('#rp .msgs').first()).toContainText('paper profile would be applied twice');
});

test('Advanced B&W: the screen shows Epson’s preview of the settings', async ({ run }) => {
  const { page, app } = run; await page.setViewportSize({ width: 1440, height: 900 });
  await answerOpen(app, [join(dir, 'Corners.png'), join(dir, 'Ramp.png')]); await page.click('.hello >> text=Import photos…'); await expect(page.locator('#toast')).toHaveText('2 photos imported');
  const colors = () => page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('#page canvas.tile')!; return [[.2, .2], [.8, .2], [.2, .8], [.8, .8]].map(([u, v]) => { const w = new OffscreenCanvas(1, 1).getContext('2d')!; w.drawImage(c, c.width * u | 0, c.height * v | 0, 1, 1, 0, 0, 1, 1); return [...w.getImageData(0, 0, 1, 1).data].slice(0, 3); }); });
  const off = (a: number[][], b: number[][]) => Math.max(...a.flatMap((p, i) => p.map((v, j) => Math.abs(v - b[i][j]))));
  await page.locator('.ft').first().dragTo(page.locator('.cellb')); await tilesReady(page); const plain = await colors();
  await page.locator('[data-panel=color]').getByText('B&W', { exact: true }).click(); const bw: BwSettings = { ...BW_DEFAULT }, panel = page.locator('[data-panel=color]');
  const want = () => plain.map(([r, g, b]) => [...bwTable(bw).slice(grayOf(r, g, b) * 3, grayOf(r, g, b) * 3 + 3)]);
  await expect.poll(async () => off(await colors(), want())).toBeLessThanOrEqual(4); const start = want();
  for (const [label, key, v] of [['Brightness', 'brightness', -20], ['Contrast', 'contrast', 15], ['Tint left–right', 'horizontal', 75], ['Max density', 'maxDensity', -40]] as const) {
    await panel.getByLabel(label).fill(String(v)); bw[key] = v; expect(off(want(), start)).toBeGreaterThan(8); await expect.poll(async () => off(await colors(), want()), { message: label }).toBeLessThanOrEqual(4);
  }
  await panel.locator('select').first().selectOption('light'); bw.tone = 'light'; await expect.poll(async () => off(await colors(), want())).toBeLessThanOrEqual(4);
  if (process.env.PROOFSHEET_SHOTS) await page.screenshot({ path: process.env.PROOFSHEET_SHOTS + '/bw.png' });
  // Color printing shows the photo as before.
  await panel.getByText('Printer', { exact: true }).click(); await expect.poll(async () => off(await colors(), plain)).toBeLessThanOrEqual(1);
});

test('a paper made from scratch, profiles for two printers, replace and remove', async ({ run }) => {
  const { page, app } = run;
  await page.click('#settingsBtn'); await page.click('[data-tab=printers]'); await page.click('text=New printer…'); await page.fill('#prnName', 'File only'); await page.selectOption('#prnRoute', 'none'); await page.click('#printerSave'); await expect(page.locator('#dlg')).toContainText('File only');
  await page.click('[data-tab=papers]'); await page.click('#dlg >> text=New paper…'); await expect(page.locator('#paperSave')).toBeDisabled(); await page.fill('#ppName', 'Test Baryta'); await page.selectOption('#ppOba', 'no');
  await answerOpen(app, [matte]); await page.click('#iccImport'); await expect(page.locator('.facts')).toContainText('My Matte Paper');
  await page.selectOption('#ppPrinter', { label: 'File only' }); await expect(page.locator('#dlg')).toContainText('No profile for this paper in this printer'); await answerOpen(app, [gloss]); await page.click('#iccImport'); await expect(page.locator('.facts')).toContainText('Gloss Two');
  await answerOpen(app, [matte]); await page.click('#iccImport'); await expect(page.locator('.facts')).toContainText('My Matte Paper'); await page.click('#iccRemove'); await expect(page.locator('#dlg .facts')).toHaveCount(0);
  await answerOpen(app, [gloss]); await page.click('#iccImport'); await expect(page.locator('.facts')).toContainText('Gloss Two'); await page.click('#paperSave');
  await expect(page.locator('#dlg')).toContainText('Epson ET-8550: My Matte Paper · File only: Gloss Two');
});

test('installed profiles can be listed', async () => {
  const r = await start(undefined, { PROOFSHEET_PROFILES: dir }), { page } = r; await page.click('#cImport'); await page.click('#iccInstalled'); await expect(page.locator('#installed')).toBeVisible();
  await expect(page.locator('#installed button')).toHaveCount(2);      // not the screen profile, not the damaged ones
  const name = (await page.locator('#installed button .grow').first().innerText()).split('\n')[0]; await page.locator('#installed button').first().click(); await expect(page.locator('.facts')).toContainText(name); await r.app.close();
});

test('the first start finds Epson’s and Canon’s profiles and gives them to their papers', async () => {
  const icc = folder(), put = (name: string, look = DEMO_PAPER_LOOK.rag) => writeFileSync(join(icc, name.replace(/\W+/g, '_') + '.icc'), makePaper(name, look, 'v2'));
  for (const n of ['Matte', 'Photo Glossy', 'Premium Glossy', 'Premium Luster', 'Velvet Fine Art', 'Standard']) put(`EPSON ET-8550 L8180 Series ${n}`);
  put('EPSON ET-8500 L8160 Series Ultra Glossy'); put('Canon PRO-300 series Photo Paper Pro Luster'); put('Canon PRO-300 series Photo Paper Plus Glossy II -P'); put('CanonSelphy CP1500 - P KP36IP - F288v2');
  const r = await start(undefined, { PROOFSHEET_PROFILES: icc }), { page } = r; await expect(page.locator('#toast')).toHaveText(/ICC profiles found for 1\d papers/);
  await page.click('#settingsBtn'); await page.click('[data-tab=papers]'); const row = (n: string) => page.locator('#dlg .lst > div').filter({ has: page.getByText(n) }).first();
  await expect(row('Epson Premium Luster')).toContainText('Epson ET-8550: EPSON ET-8550 L8180 Series Premium Luster'); await expect(row('Epson Photo Paper Glossy')).toContainText('Series Photo Glossy');
  await expect(row('Epson Ultra Glossy')).toContainText('No ICC profile');      // the ET-8500's is not the ET-8550's
  await expect(row('Canon Photo Paper Pro Luster')).toContainText('Epson ET-8550: EPSON ET-8550 L8180 Series Premium Luster (stand-in) · Canon PRO-300 series: Canon PRO-300 series Photo Paper Pro Luster');
  await expect(row('Canon Photo Paper Plus Glossy II')).toContainText('Canon PRO-300 series Photo Paper Plus Glossy II'); await expect(row('Canon KP postcard')).toContainText('Canon SELPHY CP1500: CanonSelphy');
  await page.click('#findProfiles'); await expect(page.locator('#toast')).toHaveText('No more ICC profiles were found on this computer');
  await page.click('[data-tab=printers]'); await expect(page.locator('#dlg')).toContainText('Canon PRO-300 series'); await expect(page.locator('#dlg')).toContainText('Canon SELPHY CP1500'); await page.click('text=Done');
  await expect(page.locator('#tP')).toBeEnabled(); await page.selectOption('#pPaper', { label: 'Canon Matte Photo Paper' }); await page.check('#tP'); await expect(page.locator('.tbar')).toContainText('(stand-in)'); await expect(page.locator('[data-panel=color]')).toContainText('made for Epson Matte, not for this paper');
  await page.selectOption('#pPrinter', { label: 'Canon SELPHY CP1500' }); await page.selectOption('#pPaper', { label: 'Canon KP postcard (SELPHY)' }); await expect(page.locator('#pMedia')).toHaveValue('postcard'); await expect(page.locator('#pBl')).toBeEnabled();
  await r.app.close(); expect(r.errors).toEqual([]);
});

test('everything is still there after a restart; missing files are found again', async () => {
  const a = await start(), move = folder(), photo = join(move, 'Corners.png'); png(photo, 300, 200, corners(300, 200));
  await answerOpen(a.app, [photo]); await a.page.click('#importBtn'); await a.page.locator('.ft').first().dragTo(a.page.locator('.cellb')); await tilesReady(a.page);
  await a.page.click('#cImport'); await answerOpen(a.app, [matte]); await a.page.click('#iccImport'); await expect(a.page.locator('.facts')).toBeVisible(); await a.page.click('#paperSave'); await a.page.check('#tP');
  await a.app.close(); expect(a.errors).toEqual([]);
  const b = await start(a.data); await tilesReady(b.page); await expect(b.page.locator('#tP')).toBeChecked(); await expect(b.page.locator('.tbar')).toContainText('Soft proof: My Matte Paper'); await b.app.close(); expect(b.errors).toEqual([]);
  mkdirSync(join(move, 'other')); renameSync(photo, join(move, 'other', 'Corners.png')); expect(existsSync(photo)).toBe(false);
  const c = await start(a.data); await expect(c.page.locator('.ft.gone')).toHaveCount(1); await expect(c.page.locator('#rp .msgs').first()).toContainText('The file of Corners is missing');
  await c.page.click('.ft'); await answerOpen(c.app, [join(move, 'other', 'Corners.png')]); await c.page.click('text=Find file…'); await expect(c.page.locator('.ft.gone')).toHaveCount(0); await tilesReady(c.page); await c.app.close();
});
