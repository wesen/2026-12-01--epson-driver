/** The window's side of the color worker: calls, loaded photos, thumbnails, and a cache of drawn tiles. */
import type { Photo } from '@shared/types';
import type { Call, Calls, PictureRequest, Source, TileRequest } from './protocol';

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const waiting = new Map<number, { ok: (v: never) => void; no: (e: Error) => void }>();
let next = 1;
worker.onmessage = (e: MessageEvent<{ id: number; out?: never; error?: string }>) => {
  const w = waiting.get(e.data.id); if (!w) return;
  waiting.delete(e.data.id);
  if (e.data.error !== undefined) w.no(new Error(e.data.error)); else w.ok(e.data.out as never);
};
export function call<K extends Call>(name: K, arg: Calls[K]['in'], move: Transferable[] = []): Promise<Calls[K]['out']> {
  return new Promise((ok, no) => { const id = next++; waiting.set(id, { ok: ok as (v: never) => void, no }); worker.postMessage({ id, call: name, arg }, move); });
}

const WHOLE = { x: 0, y: 0, w: 1, h: 1 };
/** A photo as PNG in sRGB: whole, or as a page shows it. */
export async function pictureOf(p: Photo, part?: Omit<PictureRequest, 'source'>): Promise<Uint8Array> {
  const source = await sourceOf(p), b = await call('picture', { source, ...(part ?? { crop: WHOLE, rot: false, adj: [], bw: null }) }, source.kind === 'bytes' ? [source.bytes.buffer] : []);
  return new Uint8Array(await b.arrayBuffer());
}

export async function sourceOf(p: Photo): Promise<Source> {
  if (p.demo) return { kind: 'demo', id: p.id, px: p.px };
  if (!p.path) throw new Error('This photo has no file.');
  return { kind: 'bytes', bytes: await window.proofsheet.photoRead(p.path) };
}

// ---- small copies of photos, kept in the worker ------------------------------------------------------
const KEEP = 60, loaded = new Map<string, Promise<Calls['photo']['out']>>();
let onMissing: (id: string) => void = () => undefined;
export const whenMissing = (f: (id: string) => void) => { onMissing = f; };

export function ensurePhoto(p: Photo): Promise<Calls['photo']['out']> {
  const hit = loaded.get(p.id);
  if (hit) { loaded.delete(p.id); loaded.set(p.id, hit); return hit; }
  const go = sourceOf(p).then(source => call('photo', { key: p.id, source }));
  loaded.set(p.id, go);
  go.then(r => { setThumb(p.id, r.thumb); if (!p.demo) void r.thumb.arrayBuffer().then(b => window.proofsheet.thumbWrite(p.id, new Uint8Array(b))); },
    () => { loaded.delete(p.id); onMissing(p.id); });
  if (loaded.size > KEEP) { const old = loaded.keys().next().value!; loaded.delete(old); void call('drop', { key: old }); }
  return go;
}
export function forgetPhoto(id: string) { loaded.delete(id); void call('drop', { key: id }); const t = thumbs.get(id); if (t) URL.revokeObjectURL(t); thumbs.delete(id); tiles.clear(); }
export function forgetAll() { for (const id of [...loaded.keys()]) forgetPhoto(id); thumbs.clear(); tiles.clear(); profileLoads.clear(); }

// ---- thumbnails ------------------------------------------------------------------------------------------
const thumbs = new Map<string, string>(), asked = new Set<string>(), listeners = new Set<() => void>();
function setThumb(id: string, b: Blob) { const old = thumbs.get(id); if (old) URL.revokeObjectURL(old); thumbs.set(id, URL.createObjectURL(b)); for (const l of listeners) l(); }
export const thumbUrl = (id: string) => thumbs.get(id);
export const onThumbs = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
/** Ask for a thumbnail: from the disk cache, or by loading the photo. */
export function wantThumb(p: Photo) {
  if (thumbs.has(p.id) || asked.has(p.id)) return;
  asked.add(p.id);
  void (async () => {
    try {
      const b = p.demo ? null : await window.proofsheet.thumbRead(p.id);
      if (b) setThumb(p.id, new Blob([b as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })); else await ensurePhoto(p);
    } catch { /* shown as missing */ } finally { asked.delete(p.id); }
  })();
}

// ---- paper profiles ------------------------------------------------------------------------------------------
const profileLoads = new Map<string, Promise<Calls['profile']['out']>>();
export async function profileBytes(fileId: string): Promise<Uint8Array> {
  const b = await window.proofsheet.profileRead(fileId);
  if (!b) throw new Error('The profile’s file is no longer in the library. Import it again.');
  return b;
}
/** Make a profile from the library ready for use. */
export function ensureProfile(fileId: string, bytes?: Uint8Array): Promise<Calls['profile']['out']> {
  let p = profileLoads.get(fileId);
  if (!p) {
    p = (async () => {
      return call('profile', { id: fileId, bytes: bytes ?? (await profileBytes(fileId)) });
    })();
    profileLoads.set(fileId, p);
    p.catch(() => profileLoads.delete(fileId));
  }
  return p;
}

// ---- tiles ---------------------------------------------------------------------------------------------------------
export interface Tile { bitmap: ImageBitmap; outside: number; total: number }
const tiles = new Map<string, Promise<Tile>>(), MAX_TILES = 300;
export const tileKey = (r: TileRequest) => JSON.stringify(r);
export function tile(p: Photo, r: TileRequest): Promise<Tile> {
  const key = tileKey(r), hit = tiles.get(key);
  if (hit) return hit;
  const go = (async () => { await ensurePhoto(p); if (r.view.paper) await ensureProfile(r.view.paper); return call('tile', r); })();
  tiles.set(key, go);
  go.catch(() => tiles.delete(key));
  if (tiles.size > MAX_TILES) tiles.delete(tiles.keys().next().value!);
  return go;
}
