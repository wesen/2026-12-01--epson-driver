import type { InkResult } from '@shared/ipc';
import type { Ink, PrintRoute } from '@shared/types';
import type { Backend } from './backend';
import { str } from './check';

export const isPrinterUri = (u: string) => /^ipps?:\/\/[\w.-]+(:\d+)?(\/[\w./-]*)?$/.test(u);
const COLORS: Record<string, string> = { MB: '#404040', PB: '#151515', BK: '#151515', C: '#00a3e0', M: '#d6006f', Y: '#f5d000', GY: '#8a8a8a' };
interface Status { state: string; reasons: string[]; inks: { name: string; color: string; level: number }[]; loaded: { feeder: string; type: string; width: number; height: number }[] }

export async function readInk(route: PrintRoute, backend: Backend): Promise<InkResult> {
  if (route?.kind === 'none' || !route) return { ok: false, message: 'No printer connection is set.' };
  const uri = route.kind === 'epson' ? str(route.uri) : `ipp://localhost/printers/${str(route.queue)}`;
  if (!uri) return { ok: false, message: 'No printer address is set.' };
  if (!isPrinterUri(uri)) return { ok: false, message: 'The printer address should look like ipps://name.local:631/ipp/print' };
  try {
    const s = await backend.call<Status>('POST', '/api/printer/state', { uri });
    const inks = s.inks.map((i): Ink => ({ name: i.name, color: COLORS[i.name] ?? (/^#[0-9a-f]{6}/i.test(i.color) ? i.color.slice(0, 7) : '#888888'), level: i.level >= 0 ? i.level : null }));
    return inks.length ? { ok: true, inks, state: s.state + (s.reasons.length ? ': ' + s.reasons.join(', ') : ''), loaded: s.loaded.map(l => ({ source: l.feeder, type: l.type, w: l.width * 10, h: l.height * 10 })) } : { ok: false, message: 'The printer does not report ink levels.' };
  } catch (e) { return { ok: false, message: `The printer did not answer: ${(e as Error).message}` }; }
}
