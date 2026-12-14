/** Printing with the Go program inside the app, to a fake printer. No Python tools, no Docker. */
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { answerOpen, answerSave, expect, start, test, tilesReady, type Running } from './app';
import { folder, png } from './fixtures';

const backend = resolve(import.meta.dirname, '../../backend'), python = process.env.PROOFSHEET_PYTHON ?? resolve(import.meta.dirname, '../../../.venv/bin/python');
/** To look at it: a folder for screenshots. */
const shot = process.env.PROOFSHEET_SHOTS;
const dir = folder(), program = join(dir, 'fakeprinter'), photo = join(dir, 'Noise.png');
test.beforeAll(() => {
  execFileSync('go', ['build', '-o', program, './cmd/fakeprinter'], { cwd: backend });
  let s = 5; const rnd = () => (s = (s * 16807) % 2147483647) % 256;
  png(photo, 900, 600, (x, y) => (x < 300 ? [rnd(), rnd(), rnd()] : x < 600 ? [200, 30, 40] : [y >> 2, 255, 255]));
});

interface Fake { uri: string; mdns: string; dir: string; mode(m: string): void; jobs(): number; stop(): void }
async function fake(): Promise<Fake> {
  const d = folder(), p: ChildProcess = spawn(program, [d], { stdio: ['pipe', 'pipe', 'inherit'] });
  const line = await new Promise<string>(f => p.stdout!.once('data', (b: Buffer) => f(b.toString())));
  return { ...JSON.parse(line) as { uri: string; mdns: string }, dir: d, mode: m => writeFileSync(join(d, 'mode'), m), jobs: () => readdirSync(d).filter(f => f.endsWith('.escpr')).length, stop: () => p.stdin!.end() };
}
async function ready(f: Fake, env: Record<string, string> = {}): Promise<Running> {
  const r = await start(undefined, { PROOFSHEET_MDNS: f.mdns, ...env }), { page } = r; await page.setViewportSize({ width: 1440, height: 900 });
  await answerOpen(r.app, [photo]); await page.click('#importBtn'); await page.locator('.ft').first().dragTo(page.locator('.cellb')); await tilesReady(page);
  return r;
}
/** The feeders in the printer dialog. */
const feederBoxes = (page: Running['page']) => page.locator('#dlg .two > div').first().locator('label');
const print = async (r: Running, phase: string) => { await r.page.click('#printBtn'); await r.page.click('#doPrint'); await expect(r.page.locator('.job').last()).toHaveAttribute('data-phase', phase, { timeout: 30_000 }); };

/** Unpacks a job with code of its own, and compares it with a page file. */
const compare = (job: string, tiff: string) => JSON.parse(execFileSync(python, ['-I', '-c', `
import sys, json
from PIL import Image, ImageChops
b = open(sys.argv[1], 'rb').read(); m = b'\\x1b(R\\x06\\x00\\x00ESCPR'; i = b.index(m) + len(m); names = []; rows = {}
while b[i] == 0x1b and b[i+6:i+10].isalnum():
    n = int.from_bytes(b[i+2:i+6], 'little'); name = chr(b[i+1]) + '-' + b[i+6:i+10].decode(); d = b[i+10:i+10+n]; i += 10 + n
    if name == 'j-setj': w, h = int.from_bytes(d[12:16], 'big'), int.from_bytes(d[16:20], 'big')
    if name == 'd-dsnd':
        y, p, out = int.from_bytes(d[2:4], 'big'), d[7:], b''
        if d[4] == 0: out = p
        else:
            while p:
                if p[0] > 127: out += p[1:4] * (257 - p[0]); p = p[4:]
                else: k = 3 * (p[0] + 1); out += p[1:1+k]; p = p[1+k:]
        rows[y] = out
    elif name not in names: names.append(name)
a = Image.frombytes('RGB', (w, h), b''.join(rows.get(y, b'\\xff' * 3 * w) for y in range(h)))
t = Image.open(sys.argv[2]).convert('RGB')
if t.width > t.height: t = t.transpose(Image.Transpose.ROTATE_270)
print(json.dumps({'size': [w, h], 'names': names, 'max': max(x[1] for x in ImageChops.difference(a, t).getextrema()), 'rows': len(rows)}))`, job, tiff]).toString()) as { size: number[]; names: string[]; max: number; rows: number };

