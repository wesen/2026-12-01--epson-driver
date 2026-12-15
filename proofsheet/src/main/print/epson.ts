/** The direct ET-8550 route: runs the Python tools of this repository. */
import { access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { EpsonBw, PrintResult, ToolsInfo } from '@shared/ipc';
import { BW_RANGES, EPSON_PIXELS, PYTHON_PAPERS } from '@shared/catalog';
import { BadRequest, int, oneOf, str } from '../check';
import { isPrinterUri } from '../ink';
import { run } from '../run';

const there = (p: string) => access(p).then(() => true, () => false);

/** Find the repository with the tools. `fallbacks` are tried when no folder is set. */
export async function findTools(folder: string, python: string, fallbacks: string[]): Promise<ToolsInfo> {
  for (const f of folder ? [folder] : fallbacks) {
    const root = resolve(f);
    if (!(await there(join(root, 'tools/epson_print.py')))) continue;
    const own = join(root, '.venv/bin/python'), py = python || ((await there(own)) ? own : 'python3');
    const v = await run(py, ['-c', 'import sys, PIL; print(sys.version.split()[0])'], { timeout: 20000, cwd: root });
    if (v.code !== 0) return { ok: false, folder: root, python: py, message: v.missing ? `Python was not found: ${py}` : `Python at ${py} lacks a package the tools need (Pillow).` };
    const d = await run('docker', ['version', '--format', '{{.Server.Version}}'], { timeout: 15000 });
    return { ok: true, folder: root, python: py, message: `Python ${v.out.trim()}` + (d.code === 0 ? `, Docker ${d.out.trim()}` : '. Docker is not running; the tools need it.') };
  }
  return { ok: false, folder, python, message: folder ? `There is no tools/epson_print.py in ${folder}` : 'The folder with the Epson tools is not set.' };
}

export function bwArgs(bw: EpsonBw): string[] {
  const out = ['--bw', '--tone', oneOf(bw.tone, ['darkest', 'darker', 'dark', 'normal', 'light'] as const)];
  const names = { brightness: '--brightness', contrast: '--contrast', shadow: '--shadow', highlight: '--highlight', maxDensity: '--max-density', horizontal: '--horizontal', vertical: '--vertical' } as const;
  for (const [k, flag] of Object.entries(names) as [keyof typeof names, string][]) {
    const [lo, hi] = BW_RANGES[k], v = int(bw[k], lo, hi);
    if (v) out.push(`${flag}=${v}`);
  }
  const point = oneOf(bw.highlightPoint, ['off', 'on', 'full-page'] as const);
  if (point !== 'off') out.push('--highlight-point', point);
  return out;
}

export function epsonArgs(page: string, work: string, t: { uri: string; paper: string; size: string; feeder: string; level: string; copies: number; bw: EpsonBw | null; dryRun: boolean }): string[] {
  if (t.feeder !== 'rear') throw new BadRequest('The older Python tools print only from the rear feeder.');
  if (t.level !== 'high' || t.copies !== 1) throw new BadRequest('The older Python tools print one copy, with quality High.');
  const paper = oneOf(t.paper, PYTHON_PAPERS), size = oneOf(t.size, Object.keys(EPSON_PIXELS)), uri = str(t.uri);
  if (!t.dryRun && !isPrinterUri(uri)) throw new BadRequest('Set the printer’s address first (Settings → Printers).');
  return ['tools/epson_print.py', page, '--paper', paper, '--size', size, '--work', work, ...(t.bw ? bwArgs(t.bw) : []), ...(t.dryRun ? ['--dry-run'] : ['--printer', uri])];
}

/** What the tool's answer means. Only a clear "Not printed" counts as failed. */
export function verdict(r: { code: number | null; out: string; err: string; missing: boolean; timedOut: boolean }, dryRun: boolean): PrintResult {
  const last = (r.err + '\n' + r.out).split('\n').map(s => s.trim()).filter(Boolean), details = last.join('\n').slice(-4000);
  if (r.missing) return { state: 'failed', message: 'Python was not found. Nothing was printed.', details };
  if (r.code === 0) return { state: 'done', message: dryRun ? 'The job was built. Nothing was printed.' : 'Printed: the printer reports 1 page. Please check the sheet.', details };
  const no = last.find(l => l.startsWith('Not printed')) ?? last.find(l => /^epson_print\.py: error|error: /.test(l));
  if (no && !/Sent/.test(r.out)) return { state: 'failed', message: no.replace(/^.*error: /, 'Not printed: '), details };
  if (dryRun) return { state: 'failed', message: 'The job could not be built.', details };
  if (/Building the job/.test(r.out) && !/Job built/.test(r.out)) return { state: 'failed', message: 'The job could not be built. Nothing was printed.', details };
  return { state: 'unclear', message: last.find(l => /^(Not confirmed|The printer says|Sent, but)/.test(l)) ?? 'It is not clear if the sheet printed. Check the printer before trying again.', details };
}

export async function epsonTool(tool: 'nozzle-check' | 'clean', uri: string, info: ToolsInfo): Promise<PrintResult> {
  if (!isPrinterUri(uri)) return { state: 'failed', message: 'Set the printer’s address first.', details: '' };
  const args = tool === 'clean' ? ['tools/epson_clean_head.py', '--yes', '--printer', uri] : ['tools/epson_nozzle_check.py', '--feeder', 'rear', '--printer', uri];
  const r = await run(info.python, args, { timeout: 15 * 60e3, cwd: info.folder });
  const details = (r.out + '\n' + r.err).trim().slice(-4000);
  return r.code === 0 ? { state: 'done', message: tool === 'clean' ? 'The head was cleaned.' : 'The nozzle check was sent.', details }
    : { state: /Not (sent|printed|cleaned|started)/i.test(details) ? 'failed' : 'unclear', message: details.split('\n').pop() || 'The tool failed.', details };
}
