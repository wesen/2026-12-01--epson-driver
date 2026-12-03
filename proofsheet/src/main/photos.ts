import { access, mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import type { FileInfo } from '@shared/ipc';
import { BadRequest, name, str } from './check';

export const PHOTO_TYPES = ['jpg', 'jpeg', 'png', 'webp', 'avif', 'tif', 'tiff', 'bmp'];
const MAX = 1 << 30;

/** Photo files. Only files the user chose, dropped, or saved in a workspace can be read. */
export class Photos {
  private allowed = new Set<string>();
  constructor(private readonly cache: string) {}

  allow(paths: string[]) { for (const p of paths) this.allowed.add(p); }

  async register(paths: string[]): Promise<FileInfo[]> {
    const out: FileInfo[] = [];
    for (const p of paths) {
      if (!PHOTO_TYPES.includes(extname(p).slice(1).toLowerCase())) continue;
      const s = await stat(p).catch(() => null);
      if (!s?.isFile() || s.size > MAX) continue;
      this.allowed.add(p);
      out.push({ path: p, name: basename(p, extname(p)), size: s.size });
    }
    return out;
  }
  async read(path: unknown): Promise<Uint8Array> {
    const p = str(path);
    if (!this.allowed.has(p) || !PHOTO_TYPES.includes(extname(await realpath(p)).slice(1).toLowerCase())) throw new BadRequest('This file is not one of your photos.');
    return new Uint8Array(await readFile(p));
  }
  exists(paths: string[]): Promise<boolean[]> {
    return Promise.all(paths.map(p => this.allowed.has(p) ? access(p).then(() => true, () => false) : false));
  }
  async thumbRead(key: unknown) { return readFile(join(this.cache, name(key) + '.jpg')).then(b => new Uint8Array(b), () => null); }
  async thumbWrite(key: unknown, data: Uint8Array) { await mkdir(this.cache, { recursive: true }); await writeFile(join(this.cache, name(key) + '.jpg'), data); }
}
