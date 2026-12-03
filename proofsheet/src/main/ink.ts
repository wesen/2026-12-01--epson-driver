import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { InkResult } from '@shared/ipc';
import type { Ink, PrintRoute } from '@shared/types';
import { str } from './check';
import { run } from './run';

const TEST = `# Ink levels. Does not print.
{
  NAME "Get ink levels"
  OPERATION Get-Printer-Attributes
  GROUP operation-attributes-tag
  ATTR charset attributes-charset utf-8
  ATTR language attributes-natural-language en
  ATTR uri printer-uri $uri
  ATTR keyword requested-attributes printer-state,printer-state-reasons,marker-names,marker-colors,marker-levels
  STATUS successful-ok
}
`;
export const isPrinterUri = (u: string) => /^ipps?:\/\/[\w.-]+(:\d+)?(\/[\w./-]*)?$/.test(u);

const COLORS: Record<string, string> = { MB: '#404040', PB: '#151515', BK: '#151515', C: '#00a3e0', M: '#d6006f', Y: '#f5d000', GY: '#8a8a8a' };
export function parseInk(text: string): { inks: Ink[]; state: string } {
  const get = (k: string) => new RegExp(`^\\s*${k} \\([^=]*\\) = (.*)$`, 'm').exec(text)?.[1].trim() ?? '';
  const list = (k: string) => get(k).split(',').map(s => s.trim().replace(/^"|"$/g, '')).filter(Boolean);
  const names = list('marker-names'), colors = list('marker-colors'), levels = list('marker-levels').map(Number);
  const inks = names.map((n, i): Ink => ({ name: n, color: COLORS[n] ?? (/^#[0-9a-f]{6}/i.test(colors[i] ?? '') ? colors[i].slice(0, 7) : '#888888'), level: Number.isFinite(levels[i]) && levels[i] >= 0 ? Math.min(100, levels[i]) : null }));
  const reasons = list('printer-state-reasons').filter(r => r !== 'none');
  return { inks, state: get('printer-state') + (reasons.length ? ': ' + reasons.join(', ') : '') };
}

export async function readInk(route: PrintRoute, folder: string): Promise<InkResult> {
  if (route?.kind === 'none' || !route) return { ok: false, message: 'No printer connection is set.' };
  const uri = route.kind === 'epson' ? str(route.uri) : `ipp://localhost/printers/${str(route.queue)}`;
  if (!uri) return { ok: false, message: 'No printer address is set.' };
  if (!isPrinterUri(uri)) return { ok: false, message: 'The printer address should look like ipps://name.local:631/ipp/print' };
  await mkdir(folder, { recursive: true });
  const test = join(folder, 'ink.test'); await writeFile(test, TEST);
  const r = await run('ipptool', ['-tv', '-T', '10', uri, test], { timeout: 20000 });
  if (r.missing) return { ok: false, message: 'The program ipptool is not installed (Linux: package cups-ipp-utils).' };
  const { inks, state } = parseInk(r.out);
  if (!inks.length) return { ok: false, message: state ? 'The printer does not report ink levels.' : 'The printer did not answer.' };
  return { ok: true, inks, state };
}

export async function queues(): Promise<string[]> {
  const r = await run('lpstat', ['-e'], { timeout: 10000 });
  return r.out.split('\n').map(s => s.trim()).filter(s => /^[\w.-]+$/.test(s));
}
