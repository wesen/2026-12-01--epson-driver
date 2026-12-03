/** A profile as two functions: device numbers to Lab, and back. Lab is relative to D50. */
import type { Intent } from '../types';
import { D50, invert, labToXyz, mul, mulVec, xyzToLab, type Mat3, type Vec3 } from './math';
import { invertCurve, readCurve, readLut, type Curve, type Lut } from './lut';
import { IccError, readXyz, type IccProfile } from './profile';

/** Reads v[0..2], writes v[0..2]. */
export type Step = (v: Float64Array) => void;
export interface Space {
  name: string; /** Uses color tables, not only a matrix. */ table: boolean; major: number;
  toLab(intent: Intent): Step;
  fromLab(intent: Intent): Step;
  white: Vec3;
}

const XYZ_MAX = 1 + 32767 / 32768;
const tmp = [0, 0, 0];

function matrixSpace(name: string, m: Mat3, curves: [Curve, Curve, Curve], inverse: [Curve, Curve, Curve], white: Vec3, major: number): Space {
  const back = invert(m);
  const toLab: Step = v => { const l = mulVec(m, [curves[0](v[0]), curves[1](v[1]), curves[2](v[2])]); xyzToLab(l, tmp); v[0] = tmp[0]; v[1] = tmp[1]; v[2] = tmp[2]; };
  const fromLab: Step = v => {
    labToXyz(v, tmp); const l = mulVec(back, tmp);
    for (let i = 0; i < 3; i++) v[i] = inverse[i](l[i] < 0 ? 0 : l[i] > 1 ? 1 : l[i]);
  };
  return { name, table: false, major, toLab: () => toLab, fromLab: () => fromLab, white };
}

// ---- built-in spaces ---------------------------------------------------------------------------
const BRADFORD: Mat3 = [0.8951, 0.2664, -0.1614, -0.7502, 1.7135, 0.0367, 0.0389, -0.0685, 1.0296];
function adapt(from: Vec3, to: Vec3): Mat3 {
  const a = mulVec(BRADFORD, from), b = mulVec(BRADFORD, to), d: Mat3 = [b[0] / a[0], 0, 0, 0, b[1] / a[1], 0, 0, 0, b[2] / a[2]];
  return mul(invert(BRADFORD), mul(d, BRADFORD));
}
const xy = (x: number, y: number): Vec3 => [x / y, 1, (1 - x - y) / y];
function primaries(r: [number, number], g: [number, number], b: [number, number], w: [number, number]): Mat3 {
  const R = xy(...r), G = xy(...g), B = xy(...b), W = xy(...w), m: Mat3 = [R[0], G[0], B[0], 1, 1, 1, R[2], G[2], B[2]], s = mulVec(invert(m), W);
  return mul(adapt(W, D50), [m[0] * s[0], m[1] * s[1], m[2] * s[2], s[0], s[1], s[2], m[6] * s[0], m[7] * s[1], m[8] * s[2]]);
}
const srgb: Curve = x => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)), srgbBack: Curve = y => (y <= 0.0031308 ? y * 12.92 : 1.055 * Math.pow(y, 1 / 2.4) - 0.055);
const gamma = (g: number): [Curve, Curve] => [x => (x <= 0 ? 0 : Math.pow(x, g)), y => (y <= 0 ? 0 : Math.pow(y, 1 / g))];
const D65: [number, number] = [0.3127, 0.329];
const three = <T,>(x: T): [T, T, T] => [x, x, x];
const builtin = (name: string, m: Mat3, [f, b]: [Curve, Curve]) => matrixSpace(name, m, three(f), three(b), D50, 4);
export const SRGB = builtin('sRGB', primaries([0.64, 0.33], [0.3, 0.6], [0.15, 0.06], D65), [srgb, srgbBack]);
export const DISPLAY_P3 = builtin('Display P3', primaries([0.68, 0.32], [0.265, 0.69], [0.15, 0.06], D65), [srgb, srgbBack]);
export const ADOBE_RGB = builtin('Adobe RGB', primaries([0.64, 0.33], [0.21, 0.71], [0.15, 0.06], D65), gamma(563 / 256));

