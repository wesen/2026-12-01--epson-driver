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
  // Each part of the app: resident memory (ps) and macOS's own count (footprint), in MB.
  const parts = () => { const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,rss=,command=']).toString().trim().split('\n').map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/)!).map(m => ({ p: +m[1], pp: +m[2], rss: +m[3] / 1024, c: m[4] })), mine = new Set([pid]); for (let k = 0; k < 4; k++) for (const r of rows) if (mine.has(r.pp)) mine.add(r.p);
    return rows.filter(r => mine.has(r.p) && !/footprint|^ps /.test(r.c)).map(r => { let fp = NaN; try { const o = execFileSync('/usr/bin/footprint', ['-p', String(r.p)], { stdio: ['ignore', 'pipe', 'ignore'] }).toString(); const m = o.match(/Footprint:\s+([\d.]+)\s+(KB|MB|GB)/); if (m) fp = +m[1] * (m[2] === 'KB' ? 1 / 1024 : m[2] === 'GB' ? 1024 : 1); } catch { /* no answer */ }
      const type = r.p === pid ? 'main' : /proofsheet-backend/.test(r.c) ? 'go' : (r.c.match(/--type=(\S+)/)?.[1] ?? 'other') + (r.c.match(/--utility-sub-type=(\S+)/) ? ':' + r.c.match(/--utility-sub-type=(\S+)/)![1].split('.')[0] : ''); return { type, rss: r.rss, fp }; }); };
  const show = (note: string) => { const p = parts(); console.log('MEM ' + note.padEnd(34), p.map(x => `${x.type} ${Math.round(x.rss)}/${Math.round(x.fp)}`).join('  '), ` total ${Math.round(p.reduce((a, x) => a + x.rss, 0))}/${Math.round(p.reduce((a, x) => a + x.fp, 0))}`); };
  const once = async (i: number) => { await page.click('#printBtn'); await page.click('#dlg >> text=Save as file'); await answerSave(app, join(dir, 'x.tiff')); await page.evaluate(() => { const w = window as never as { t0: number; ms: number }; w.ms = 0; w.t0 = performance.now(); }); await page.click('#doPrint'); await page.waitForFunction(() => (window as never as { ms: number }).ms > 0, null, { timeout: 300_000 }); for (const b of await page.locator('.job button').all()) await b.click().catch(() => undefined); void i; };
  const wait = (s: number) => new Promise(x => setTimeout(x, s * 1000));
  const { appendFileSync } = await import('node:fs'); const mark = (t: string) => { appendFileSync(process.env.GCLOG!, `### ${t}\n`); show(t); };
  await size('letter'); await ppi(720); await wait(3); mark('start');
  for (let i = 0; i < 3; i++) await once(i); await wait(5); mark('3 saves');
  for (let i = 0; i < 27; i++) await once(i); await wait(5); mark('30 saves');
  for (let i = 0; i < 30; i++) await once(i); await wait(5); mark('60 saves');
  await wait(60); mark('idle 1 min'); await wait(75); mark('idle 2 min 15 s'); await wait(130); mark('idle 4 min 25 s');
  if (process.env.KEEP) cpSync(dir, process.env.KEEP, { recursive: true });
  await app.close();
});