test('the job has exactly the pixels that the older Python tools get, upright and sideways, color and B&W', async () => {
  // A fake of the Python tools keeps the page it was given. Both ways draw the page in the same way, so it must be equal.
  const tools = folder(), py = join(tools, 'py'); mkdirSync(join(tools, 'tools')); writeFileSync(join(tools, 'tools/epson_print.py'), ''); writeFileSync(py, `#!/bin/sh\ncase "$1" in -c) echo 3.12; exit 0;; esac\ncp "$2" "${tools}/page.tif"\necho "Printed."\n`); chmodSync(py, 0o755);
  const f = await fake(), r = await ready(f), { page } = r; await page.click('#findPrinter'); await expect(page.locator('#toast')).toHaveText('Found EPSON Test Printer');
  await page.click('#settingsBtn'); await page.click('[data-tab=tools]'); await page.locator('[aria-label="Folder of the repository"]').fill(tools); await page.keyboard.press('Enter'); await page.locator('[aria-label="Python program"]').fill(py); await page.keyboard.press('Enter'); await expect(page.locator('#dlg')).toContainText('Python 3.12');
  await page.click('[data-tab=printers]'); await page.click('text=New printer…'); await page.fill('#prnName', 'Older way'); await page.selectOption('#prnRoute', 'epson'); await page.fill('#prnUri', 'ipps://printer.invalid/ipp/print'); await page.check('#prnPython'); await expect(feederBoxes(page)).toHaveText(['Rear feeder']); await page.click('#printerSave'); await page.click('text=Done');
  let n = 0;
  for (const turn of ['Portrait', 'Landscape']) for (const [size, pixels] of [['4x6', [1356, 2076]], ['letter', [2976, 3876]]] as const) for (const bw of [false, true]) {
    for (const printer of ['Epson ET-8550', 'Older way']) {
      await page.selectOption('#pPrinter', { label: printer }); await page.locator('[data-panel=paper]').getByText(turn).click(); await page.selectOption('#pMedia', size); await page.locator('[data-panel=color]').getByText(bw ? 'B&W' : 'Printer', { exact: true }).click(); await tilesReady(page);
      await print(r, 'done'); await page.locator('.job [aria-label=Close]').first().click();
    }
    n++; expect(f.jobs()).toBe(n);
    const got = compare(join(f.dir, `job-${n}.escpr`), join(tools, 'page.tif')); expect(got.size).toEqual([...pixels]); expect(got.max, `${turn} ${size} ${bw ? 'B&W' : 'color'}`).toBe(0); expect(got.rows).toBeGreaterThan(500);
    expect(got.names).toEqual(['q-setq', 'q-seti', ...(bw ? ['q-setb'] : []), 'm-seti', 'm-setm', 'u-chku', 'j-setj', 'p-sttp', 'p-setq', 'p-setn', 'p-endp', 'j-endj']);
  }
  await r.app.close(); f.stop(); expect(r.errors).toEqual([]);
});

