import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { answerSave, expect, openDemo, test, tilesReady } from './app';
import { folder } from './fixtures';

test.beforeEach(async ({ run }) => { await run.page.setViewportSize({ width: 1440, height: 900 }); await openDemo(run.page); });

test('Arrange: scale, shrink, lock, standard sizes, send, edit again', async ({ run }) => {
  const { page } = run, bar = page.locator('.tbar'); await page.click('[data-m=arrange]'); await tilesReady(page);
  await expect(bar).toContainText('4 sheets of Photo Rag 308 Super B 13 × 19 in · 67% of the paper used · prints at 74%');
  await page.click('[aria-label="Fewer sheets"]'); await expect(page.locator('[data-panel=arrsize]')).toContainText(/Fits 3 sheets|Needs/);
  await page.click('text=Biggest first'); await expect(bar).toContainText(/largest shrunk/);
  await page.check('#aStd'); await page.click('text=As set'); await expect(bar).toContainText(/shrunk to fit the paper|full size/);
  await page.click('[aria-label="Unlock the size of Dune line"]'); await page.click('text=Tightest'); await page.click('text=One size'); await expect(page.locator('#aSize')).toBeVisible();
  await page.click('#lp >> text=None'); await expect(page.locator('.stage')).toContainText('Select photos'); await page.locator('.ft[data-photo=poppy]').dragTo(page.locator('.stage')); await expect(page.locator('.bin')).toHaveCount(1);
  await page.click('#lp >> text=All'); const n = await page.locator('.bin').count(); await page.click('#arrSend'); await expect(page.locator('#toast')).toHaveText(`${n} sheet${n === 1 ? '' : 's'} added to the queue`);
  await expect(page.locator('[data-sheet]')).toHaveCount(4 + n); await expect(page.locator('[data-panel=layout]')).toContainText('Packed by Arrange');
  await page.click('text=Edit in Arrange'); await expect(page.locator('#app')).toHaveAttribute('data-module', 'arrange'); await page.click('[data-m=print]'); await page.click('text=Convert to grid'); await expect(page.locator('#lRows')).toBeVisible();
});

test('Test Strip: shape, size and text', async ({ run }) => {
  const { page } = run; await page.click('[data-m=test-strip]'); await page.selectOption('#sMed', 'letter'); await tilesReady(page);
  const patch = async () => (await page.locator('.pk').first().boundingBox())!, text = () => page.locator('#page .ptext').nth(1).evaluate(e => parseFloat(getComputedStyle(e).fontSize));
  let p = await patch(); expect(p.height).toBeGreaterThan(2 * p.width); await expect(page.locator('.tbar')).toContainText('% of the print’s size');
  await page.locator('#lp').getByText('Print size', { exact: true }).click(); await expect(page.locator('.tbar')).toContainText('at the size of the print'); await page.locator('#lp').getByText('Largest').click();
  await page.locator('#lp').getByText('Free', { exact: true }).click(); p = await patch(); expect(p.height).toBeLessThan(2 * p.width);
  await page.selectOption('#sOpb', 'temp'); await expect(page.locator('#page')).toContainText('Warm'); await page.selectOption('#sOpb', 'none'); p = await patch(); expect(p.height).toBeGreaterThan(2 * p.width);      // back to tall strips
  const before = await text(); await page.uncheck('#sAuto'); await page.locator('#sFont').fill('12'); expect(await text()).toBeGreaterThan(before * 1.5); await page.check('#sAuto'); expect(await text()).toBeCloseTo(before, 1);
});

