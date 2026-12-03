/**
 * Makes ICC files: a plain sRGB profile to put into saved files, and invented paper profiles for
 * the demo papers. The invented ones are not measured and are not for real printing.
 */
import { labToXyz, mulVec, invert, xyzToLab, D50, type Mat3 } from './math';
import { SRGB } from './space';

type Tag = { sig: string; data: Uint8Array };
const text4 = (s: string) => [...s.padEnd(4)].map(c => c.charCodeAt(0));
class Out {
  private b: number[] = [];
  u8(...v: number[]) { for (const x of v) this.b.push(x & 255); return this; }
  u16(v: number) { return this.u8(v >> 8, v); }
  u32(v: number) { return this.u8(v >>> 24, v >>> 16, v >>> 8, v); }
  s15(v: number) { return this.u32(Math.round(v * 65536) >>> 0); }
  sig(s: string) { return this.u8(...text4(s)); }
  pad() { while (this.b.length & 3) this.b.push(0); return this; }
  get length() { return this.b.length; }
  done() { return Uint8Array.from(this.b); }
}
const mluc = (s: string) => { const o = new Out().sig('mluc').u32(0).u32(1).u32(12).sig('enUS').u32(s.length * 2).u32(28); for (const c of s) o.u16(c.charCodeAt(0)); return o.pad().done(); };
const xyzTag = (v: ArrayLike<number>) => new Out().sig('XYZ').u32(0).s15(v[0]).s15(v[1]).s15(v[2]).done();

function file(cls: string, pcs: string, tags: Tag[]): Uint8Array {
  let at = 128 + 4 + tags.length * 12; const rows: [string, number, number][] = [];
  for (const t of tags) { rows.push([t.sig, at, t.data.length]); at += (t.data.length + 3) & ~3; }
  const h = new Out().u32(at).sig('').u32(0x04300000).sig(cls).sig('RGB').sig(pcs).u16(2026).u16(1).u16(1).u16(0).u16(0).u16(0).sig('acsp').sig('').u32(0).sig('').sig('').u32(0).u32(0).u32(0).s15(D50[0]).s15(D50[1]).s15(D50[2]).sig('');
  while (h.length < 128) h.u8(0);
  h.u32(tags.length); for (const [s, o, n] of rows) h.sig(s).u32(o).u32(n);
  const out = new Uint8Array(at); out.set(h.done());
  tags.forEach((t, i) => out.set(t.data, rows[i][1]));
  return out;
}

const srgbColumns = (): Mat3 => {           // device 1,0,0 … as XYZ columns
  const col = (r: number, g: number, b: number) => { const v = Float64Array.from([r, g, b]); SRGB.toLab('rel')(v); return labToXyz(v, [0, 0, 0]); };
  const [r, g, b] = [col(1, 0, 0), col(0, 1, 0), col(0, 0, 1)];
  return [r[0], g[0], b[0], r[1], g[1], b[1], r[2], g[2], b[2]];
};

/** A small version 4 sRGB profile. */
export function makeSrgb(): Uint8Array {
  const m = srgbColumns(), curve = new Out().sig('para').u32(0).u16(3).u16(0).s15(2.4).s15(1 / 1.055).s15(0.055 / 1.055).s15(1 / 12.92).s15(0.04045).done();
  return file('mntr', 'XYZ', [
    { sig: 'desc', data: mluc('sRGB') }, { sig: 'cprt', data: mluc('Public domain') }, { sig: 'wtpt', data: xyzTag(D50) },
    { sig: 'rXYZ', data: xyzTag([m[0], m[3], m[6]]) }, { sig: 'gXYZ', data: xyzTag([m[1], m[4], m[7]]) }, { sig: 'bXYZ', data: xyzTag([m[2], m[5], m[8]]) },
    ...['rTRC', 'gTRC', 'bTRC'].map(sig => ({ sig, data: curve }))
  ]);
}