// ---- from a file ----------------------------------------------------------------------------------
function tableSpace(p: IccProfile): Space {
  const tags: Record<Intent, [string, string]> = { per: ['A2B0', 'B2A0'], rel: ['A2B1', 'B2A1'] };
  const cache = new Map<string, Step>();
  const pick = (t: string) => (p.tags.has(t) ? t : t.slice(0, 3) + '0');
  const build = (tag: string, fromLab: boolean): Step => {
    const key = pick(tag), hit = cache.get(key + fromLab); if (hit) return hit;
    const lut: Lut = readLut(p, key, fromLab), xyz = p.pcs === 'XYZ', Ls = lut.lab === 'v2' ? 65280 / 65535 / 100 : 1 / 100, As = lut.lab === 'v2' ? 256 / 65535 : 1 / 255;
    const encode: Step = xyz ? v => { labToXyz(v, tmp); for (let i = 0; i < 3; i++) v[i] = tmp[i] / XYZ_MAX; } : v => { v[0] *= Ls; v[1] = (v[1] + 128) * As; v[2] = (v[2] + 128) * As; };
    const decode: Step = xyz ? v => { for (let i = 0; i < 3; i++) v[i] *= XYZ_MAX; xyzToLab(v, tmp); for (let i = 0; i < 3; i++) v[i] = tmp[i]; } : v => { v[0] /= Ls; v[1] = v[1] / As - 128; v[2] = v[2] / As - 128; };
    const clip: Step = v => { for (let i = 0; i < 3; i++) v[i] = v[i] < 0 ? 0 : v[i] > 1 ? 1 : v[i]; };
    const st = lut.stages;
    const step: Step = v => { if (fromLab) encode(v); else clip(v); for (const s of st) s.run(v); if (fromLab) clip(v); else decode(v); };
    cache.set(key + fromLab, step);
    return step;
  };
  return { name: p.description, table: true, major: p.major, white: p.white, toLab: i => build(tags[i][0], false), fromLab: i => build(tags[i][1], true) };
}

/** Any RGB or gray profile. Throws IccError with a plain message. */
export function spaceOf(p: IccProfile): Space {
  if (p.space === 'GRAY') {
    const t = p.tags.get('kTRC'); if (!t) throw new IccError('kTRC is missing.');
    const c = readCurve(p, t.offset, t.offset + t.size).fn;
    const step: Step = v => { const y = c(v[0]); xyzToLab([D50[0] * y, y, D50[2] * y], tmp); v[0] = tmp[0]; v[1] = 0; v[2] = 0; };
    return { name: p.description, table: false, major: p.major, white: p.white, toLab: () => step, fromLab: () => { throw new IccError('Gray profiles can only be used for photos.'); } };
  }
  if (p.space !== 'RGB') throw new IccError(`This is a ${p.space} profile. Proofsheet needs an RGB profile.`);
  if (p.tags.has('A2B0') || p.tags.has('A2B1')) return tableSpace(p);
  const cols = ['rXYZ', 'gXYZ', 'bXYZ'].map(t => readXyz(p, t)), trc = ['rTRC', 'gTRC', 'bTRC'].map(t => p.tags.get(t));
  if (cols.some(c => !c) || trc.some(t => !t)) throw new IccError('This profile has neither color tables nor a matrix.');
  const [r, g, b] = cols as Vec3[], fns = trc.map(t => readCurve(p, t!.offset, t!.offset + t!.size).fn) as [Curve, Curve, Curve];
  return matrixSpace(p.description, [r[0], g[0], b[0], r[1], g[1], b[1], r[2], g[2], b[2]], fns, fns.map(invertCurve) as [Curve, Curve, Curve], p.white, p.major);
}
