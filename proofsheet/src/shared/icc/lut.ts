/** Curves and color tables inside a profile. All values run from 0 to 1. */
import { IccError, s15, type IccProfile } from './profile';

export type Curve = (x: number) => number;
export interface Stage { run(v: Float64Array): void }
const bad = (what: string) => new IccError(`This profile is damaged: ${what}.`);

function sampled(t: Float64Array): Curve {
  const n = t.length - 1;
  return x => {
    const p = x <= 0 ? 0 : x >= 1 ? n : x * n, i = Math.min(Math.floor(p), n - 1), f = p - i;
    return t[i] + (t[i + 1] - t[i]) * f;
  };
}

/** A 'curv' or 'para' curve, and how many bytes it takes. */
export function readCurve(p: IccProfile, at: number, end: number): { fn: Curve; length: number; table?: Float64Array } {
  const { view } = p;
  if (at + 12 > end) throw bad('a curve is cut off');
  const type = view.getUint32(at);
  if (type === 0x63757276) {                                   // curv
    const n = view.getUint32(at + 8), length = 12 + n * 2;
    if (at + length > end) throw bad('a curve is cut off');
    if (n === 0) return { fn: x => x, length };
    if (n === 1) { const g = view.getUint16(at + 12) / 256; return { fn: x => (x <= 0 ? 0 : Math.pow(x, g)), length }; }
    const t = Float64Array.from({ length: n }, (_, i) => view.getUint16(at + 12 + i * 2) / 65535);
    return { fn: sampled(t), length, table: t };
  }
  if (type === 0x70617261) {                                   // para
    const kind = view.getUint16(at + 8), count = [1, 3, 4, 5, 7][kind];
    if (!count || at + 12 + count * 4 > end) throw bad('a curve is cut off');
    const [g, a = 1, b = 0, c = 0, d = 0, e = 0, f = 0] = Array.from({ length: count }, (_, i) => s15(view, at + 12 + i * 4));
    const pw = (x: number) => (x <= 0 ? 0 : Math.pow(x, g));
    const fn: Curve = kind === 0 ? pw
      : kind === 1 ? x => (x >= -b / a ? pw(a * x + b) : 0)
      : kind === 2 ? x => (x >= -b / a ? pw(a * x + b) + c : c)
      : kind === 3 ? x => (x >= d ? pw(a * x + b) : c * x)
      : x => (x >= d ? pw(a * x + b) + e : c * x + f);
    return { fn, length: 12 + count * 4 };
  }
  throw bad('a curve has an unknown kind');
}

/** Reverse a rising curve by sampling it. */
export function invertCurve(fn: Curve): Curve {
  const N = 4096, t = Float64Array.from({ length: N + 1 }, (_, i) => fn(i / N));
  for (let i = 1; i <= N; i++) if (t[i] < t[i - 1]) t[i] = t[i - 1];
  return y => {
    if (y <= t[0]) return 0;
    if (y >= t[N]) return 1;
    let lo = 0, hi = N;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= y) lo = m; else hi = m; }
    return (lo + (t[hi] > t[lo] ? (y - t[lo]) / (t[hi] - t[lo]) : 0)) / N;
  };
}

const curves = (fns: Curve[]): Stage => ({ run(v) { for (let i = 0; i < fns.length; i++) v[i] = fns[i](v[i]); } });
const matrix = (m: number[]): Stage => ({
  run(v) {
    const [a, b, c] = v;
    v[0] = m[0] * a + m[1] * b + m[2] * c + m[9]; v[1] = m[3] * a + m[4] * b + m[5] * c + m[10]; v[2] = m[6] * a + m[7] * b + m[8] * c + m[11];
  }
});

/** 3 inputs, 3 outputs. Values 0..1. */
export class Clut3 implements Stage {
  private readonly s: [number, number, number];
  constructor(private readonly t: Float64Array | Float32Array, private readonly g: [number, number, number], readonly trilinear: boolean) {
    this.s = [g[1] * g[2] * 3, g[2] * 3, 3];
  }
  run(v: Float64Array): void {
    const { t, g, s } = this;
    const c = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
    const px = c(v[0]) * (g[0] - 1), py = c(v[1]) * (g[1] - 1), pz = c(v[2]) * (g[2] - 1);
    const ix = Math.min(Math.floor(px), Math.max(0, g[0] - 2)), iy = Math.min(Math.floor(py), Math.max(0, g[1] - 2)), iz = Math.min(Math.floor(pz), Math.max(0, g[2] - 2));
    const fx = px - ix, fy = py - iy, fz = pz - iz, o = ix * s[0] + iy * s[1] + iz * s[2];
    const X = g[0] > 1 ? s[0] : 0, Y = g[1] > 1 ? s[1] : 0, Z = g[2] > 1 ? s[2] : 0;
    for (let k = 0; k < 3; k++) {
      const b = o + k;
      if (this.trilinear) {
        const c00 = t[b] + (t[b + Z] - t[b]) * fz, c01 = t[b + Y] + (t[b + Y + Z] - t[b + Y]) * fz;
        const c10 = t[b + X] + (t[b + X + Z] - t[b + X]) * fz, c11 = t[b + X + Y] + (t[b + X + Y + Z] - t[b + X + Y]) * fz;
        const c0 = c00 + (c01 - c00) * fy, c1 = c10 + (c11 - c10) * fy;
        v[k] = c0 + (c1 - c0) * fx;
        continue;
      }
      const p0 = t[b], p1 = t[b + X + Y + Z];
      v[k] = fx >= fy
        ? fy >= fz ? p0 + (t[b + X] - p0) * fx + (t[b + X + Y] - t[b + X]) * fy + (p1 - t[b + X + Y]) * fz
          : fx >= fz ? p0 + (t[b + X] - p0) * fx + (t[b + X + Z] - t[b + X]) * fz + (p1 - t[b + X + Z]) * fy
          : p0 + (t[b + Z] - p0) * fz + (t[b + X + Z] - t[b + Z]) * fx + (p1 - t[b + X + Z]) * fy
        : fx >= fz ? p0 + (t[b + Y] - p0) * fy + (t[b + X + Y] - t[b + Y]) * fx + (p1 - t[b + X + Y]) * fz
          : fy >= fz ? p0 + (t[b + Y] - p0) * fy + (t[b + Y + Z] - t[b + Y]) * fz + (p1 - t[b + Y + Z]) * fx
          : p0 + (t[b + Z] - p0) * fz + (t[b + Y + Z] - t[b + Z]) * fy + (p1 - t[b + Y + Z]) * fx;
    }
  }
}