export interface PaperLook { white: [number, number, number]; dmax: [number, number, number]; gamut: number }
const lin = (x: number) => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)), unlin = (y: number) => (y <= 0.0031308 ? y * 12.92 : 1.055 * Math.pow(y, 1 / 2.4) - 0.055);

/** An invented paper: sRGB with less color, a lighter black and a tinted white. `kind`: version 2 or 4 tables. */
export function makePaper(name: string, look: PaperLook, kind: 'v2' | 'v4' = 'v4'): Uint8Array {
  const M = srgbColumns(), Mi = invert(M), xyzOf = (c: [number, number, number]) => mulVec(M, c.map(v => lin(v / 255))), W = xyzOf(look.white), K = xyzOf(look.dmax), k = K[1] / W[1], g = look.gamut;
  const forward = (d: number[]): number[] => {                        // device → Lab, white is white
    const l = d.map(lin), Y = 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2], x = mulVec(M, l.map(c => Y + (c - Y) * g));
    return xyzToLab(x.map((v, i) => v * (1 - k) + D50[i] * k), [0, 0, 0]);
  };
  const back = (lab: number[]): number[] => {
    const x = labToXyz(lab, [0, 0, 0]), l = mulVec(Mi, x.map((v, i) => (v - D50[i] * k) / (1 - k))), Y = 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
    return l.map(c => Math.max(0, Math.min(1, unlin(Math.max(0, Math.min(1, Y + (c - Y) / g))))));
  };
  const Lk = kind === 'v2' ? 65280 / 65535 / 100 : 0.01, Ak = kind === 'v2' ? 256 / 65535 : 1 / 255, enc = (l: number[]) => [l[0] * Lk, (l[1] + 128) * Ak, (l[2] + 128) * Ak], dec = (v: number[]) => [v[0] / Lk, v[1] / Ak - 128, v[2] / Ak - 128];
  const clut = (n: number, f: (v: number[]) => number[]) => { const o: number[] = []; for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) for (let c = 0; c < n; c++) o.push(...f([a / (n - 1), b / (n - 1), c / (n - 1)])); return o.map(v => Math.round(Math.max(0, Math.min(1, v)) * 65535)); };
  const tag = (n: number, f: (v: number[]) => number[], a2b: boolean): Uint8Array => {
    const t = clut(n, f), o = new Out();
    if (kind === 'v2') {
      o.sig('mft2').u32(0).u8(3, 3, n, 0); for (const v of [1, 0, 0, 0, 1, 0, 0, 0, 1]) o.s15(v);
      o.u16(2).u16(2); for (let i = 0; i < 3; i++) o.u16(0).u16(65535);
      t.forEach(v => o.u16(v)); for (let i = 0; i < 3; i++) o.u16(0).u16(65535);
      return o.pad().done();
    }
    const curves = 3 * 12, B = 32, A = B + curves, C = A + curves, identity = () => { for (let i = 0; i < 3; i++) o.sig('curv').u32(0).u32(0); };
    o.sig(a2b ? 'mAB' : 'mBA').u32(0).u8(3, 3, 0, 0).u32(B).u32(0).u32(0).u32(C).u32(A);
    identity(); identity();
    o.u8(n, n, n); while (o.length < C + 16) o.u8(0);
    o.u8(2, 0, 0, 0); t.forEach(v => o.u16(v));
    return o.pad().done();
  };
  const a2b = tag(17, v => enc(forward(v)), true), b2a = tag(33, v => back(dec(v)), false);
  const bytes = file('prtr', 'Lab', [
    { sig: 'desc', data: mluc(name) }, { sig: 'cprt', data: mluc('Invented by Proofsheet for its demo. Not measured.') }, { sig: 'wtpt', data: xyzTag(W) },
    ...['A2B0', 'A2B1'].map(sig => ({ sig, data: a2b })), ...['B2A0', 'B2A1'].map(sig => ({ sig, data: b2a }))
  ]);
  if (kind === 'v2') bytes[8] = 2;
  return bytes;
}
