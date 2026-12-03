import { open, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { LoadedWorkspace, WorkspaceName } from '@shared/ipc';

/** Saved data. A save never leaves a half-written file, and the version before is kept as .bak. */
export class Workspaces {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly folder: string) {}
  file(n: WorkspaceName) { return join(this.folder, `workspace-${n}.json`); }

  async load(n: WorkspaceName): Promise<LoadedWorkspace> {
    const main = this.file(n), bak = main + '.bak';
    const read = async (f: string) => { const t = await readFile(f, 'utf8').catch(() => null); if (t === null) return null; try { JSON.parse(t); return t; } catch { return false as const; } };
    const a = await read(main);
    if (typeof a === 'string') return { json: a, note: null };
    if (a === false) await rename(main, `${main}.broken-${Date.now()}`);
    const b = await read(bak);
    if (typeof b === 'string') return { json: b, note: a === false ? 'The saved data was damaged. The version before it was opened. The damaged file was kept.' : 'The saved data was missing. The backup was opened.' };
    return { json: null, note: a === false ? 'The saved data was damaged and there is no backup. The damaged file was kept.' : null };
  }

  save(n: WorkspaceName, json: string): Promise<void> {
    JSON.parse(json);
    const run = this.queue.then(async () => {
      const main = this.file(n), tmp = main + '.tmp', h = await open(tmp, 'w');
      try { await h.writeFile(json); await h.sync(); } finally { await h.close(); }
      await rename(main, main + '.bak').catch(() => undefined);
      await rename(tmp, main);
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  async current(n?: WorkspaceName): Promise<WorkspaceName> {
    const f = join(this.folder, 'current.txt');
    if (n) { await writeFile(f, n); return n; }
    return (await readFile(f, 'utf8').catch(() => '')).trim() === 'demo' ? 'demo' : 'main';
  }
}
