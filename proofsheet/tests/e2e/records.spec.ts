/** What History keeps: the settings a print was made with, the edition numbers, and the profile of an exact reprint. */
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { DEMO_PAPER_LOOK } from '../../src/shared/demo';
import { makePaper } from '../../src/shared/icc/make';
import { answerOpen, answerSave, expect, start, test, tilesReady, type Running } from './app';
import { corners, folder, png } from './fixtures';

const dir = folder(), photo = join(dir, 'Corners.png'), oldIcc = join(dir, 'old.icc'), newIcc = join(dir, 'new.icc');
test.beforeAll(() => { png(photo, 900, 1350, corners(900, 1350)); writeFileSync(oldIcc, makePaper('Old Profile', DEMO_PAPER_LOOK.rag)); writeFileSync(newIcc, makePaper('New Profile', DEMO_PAPER_LOOK.canvas)); });

/** The app with one photo on a sheet and a pretend print queue. `seconds`: how long the pretend printer takes. */
async function withQueue(seconds: number) {
  const bin = folder(); for (const [n, s] of [['lp', `sleep ${seconds}; echo "request id is TestQ-7 (1 file(s))"`], ['lpstat', 'case "$*" in -e) echo TestQ;; esac']]) { writeFileSync(join(bin, n), `#!/bin/sh\necho "${n} $*" >> "${bin}/calls"\n${s}\n`); chmodSync(join(bin, n), 0o755); }
  const r = await start(undefined, { PATH: bin + delimiter + process.env.PATH }), { page, app } = r; await page.setViewportSize({ width: 1440, height: 900 });
  await answerOpen(app, [photo]); await page.click('#importBtn'); await page.locator('.ft').first().dragTo(page.locator('.cellb')); await tilesReady(page);
  await page.click('#settingsBtn'); await page.click('[data-tab=printers]'); await page.click('text=New printer…'); await page.fill('#prnName', 'Queue printer'); await page.selectOption('#prnQueue', 'TestQ'); await page.fill('#prnNoColor', 'Color=Off'); await page.locator('#dlg label', { hasText: 'Rear feeder' }).click(); await page.click('#printerSave'); await page.click('text=Done');
  await page.selectOption('#pPrinter', { label: 'Queue printer' });
  return { ...r, prints: () => (existsSync(join(bin, 'calls')) ? readFileSync(join(bin, 'calls'), 'utf8') : '').split('\n').filter(l => l.startsWith('lp ')) };
}
async function setProfile({ page, app }: Running, icc: string, name: string) { await page.click('text=Edit paper…'); await answerOpen(app, [icc]); await page.click('#iccImport'); await expect(page.locator('.facts')).toContainText(name); await page.click('#paperSave'); }
const recipe = (r: Running) => r.page.locator('[data-panel=hrec]');

test('a print is recorded with the settings it was started with', async () => {
  const r = await withQueue(4), { page, app } = r; await page.click('#printBtn'); await page.click('#doPrint'); await expect.poll(() => r.prints().length, { timeout: 30_000 }).toBe(1);
  await page.selectOption('#pPrinter', { label: 'Epson ET-8550' }); await expect(page.locator('#toast')).toHaveText('PS-0001 recorded', { timeout: 30_000 });
  await page.click('[data-m=history]'); await expect(recipe(r)).toContainText('Queue printer'); await expect(recipe(r)).not.toContainText('ET-8550'); await app.close(); expect(r.errors).toEqual([]);
});

