/** Chains of profiles: for the screen, for a soft proof, for the printer, and for the gamut warning. */
import type { Intent } from '../types';
import { D50, deltaE, labToXyz, xyzToLab, type Vec3 } from './math';
import { DISPLAY_P3, type Space, type Step } from './space';

const a3 = [0, 0, 0];

/** Multiply and add in XYZ. */
function xyzScale(k: Vec3, o: Vec3): Step {
  return v => {
    labToXyz(v, a3);
    for (let i = 0; i < 3; i++) a3[i] = a3[i] * k[i] + o[i];
    xyzToLab(a3, a3);
    v[0] = a3[0]; v[1] = a3[1]; v[2] = a3[2];
  };
}

// ---- black points ------------------------------------------------------------------------------
/** The darkest color (device 0,0,0), as a neutral Lab lightness. */
function darkest(s: Space, intent: Intent): number {
  const v = new Float64Array(3); s.toLab(intent)(v);
  return Math.max(0, Math.min(50, v[0]));
}

/** Black of a paper as Lab lightness: where the profile's own tone curve runs out. The method is Adobe's, as in LittleCMS. */
export function paperBlack(s: Space, intent: Intent): number {
  if (!s.table) return darkest(s, 'rel');
  const first = intent === 'rel' ? darkest(s, 'rel') : 0, there = s.fromLab(intent), back = s.toLab('rel');
  const out = new Float64Array(256), v = new Float64Array(3);
  for (let i = 0; i < 256; i++) { v[0] = (i * 100) / 255; v[1] = 0; v[2] = 0; there(v); back(v); out[i] = v[0]; }
  for (let i = 254; i > 0; i--) out[i] = Math.min(out[i], out[i + 1]);
  const min = out[0], max = out[255];
  if (!(min < max)) return 0;
  if (intent === 'rel') {
    let straight = true;
    for (let i = 0; i < 256 && straight; i++) { const x = (i * 100) / 255; straight = x <= min + 0.2 * (max - min) || Math.abs(x - out[i]) < 4; }
    if (straight) return first;
  }
  const [lo, hi] = intent === 'rel' ? [0.1, 0.5] : [0.03, 0.25], xs: number[] = [], ys: number[] = [];
  for (let i = 0; i < 256; i++) { const y = (out[i] - min) / (max - min); if (y >= lo && y < hi) { xs.push((i * 100) / 255); ys.push(y); } }
  return xs.length < 3 ? 0 : Math.max(0, Math.min(50, quadraticRoot(xs, ys)));
}

/** Where the least squares parabola through the points crosses zero. */
function quadraticRoot(xs: number[], ys: number[]): number {
  let s1 = 0, s2 = 0, s3 = 0, s4 = 0, y0 = 0, y1 = 0, y2 = 0;
  const n = xs.length;
  if (n < 4) return 0;
  xs.forEach((x, i) => { const y = ys[i]; s1 += x; s2 += x * x; s3 += x ** 3; s4 += x ** 4; y0 += y; y1 += y * x; y2 += y * x * x; });
  const det = (m: number[]) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
  const D = det([n, s1, s2, s1, s2, s3, s2, s3, s4]);
  if (Math.abs(D) < 1e-12) return 0;
  const c = det([y0, s1, s2, y1, s2, s3, y2, s3, s4]) / D, b = det([n, y0, s2, s1, y1, s3, s2, y2, s4]) / D, a = det([n, s1, y0, s1, s2, y1, s2, s3, y2]) / D;
  if (Math.abs(a) < 1e-10) return Math.abs(b) < 1e-10 ? 0 : Math.max(0, -c / b);
  const d = b * b - 4 * a * c;
  return d <= 0 ? 0 : Math.max(0, (-b + Math.sqrt(d)) / (2 * a));
}

/** Scale XYZ so that lightness `from` becomes lightness `to`; white stays. */
function blackPoint(from: number, to: number): Step | null {
  if (Math.abs(from - to) < 1e-6) return null;
  const A = labToXyz([from, 0, 0], [0, 0, 0]), B = labToXyz([to, 0, 0], [0, 0, 0]);
  const k = [0, 1, 2].map(i => (B[i] - D50[i]) / (A[i] - D50[i])) as Vec3, o = [0, 1, 2].map(i => (-D50[i] * (B[i] - A[i])) / (A[i] - D50[i])) as Vec3;
  return xyzScale(k, o);
}
const V4_PERCEPTUAL_BLACK = 3.1373;      // the fixed black of version 4 perceptual tables

function bpcStep(src: Space, dst: Space, intent: Intent, bpc: boolean): Step | null {
  const forced = intent === 'per' && (src.table ? src.major >= 4 : false) && dst.major >= 4;
  if (!bpc && !forced) return null;
  const black = (s: Space, dest: boolean) => (s.table && s.major >= 4 && intent === 'per' ? V4_PERCEPTUAL_BLACK : dest ? paperBlack(s, intent) : darkest(s, intent));
  return blackPoint(black(src, false), black(dst, true));
}

// ---- chains -------------------------------------------------------------------------------------
const chain = (...s: (Step | null)[]): Step => { const l = s.filter((x): x is Step => !!x); return v => { for (const f of l) f(v); }; };

/** Photo numbers to printer numbers (0..1). */
export const toPaper = (src: Space, paper: Space, intent: Intent, bpc: boolean): Step =>
  chain(src.toLab(intent), bpcStep(src, paper, intent, bpc), paper.fromLab(intent));

/** Photo numbers to another plain space, no paper: for the normal view and for "Printer handles color". */
export const toSpace = (src: Space, dst: Space): Step => chain(src.toLab('rel'), dst.fromLab('rel'));

