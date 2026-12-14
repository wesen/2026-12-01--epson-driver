/** Pages being sent by the window. The Go program does the work. */
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { MAX_COPIES } from '@shared/catalog';
import type { PageSpec, PrintProgress, PrintResult, ToolsInfo } from '@shared/ipc';
import type { Backend, BackendPage } from '../backend';
import { BadRequest, bytes, int, oneOf, str } from '../check';
import { run } from '../run';
import { epsonArgs, verdict } from './epson';

/** python: the page goes into this folder, and then to the older Python tools. */
interface Job { target: PageSpec['target']; page: BackendPage; python: { folder: string; file: string; tools: ToolsInfo } | null; closed: boolean }
export const MAX_SIDE = 40000;

export class PrintJobs {
  private jobs = new Map<string, Job>();
  /** Paths the user picked in a save dialog. */
  readonly savePaths = new Set<string>();
  constructor(private readonly backend: Backend) {}

  async begin(s: PageSpec, tools: () => Promise<ToolsInfo>): Promise<string> {
    const size = { width: int(s.width, 1, MAX_SIDE), height: int(s.height, 1, MAX_SIDE) }, t = s.target, id = randomUUID();
    const page = { ...size, ppi: int(s.ppi, 72, 1440), title: str(s.title, 300), embed: s.embed ? str(s.embed, 100) : '' };
    oneOf(t.kind, ['file', 'cups', 'epson'] as const);
    if (t.kind !== 'file' && [...this.jobs.values()].some(j => j.target.kind === t.kind && (t.kind !== 'cups' || (j.target as typeof t).queue === t.queue))) throw new BadRequest('A sheet is already on its way to this printer.');
    let python: Job['python'] = null, to: BackendPage;
    if (t.kind === 'file') {
      if (!this.savePaths.has(str(t.path))) throw new BadRequest('Choose where to save first.');
      to = await this.backend.page('file', { ...page, path: t.path, format: oneOf(t.format, ['tiff', 'pdf'] as const) });
    } else if (t.kind === 'cups') {
      to = await this.backend.page('queue', { ...page, queue: str(t.queue), options: str(t.options, 2000), copies: int(t.copies, 1, MAX_COPIES), media: { w: t.media.w, h: t.media.h } });
    } else if (!t.python) {
      to = await this.backend.page('print', { id, ...size, paper: str(t.paper), size: str(t.size), feeder: str(t.feeder), quality: str(t.level), copies: int(t.copies, 1, MAX_COPIES), bw: t.bw ?? undefined, uri: str(t.uri), dryRun: t.dryRun === true });
    } else {
      const found = await tools(); if (!found.ok) throw new BadRequest(found.message);
      epsonArgs('x', 'y', t);                        // check the settings before rendering
      // The tools' container only sees the repository, so the page has to be inside it.
      const folder = join(found.folder, 'artifacts/proofsheet', `${new Date().toISOString().replace(/[:.]/g, '-')}-${id.slice(0, 8)}`), file = join(folder, 'page.tif');
      await mkdir(folder, { recursive: true });
      python = { folder, file, tools: found };
      to = await this.backend.page('file', { ...page, path: file, format: 'tiff' });
    }
    this.jobs.set(id, { target: t, page: to, python, closed: false });
    return id;
  }
  private get(id: unknown): Job { const j = this.jobs.get(str(id)); if (!j) throw new BadRequest('No such page.'); return j; }

  async band(id: unknown, rgb: unknown) { const j = this.get(id); await j.page.band(bytes(rgb, MAX_SIDE * 3 * 1024)); }

  async finish(id: string, tell: (p: PrintProgress) => void): Promise<PrintResult> {
    const j = this.get(id);
    if (j.closed) throw new BadRequest('This page was already sent.');
    j.closed = true;
    try {
      const r = await j.page.finish(tell);
      if (!j.python || r.state !== 'done' || j.target.kind !== 'epson') return r;
      return verdict(await run(j.python.tools.python, epsonArgs(j.python.file, join(j.python.folder, 'job'), j.target), { timeout: 15 * 60e3, cwd: j.python.tools.folder }), j.target.dryRun);
    } catch (e) {
      // Past this point a job may already be with the printer, except for files.
      return { state: j.target.kind === 'file' ? 'failed' : 'unclear', message: (e as Error).message, details: String((e as Error).stack) };
    } finally { this.jobs.delete(id); }
  }
  async cancel(id: string): Promise<boolean> {
    const j = this.jobs.get(str(id)); if (!j) return false;
    // The whole page was handed over, so it may be with the printer. Print queues and the older tools are not asked.
    if (j.closed) return j.target.kind === 'epson' && !j.python && (await this.backend.call<{ found: boolean }>('POST', '/api/print/cancel', { id })).found;
    this.jobs.delete(id); j.page.abort();
    if (j.python) await rm(j.python.folder, { recursive: true, force: true });
    return true;
  }
}
