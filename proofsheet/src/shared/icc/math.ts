import type { Lab } from '../types';

export type Vec3 = [number, number, number];
export type Mat3 = [number, number, number, number, number, number, number, number, number];
export const D50: Vec3 = [0.9642, 1.0, 0.8249];

export const mulVec = (m: Mat3, v: ArrayLike<number>): Vec3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
export function mul(a: Mat3, b: Mat3): Mat3 {
  const o = [] as unknown as Mat3;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
}
export function invert(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) throw new Error('This profile is damaged: its matrix cannot be reversed.');
  return [A / det, (c * h - b * i) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, (c * d - a * f) / det, C / det, (b * g - a * h) / det, (a * e - b * d) / det];
}

const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (841 / 108) * t + 16 / 116);
const fi = (t: number) => (t > 24 / 116 ? t * t * t : (108 / 841) * (t - 16 / 116));
/** XYZ and Lab relative to D50. `o` is written and returned. */
export function xyzToLab(x: ArrayLike<number>, o: number[]): number[] {
  const X = f(x[0] / D50[0]), Y = f(x[1]), Z = f(x[2] / D50[2]);
  o[0] = 116 * Y - 16; o[1] = 500 * (X - Y); o[2] = 200 * (Y - Z);
  return o;
}
export function labToXyz(l: ArrayLike<number>, o: number[]): number[] {
  const y = (l[0] + 16) / 116, x = y + l[1] / 500, z = y - l[2] / 200;
  o[0] = fi(x) * D50[0]; o[1] = fi(y); o[2] = fi(z) * D50[2];
  return o;
}
export const deltaE = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const asLab = (v: ArrayLike<number>): Lab => [v[0], v[1], v[2]];
