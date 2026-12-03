/** The system print service (macOS and Linux). */
import type { PrintResult } from '@shared/ipc';
import { BadRequest, int, name, str } from '../check';
import { run } from '../run';

/** "a=b c=d" to ['-o', 'a=b', '-o', 'c=d']. */
export function optionArgs(text: string): string[] {
  const parts = str(text, 2000).trim().split(/\s+/).filter(Boolean);
  for (const p of parts) if (!/^[A-Za-z][\w.-]*(=[\w.,:+*/-]+)?$/.test(p)) throw new BadRequest(`This is not a print option: ${p}`);
  return parts.flatMap(p => ['-o', p]);
}
export function lpArgs(file: string, title: string, t: { queue: string; options: string; copies: number; media: { w: number; h: number } }): string[] {
  const mm = (um: number) => (um / 1000).toFixed(2).replace(/\.?0+$/, '');
  return ['-d', name(t.queue), '-n', String(int(t.copies, 1, 99)), '-t', title.replace(/[^\x20-\x7e]/g, '').slice(0, 80) || 'Proofsheet',
    '-o', `media=Custom.${mm(t.media.w)}x${mm(t.media.h)}mm`, '-o', 'print-scaling=none', ...optionArgs(t.options), file];
}

export async function sendCups(file: string, title: string, t: { queue: string; options: string; copies: number; media: { w: number; h: number } }, limit = 10 * 60e3, step = 3000): Promise<PrintResult> {
  const r = await run('lp', lpArgs(file, title, t), { timeout: 60000 });
  const details = (r.out + '\n' + r.err).trim();
  if (r.missing) return { state: 'failed', message: 'The print service (lp) is not installed. Nothing was printed.', details };
  const id = /request id is (\S+)/.exec(r.out)?.[1];
  if (r.code !== 0 || !id) return r.timedOut ? { state: 'unclear', message: 'The print service did not answer. The sheet may still print.', details } : { state: 'failed', message: `Not printed: ${details.split('\n').pop()}`, details };
  for (const end = Date.now() + limit; Date.now() < end;) {
    const q = await run('lpstat', ['-W', 'not-completed', '-o', name(t.queue)], { timeout: 15000 });
    if (q.code === 0 && !q.out.split('\n').some(l => l.startsWith(id + ' '))) return { state: 'done', message: `The print queue finished ${id}. Please check the sheet.`, details };
    await new Promise(f => setTimeout(f, step));
  }
  return { state: 'unclear', message: `${id} is still waiting in the print queue. It may still print.`, details };
}