test('recording a print while another one is printing: both are kept, with their own numbers', async () => {
  const r = await withQueue(5), { page, app } = r, numbered = async () => { await page.click('#printBtn'); await page.check('#pdEd'); await page.fill('#pdOf', '5'); };
  await numbered(); await page.click('#doPrint'); await expect.poll(() => r.prints().length, { timeout: 30_000 }).toBe(1);
  await numbered(); await page.click('#dlg >> text=Record only'); await page.click('#doPrint'); await expect(page.locator('#toast')).toHaveText('PS-0001 recorded · edition 2/5');
  await expect(page.locator('#toast')).toHaveText('PS-0002 recorded · edition 1/5', { timeout: 30_000 }); await page.click('[data-m=history]'); await expect(page.locator('[data-record]')).toHaveCount(2);
  await app.close(); expect(r.errors).toEqual([]);
});

test('every copy of a limited edition gets its own number, and too many copies are not printed', async () => {
  const r = await withQueue(0), { page, app } = r;
  const print = async (copies: number) => { await page.click('#printBtn'); await page.fill('#pdN', String(copies)); await page.check('#pdEd'); await page.fill('#pdOf', '4'); };
  await print(3); await expect(page.locator('#dlg')).toContainText('Corners: 1, 2, 3 of 4'); await page.click('#doPrint'); await expect(page.locator('#toast')).toHaveText('PS-0001 recorded · edition 1/4, 2/4, 3/4', { timeout: 30_000 }); expect(r.prints().length).toBe(1);
  await print(2); await expect(page.locator('#dlg')).toContainText('Corners: not enough numbers left for 2 prints'); await page.click('#doPrint'); await expect(page.locator('#toast')).toContainText('Only 1 number is left in the edition of Corners'); expect(r.prints().length).toBe(1);
  await print(1); await page.click('#doPrint'); await expect(page.locator('#toast')).toHaveText('PS-0002 recorded · edition 4/4', { timeout: 30_000 });
  await page.click('[data-m=history]'); await page.click('[data-record=PS-0001]'); await expect(recipe(r)).toContainText('Corners 2 of 4'); await page.click('text=Certificate or back label…'); await page.selectOption('#certNumber', '2'); await expect(page.locator('#dlg .facts')).toContainText('2 of 4');
  await app.close(); expect(r.errors).toEqual([]);
});

test('an exact reprint keeps the profile of the print, also after the paper got another one', async () => {
  const r = await withQueue(0), { page, app } = r, color = page.locator('[data-panel=color]');
  await setProfile(r, oldIcc, 'Old Profile'); await color.locator('.seg').first().getByText('Proofsheet').click(); await page.click('#printBtn'); await page.click('#doPrint'); await expect(page.locator('#toast')).toHaveText('PS-0001 recorded', { timeout: 30_000 });
  await setProfile(r, newIcc, 'New Profile'); await expect(color).toContainText('New Profile');
  const reprint = async (id: string) => { await page.click('[data-m=history]'); await page.click(`[data-record=${id}]`); await page.getByRole('button', { name: 'Reprint exactly' }).click(); await expect(color).toContainText(`Old Profile (locked to ${id})`); };
  await reprint('PS-0001'); await tilesReady(page);
  const tif = join(dir, 'reprint.tif'); await page.click('#printBtn'); await page.click('#dlg >> text=Save as file'); await answerSave(app, tif); await page.click('#doPrint'); await expect(page.locator('.job').last()).toHaveAttribute('data-phase', 'done', { timeout: 40_000 });
  expect(readFileSync(tif).includes(readFileSync(oldIcc))).toBe(true); expect(readFileSync(tif).includes(readFileSync(newIcc))).toBe(false);
  await page.click('#printBtn'); await page.click('#doPrint'); await expect(page.locator('#toast')).toHaveText('PS-0002 recorded', { timeout: 30_000 }); await page.click('[data-m=history]'); await page.click('[data-record=PS-0002]'); await expect(recipe(r)).toContainText('Old Profile');
  // The kept profile belongs to that paper in that printer only, and goes with the lock.
  await reprint('PS-0001'); await page.click('text=Unlock from PS-0001'); await expect(color).toContainText('New Profile'); await expect(color).not.toContainText('locked');
  await app.close(); expect(r.errors).toEqual([]);
});
