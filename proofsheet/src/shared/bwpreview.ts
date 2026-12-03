/**
 * Epson Print Layout's screen preview of Advanced B&W, worked out from its program. The formulas were compared with
 * the program's answers for 2,021 settings, with no difference (ticket PROOFSHEET-002, scripts/04-check-abw-preview-math.py).
 * It shows what Epson's screen would show. The print is made by the printer from the same settings.
 */
import type { BwSettings } from './types';
import { clamp } from './units';

const GAMMA = { darkest: 240, darker: 220, dark: 200, normal: 180, light: 160 };
/** a x³ + b x² + c x + d */
type Cubic = [number, number, number, number];
/** One slider: its ends, where its curve changes, and the curves below and above that, when raised and when lowered. */
interface Shape { up: number; down: number; at: number; raised: [Cubic, Cubic]; lowered: [Cubic, Cubic] }
const same = (c: Cubic): [Cubic, Cubic] => [c, c];
const DENSITY = same([-0.0824, 0.3291, 0.0303, 0.7232]), POINT = same([0, 0, 0.9608, 0]);
const SHAPES = {
  brightness: { up: 25, down: -25, at: 0.502, raised: [[-1.5101, 0.3422, 1.9059, 0], [1.3267, -3.7487, 3.6008, -0.1787]], lowered: [[1.5101, -0.3422, 0.0941, 0], [-1.3267, 3.7487, -1.6008, 0.1787]] },
  shadow: { up: 25, down: -25, at: 0, raised: same([0.9631, -1.8606, 1.8977, 0]), lowered: same([-0.9551, 1.8544, 0.1006, 0]) },
  highlight: { up: 25, down: -25, at: 0.6349, raised: [[-1.0175, 0.9372, 1.1909, 0], [4.3528, -11.956, 11.02, -2.4163]], lowered: [[0.9806, -0.8906, 0.8059, 0], [-6.2314, 16.601, -12.807, 3.4372]] },
  maxDensity: { up: 1, down: -50, at: 0, raised: DENSITY, lowered: DENSITY },
  point: { up: 1, down: -1, at: 0, raised: POINT, lowered: POINT }
} satisfies Record<string, Shape>;

function shaped(x: number, s: Shape, v: number): number {
  if (!v) return x;
  let y = x;
  if (x >= 0 && x <= 1) { const [a, b, c, d] = (v > 0 ? s.raised : s.lowered)[x <= s.at ? 0 : 1]; y = a * x * x * x + b * x * x + c * x + d; }
  return x + ((y - x) * v) / (v > 0 ? s.up : s.down);
}

const PI = 3.14159265358979;
function contrast(x: number, v: number): number {
  if (!v) return x;
  if (v > 0) {
    const u = 1 - x, y = x <= 0.5 ? 2.9941 * x * x * x + 0.3343 * x * x + 0.0833 * x : -2.9941 * u * u * u - 0.3343 * u * u + 0.0833 * x + 0.9167;
    return x + ((y - x) * v) / 25;
  }
  const y = x + ((0.5 * x + 0.251 - x) * v) / -25, ease = (t: number) => ((2 * Math.asin(Math.min(1, t))) / PI) ** 2;
  return x < 0.2 ? y * (1 - ease((0.2 - x) / 0.2)) : x >= 0.8 ? y + (1 - y) * ease((x - 0.8) / 0.19999999999999996) : y;
}

/** How much red, green and blue bend for a tint: k in k x² + (1 − k) x. */
function tint(horizontal: number, vertical: number): number[] {
  const mid = 0.6120689655172413, X = 0.9643 * ((horizontal * 20) / 75 / 500 + mid) ** 3, Z = 0.8251 * (mid - (vertical * 20) / 75 / 200) ** 3;
  const rgb = [3.134198998 * X - 0.37083819167435816 - 0.490662776 * Z, -0.978773813 * X + 0.4393981072267767 + 0.033500278 * Z, 0.071894963 * X - 0.05251910207022312 + 1.405325194 * Z];
  return rgb.map(v => (clamp(Math.pow(v, 0.45454545454545453), 0, 1) - 0.512) / -0.24985600000000002);
}

const LAST = Array.from({ length: 256 }, (_, i) => Math.floor(255 * Math.pow(i / 255, 1 / 1.2222222222222223)));

/** The color on screen for each gray: 256 times red, green, blue. */
export function bwTable(bw: BwSettings): Uint8Array {
  const out = new Uint8Array(768), bend = tint(bw.horizontal, bw.vertical), gamma = GAMMA[bw.tone] / 180, point = bw.highlightPoint === 'off' ? 0 : 1;
  for (let i = 0; i < 256; i++) {
    let x = clamp(shaped(i / 255, SHAPES.brightness, bw.brightness), 0, 1);
    x = clamp(contrast(x, bw.contrast) * 255, 0, 255);
    x = clamp(shaped(x / 60, SHAPES.shadow, bw.shadow) * 60, 0, 255);
    x = clamp(shaped((x - 192) / 63, SHAPES.highlight, bw.highlight) * 63 + 192, 0, 255);
    x = clamp(shaped(x / 255, SHAPES.maxDensity, bw.maxDensity), 0, 1);
    x = clamp(shaped(x, SHAPES.point, point), 0, 1);
    if (gamma !== 1 && x > 1e-7) x = Math.exp(gamma * Math.log(x));
    x = clamp(x, 0, 1);
    for (let c = 0; c < 3; c++) out[i * 3 + c] = LAST[Math.floor((bend[c] * x * x + (1 - bend[c]) * x) * 255 + 0.5) & 255];
  }
  return out;
}

/** Epson's gray of an sRGB color. */
export const grayOf = (r: number, g: number, b: number): number => Math.floor((30 * r + 59 * g + 11 * b) / 100);

/** Changes sRGB pixels (RGBA) into the preview, in place. */
export function applyBw(d: Uint8ClampedArray, table: Uint8Array): void {
  for (let i = 0; i < d.length; i += 4) { const g = grayOf(d[i], d[i + 1], d[i + 2]) * 3; d[i] = table[g]; d[i + 1] = table[g + 1]; d[i + 2] = table[g + 2]; }
}
