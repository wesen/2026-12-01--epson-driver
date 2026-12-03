import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { answerOpen, answerSave, expect, openDemo, test, tilesReady } from './app';
import { folder } from './fixtures';
import type { Page } from '@playwright/test';

test.beforeEach(async ({ run }) => { await run.page.setViewportSize({ width: 1440, height: 900 }); await openDemo(run.page); await expect(run.page.locator('#dlg')).toHaveCount(0); });
const toast = (page: Page, t: RegExp) => expect(page.locator('#toast')).toHaveText(t);
const panel = (page: Page, id: string) => page.locator(`[data-panel=${id}]`);
/** Average color of the middle of the first tile. */
const middle = (page: Page) => page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('#page canvas.tile')!, d = c.getContext('2d', { colorSpace: 'display-p3' })!.getImageData(c.width * .3 | 0, c.height * .3 | 0, 40, 40).data, s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += d[i + k]; return s.map(v => Math.round(v / (d.length / 4))); });

test('presets: apply, save, update with versions, edit, duplicate, export, import, delete', async ({ run }) => {
  const { page, app } = run, dir = folder();
  await page.click('[data-preset=pproof]'); await toast(page, /^Applied Proofs · Letter Luster contact sheet v5$/);
  await expect(panel(page, 'layout').locator('.ex')).toHaveText('4 × 3');
  await page.locator('#lRows').fill('2'); await expect(panel(page, 'presets').locator('.ex')).toHaveText('edited');
  await page.click('text=+ Save current'); await expect(page.locator('#prName')).toBeFocused(); await page.keyboard.type('Mine'); await page.keyboard.press('Enter'); await toast(page, /Saved preset Mine/);
  await page.locator('#lRows').fill('3'); await page.click('text=Update >> nth=0'); await page.fill('#upNote', 'three rows'); await page.click('text=Save v2'); await toast(page, /Mine is now v2/);
  await page.click('text=Edit… >> nth=0'); await expect(page.locator('#dlg')).toContainText('v2 · three rows'); await expect(page.locator('#dlg')).toContainText('v1 · Created from sheet 1');
  const file = join(dir, 'mine.proofsheet'); await answerSave(app, file); await page.click('text=Export…'); await toast(page, /exported/);
  expect(JSON.parse(readFileSync(file, 'utf8')).versions).toHaveLength(2);
  await page.click('#dlg >> text=Duplicate'); await toast(page, /Copied as Mine copy/);
  await answerOpen(app, [file]); await page.click('text=Import… >> nth=0'); await toast(page, /Imported Mine/); await expect(panel(page, 'presets').getByText('Mine', { exact: true })).toHaveCount(2);
  await page.click('text=Edit… >> nth=0'); await page.click('#dlg >> text=Delete'); await expect(panel(page, 'presets').getByText('Mine', { exact: true })).toHaveCount(1);
  await page.click('[data-preset=pfa]'); await page.click('text=Edit… >> nth=0'); await expect(page.locator('#dlg >> text=Delete')).toHaveCount(0); await page.keyboard.press('Escape'); await expect(page.locator('#dlg')).toHaveCount(0);
});

test('queue: add, duplicate, remove, arrow keys', async ({ run }) => {
  const { page } = run, n = page.locator('[data-sheet]');
  await expect(n).toHaveCount(4); await page.click('text=+ Sheet'); await expect(n).toHaveCount(5); await expect(page.locator('#rp .warn')).toContainText(['This sheet has no photos yet']);
  await page.click('text=Duplicate'); await toast(page, /Sheet duplicated/); await expect(n).toHaveCount(6);
  await panel(page, 'queue').getByText('Remove').click(); await panel(page, 'queue').getByText('Remove').click(); await expect(n).toHaveCount(4);
  await page.locator('.stage').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ArrowRight'); await expect(page.locator('.tbar')).toContainText('Sheet 1 of 4'); await page.keyboard.press('ArrowLeft'); await expect(page.locator('.tbar')).toContainText('Sheet 4 of 4');
});

test('paper: sizes, feeder, roll, borderless, new box', async ({ run }) => {
  const { page } = run;
  await page.selectOption('#pPaper', 'canvas'); await page.selectOption('#pMedia', 'roll17'); await expect(page.locator('#pSrc')).toHaveValue('roll'); await page.locator('#pRoll').fill('30'); await expect(page.locator('.tbar')).toContainText('17 × 30 in');
  await page.selectOption('#pPrinter', 'p700'); await expect(page.locator('.tbar')).not.toContainText('17 ×');
  await page.selectOption('#pPrinter', 'p900'); await page.selectOption('#pPaper', 'luster'); await page.selectOption('#pMedia', 'letter'); await page.selectOption('#pSrc', 'sheet');
  await page.selectOption('#pMedia', '8x10'); await expect(page.locator('#pBl')).toBeEnabled(); await page.check('#pBl'); await expect(page.locator('#pBl')).toBeChecked();
  await panel(page, 'paper').getByText('New box…').click(); await page.fill('#nbLot', 'ABC1'); await page.fill('#nbN', '40'); await page.click('text=Use this box'); await expect(panel(page, 'paper')).toContainText('Lot ABC1 · 40 sheets left');
});

