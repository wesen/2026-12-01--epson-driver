import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { _electron, expect, test as base, type ElectronApplication, type Page } from '@playwright/test';

const root = resolve(import.meta.dirname, '../..');
export interface Running { app: ElectronApplication; page: Page; data: string; errors: string[] }

/** Stand in front of the real print programs, so that no test can print. */
const fakeBin = mkdtempSync(join(tmpdir(), 'ps-bin-'));
for (const n of ['lp', 'lpstat', 'ipptool']) { writeFileSync(join(fakeBin, n), '#!/bin/sh\nexit 1\n'); chmodSync(join(fakeBin, n), 0o755); }
const noProfiles = mkdtempSync(join(tmpdir(), 'ps-noicc-'));

/** Start the built app with its own data folder. */
export async function start(data = mkdtempSync(join(tmpdir(), 'ps-e2e-')), env: Record<string, string> = {}, shows = '#app'): Promise<Running> {
  const app = await _electron.launch({ args: [root, ...(process.env.CI || process.platform === 'linux' ? ['--no-sandbox'] : [])], env: { ...process.env as Record<string, string>, PATH: fakeBin + delimiter + process.env.PATH, PROOFSHEET_PROFILES: noProfiles, PROOFSHEET_QUIET: '1', PROOFSHEET_MDNS: '127.0.0.1:9', PROOFSHEET_DATA: data, ...env } });
  const page = await app.firstWindow(), errors: string[] = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.waitForSelector(shows, { timeout: 30_000 });
  return { app, page, data, errors };
}
/** What the next file dialogs answer. Pass null for "cancelled". */
export const answerOpen = (app: ElectronApplication, paths: string[] | null) => app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = (async () => ({ canceled: !p, filePaths: p ?? [] })) as never; }, paths);
export const answerSave = (app: ElectronApplication, path: string | null) => app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = (async () => ({ canceled: !p, filePath: p ?? undefined })) as never; }, path);
export async function openDemo(page: Page) {
  await page.click('#settingsBtn'); await page.click('[data-tab=data]'); await page.click('#switchData');
  await expect(page.locator('.demo')).toBeVisible();
  await page.waitForFunction(() => document.querySelectorAll('#fs img').length >= 12);
}
/** Wait until all tiles show what they should. */
export const tilesReady = (page: Page) => page.waitForFunction(() => { const c = [...document.querySelectorAll<HTMLCanvasElement>('canvas.tile')]; return c.length > 0 && c.every(x => x.dataset.ready); });
export const test = base.extend<{ run: Running }>({ run: async ({}, use) => { const r = await start(); await use(r); await r.app.close(); expect(r.errors, 'console errors').toEqual([]); } });
export { expect };
