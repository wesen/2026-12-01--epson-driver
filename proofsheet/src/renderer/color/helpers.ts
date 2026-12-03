/** Extra workers that draw one page together. They end with the page. Most of their memory is free then. */
import type { Call, Calls } from './protocol';

interface Waiting { ok: (v: never) => void; no: (e: Error) => void }

class Helper {
  private readonly worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  private readonly waiting = new Map<number, Waiting>();
  private next = 1;
  constructor() {
    this.worker.onmessage = (e: MessageEvent<{ id: number; out?: never; error?: string }>) => {
      const w = this.waiting.get(e.data.id); if (!w) return;
      this.waiting.delete(e.data.id);
      if (e.data.error !== undefined) w.no(new Error(e.data.error)); else w.ok(e.data.out as never);
    };
    this.worker.onerror = e => { for (const w of this.waiting.values()) w.no(new Error(e.message || 'A part of the page could not be drawn.')); this.waiting.clear(); };
  }
  call<K extends Call>(name: K, arg: Calls[K]['in'], move: Transferable[] = []): Promise<Calls[K]['out']> {
    const p = new Promise<Calls[K]['out']>((ok, no) => { const id = this.next++; this.waiting.set(id, { ok: ok as (v: never) => void, no }); this.worker.postMessage({ id, call: name, arg }, move); });
    p.catch(() => undefined);      // work that is done ahead may fail before anyone asks for it
    return p;
  }
  end() { this.worker.terminate(); }
}

/**
 * How many helpers a page gets. Each one holds its own copy of the page's photos, and was measured to need twice
 * their size. More than three gain almost nothing. All together get up to an eighth of the memory.
 */
export function howMany(o: { bands: number; photoBytes: number; cores: number; memoryGB: number }): number {
  const byMemory = Math.floor((o.memoryGB * 1e9) / 8 / Math.max(1, 2 * o.photoBytes));
  return Math.max(1, Math.min(3, o.cores - 2, byMemory, Math.ceil(o.bands / 2)));
}
/** What this computer has. The browser part may say less memory than there is, or nothing. */
export const computer = () => ({ cores: navigator.hardwareConcurrency || 4, memoryGB: (navigator as { deviceMemory?: number }).deviceMemory ?? 4 });

export class Helpers {
  private readonly list: Helper[];
  constructor(readonly count: number) { this.list = Array.from({ length: count }, () => new Helper()); }
  call<K extends Call>(i: number, name: K, arg: Calls[K]['in']): Promise<Calls[K]['out']> { return this.list[i % this.count].call(name, arg); }
  all<K extends Call>(name: K, arg: Calls[K]['in']) { return Promise.all(this.list.map(h => h.call(name, arg))); }
  /** Give a photo to every helper. The last one gets the picture itself, the others a copy. */
  hold(key: string, p: Calls['full']['out']) { return Promise.all(this.list.map((h, i) => h.call('hold', { key, ...p }, i === this.count - 1 ? [p.bitmap] : []))); }
  end() { for (const h of this.list) h.end(); }
}