test('a sheet goes to the feeder that it shows, and only feeders that take it can be chosen', async () => {
  const f = await fake(), r = await ready(f), { page } = r; await page.click('#findPrinter'); await expect(page.locator('#toast')).toHaveText('Found EPSON Test Printer');
  const feed = page.locator('#pSrc'), off = () => feed.locator('option[disabled]').allTextContents(), code = (n: number) => { const b = readFileSync(join(f.dir, `job-${n}.escpr`)), i = b.indexOf('PP\x03\x00', 0, 'latin1'); return [...b.subarray(i + 4, i + 7)]; };
  expect(await feed.locator('option').allTextContents()).toEqual(['Rear feeder', 'Cassette 1', 'Cassette 2', 'Printer’s choice']); await expect(feed).toHaveValue('et-rear');
  let n = 0;
  for (const [name, want] of [['Cassette 1', 1], ['Cassette 2', 2], ['Printer’s choice', 255], ['Rear feeder', 0]] as const) {
    await feed.selectOption({ label: name }); await page.click('#printBtn'); await expect(page.locator('#dlg')).toContainText(`Epson ET-8550 · ${name}`); await page.keyboard.press('Escape');
    await print(r, 'done'); await page.locator('.job [aria-label=Close]').first().click(); expect(f.jobs()).toBe(++n); expect(code(n), name).toEqual([0, 1, want]);
  }
  await feed.selectOption('et-cassette1'); await page.selectOption('#pMedia', 'letter'); await expect(feed).toHaveValue('et-rear'); expect(await off()).toEqual(['Cassette 1 (not for this size)']);
  await page.selectOption('#pPaper', 'et-velvet-fine-art'); expect(await off()).toEqual(['Cassette 1 (not for this paper)', 'Cassette 2 (not for this paper)']);
  await page.click('[data-m=history]'); await page.locator('[data-record]').nth(2).click(); await expect(page.locator('body')).toContainText('4 × 6 in · Cassette 2');      // the second print
  await page.click('#settingsBtn'); await page.click('[data-tab=printers]'); await page.locator('#dlg .lst >> text=Edit…').first().click(); await expect(feederBoxes(page)).toHaveText(['Rear feeder', 'Cassette 1', 'Cassette 2', 'Printer’s choice']); await expect(feederBoxes(page).locator('input:checked')).toHaveCount(4);
  await page.keyboard.press('Escape'); await r.app.close(); f.stop(); expect(r.errors).toEqual([]);
});

/** What a job says about its feeder, paper, quality and pages. */
const says = (file: string) => {
  const b = readFileSync(file), after = (m: string, from = 0) => { const i = b.indexOf(m, from, 'latin1'); return i < 0 ? -1 : i + m.length; }, at = after('PP\x03\x00'), q = after('\x1bq\x09\x00\x00\x00setq'), pages: number[] = [];
  for (let i = 0; (i = after('\x1bp\x01\x00\x00\x00setn', i)) > 0;) pages.push(b[i]);
  return { feeder: b[at + 2], paper: b[q], quality: b[q + 1], pages, extra: after('\x1bu\x02\x00\x00\x00chku') > 0 };
};