export interface Lut { stages: Stage[]; /** How Lab is written in the table: 'v2' 16 bit, or 'v4' (also 8 bit). */ lab: 'v2' | 'v4' }

/** Read an A2B or B2A tag (3 channels in, 3 out). `fromLab`: the input is Lab (a B2A table). */
export function readLut(p: IccProfile, tag: string, fromLab: boolean): Lut {
  const t = p.tags.get(tag);
  if (!t) throw new IccError(`${tag} is missing.`);
  const { view, bytes } = p, at = t.offset, end = at + t.size, type = String.fromCharCode(...bytes.subarray(at, at + 4));
  if (t.size < 32) throw bad('a color table is cut off');
  const ni = bytes[at + 8], no = bytes[at + 9];
  if (ni !== 3 || no !== 3) throw new IccError(`This profile has ${ni} input and ${no} output channels. Only RGB profiles can be used.`);
  if (type === 'mft1' || type === 'mft2') {
    const wide = type === 'mft2', g = bytes[at + 10], m = Array.from({ length: 9 }, (_, i) => s15(view, at + 12 + i * 4));
    const nIn = wide ? view.getUint16(at + 48) : 256, nOut = wide ? view.getUint16(at + 50) : 256, unit = wide ? 2 : 1;
    let pos = at + (wide ? 52 : 48);
    if (g < 2 || nIn < 2 || nOut < 2 || pos + (3 * nIn + g * g * g * 3 + 3 * nOut) * unit > end) throw bad('a color table is cut off');
    const take = (n: number) => { const o = Float64Array.from({ length: n }, (_, i) => (wide ? view.getUint16(pos + i * 2) / 65535 : bytes[pos + i] / 255)); pos += n * unit; return o; };
    const inputs = [0, 1, 2].map(() => sampled(take(nIn))), clut = take(g * g * g * 3), outputs = [0, 1, 2].map(() => sampled(take(nOut)));
    const stages: Stage[] = [];
    if (fromLab && p.pcs === 'XYZ') stages.push(matrix([...m, 0, 0, 0]));
    stages.push(curves(inputs), new Clut3(clut, [g, g, g], fromLab && p.pcs === 'Lab'), curves(outputs));
    return { stages, lab: wide ? 'v2' : 'v4' };
  }
  if (type === 'mAB ' || type === 'mBA ') {
    const off = [12, 16, 20, 24, 28].map(o => view.getUint32(at + o));
    const readCurves = (o: number): Stage => {
      let pos = at + o; const fns: Curve[] = [];
      for (let i = 0; i < 3; i++) { const c = readCurve(p, pos, end); fns.push(c.fn); pos += (c.length + 3) & ~3; }
      return curves(fns);
    };
    const readMatrix = (o: number): Stage => { if (at + o + 48 > end) throw bad('a matrix is cut off'); return matrix(Array.from({ length: 12 }, (_, i) => s15(view, at + o + i * 4))); };
    const readClut = (o: number): Stage => {
      const pos = at + o; if (pos + 20 > end) throw bad('a color table is cut off');
      const g: [number, number, number] = [bytes[pos], bytes[pos + 1], bytes[pos + 2]], unit = bytes[pos + 16], n = g[0] * g[1] * g[2] * 3;
      if (!n || (unit !== 1 && unit !== 2) || pos + 20 + n * unit > end) throw bad('a color table is cut off');
      return new Clut3(Float64Array.from({ length: n }, (_, i) => (unit === 2 ? view.getUint16(pos + 20 + i * 2) / 65535 : bytes[pos + 20 + i] / 255)), g, fromLab && p.pcs === 'Lab');
    };
    const [B, M, Mc, C, A] = [off[0] ? readCurves(off[0]) : null, off[1] ? readMatrix(off[1]) : null, off[2] ? readCurves(off[2]) : null, off[3] ? readClut(off[3]) : null, off[4] ? readCurves(off[4]) : null];
    const list = type === 'mAB ' ? [A, C, Mc, M, B] : [B, M, Mc, C, A];
    return { stages: list.filter((s): s is Stage => !!s), lab: 'v4' };
  }
  throw new IccError(`This profile uses a kind of table (${type.trim()}) that Proofsheet can’t read.`);
}
