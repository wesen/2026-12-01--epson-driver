/** The five print adjustments, on 8-bit pixels. Same math as the prototype. */
import type { Adjustment, Op } from './types';
import { clamp } from './units';

export function sumAdjustments(adj: Adjustment[]): Record<Op, number> {
  const o = { light: 0, contrast: 0, temp: 0, tint: 0, sat: 0 };
  for (const a of adj) o[a.op] += a.v;
  return o;
}

/** Changes RGBA pixels in place. */
export function applyAdjustments(d: Uint8ClampedArray, adj: Adjustment[]): void {
  const a = sumAdjustments(adj);
  if (!a.light && !a.contrast && !a.temp && !a.tint && !a.sat) return;
  const lut = new Uint8ClampedArray(256), g = Math.pow(2, -a.light / 40), k = 1 + a.contrast / 60;
  for (let i = 0; i < 256; i++) lut[i] = ((Math.pow(i / 255, g) - 0.5) * k + 0.5) * 255;
  const tr = a.temp * 0.9 + a.tint * 0.3, tg = -a.tint * 0.8, tb = -a.temp * 0.9 + a.tint * 0.3, sat = 1 + a.sat / 50;
  for (let i = 0; i < d.length; i += 4) {
    let r = lut[d[i]] + tr, gg = lut[d[i + 1]] + tg, b = lut[d[i + 2]] + tb;
    if (sat !== 1) { const Y = 0.2126 * r + 0.7152 * gg + 0.0722 * b; r = Y + (r - Y) * sat; gg = Y + (gg - Y) * sat; b = Y + (b - Y) * sat; }
    d[i] = clamp(r, 0, 255); d[i + 1] = clamp(gg, 0, 255); d[i + 2] = clamp(b, 0, 255);
  }
}

const AMOUNT = { off: 0, low: 0.35, standard: 0.7, high: 1.1 };
export type SharpenAmount = keyof typeof AMOUNT;
/** Sharpen RGBA pixels: add back the difference from a 3×3 blur. `margin` rows at top and bottom are context only. */
export function sharpen(d: Uint8ClampedArray, W: number, H: number, amount: SharpenAmount): void {
  const k = AMOUNT[amount]; if (!k || W < 3 || H < 3) return;
  const n = W * 4, last = n - 4, src = d.slice(), col = new Int32Array(n);      // col: three rows added up, the middle one twice
  for (let y = 0; y < H; y++) {
    const mid = y * n, up = y ? mid - n : mid, dn = y < H - 1 ? mid + n : mid;
    for (let i = 0; i < n; i++) col[i] = src[up + i] + 2 * src[mid + i] + src[dn + i];
    for (let c = 0; c < n; c += 4) {
      const l = c ? c - 4 : c, r = c < last ? c + 4 : c, o = mid + c;
      let v = src[o]; d[o] = v + (v - (col[l] + 2 * col[c] + col[r]) / 16) * k;
      v = src[o + 1]; d[o + 1] = v + (v - (col[l + 1] + 2 * col[c + 1] + col[r + 1]) / 16) * k;
      v = src[o + 2]; d[o + 2] = v + (v - (col[l + 2] + 2 * col[c + 2] + col[r + 2]) / 16) * k;
    }
  }
}