test('plain paper, quality and copies: what is chosen is in the job and in the history', async () => {
  const f = await fake(), r = await ready(f), { page } = r, job = page.locator('[data-panel=job]'), levels = job.getByRole('group', { name: 'Quality' }).getByRole('button'), dlg = page.locator('#dlg'), shut = () => page.keyboard.press('Escape');
  await page.click('#findPrinter'); await expect(page.locator('#toast')).toHaveText('Found EPSON Test Printer');
  // Without a choice everything is as it was: High, one copy, and the extra commands for photo paper.
  await print(r, 'done'); expect(says(join(f.dir, 'job-1.escpr'))).toEqual({ feeder: 0, paper: 11, quality: 2, pages: [0], extra: true }); await page.locator('.job [aria-label=Close]').click();
  await page.selectOption('#pPaper', { label: 'Plain paper' }); await page.selectOption('#pMedia', 'letter'); await page.selectOption('#pSrc', 'et-cassette2'); await expect(levels).toHaveText(['Standard', 'High', 'Best']); await expect(levels.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await levels.nth(0).click(); await page.click('#printBtn'); await expect(dlg).toContainText('Letter 8.5 × 11 in, plain paper'); await expect(dlg).toContainText('QualityStandard'); await expect(dlg).not.toContainText('wait for someone');
  await page.fill('#pdN', '3'); if (shot) await page.screenshot({ path: join(shot, 'plain.png') }); await page.click('#doPrint'); await expect(page.locator('.job').last()).toHaveAttribute('data-phase', 'done', { timeout: 30_000 }); await expect(page.locator('.job').last()).toContainText('the printer reports 3 pages');
  expect(says(join(f.dir, 'job-2.escpr'))).toEqual({ feeder: 2, paper: 0, quality: 0, pages: [2, 1, 0], extra: false });
  await levels.nth(2).click(); await print(r, 'done'); expect(says(join(f.dir, 'job-3.escpr'))).toEqual({ feeder: 2, paper: 0, quality: 2, pages: [0], extra: false });
  // Matte has no Best. High is shown, and High is printed and written down.
  await page.selectOption('#pPaper', { label: 'Epson Matte' }); await expect(levels).toHaveText(['Standard', 'High']); await expect(levels.nth(1)).toHaveAttribute('aria-pressed', 'true'); await print(r, 'done'); expect(says(join(f.dir, 'job-4.escpr'))).toEqual({ feeder: 2, paper: 5, quality: 2, pages: [0], extra: true });
  await page.selectOption('#pPaper', { label: 'Epson Velvet Fine Art' }); await expect(levels).toHaveText(['High']); await expect(job).toContainText('There is only one quality for Velvet Fine Art.');
  await page.selectOption('#pPaper', { label: 'Plain paper' }); await page.locator('[data-panel=color]').getByText('B&W', { exact: true }).click(); await page.click('#printBtn'); await expect(dlg).toContainText('Epson does not allow Advanced B&W on Plain paper'); await expect(page.locator('#doPrint')).toBeDisabled(); await shut();
  await page.click('[data-m=history]'); const body = page.locator('body'), rows = page.locator('[data-record]'); await expect(rows).toHaveCount(4);
  await rows.nth(2).click(); await expect(body).toContainText('ET-8550, direct · 3 copies'); await expect(body).toContainText('Standard · 360 ppi'); await rows.nth(1).click(); await expect(body).toContainText('Best · 360 ppi'); await rows.nth(0).click(); await expect(body).toContainText('High · 360 ppi');
  await r.app.close(); f.stop(); expect(r.errors).toEqual([]);
});

test('the paper that is set on the printer is shown, and a sheet that differs gets a warning before it prints', async () => {
  const f = await fake(), r = await ready(f), { page } = r, dlg = page.locator('#dlg'), go = page.locator('#doPrint'), says = page.locator('#pdLoaded'), open = () => page.click('#printBtn'), shut = () => page.keyboard.press('Escape');
  await page.click('#findPrinter'); const list = page.locator('[data-panel=printer] [data-loaded] dd'); await expect(list).toHaveText(['Letter 8.5 × 11 in, luster', '4 × 6 in, photo paper', 'Letter 8.5 × 11 in, plain paper']);
  if (shot) await page.screenshot({ path: join(shot, 'loaded.png') });
  await open(); await expect(says).toHaveText('Letter 8.5 × 11 in, luster'); await expect(dlg).toContainText('The printer’s rear feeder is set to Letter 8.5 × 11 in, luster. This sheet is 4 × 6 in, Premium Glossy.'); await expect(go).toBeEnabled(); if (shot) await page.screenshot({ path: join(shot, 'warning.png') }); await shut();
  await page.selectOption('#pSrc', 'et-cassette1'); await open(); await expect(says).toHaveText('4 × 6 in, photo paper'); await expect(dlg).not.toContainText('wait for someone'); await shut();
  // Someone changes the paper. The dialog asks again, so the old answer doesn't count.
  f.mode('glossy'); await page.selectOption('#pSrc', 'et-rear'); await open(); await expect(says).toHaveText('4 × 6 in, glossy photo paper'); await expect(dlg).not.toContainText('wait for someone'); await shut();
  // Print waits for the answer. Other things don't.
  f.mode('thinking'); await open(); await expect(says).toHaveText('Asking the printer…'); await expect(go).toBeDisabled(); await page.check('#pdDry'); await expect(go).toBeEnabled(); await page.uncheck('#pdDry'); await expect(go).toBeDisabled();
  await expect(go).toBeEnabled({ timeout: 10_000 }); await expect(dlg).toContainText('rear feeder is set to'); await shut(); expect(f.jobs()).toBe(0);
  f.stop(); await page.waitForTimeout(300); await open(); await expect(says).toContainText('The printer did not answer'); await expect(go).toBeEnabled(); await shut();
  await r.app.close(); expect(r.errors).toEqual([]);
});

test('failed, unclear and done are told apart, and nothing is sent twice', async () => {
  const f = await fake(), r = await ready(f), { page } = r; await page.click('#findPrinter'); await expect(page.locator('#toast')).toHaveText('Found EPSON Test Printer');
 
  f.mode('busy'); await print(r, 'failed'); await expect(page.locator('.job').last()).toContainText('the printer is processing'); expect(f.jobs()).toBe(0);
  f.mode('no-paper'); await print(r, 'failed'); await expect(page.locator('.job').last()).toContainText('media-empty'); expect(f.jobs()).toBe(0);
  f.mode('lost'); await print(r, 'unclear'); await expect(page.locator('.job').last()).toContainText('may have printed'); expect(f.jobs()).toBe(1);
  f.mode('no-page'); await print(r, 'unclear'); await expect(page.locator('.job').last()).toContainText('reports no page');
  f.mode(''); await page.click('#printBtn'); await page.check('#pdDry'); await page.click('#doPrint'); await expect(page.locator('.job').last()).toContainText('Nothing was printed', { timeout: 30_000 }); expect(f.jobs()).toBe(2);
  await page.click('[data-m=history]'); await expect(page.locator('[data-record]')).toHaveCount(2);       // the two unclear ones
  await page.click('[data-m=print]'); f.stop(); await page.waitForTimeout(300); await print(r, 'failed'); await expect(page.locator('.job').last()).toContainText("can't be reached");
  await r.app.close(); expect(r.errors).toEqual([]);
});

test('the card shows each step while a page is printed', async () => {
  const f = await fake(), r = await ready(f), { page } = r; await page.click('#findPrinter'); await expect(page.locator('#toast')).toHaveText('Found EPSON Test Printer');
  f.mode('slow'); await page.click('#printBtn'); await page.click('#doPrint'); const card = page.locator('.job').last(), seen: string[] = [];
  for (let end = Date.now() + 40_000; Date.now() < end;) { const t = await card.evaluate(e => [(e as HTMLElement).dataset.phase, ...[...e.querySelectorAll('li, .warn')].map(x => x.textContent)].join('|')).catch(() => ''); if (t && t !== seen.at(-1)) seen.push(t); if (t.startsWith('done')) break; await page.waitForTimeout(15); if (/Sending · [1-9]/.test(t) && shot) await page.screenshot({ path: join(shot, 'send.png') }); if (t.includes('wants paper') && shot) await page.screenshot({ path: join(shot, 'print.png') }); }
  const all = seen.join('\n'), n = (x: RegExp) => seen.findIndex(s => x.test(s));
  for (const x of [/Making the page · \d+%/, /✓Printer is ready\|●Sending · [\d.]+ [KM]B of [\d.]+ MB/, /✓Sent · [\d.]+ MB\|●Printing · printer job 77/, /The printer wants paper/, /Printing · page printed · printer job 77/, /^done/]) expect(n(x), `${x}\n${all}`).toBeGreaterThanOrEqual(0);
  expect(n(/Making the page/)).toBeLessThan(n(/Sending ·/)); expect(n(/Sending ·/)).toBeLessThan(n(/✓Sent/)); expect(n(/✓Sent/)).toBeLessThan(n(/^done/));
  expect(seen.filter(s => /Sending ·/.test(s)).length).toBeGreaterThan(5); await expect(card.locator('.jobt .mut')).toHaveText(/^0:\d\d$/); expect(f.jobs()).toBe(1);
  await page.click('#printBtn'); await page.click('#doPrint'); await expect(page.locator('.job').last()).toContainText(/left, going by the last sheet like this|done soon/); await expect(page.locator('.job').last()).toHaveAttribute('data-phase', 'done', { timeout: 40_000 });
  await r.app.close(); f.stop(); expect(r.errors).toEqual([]);
});

test('a print can be canceled while it is made, sent and printed, and only printed pages are written down', async () => {
  const f = await fake(), r = await ready(f), { page } = r, card = page.locator('.job').last(), stop = card.locator('[data-cancel]'), dlg = page.locator('#dlg'), start = async (copies = 1, of = 0) => { await page.click('#printBtn'); await page.fill('#pdN', String(copies)); if (of) { await page.check('#pdEd'); await page.fill('#pdOf', String(of)); } await page.click('#doPrint'); };
  const shut = async () => { await expect(stop).toHaveCount(0); await card.locator('[aria-label=Close]').click(); await expect(page.locator('.job')).toHaveCount(0); };
  await page.click('#findPrinter'); await expect(page.locator('#toast')).toHaveText('Found EPSON Test Printer');
  // While the page is made. The click is made by the page itself, as soon as the button is there.
  await page.selectOption('#pMedia', 'letter'); await page.evaluate(() => new MutationObserver((_, o) => { const b = document.querySelector<HTMLButtonElement>('[data-cancel]'); if (b) { o.disconnect(); b.click(); } }).observe(document.body, { childList: true, subtree: true }));
  await start(); await expect(card).toHaveAttribute('data-phase', 'canceled', { timeout: 20_000 }); await expect(card).toContainText('Canceled. Nothing was printed.'); expect(f.jobs()).toBe(0); await shut();
  // While the data is on its way.
  await page.selectOption('#pMedia', '4x6'); f.mode('slow'); await start(); await expect(card).toContainText(/Sending · [\d.]+ [KM]B/, { timeout: 20_000 }); if (shot) await page.screenshot({ path: join(shot, 'cancel.png') }); await stop.click();
  await expect(card).toHaveAttribute('data-phase', 'canceled', { timeout: 20_000 }); await expect(card).toContainText('The printer reports no finished page'); expect(f.jobs()).toBe(0); await shut();
  await page.click('[data-m=history]'); await expect(page.locator('[data-record]')).toHaveCount(0); await page.click('[data-m=print]');
  // While the printer waits for paper. One page of three is done, so one number of the edition is used.
  f.mode('stuck'); await start(3, 5); await expect(card).toContainText('1 of 3 pages printed', { timeout: 20_000 }); await expect(card).toContainText('The printer wants paper'); await stop.click(); await expect(card).toHaveAttribute('data-phase', 'canceled', { timeout: 20_000 }); await expect(card).toContainText('reports 1 of 3 pages'); await shut();
  await page.click('[data-m=history]'); await expect(page.locator('[data-record]')).toHaveCount(1); await expect(page.locator('body')).toContainText('ET-8550, direct · then canceled'); await expect(page.locator('body')).toContainText('Noise 1 of 5'); await page.click('[data-m=print]');
  // The next print is a normal one, and goes on with number 2.
  f.mode(''); await start(1, 5); await expect(card).toHaveAttribute('data-phase', 'done', { timeout: 20_000 }); await expect(page.locator('#toast')).toContainText('edition 2/5'); await shut();
  // A file is stopped in the same way, and leaves nothing behind.
  const d = folder(); await answerSave(r.app, join(d, 'p.tif')); await page.selectOption('#pMedia', 'letter'); await page.evaluate(() => new MutationObserver((_, o) => { const b = document.querySelector<HTMLButtonElement>('[data-cancel]'); if (b) { o.disconnect(); b.click(); } }).observe(document.body, { childList: true, subtree: true }));
  await page.click('#printBtn'); await page.click('#dlg >> text=Save as file'); await page.click('#doPrint'); await expect(card).toContainText('Canceled. Nothing was saved.', { timeout: 20_000 }); await page.waitForTimeout(300); expect(readdirSync(d)).toEqual([]); await expect(dlg).toHaveCount(0);
  await r.app.close(); f.stop(); expect(r.errors).toEqual([]);
});

test('the jobs that wait at the printer are listed, and one can be canceled', async () => {
  const f = await fake(), r = await ready(f), { page } = r, dlg = page.locator('#dlg'), card = page.locator('.job').last(), list = page.locator('#pjList > div'); await page.click('#findPrinter'); await expect(page.locator('#toast')).toHaveText('Found EPSON Test Printer');
  await page.click('#settingsBtn'); await page.click('[data-tab=printers]'); await page.locator('#dlg .lst >> text=Edit…').first().click(); await page.click('text=Waiting jobs…'); await expect(page.locator('#pjNone')).toHaveText('No job is waiting at the printer.');
  f.mode('waiting'); await page.click('#pjRead'); await expect(list).toHaveCount(1); await expect(list).toContainText('Letter to grandma'); await expect(list).toContainText('Job 5 · from someone · The printer has stopped. Look at its screen'); if (shot) await page.screenshot({ path: join(shot, 'waiting.png') });
  await list.locator('text=Cancel job').click(); await expect(dlg).toContainText('Job 5 is canceled.'); await expect(page.locator('#pjNone')).toBeVisible(); await page.click('#dlg >> text=Close');
  // A print that fails leads there too.
  f.mode('busy'); await print(r, 'failed'); await card.locator('text=Waiting jobs…').click(); await expect(dlg).toContainText('Waiting jobs · Epson ET-8550'); await page.click('#dlg >> text=Close');
  f.stop(); await page.waitForTimeout(300); await card.locator('text=Waiting jobs…').click(); await expect(dlg).toContainText('The list can’t be read: the printer can\'t be reached'); await page.click('#dlg >> text=Close');
  await r.app.close(); expect(r.errors).toEqual([]);
});

test('ink levels, nozzle check, cleaning, and choosing a printer', async () => {
  const f = await fake(), r = await ready(f), { page } = r;
  await page.click('#settingsBtn'); await page.click('[data-tab=printers]'); await page.locator('#dlg .lst >> text=Edit…').first().click(); await page.click('#prnFind'); await expect(page.locator('#prnFound')).toContainText('EPSON Test Printer'); await page.click('#prnFound >> text=Use'); await expect(page.locator('#prnUri')).toHaveValue(f.uri.replace('localhost', '127.0.0.1')); await page.click('#printerSave'); await page.click('text=Done');
  await page.click('text=Read ink and paper'); await expect(page.locator('[data-panel=printer] [role=img]')).toHaveAttribute('aria-label', 'Ink levels: PB 42, C unknown, MB 100'); await expect(page.locator('[data-panel=printer]')).toContainText('idle');
  const tool = async (name: string, says: string) => { await page.click('#settingsBtn'); await page.click('[data-tab=printers]'); await page.locator('#dlg .lst >> text=Edit…').first().click(); await page.click(`text=${name}`); await page.click('#toolGo'); await expect(page.locator('#dlg')).toContainText(says, { timeout: 20_000 }); await page.click('#dlg >> text=Close'); };
  f.mode('no-page'); await tool('Nozzle check…', 'The nozzle check was sent.'); await tool('Clean print head…', 'The head was cleaned.'); expect(f.jobs()).toBe(2);
  await r.app.close(); f.stop(); expect(r.errors).toEqual([]);
});

const programs = (r: Running) => execFileSync('sh', ['-c', 'ps -axo pid,ppid,command | grep "proofsheet-backend serv[e]" || true']).toString().split('\n').map(l => l.trim().split(/\s+/)).filter(l => l[1] === String(r.app.process().pid)).map(l => Number(l[0]));

test('Highlight Point On is not offered; quitting stops the Go program', async () => {
  const f = await fake(), r = await ready(f), { page } = r;
  await page.click('text=Read ink and paper'); await expect(page.locator('[data-panel=printer]')).toContainText('No printer address');
  await page.locator('[data-panel=color]').getByText('B&W', { exact: true }).click(); const options = page.locator('[data-panel=color] select').filter({ hasText: 'Full page' }).locator('option');
  expect(await options.allTextContents()).toEqual(['Off', 'Full page']);
  expect(programs(r).length).toBe(1); const pid = r.app.process().pid; await r.app.close(); await new Promise(x => setTimeout(x, 800));
  expect(execFileSync('sh', ['-c', `ps -axo ppid,command | grep "proofsheet-backend serv[e]" | grep -c "^ *${pid} " || true`]).toString().trim()).toBe('0'); f.stop(); expect(r.errors).toEqual([]);
});

test('if the Go program stops, it is started again and nothing is lost', async () => {
  const f = await fake(), r = await ready(f), { page } = r, [pid] = programs(r); process.kill(pid, 'SIGKILL'); await page.waitForTimeout(300);
  await page.locator('[data-panel=paper]').getByText('Landscape').click(); await page.waitForTimeout(1500);      // saves
  expect(programs(r).length).toBe(1); expect(programs(r)[0]).not.toBe(pid);
  await page.click('#findPrinter'); await expect(page.locator('#toast')).toHaveText('Found EPSON Test Printer'); await print(r, 'done'); expect(f.jobs()).toBe(1);      // reads the photo again
  await page.click('[data-m=history]'); await r.app.close(); expect(r.errors).toEqual([]);
  const q = await start(r.data, { PROOFSHEET_MDNS: f.mdns }); await q.page.click('[data-m=history]'); await expect(q.page.locator('[data-record]')).toHaveCount(1); await q.app.close(); f.stop(); expect(q.errors).toEqual([]);
});

test('saved data that can’t be read is not replaced by an empty workspace', async () => {
  const f = await fake(), r = await ready(f), file = join(r.data, 'workspace-main.json'); await r.page.waitForTimeout(1500); await r.app.close();
  const before = readFileSync(file, 'utf8'); chmodSync(file, 0);
  const q = await start(r.data, { PROOFSHEET_MDNS: f.mdns }, '#dlg'); await expect(q.page.locator('#dlg')).toContainText('can’t be read'); await expect(q.page.locator('#app')).toHaveCount(0); await q.page.keyboard.press('Escape'); await q.page.waitForTimeout(1500); await q.app.close();
  chmodSync(file, 0o600); expect(readFileSync(file, 'utf8')).toBe(before); expect(existsSync(file + '.tmp')).toBe(false); f.stop();
});

test('without the Go program the app says so and ends', async () => {
  const electron = createRequire(import.meta.url)('electron') as string;
  const r = spawnSync(electron, [resolve(import.meta.dirname, '../..')], { env: { ...process.env, PROOFSHEET_DATA: folder(), PROOFSHEET_QUIET: '1', PROOFSHEET_BACKEND: join(dir, 'nothing') }, timeout: 30_000, encoding: 'utf8' });
  expect(r.status).toBe(1); expect(r.stderr).toContain('is missing');
});

test('a saved file appears only when it is complete, and a full disk or a bad place is reported', async () => {
  const f = await fake(), r = await ready(f), { page } = r, d = folder(), save = async (path: string, phase: string) => { await answerSave(r.app, path); await page.click('#printBtn'); await page.click('#dlg >> text=Save as file'); await page.click('#doPrint'); await expect(page.locator('.job').last()).toHaveAttribute('data-phase', phase, { timeout: 30_000 }); };
  await save(join(d, 'none', 'x.tif'), 'failed'); await expect(page.locator('.job').last()).toContainText('Not saved');
  writeFileSync(join(d, 'p.tif'), 'older'); await save(join(d, 'p.tif'), 'done'); expect(readFileSync(join(d, 'p.tif')).subarray(0, 2).toString()).toBe('II'); expect(readdirSync(d)).toEqual(['p.tif']);
  await r.app.close(); f.stop(); expect(r.errors).toEqual([]);
});