test('Preview shows only the page, and the blue border can go away', async ({ run }) => {
  const { page } = run, shown = () => page.evaluate(() => ['.top', '.lp', '.rp', '.film', '.tbar', '.selo', '.cellb', '.guide'].filter(q => [...document.querySelectorAll(q)].some(e => (e as HTMLElement).getClientRects().length)));
  await tilesReady(page); await expect(page.locator('.selo')).toHaveCount(1);
  const b = (await page.locator('.stage').boundingBox())!; await page.mouse.click(b.x + 6, b.y + 6); await expect(page.locator('.selo')).toHaveCount(0);      // beside the sheet
  const sheet = () => page.locator('.tbar').textContent(), before = await page.locator('#page .pl').count(); await page.keyboard.press('Delete'); expect(await page.locator('#page .pl').count()).toBe(before);
  await page.locator('#page .pl').first().click(); await expect(page.locator('.selo')).toHaveCount(1); await page.keyboard.press('Escape'); await expect(page.locator('.selo')).toHaveCount(0);
  await page.locator('#page .pl').first().click(); const w = (await page.locator('#page').boundingBox())!.width, name = await sheet();
  await page.click('.tbar >> text=100 %'); await page.click('#previewBtn'); expect(await shown()).toEqual([]); await tilesReady(page); const p = (await page.locator('#page').boundingBox())!, v = page.viewportSize() ?? await page.evaluate(() => ({ width: innerWidth, height: innerHeight })); expect(p.width * p.height).toBeGreaterThan(w * w * 0.5);
  expect(p.x).toBeGreaterThanOrEqual(0); expect(p.y).toBeGreaterThanOrEqual(0); expect(p.x + p.width).toBeLessThanOrEqual(v.width); expect(p.y + p.height).toBeLessThanOrEqual(v.height); expect(Math.max(p.height / v.height, p.width / v.width)).toBeGreaterThan(0.9);
  if (process.env.PROOFSHEET_SHOTS) await page.screenshot({ path: process.env.PROOFSHEET_SHOTS + '/preview.png' });
  await page.keyboard.press('Delete'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Escape'); await expect(page.locator('.top')).toBeVisible(); expect(await sheet()).not.toBe(name);
  await page.keyboard.press('ArrowLeft'); expect(await page.locator('#page .pl').count()).toBe(before); await page.click('.tbar >> text=Fit');
  await page.keyboard.press('f'); expect(await shown()).toEqual([]); await page.mouse.click(5, 5); await expect(page.locator('.top')).toBeVisible();      // a click leaves it
  await page.click('[data-m=test-strip]'); await tilesReady(page); await page.locator('.pk').first().click(); await page.keyboard.press('f'); expect(await shown()).toEqual([]); expect(await page.locator('.pk').first().evaluate(e => getComputedStyle(e).outlineStyle)).toBe('none'); await page.keyboard.press('f'); await expect(page.locator('.top')).toBeVisible();
  await page.click('#settingsBtn'); await page.locator('#dlg input[type=text]').first().focus().catch(() => undefined); await page.keyboard.press('f'); await expect(page.locator('#app')).not.toHaveClass(/preview/);
});

test('Captions: size', async ({ run }) => {
  const { page } = run; await page.locator('#rp label', { hasText: 'Captions' }).click(); const size = () => page.locator('#page .ptext').first().evaluate(e => parseFloat(getComputedStyle(e).fontSize)), a = await size();
  await page.locator('#lCap').fill('14'); expect(await size()).toBeCloseTo(a * 2, 0); await expect(page.locator('[data-panel=layout]')).toContainText('14 pt');
});

test('Test Strip: region, two variables, blind, pick, record, apply', async ({ run }) => {
  const { page } = run; await page.click('[data-m=test-strip]'); await tilesReady(page); await expect(page.locator('.pk')).toHaveCount(5);
  const before = await page.locator('#rect').evaluate(e => e.style.left), b = (await page.locator('#rect').boundingBox())!;
  await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down(); await page.mouse.move(b.x - 10, b.y + 25, { steps: 4 }); await page.mouse.up(); expect(await page.locator('#rect').evaluate(e => e.style.left)).not.toBe(before);
  await page.locator('#rect').focus(); const x = await page.locator('#rect').evaluate(e => e.style.left); await page.keyboard.press('ArrowLeft'); expect(await page.locator('#rect').evaluate(e => e.style.left)).not.toBe(x);
  await page.selectOption('#sOpb', 'contrast'); await expect(page.locator('.pk')).toHaveCount(15); await page.locator('#sStb').fill('8');
  await page.check('#sBl'); await expect(page.locator('#page .ptext').nth(1)).toHaveText('A'); await page.locator('.pk').first().click(); await expect(page.locator('.tbar')).toContainText('Pick: A'); await page.click('text=Reveal values'); await expect(page.locator('#page .ptext').nth(1)).not.toHaveText('A'); await page.uncheck('#sBl');
  await page.click('#stripPrint'); await page.click('#doPrint'); await expect(page.locator('#toast')).toHaveText('TS-0005 recorded. Pick a patch once it dries.');
  await page.locator('.pk').first().click(); await page.click('#stripApply'); await expect(page.locator('#toast')).toHaveText(/B −10 · C −8 applied to Dusk ridge/);
  await page.click('[data-m=history]'); await expect(page.locator('[data-record=TS-0005]')).toContainText('Strip · B −10 · C −8');
  await page.click('[data-m=print]'); await expect(page.locator('[data-panel=image]')).toContainText('C −8'); await page.click('[aria-label="Remove C −8"]'); await expect(page.locator('[data-panel=image]')).not.toContainText('C −8');
});

test('History: search, filter, status, edition back, notes, CSV, reprint, certificate', async ({ run }) => {
  const { page, app } = run, dir = folder(); await page.click('[data-m=history]'); const rows = page.locator('[data-record]'); await expect(rows).toHaveCount(7);
  await page.fill('#hq', 'night'); await expect(rows).toHaveCount(2); await page.fill('#hq', ''); await page.click('text=Rejects'); await expect(rows).toHaveCount(1); await page.click('#lp >> text=Strips'); await expect(rows).toHaveCount(2); await page.click('#lp >> text=All');
  await page.click('[data-record=PS-0011]'); await page.locator('[data-panel=hnote]').getByText('Rejected').click(); await expect(page.locator('#hNotes')).toHaveValue(/Edition number 2 released\./); await page.selectOption('#hReason', 'Banding'); await page.fill('#hNotes', 'note "x"');
  const csv = join(dir, 'h.csv'); await answerSave(app, csv); await page.click('text=Export CSV…'); await expect(page.locator('#toast')).toHaveText('History exported'); expect(readFileSync(csv, 'utf8')).toContain('"Rejected · Banding","note ""x"""');
  await page.click('text=Copy as CSV'); expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toContain('"PS-0007"');
  const pdf = join(dir, 'c.pdf'); await answerSave(app, pdf); await page.click('text=Certificate or back label…'); await page.fill('#certArtist', 'A <b> Person'); await page.click('#certSave'); await expect(page.locator('#toast')).toHaveText('PDF saved'); expect(readFileSync(pdf).subarray(0, 5).toString()).toBe('%PDF-');
  await page.click('[data-record=PS-0007]'); await expect(page.locator('[data-panel=hdiff]')).toContainText('Paper is now lot 7B1124; this print used 7A0913');
  await page.getByRole('button', { name: 'Reprint exactly' }).click(); await expect(page.locator('#toast')).toHaveText('Sheet added with the exact recipe of PS-0007'); await expect(page.locator('[data-panel=image]')).toContainText('locked to PS-0007'); await page.click('text=Unlock from PS-0007'); await expect(page.locator('[data-panel=image]')).toContainText('B +5');
  await page.click('[data-m=history]'); await page.getByRole('button', { name: 'Today’s settings' }).click(); await expect(page.locator('[data-sheet]')).toHaveCount(6);
  await page.click('[data-m=history]'); await page.click('[data-record=TS-0003]'); await page.click('text=Open in Test Strip'); await expect(page.locator('#app')).toHaveAttribute('data-module', 'test-strip');
});
