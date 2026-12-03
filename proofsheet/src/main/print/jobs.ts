/** Pages being sent by the window, and what happens with them when they are complete. */
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { PageSpec, PrintResult, ToolsInfo } from '@shared/ipc';
import { makeSrgb } from '@shared/icc/make';
import { Backend, BackendPage } from '../backend';
import { BadRequest, bytes, int, oneOf, str } from '../check';
import type { Profiles } from '../profiles';
import { run } from '../run';
import { sendCups } from './cups';
import { epsonArgs, verdict } from './epson';
import { PdfWriter } from './pdf';
import { TiffWriter, type PageWriter } from './tiff';

interface Job { spec: PageSpec; path: string; writer: PageWriter; folder: string | null; tools: ToolsInfo | null; closed: boolean }
export const MAX_SIDE = 40000;

export class PrintJobs {
  private jobs = new Map<string, Job>();
  /** Paths the user picked in a save dialog. */
  readonly savePaths = new Set<string>();
  constructor(private readonly tmp: string, private readonly profiles: Profiles, private readonly backend: Backend) {}

  async begin(s: PageSpec, tools: () => Promise<ToolsInfo>): Promise<string> {
    const width = int(s.width, 1, MAX_SIDE), height = int(s.height, 1, MAX_SIDE), ppi = int(s.ppi, 72, 1440), title = str(s.title, 300), id = randomUUID(), t = s.target;
    oneOf(t.kind, ['file', 'cups', 'epson'] as const);
    let icc: Uint8Array | null = null;
    if (s.embed) icc = s.embed === 'sRGB' ? makeSrgb() : await this.profiles.read(s.embed);
    const job: Job = { spec: s, path: '', folder: null, tools: null, closed: false, writer: null as unknown as PageWriter };
    if (t.kind === 'file') {
      oneOf(t.format, ['tiff', 'pdf'] as const);
      if (!this.savePaths.has(str(t.path))) throw new BadRequest('Choose where to save first.');
      job.path = t.path;
    } else if (t.kind === 'cups') {
      if ([...this.jobs.values()].some(j => j.spec.target.kind === 'cups' && j.spec.target.queue === t.queue)) throw new BadRequest('A sheet is already on its way to this printer.');
      job.folder = join(this.tmp, id); await mkdir(job.folder, { recursive: true }); job.path = join(job.folder, 'page.pdf');
    } else {
      if ([...this.jobs.values()].some(j => j.spec.target.kind === 'epson')) throw new BadRequest('A sheet is already on its way to this printer.');
      if (!t.python) {
        job.writer = await this.backend.page({ paper: str(t.paper), size: str(t.size), bw: t.bw, uri: str(t.uri), width, height, dryRun: t.dryRun === true });
        this.jobs.set(id, job);
        return id;
      }
      job.tools = await tools(); if (!job.tools.ok) throw new BadRequest(job.tools.message);
      epsonArgs('x', 'y', t);                        // check the settings before rendering
      // The tools' container only sees the repository, so the page has to be inside it.
      job.folder = join(job.tools.folder, 'artifacts/proofsheet', `${new Date().toISOString().replace(/[:.]/g, '-')}-${id.slice(0, 8)}`);
      await mkdir(job.folder, { recursive: true }); job.path = join(job.folder, 'page.tif');
    }
    const info = { path: job.path, width, height, ppi, icc, title };
    job.writer = job.path.endsWith('.pdf') || (t.kind === 'file' && t.format === 'pdf') ? await PdfWriter.open(info) : await TiffWriter.open(info);
    this.jobs.set(id, job);
    return id;
  }
  private get(id: unknown): Job { const j = this.jobs.get(str(id)); if (!j) throw new BadRequest('No such page.'); return j; }

  async band(id: unknown, rgb: unknown) { const j = this.get(id); await j.writer.band(bytes(rgb, MAX_SIDE * 3 * 1024)); }

  async finish(id: string): Promise<PrintResult> {
    const j = this.get(id), t = j.spec.target;
    try {
      if (j.closed) throw new BadRequest('This page was already sent.');
      j.closed = true;
      await j.writer.finish();
      if (t.kind === 'file') return { state: 'done', message: `Saved ${j.path}`, details: j.path };
      if (j.writer instanceof BackendPage) return await j.writer.result();
      if (t.kind === 'cups') return await sendCups(j.path, j.spec.title, t);
      const r = await run(j.tools!.python, epsonArgs(j.path, join(j.folder!, 'job'), t), { timeout: 15 * 60e3, cwd: j.tools!.folder });
      return verdict(r, t.dryRun);
    } catch (e) {
      // Past this point a job may already be with the printer, except for files.
      return { state: t.kind === 'file' || !j.closed ? 'failed' : 'unclear', message: (e as Error).message, details: String((e as Error).stack) };
    } finally {
      this.jobs.delete(id);
      if (t.kind === 'cups' && j.folder) await rm(j.folder, { recursive: true, force: true });
    }
  }
  async cancel(id: string) {
    const j = this.jobs.get(str(id)); if (!j || j.closed) return;
    this.jobs.delete(id); await j.writer.abort();
    if (j.path) await rm(j.path, { force: true });
    if (j.folder) await rm(j.folder, { recursive: true, force: true });
  }
}
