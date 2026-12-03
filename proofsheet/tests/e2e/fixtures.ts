import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

export const folder = () => mkdtempSync(join(tmpdir(), 'ps-fix-'));
const chunk = (type: string, data: Uint8Array) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(type, 4, 'latin1'); b.set(data, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
/** An RGB PNG. `at` gives each pixel's color. */
export function png(path: string, w: number, h: number, at: (x: number, y: number) => [number, number, number], icc?: Uint8Array) {
  const raw = Buffer.alloc((w * 3 + 1) * h), head = Buffer.alloc(13);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(at(x, y), y * (w * 3 + 1) + 1 + x * 3);
  head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), ...(icc ? [chunk('iCCP', Buffer.concat([Buffer.from('p\0\0', 'latin1'), deflateSync(icc)]))] : []), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]));
  return path;
}
/** Four flat corners: red, green, blue, gray. */
export const corners = (w: number, h: number) => (x: number, y: number): [number, number, number] => (x < w / 2 ? (y < h / 2 ? [230, 20, 20] : [20, 20, 230]) : y < h / 2 ? [20, 200, 20] : [128, 128, 128]);
export const ramp = (w: number) => (x: number): [number, number, number] => { const v = Math.round((x / (w - 1)) * 255); return [v, v, v]; };
