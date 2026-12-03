/** Test strips: which patches, and where they go. */
import { opLabel } from './catalog';
import { layoutOf, type Ctx } from './geometry';
import type { Adjustment, Axis, Box, Op, Sheet, StripSettings } from './types';
import { inch, rng, type Um } from './units';

export interface Patch { adj: Adjustment[]; label: string }
export interface PlacedPatch extends Patch, Box { i: number; letter: string }

export function patches(T: StripSettings): { list: Patch[]; cols: number } {
  const A = T.a, B = T.b.op !== 'none' ? T.b : null;
  const values = (ax: Axis) => Array.from({ length: ax.count }, (_, j) => (j - (ax.count - 1) / 2) * ax.step);
  const list: Patch[] = [];
  for (const b of B ? values(B) : [null]) for (const a of values(A)) {
    const adj: Adjustment[] = [];
    if (a) adj.push({ op: A.op as Op, v: a });
    if (b) adj.push({ op: B!.op as Op, v: b });
    list.push({ adj, label: !a && !b ? 'Current' : [opLabel(A.op as Op, a), b !== null ? opLabel(B!.op as Op, b) : ''].filter(Boolean).join(' · ') });
  }
  return { list, cols: B ? A.count : list.length > 5 ? Math.ceil(list.length / 2) : list.length };
}

/** The sheet a strip is made for: the first one that shows the photo. */
export const sheetFor = (cx: Ctx, sheets: Sheet[], img: string | null, current: Sheet): Sheet =>
  sheets.find(s => layoutOf(cx, s).items.some(i => i.id === img)) ?? current;

export interface StripLayout { W: Um; H: Um; patches: PlacedPatch[]; scale: number; region: Box; full: { w: number; h: number } }

export function stripLayout(cx: Ctx, T: StripSettings, sheets: Sheet[]): StripLayout | null {
  const im = T.img ? cx.photos[T.img] : undefined, m = cx.catalog.media[T.media];
  if (!im || !m?.h) return null;
  const W = Math.max(m.w, m.h), H = Math.min(m.w, m.h), pat = patches(T), n = pat.list.length, cols = pat.cols, rows = Math.ceil(n / cols);
  let fw = 0;
  for (const sh of sheets) for (const it of layoutOf(cx, sh).items) if (it.id === T.img) fw = Math.max(fw, it.rot ? it.h : it.w);
  if (!fw) fw = inch(11);
  const asp = im.px[1] / im.px[0], r = T.region === 'detail' ? T.rect : { x: 0, y: 0, w: 1, h: 1 };
  const gap = inch(0.2), lab = inch(0.28), mx = inch(0.4), top = inch(0.7), bot = inch(0.35), aw = W - 2 * mx, ah = H - top - bot;
  let pw = fw * r.w, ph = fw * asp * r.h;
  const scale = Math.max(0.05, Math.min(1, (aw - gap * (cols - 1)) / (cols * pw), (ah - (gap + lab) * rows + gap) / (rows * ph)));
  pw *= scale; ph *= scale;
  const gw = cols * pw + (cols - 1) * gap, gh = rows * (ph + lab) + (rows - 1) * gap, x0 = (W - gw) / 2, y0 = top + (ah - gh) / 2;
  const order = pat.list.map((_, i) => i);
  if (T.blind) { const q = rng(n * 31 + T.a.step * 7); for (let i = n - 1; i > 0; i--) { const j = Math.floor(q() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; } }
  return {
    W, H, scale, region: r, full: { w: fw * r.w, h: fw * asp * r.h },
    patches: order.map((pi, slot) => ({ ...pat.list[pi], i: pi, letter: String.fromCharCode(65 + slot), x: x0 + (slot % cols) * (pw + gap), y: y0 + Math.floor(slot / cols) * (ph + lab + gap), w: pw, h: ph }))
  };
}
