import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEMO_PAPER_LOOK } from '../../src/shared/demo';
import { makePaper } from '../../src/shared/icc/make';
import { answerOpen, answerSave, expect, start, test, tilesReady } from './app';
test('race', async () => {
  test.setTimeout(900_000);
  const photos = JSON.parse(readFileSync(process.env.CHOSEN!, 'utf8')) as string[], r = await start(), { page, app } = r, dir = mkdtempSync(join(tmpdir(), 'ps-race-')), pid = app.process().pid!;
  // Memory of the app with all its parts, in MB.
  const memory = () => { const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,rss=']).toString().trim().split('\n').map(l => l.trim().split(/\s+/).map(Number)), mine = new Set([pid]); for (let k = 0; k < 4; k++) for (const [p, pp] of rows) if (mine.has(pp)) mine.add(p); return rows.filter(([p]) => mine.has(p)).reduce((a, [, , m]) => a + m, 0) / 1024; };
  await page.setViewportSize({ width: 1440, height: 900 }); await answerOpen(app, photos.slice(0, 4)); await page.click('#importBtn'); await expect(page.locator('#toast')).toHaveText('4 photos imported');
  await page.locator('.ft').first().dragTo(page.locator('.cellb').first()); await tilesReady(page);
  await page.evaluate(() => { new MutationObserver(() => { const j = [...document.querySelectorAll('.job')].at(-1) as HTMLElement | undefined; const w = window as never as { t0: number; ms: number }; if (j && !w.ms && (j.dataset.phase === 'done' || j.dataset.phase === 'failed')) w.ms = performance.now() - w.t0; }).observe(document.body, { subtree: true, childList: true, attributes: true }); });
  const save = async (kind: 'TIFF' | 'PDF', note: string) => {
    const times: number[] = []; let peak = 0; const f = join(dir, note.replace(/[ ,]+/g, '-') + '.' + kind.toLowerCase());
    for (let i = 0; i < 3; i++) {
      await page.click('#printBtn'); await page.click('#dlg >> text=Save as file'); await page.locator('#dlg').getByText(kind, { exact: true }).click(); await answerSave(app, f);
      const before = memory(); let on = true; const watch = (async () => { while (on) { peak = Math.max(peak, memory() - before); await new Promise(x => setTimeout(x, 40)); } })();
      await page.evaluate(() => { const w = window as never as { t0: number; ms: number }; w.ms = 0; w.t0 = performance.now(); }); await page.click('#doPrint');
      await page.waitForFunction(() => (window as never as { ms: number }).ms > 0, null, { timeout: 300_000 }); on = false; await watch;
      times.push(await page.evaluate(() => (window as never as { ms: number }).ms)); await expect(page.locator('.job').last()).toHaveAttribute('data-phase', 'done');
      for (const b of await page.locator('.job button').all()) await b.click().catch(() => undefined);
    }
    times.sort((a, b) => a - b); console.log(`RACE ${note} ${kind}: ${(times[1] / 1000).toFixed(2)} s (${times.map(t => (t / 1000).toFixed(2)).join(' ')}), +${Math.round(peak)} MB, file ${(statSync(f).size / 1e6).toFixed(1)} MB`);
  };
  const size = async (m: string) => { for (const x of await page.locator('[data-panel=paper] select').all()) if ((await x.locator('option').evaluateAll(o => o.map(e => (e as HTMLOptionElement).value))).includes(m)) await x.selectOption(m); await tilesReady(page); };
  const ppi = (p: number) => page.locator('[data-panel=job]').getByRole('button', { name: `${p} ppi` }).click();
  for (const m of ['4x6', 'letter', '13x19']) { await size(m); for (const p of [360, 720]) { await ppi(p); await save('TIFF', `one photo, ${m}, ${p}`); } }
  await size('letter'); await ppi(720); await save('PDF', 'one photo, letter, 720');
  const icc = join(dir, 'm.icc'); writeFileSync(icc, makePaper('M', DEMO_PAPER_LOOK.rag)); await page.click('#cImport'); await answerOpen(app, [icc]); await page.click('#iccImport'); await page.click('#paperSave'); await page.locator('[data-panel=color] .seg').first().getByText('Proofsheet').click();
  await save('TIFF', 'paper profile, letter, 720'); await size('4x6'); await ppi(360); await save('TIFF', 'paper profile, 4x6, 360');
  await page.locator('[data-panel=color] .seg').first().getByText('Printer').click(); await size('letter');
  await page.locator('[data-panel=layout]').getByLabel('Rows').fill('2'); await page.locator('[data-panel=layout]').getByLabel('Columns').fill('2');
  for (let i = 1; i < 4; i++) await page.locator('.ft').nth(i).dragTo(page.locator('.cellb').first()); await tilesReady(page); await expect(page.locator('#page .pl')).toHaveCount(4);
  for (const p of [360, 720]) { await ppi(p); await save('TIFF', `four photos, letter, ${p}`); }
  if (process.env.KEEP) cpSync(dir, process.env.KEEP, { recursive: true });
  await app.close();
});
