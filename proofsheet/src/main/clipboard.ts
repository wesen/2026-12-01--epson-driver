/** Photos on the clipboard: the file names that a file manager puts there, or a picture. No Electron here, so it can be tested. */
import { fileURLToPath } from 'node:url';

/** A format of the system's clipboard that Chromium has no MIME type for. */
export const raw = (format: string) => `electron application/osclipboard;format="${format}"`;

/** Where file managers put the names of copied files. Linux: Nautilus and others, KDE. Mac: Finder. */
export const FILE_TYPES = ['text/uri-list', raw('x-special/gnome-copied-files'), raw('text/uri-list'), raw('NSFilenamesPboardType'), raw('public.file-url')];

const unxml = (s: string) => s.replace(/&(lt|gt|quot|apos|amp);/g, (_, e: string) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e]!);

/** The paths of local files in one clipboard format. */
export function filesIn(type: string, text: string): string[] {
  if (type === raw('NSFilenamesPboardType')) return [...text.matchAll(/<string>([^<]*)<\/string>/g)].map(m => unxml(m[1])).filter(p => p.startsWith('/'));
  return text.split(/[\r\n]+/).map(l => l.trim()).filter(l => /^file:\/\//i.test(l)).flatMap(l => { try { return [fileURLToPath(l)]; } catch { return []; } });
}

/** Electron's item, or a test's. A bookmark is never asked for. */
export interface ClipItem { readonly types: readonly string[]; getType(type: string): Promise<Blob | object> }
const blob = async (it: ClipItem, t: string) => { const b = await it.getType(t); if (!(b instanceof Blob)) throw new Error('Unexpected clipboard data'); return b; };
export type OnClipboard = { files: string[] } | { png: Uint8Array } | null;

/** Files come first: a file manager may put a small picture of the file there as well. */
export async function readPhotos(items: readonly ClipItem[]): Promise<OnClipboard> {
  for (const it of items) for (const t of FILE_TYPES) if (it.types.includes(t)) {
    const files = filesIn(t, await (await blob(it, t)).text());
    if (files.length) return { files };
  }
  for (const it of items) if (it.types.includes('image/png')) return { png: new Uint8Array(await (await blob(it, 'image/png')).arrayBuffer()) };
  return null;
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
export const isPng = (b: Uint8Array) => b.length > PNG.length && PNG.every((v, i) => b[i] === v);
