import { open, type FileHandle } from 'node:fs/promises';
import { promisify } from 'node:util';
import { deflate } from 'node:zlib';

const squeeze = promisify(deflate);

export interface PageWriter { band(rgb: Uint8Array): Promise<void>; finish(): Promise<void>; abort(): Promise<void> }
export interface PageInfo { path: string; width: number; height: number; ppi: number; icc: Uint8Array | null; title: string }

/** Writes an 8-bit RGB TIFF, one strip per band. All bands but the last must have `rows` rows. */
export class TiffWriter implements PageWriter {
  private f!: FileHandle; private at = 8; private offsets: number[] = []; private counts: number[] = []; private rows = 0; private done = 0;
  private constructor(private readonly p: PageInfo) {}
  static async open(p: PageInfo) {
    const w = new TiffWriter(p); w.f = await open(p.path, 'w');
    await w.f.write(Buffer.from([0x49, 0x49, 42, 0, 0, 0, 0, 0]), 0, 8, 0);
    return w;
  }
  async band(rgb: Uint8Array) {
    const rows = rgb.length / (this.p.width * 3);
    if (!Number.isInteger(rows) || this.done + rows > this.p.height || (this.rows && rows > this.rows)) throw new Error('A band has the wrong size.');
    this.rows ||= rows;
    const z = await squeeze(rgb, { level: 6 });
    await this.f.write(z, 0, z.length, this.at);
    this.offsets.push(this.at); this.counts.push(z.length); this.at += z.length + (z.length & 1); this.done += rows;
    if (this.at > 0xf0000000) throw new Error('The page is too big for a TIFF file.');
  }
  async finish() {
    if (this.done !== this.p.height) throw new Error('The page is not complete.');
    const { width, height, ppi, icc } = this.p, long = (a: number[]) => { const b = Buffer.alloc(a.length * 4); a.forEach((v, i) => b.writeUInt32LE(v, i * 4)); return b; };
    const short = (a: number[]) => { const b = Buffer.alloc(a.length * 2); a.forEach((v, i) => b.writeUInt16LE(v, i * 2)); return b; };
    const text = (s: string) => Buffer.from(s.replace(/[^\x20-\x7e]/g, '?') + '\0', 'latin1');
    const tags: [number, number, number, Buffer][] = [
      [256, 4, 1, long([width])], [257, 4, 1, long([height])], [258, 3, 3, short([8, 8, 8])], [259, 3, 1, short([8])], [262, 3, 1, short([2])],
      [273, 4, this.offsets.length, long(this.offsets)], [277, 3, 1, short([3])], [278, 4, 1, long([this.rows])], [279, 4, this.counts.length, long(this.counts)],
      [282, 5, 1, long([ppi, 1])], [283, 5, 1, long([ppi, 1])], [284, 3, 1, short([1])], [296, 3, 1, short([2])], [305, 2, 0, text('Proofsheet')]
    ];
    if (icc) tags.push([34675, 7, icc.length, Buffer.from(icc)]);
    const start = this.at, dir = Buffer.alloc(2 + tags.length * 12 + 4), extra: Buffer[] = [];
    let pos = start + dir.length;
    dir.writeUInt16LE(tags.length, 0);
    tags.forEach(([tag, type, count, data], i) => {
      const o = 2 + i * 12; dir.writeUInt16LE(tag, o); dir.writeUInt16LE(type, o + 2); dir.writeUInt32LE(type === 2 ? data.length : count, o + 4);
      if (data.length <= 4) data.copy(dir, o + 8); else { dir.writeUInt32LE(pos, o + 8); const pad = data.length & 1 ? Buffer.concat([data, Buffer.alloc(1)]) : data; extra.push(pad); pos += pad.length; }
    });
    const tail = Buffer.concat([dir, ...extra]), head = Buffer.alloc(4); head.writeUInt32LE(start);
    await this.f.write(tail, 0, tail.length, start); await this.f.write(head, 0, 4, 4);
    await this.f.sync(); await this.f.close();
  }
  async abort() { await this.f.close().catch(() => undefined); }
}