/** Multiply by the paper's white: from "white is white" to how the paper really looks. */
export const paperView = (paper: Space): Step => xyzScale([0, 1, 2].map(i => paper.white[i] / D50[i]) as Vec3, [0, 0, 0]);

/** Photo numbers to screen numbers, as the paper would show them. */
export const softProof = (src: Space, paper: Space, intent: Intent, bpc: boolean, screen: Space = DISPLAY_P3): Step =>
  chain(toPaper(src, paper, intent, bpc), paper.toLab('rel'), paperView(paper), screen.fromLab('rel'));

/** How far outside the paper's gamut a photo color is. 1 or more: outside. */
export function gamutField(src: Space, paper: Space, bpc: boolean): (v: Float64Array) => number {
  const inLab = chain(src.toLab('rel'), bpcStep(src, paper, 'rel', bpc)), there = paper.fromLab('rel'), back = paper.toLab('rel'), T = paper.table ? 5 : 1;
  const l0 = new Float64Array(3), l1 = new Float64Array(3), l2 = new Float64Array(3);
  return v => {
    l0.set(v); inLab(l0); l1.set(l0); there(l1); back(l1); l2.set(l1); there(l2); back(l2);
    const d1 = deltaE(l0, l1), d2 = deltaE(l1, l2);
    return d1 < T || d2 < T ? d1 / T : d1 / d2 / T;
  };
}

/** How the paper's white and black look, as Lab (with the media white). */
export function paperLook(paper: Space): { white: [number, number, number]; black: [number, number, number] } {
  const view = paperView(paper), look = (d: number): [number, number, number] => { const v = Float64Array.from([d, d, d]); paper.toLab('rel')(v); view(v); return [v[0], v[1], v[2]]; };
  return { white: look(1), black: look(0) };
}

// ---- baked tables -----------------------------------------------------------------------------------
export interface Baked { n: number; rgb: Float32Array; gamut: Float32Array | null }
/** Work the chain out once for an n×n×n grid of photo colors. Values 0..255. */
export function bake(n: number, step: Step, gamut?: (v: Float64Array) => number): Baked {
  const rgb = new Float32Array(n * n * n * 3), field = gamut ? new Float32Array(n * n * n) : null, v = new Float64Array(3);
  let o = 0;
  for (let r = 0; r < n; r++) for (let g = 0; g < n; g++) for (let b = 0; b < n; b++, o++) {
    if (field) { v[0] = r / (n - 1); v[1] = g / (n - 1); v[2] = b / (n - 1); field[o] = gamut!(v); }
    v[0] = r / (n - 1); v[1] = g / (n - 1); v[2] = b / (n - 1); step(v);
    for (let k = 0; k < 3; k++) rgb[o * 3 + k] = (v[k] < 0 ? 0 : v[k] > 1 ? 1 : v[k]) * 255;
  }
  return { n, rgb, gamut: field };
}

/** Look RGBA pixels up in a baked table, in place. Returns how many pixels are outside the gamut. */
export function applyBaked(d: Uint8ClampedArray, W: number, t: Baked, mark: boolean, offset = { x: 0, y: 0 }): number {
  const { n, rgb, gamut } = t, N = n - 1, X = n * n * 3, Y = n * 3, Z = 3;
  let outside = 0;
  for (let i = 0; i < d.length; i += 4) {
    const px = (d[i] / 255) * N, py = (d[i + 1] / 255) * N, pz = (d[i + 2] / 255) * N;
    const ix = px >= N ? N - 1 : px | 0, iy = py >= N ? N - 1 : py | 0, iz = pz >= N ? N - 1 : pz | 0, fx = px - ix, fy = py - iy, fz = pz - iz, o = ix * X + iy * Y + iz * Z;
    let a1: number, a2: number, w1: number, w2: number, w3: number;      // tetrahedral: o → a1 → a2 → far corner
    if (fx >= fy) {
      if (fy >= fz) { a1 = X; a2 = X + Y; w1 = fx; w2 = fy; w3 = fz; } else if (fx >= fz) { a1 = X; a2 = X + Z; w1 = fx; w2 = fz; w3 = fy; } else { a1 = Z; a2 = X + Z; w1 = fz; w2 = fx; w3 = fy; }
    } else if (fx >= fz) { a1 = Y; a2 = X + Y; w1 = fy; w2 = fx; w3 = fz; } else if (fy >= fz) { a1 = Y; a2 = Y + Z; w1 = fy; w2 = fz; w3 = fx; } else { a1 = Z; a2 = Y + Z; w1 = fz; w2 = fy; w3 = fx; }
    const far = X + Y + Z, k0 = 1 - w1, k1 = w1 - w2, k2 = w2 - w3;
    if (gamut) {
      const g = o / 3, v = gamut[g] * k0 + gamut[g + a1 / 3] * k1 + gamut[g + a2 / 3] * k2 + gamut[g + far / 3] * w3;
      if (v >= 1) {
        outside++;
        if (mark) { const p = i >> 2; if ((p % W + offset.x + ((p / W) | 0) + offset.y) % 6 < 3) { d[i] = 255; d[i + 1] = 40; d[i + 2] = 200; continue; } }
      }
    }
    d[i] = rgb[o] * k0 + rgb[o + a1] * k1 + rgb[o + a2] * k2 + rgb[o + far] * w3;
    d[i + 1] = rgb[o + 1] * k0 + rgb[o + a1 + 1] * k1 + rgb[o + a2 + 1] * k2 + rgb[o + far + 1] * w3;
    d[i + 2] = rgb[o + 2] * k0 + rgb[o + a1 + 2] * k1 + rgb[o + a2 + 2] * k2 + rgb[o + far + 2] * w3;
  }
  return outside;
}