test('layout, drag and drop, click to place, captions, zoom', async ({ run }) => {
  const { page } = run;
  await page.click('text=4-up'); await expect(page.locator('.cellb')).toHaveCount(2);
  await page.locator('.ft[data-photo=poppy]').dragTo(page.locator('.cellb').first()); await toast(page, /Poppy field placed/); await expect(page.locator('#page [data-photo=poppy]')).toHaveCount(1);
  await page.click('.ft[data-photo=salt]'); await expect(page.locator('.cellb')).toContainText('Click to place'); await page.click('.cellb'); await expect(page.locator('#page [data-photo=salt]')).toHaveCount(1);
  await expect(panel(page, 'image')).toContainText('Salt flats'); await page.click('text=Remove from sheet'); await expect(page.locator('.cellb')).toHaveCount(1);
  await page.locator('#rp label', { hasText: 'Captions' }).click(); await expect(page.locator('#page .ptext')).toHaveCount(3);
  await page.locator('#rp label', { hasText: 'Same margin' }).click(); await expect(panel(page, 'layout').locator('input[type=range]')).toHaveCount(8);
  const w = () => page.evaluate(() => document.querySelector('#page')!.getBoundingClientRect().width);
  const fit = await w(); await page.click('.tbar >> text=Actual size'); expect(await w()).toBeCloseTo(13 * 96, 0); expect(await w()).toBeGreaterThan(fit); await page.click('.tbar >> text=Fit');
  await page.check('#tG'); await expect(page.locator('.guide')).toHaveCount(1);
});

test('soft proof, gamut warning, and comparing intents use the paper’s profile', async ({ run }) => {
  const { page } = run; await tilesReady(page);
  const plain = await middle(page), ready = () => page.evaluate(() => document.querySelector<HTMLCanvasElement>('#page canvas.tile')!.dataset.ready!);
  const k0 = await ready(); await page.check('#tP'); await page.waitForFunction(k => document.querySelector<HTMLCanvasElement>('#page canvas.tile')!.dataset.ready !== k, k0);
  const proof = await middle(page); expect(proof).not.toEqual(plain); expect(await page.locator('#page').evaluate(e => getComputedStyle(e).backgroundColor)).not.toBe('rgb(251, 251, 248)');
  await page.check('#tW'); await expect(panel(page, 'image')).toContainText('too vivid for this paper');
  const k1 = await ready(); await page.uncheck('#cProof'); await page.waitForFunction(k => document.querySelector<HTMLCanvasElement>('#page canvas.tile')!.dataset.ready !== k, k1);
  await page.check('#cProof'); await page.check('#cCmp'); await expect(page.locator('.cmp .lb')).toHaveText(['Relative', 'Perceptual']); await page.uncheck('#cCmp');
  await panel(page, 'color').getByText('Perceptual').first().click(); await page.locator('#cBpc').uncheck(); await expect(panel(page, 'color').locator('.ex')).toHaveText('Perceptual');
});

test('print dialog: recording numbers an edition and uses a sheet', async ({ run }) => {
  const { page } = run;
  await page.click('#printBtn'); await expect(page.locator('#dlg')).toContainText('demo printer'); await expect(page.locator('#dlg .seg').first()).not.toContainText(/^Print/);
  await page.check('#pdEd'); await expect(page.locator('#dlg')).toContainText('Dusk ridge: 3 of 25'); await page.click('#doPrint'); await toast(page, /PS-0013 recorded · edition 3\/25, 2\/25/);
  await expect(panel(page, 'paper')).toContainText('17 sheets left');
  await page.click('[data-m=history]'); await expect(page.locator('[data-record=PS-0013]')).toContainText('3/25, 2/25'); await expect(page.locator('[data-record=PS-0013] img')).toHaveCount(1);
  await expect(page.locator('[data-record] img')).toHaveCount(8);
});

test('narrow windows', async ({ run }) => {
  const { page } = run;
  for (const w of [1000, 720, 420]) { await page.setViewportSize({ width: w, height: 800 }); expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w); }
  await page.setViewportSize({ width: 1000, height: 800 }); await page.click('.menu'); await expect(page.locator('#app')).toHaveClass('lpo'); await page.keyboard.press('Escape'); await expect(page.locator('#app')).not.toHaveClass('lpo');
});
