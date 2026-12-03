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

/** Luminance gray, for the Advanced B&W view. */
export function toGray(d: Uint8ClampedArray): void {
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
}

const AMOUNT = { off: 0, low: 0.35, standard: 0.7, high: 1.1 };
export type SharpenAmount = keyof typeof AMOUNT;
/** Sharpen RGBA pixels: add back the difference from a 3×3 blur. `margin` rows at top and bottom are context only. */
export function sharpen(d: Uint8ClampedArray, W: number, H: number, amount: SharpenAmount): void {
  const k = AMOUNT[amount]; if (!k || W < 3 || H < 3) return;
  const src = d.slice();
  for (let y = 0; y < H; y++) {
    const up = (y ? y - 1 : y) * W * 4, mid = y * W * 4, dn = (y < H - 1 ? y + 1 : y) * W * 4;
    for (let x = 0; x < W; x++) {
      const l = (x ? x - 1 : x) * 4, c = x * 4, r = (x < W - 1 ? x + 1 : x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const v = src[mid + c + ch];
        const blur = (src[up + l + ch] + 2 * src[up + c + ch] + src[up + r + ch] + 2 * src[mid + l + ch] + 4 * v + 2 * src[mid + r + ch] + src[dn + l + ch] + 2 * src[dn + c + ch] + src[dn + r + ch]) / 16;
        d[mid + c + ch] = v + (v - blur) * k;
      }
    }
  }
}
