/**
 * The packaged app, alone: no repository, Python, Docker or Homebrew.
 * Run with: PROOFSHEET_APP=/path/to/Proofsheet.app/Contents/MacOS/Proofsheet npx playwright test packaged
 */
import { _electron } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { answerOpen, expect, test, tilesReady } from './app';
import { corners, folder, png } from './fixtures';

const program = process.env.PROOFSHEET_APP;
test.skip(!program, 'set PROOFSHEET_APP');

test('a fresh install finds the printer and prints', async () => {
  const d = folder(), fp = join(d, 'fakeprinter'), jobs = folder(), photo = png(join(d, 'Photo.png'), 900, 1350, corners(900, 1350));
  if (process.env.PROOFSHEET_FAKEPRINTER) execFileSync('cp', [process.env.PROOFSHEET_FAKEPRINTER, fp]); else execFileSync('go', ['build', '-o', fp, './cmd/fakeprinter'], { cwd: resolve(import.meta.dirname, '../../backend') });
  const p = spawn(fp, [jobs], { stdio: ['pipe', 'pipe', 'inherit'] }), j = JSON.parse(await new Promise<string>(f => p.stdout.once('data', (b: Buffer) => f(b.toString())))) as { mdns: string };
  const home = mkdtempSync(join(tmpdir(), 'ps-home-')), env = Object.fromEntries(Object.entries(process.env).filter(([k]) => ['DISPLAY', 'XAUTHORITY', 'TMPDIR', 'LANG', 'USER'].includes(k))) as Record<string, string>;
  const app = await _electron.launch({ executablePath: program, args: process.platform === 'linux' ? ['--no-sandbox'] : [], cwd: home, env: { ...env, HOME: home, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', PROOFSHEET_DATA: join(home, 'data'), PROOFSHEET_PROFILES: home, PROOFSHEET_QUIET: '1', PROOFSHEET_MDNS: j.mdns } });
  const page = await app.firstWindow(), errors: string[] = []; page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', e => errors.push(String(e)));
  await page.waitForSelector('#app'); await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('#findPrinter'); await expect(page.locator('#toast')).toHaveText('Found EPSON Test Printer');
  await answerOpen(app, [photo]); await page.click('#importBtn'); await page.locator('.ft').first().dragTo(page.locator('.cellb')); await tilesReady(page);
  for (const mode of ['Printer', 'B&W']) { await page.locator('[data-panel=color]').getByText(mode, { exact: true }).click(); await page.click('#printBtn'); await page.click('#doPrint'); await expect(page.locator('.job').last()).toHaveAttribute('data-phase', 'done', { timeout: 30_000 }); await page.locator('.job [aria-label=Close]').first().click(); }
  expect(readdirSync(jobs).filter(f => f.endsWith('.escpr')).length).toBe(2);
  await page.click('[data-m=history]'); await expect(page.locator('[data-record]')).toHaveCount(2);
  await app.close(); p.stdin.end(); expect(errors).toEqual([]);
});
