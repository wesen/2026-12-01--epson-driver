import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, openDemo, start, test } from './app';
import { folder } from './fixtures';

test('print all sheets; menu and keyboard', async ({ run }) => {
  const { page, app } = run; await page.setViewportSize({ width: 1440, height: 900 }); await openDemo(page);
  await page.click('#printAll'); await expect(page.locator('#dlg')).toContainText('Print 4 sheets'); await expect(page.locator('#dlg')).toContainText('Sheet 3: Premium Luster'); await page.click('#doPrint'); await expect(page.locator('#toast')).toHaveText('4 sheets recorded');
  const menu = (label: string) => app.evaluate(({ Menu }, l) => { for (const m of Menu.getApplicationMenu()!.items) for (const i of m.submenu?.items ?? []) if (i.label === l) i.click(); }, label);
  await menu('History'); await expect(page.locator('#app')).toHaveAttribute('data-module', 'history'); await expect(page.locator('[data-record]')).toHaveCount(11);
  await menu('Settings…'); await expect(page.locator('#dlg')).toContainText('Units'); await page.locator('#dlg').getByText('Centimeters').click(); await page.click('text=Done'); await menu('Print'); await expect(page.locator('.tbar')).toContainText('33.0 × 48.3 cm');
  await page.click('#settingsBtn'); await page.click('[data-tab=data]'); await page.click('text=Reset demo data'); await page.click('text=Really reset'); await expect(page.locator('#toast')).toHaveText('Demo data reset'); await page.click('[data-m=history]'); await expect(page.locator('[data-record]')).toHaveCount(7);
  await page.click('.demo'); await expect(page.locator('.demo')).toHaveCount(0); await page.click('[data-m=print]'); await expect(page.locator('.hello')).toBeVisible();
});

test('older Python tools: nozzle check and cleaning ask first, and say what they use up', async () => {
  const tools = folder(), py = join(tools, 'py'); mkdirSync(join(tools, 'tools')); writeFileSync(join(tools, 'tools/epson_print.py'), ''); writeFileSync(py, `#!/bin/sh\ncase "$1" in -c) echo 3.12; exit 0;; esac\necho "$*" >> "${tools}/calls"\necho "The printer says the job is completed."\n`); chmodSync(py, 0o755);
  const r = await start(), { page } = r, calls = () => (existsSync(join(tools, 'calls')) ? readFileSync(join(tools, 'calls'), 'utf8').trim().split('\n') : []);
  await page.click('#settingsBtn'); await page.click('[data-tab=tools]'); await page.locator('[aria-label="Folder of the repository"]').fill(tools); await page.keyboard.press('Enter'); await page.locator('[aria-label="Python program"]').fill(py); await page.keyboard.press('Enter'); await expect(page.locator('#dlg')).toContainText('Python 3.12');
  const edit = async () => { await page.click('[data-tab=printers]'); await page.locator('#dlg .lst >> text=Edit…').first().click(); };
  await edit(); await page.fill('#prnUri', 'ipps://printer.invalid/ipp/print'); await page.check('#prnPython'); await page.click('#printerSave');
  await edit(); await page.click('text=Clean print head…'); await expect(page.locator('#dlg')).toContainText('Ink, and room in the waste ink box'); await page.click('#dlg >> text=Cancel'); expect(calls()).toEqual([]);
  await page.click('#settingsBtn'); await edit(); await page.click('text=Nozzle check…'); await expect(page.locator('#dlg')).toContainText('One sheet from the rear feeder'); await page.click('#toolGo'); await expect(page.locator('#dlg')).toContainText('The nozzle check was sent.'); expect(calls()).toEqual(['tools/epson_nozzle_check.py --feeder rear --printer ipps://printer.invalid/ipp/print']);
  await page.click('#dlg >> text=Close'); await page.click('#settingsBtn'); await edit(); await page.click('text=Clean print head…'); await page.click('#toolGo'); await expect(page.locator('#dlg')).toContainText('The head was cleaned.'); expect(calls()[1]).toBe('tools/epson_clean_head.py --yes --printer ipps://printer.invalid/ipp/print');
  await r.app.close(); expect(r.errors).toEqual([]);
});

test('the page has no access to the computer, and no network', async ({ run }) => {
  const { page } = run;
  expect(await page.evaluate(() => [typeof (window as unknown as { require: unknown }).require, typeof (window as unknown as { process: unknown }).process])).toEqual(['undefined', 'undefined']);
  const tried = await page.evaluate(async () => { const say = (p: Promise<unknown>) => p.then(() => 'worked', e => String((e as Error).message)); return Promise.all([say(fetch('https://example.com')), say(window.proofsheet.photoRead('/etc/hosts')), say(window.proofsheet.profileRead('../../x')), say(window.proofsheet.profileImportPath('/etc/hosts')), say(window.proofsheet.thumbRead('../../../etc/hosts'))]); });
  expect(tried[0]).toMatch(/Failed to fetch|Refused/i); expect(tried.slice(1).every(t => t !== 'worked' && /not one of your photos|Not a profile id|not in the list|Error/.test(t)), tried.join('\n')).toBe(true);
  run.errors.length = 0;       // the blocked request shows up in the console, as it should
});
