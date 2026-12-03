/** Reads plain TIFF photos: 8 or 16 bit, RGB or gray, uncompressed, LZW, or Deflate. Browsers cannot. */
export interface TiffImage { width: number; height: number; rgba: Uint8ClampedArray; icc: Uint8Array | null; orientation: number }
export class TiffError extends Error {}

async function inflate(b: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
}
function lzw(src: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size), prefix = new Uint16Array(4097), suffix = new Uint8Array(4097), length = new Uint16Array(4097);
  for (let i = 0; i < 256; i++) { suffix[i] = i; length[i] = 1; }
  let bits = 9, next = 258, old = -1, buf = 0, have = 0, pos = 0, o = 0;
  const firstOf = (c: number) => { while (c >= 258) c = prefix[c]; return suffix[c]; };
  const put = (c: number) => { const n = length[c]; let i = o + n - 1, k = c; if (o + n > size) return false; for (; i >= o; i--) { out[i] = suffix[k]; k = prefix[k]; } o += n; return true; };
  while (pos < src.length || have >= bits) {
    while (have < bits && pos < src.length) { buf = ((buf << 8) | src[pos++]) & 0xffffff; have += 8; }
    if (have < bits) break;
    const code = (buf >> (have - bits)) & ((1 << bits) - 1); have -= bits;
    if (code === 257) break;
    if (code === 256) { bits = 9; next = 258; old = -1; continue; }
    if (old < 0) { if (!put(code)) break; old = code; continue; }
    if (next > 4096 || code > next) break;
    prefix[next] = old; length[next] = length[old] + 1; suffix[next] = firstOf(code === next ? old : code); next++;
    if (!put(code)) break;
    old = code;
    if (next + 1 >= 1 << bits && bits < 12) bits++;
  }
  return out;
}

export async function readTiff(b: Uint8Array): Promise<TiffImage> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = b[0] === 0x49, u16 = (a: number) => v.getUint16(a, le), u32 = (a: number) => v.getUint32(a, le);
  const bad = (w: string) => new TiffError(w), dir = u32(4), tags = new Map<number, number[]>();
  let icc: Uint8Array | null = null;
  for (let i = 0, n = u16(dir); i < n; i++) {
    const e = dir + 2 + i * 12, tag = u16(e), type = u16(e + 2), count = u32(e + 4), unit = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4][type] ?? 1, at = unit * count > 4 ? u32(e + 8) : e + 8;
    if (tag === 34675) icc = b.slice(at, at + count);
    if (count > 1e6 || (type !== 1 && type !== 3 && type !== 4)) continue;
    tags.set(tag, Array.from({ length: count }, (_, k) => (type === 1 ? b[at + k] : type === 3 ? u16(at + k * 2) : u32(at + k * 4))));
  }
  const one = (t: number, d: number) => tags.get(t)?.[0] ?? d;
  const width = one(256, 0), height = one(257, 0), spp = one(277, 1), bits = one(258, 1), comp = one(259, 1), photo = one(262, 2), pred = one(317, 1), planar = one(284, 1), tiled = tags.has(322);
  if (!width || !height || width * height > 4e8) throw bad('This TIFF has no usable size.');
  if (bits !== 8 && bits !== 16) throw bad(`This TIFF has ${bits} bits per color. 8 and 16 work.`);
  if (photo > 2 || (tags.get(258) ?? []).some(x => x !== bits)) throw bad('This TIFF is not RGB or gray.');
  if (planar !== 1 && spp > 1) throw bad('This TIFF keeps its colors in separate planes, which Proofsheet can’t read.');
  if (![1, 5, 8, 32946].includes(comp)) throw bad('This TIFF uses a compression that Proofsheet can’t read. LZW, ZIP, or none work.');
  const cw = tiled ? one(322, width) : width, chRows = tiled ? one(323, height) : Math.min(one(278, height), height), offs = tags.get(tiled ? 324 : 273) ?? [], counts = tags.get(tiled ? 325 : 279) ?? [], across = Math.ceil(width / cw);
  const rgba = new Uint8ClampedArray(width * height * 4), bytes = bits / 8, row = cw * spp * bytes;
  if (offs.length < across * Math.ceil(height / chRows)) throw bad('This TIFF is cut off.');
  for (let c = 0; c < offs.length; c++) {
    const x0 = (c % across) * cw, y0 = Math.floor(c / across) * chRows, rows = tiled ? chRows : Math.min(chRows, height - y0);
    if (y0 >= height) break;
    const raw = b.subarray(offs[c], offs[c] + (counts[c] ?? row * rows)), d = comp === 1 ? raw.slice() : comp === 5 ? lzw(raw, row * rows) : await inflate(raw);
    if (d.length < row * Math.min(rows, height - y0)) throw bad('This TIFF is cut off.');
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength), get = bits === 8 ? (p: number) => d[p] : (p: number) => dv.getUint16(p * 2, le);
    for (let y = 0; y < rows && y0 + y < height; y++) {
      const start = y * cw * spp, acc = new Array<number>(spp).fill(0), mask = bits === 8 ? 255 : 65535;
      for (let x = 0; x < cw; x++) {
        for (let s = 0; s < spp; s++) { const raw1 = get(start + x * spp + s); acc[s] = pred === 2 ? (acc[s] + raw1) & mask : raw1; }
        if (x0 + x >= width) continue;
        const o = ((y0 + y) * width + x0 + x) * 4, sc = bits === 8 ? 1 : 1 / 257, f = (n: number) => (photo === 0 ? mask - n : n) * sc;
        if (spp >= 3) { rgba[o] = f(acc[0]); rgba[o + 1] = f(acc[1]); rgba[o + 2] = f(acc[2]); } else rgba[o] = rgba[o + 1] = rgba[o + 2] = f(acc[0]);
        rgba[o + 3] = 255;
      }
    }
  }
  return { width, height, rgba, icc, orientation: one(274, 1) };
}
