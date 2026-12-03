import { describe, expect, it } from 'vitest';
import { sharpen, type SharpenAmount } from '@shared/adjust';
import { rng } from '@shared/units';
import { howMany } from '../../src/renderer/color/helpers';

/** Sharpening, written the plain way. The app's faster way must give the same numbers. */
function plain(d: Uint8ClampedArray, W: number, H: number, k: number) {
  const src = d.slice(), at = (x: number, y: number, ch: number) => src[(Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))) * 4 + ch];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let ch = 0; ch < 3; ch++) {
    let sum = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) sum += at(x + i, y + j, ch) * (2 - Math.abs(i)) * (2 - Math.abs(j));
    const v = at(x, y, ch); d[(y * W + x) * 4 + ch] = v + (v - sum / 16) * k;
  }
}

describe('pixels of a page', () => {
  it('sharpening is the same as the plain way', () => {
    const r = rng(5);
    for (const [W, H] of [[3, 3], [4, 9], [31, 17], [64, 5], [200, 120]]) for (const [name, k] of [['low', 0.35], ['standard', 0.7], ['high', 1.1]] as [SharpenAmount, number][]) {
      const a = Uint8ClampedArray.from({ length: W * H * 4 }, () => Math.floor(r() * 256)), b = a.slice(); sharpen(a, W, H, name); plain(b, W, H, k); expect(a).toEqual(b);
    }
    const tiny = Uint8ClampedArray.from({ length: 2 * 2 * 4 }, (_, i) => i * 9), same = tiny.slice(); sharpen(tiny, 2, 2, 'high'); expect(tiny).toEqual(same);
  });
  it('the number of helpers fits the computer and the page', () => {
    const photo = 96e6, n = (o: Partial<Parameters<typeof howMany>[0]>) => howMany({ bands: 99, photoBytes: photo, cores: 10, memoryGB: 8, ...o });
    expect(n({})).toBe(3); expect(n({ cores: 4 })).toBe(2); expect(n({ cores: 1 })).toBe(1); expect(n({ bands: 1 })).toBe(1); expect(n({ bands: 3 })).toBe(2);
    expect(n({ memoryGB: 4 })).toBe(2); expect(n({ memoryGB: 2 })).toBe(1); expect(n({ photoBytes: 4 * photo })).toBe(1); expect(n({ photoBytes: 4 * photo, memoryGB: 32 })).toBe(3); expect(n({ photoBytes: 5e9, memoryGB: 0.25 })).toBe(1); expect(n({ photoBytes: 0 })).toBe(3);
  });
});
