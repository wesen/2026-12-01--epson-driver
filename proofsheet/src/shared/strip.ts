/** Test strips: which patches, and where they go. */
import { opLabel, OPS } from './catalog';
import { feederMargin, feederTakes, layoutOf, type Ctx } from './geometry';
import type { Adjustment, Axis, Box, Catalog, Op, PageText, Printer, Sheet, StripSettings } from './types';
import { clamp, inch, PT, rng, textWidth, type Um } from './units';

export interface Patch { adj: Adjustment[]; label: string }
export interface PlacedPatch extends Patch, Box { i: number; letter: string }

const values = (ax: Axis) => Array.from({ length: ax.count }, (_, j) => (j - (ax.count - 1) / 2) * ax.step);
export function patches(T: StripSettings): { list: Patch[]; cols: number } {
  const A = T.a, B = T.b.op !== 'none' ? T.b : null;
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

/** The feeder a strip goes into. */
export function stripSource(cat: Catalog, printer: Printer, T: StripSettings, src: Sheet): string {
  const P = cat.papers[src.paper], ok = P.feeds.filter(f => printer.feeders.includes(f) && !cat.feeders[f]?.roll && feederTakes(cat, f, T.media));
  return ok.includes(src.source) && !ok.includes('sheet') ? src.source : ok.includes('sheet') && T.media !== '13x19' ? 'sheet' : ok[0] ?? src.source;
}

const GAP = inch(0.06), EDGE = inch(0.15), SMALL = 4.5 * PT, NORMAL = 7 * PT, LINE = 1.35;
/** scale: 1 is the size the photo has on its sheet. region: the part of the photo in each patch. */
export interface StripLayout { W: Um; H: Um; patches: PlacedPatch[]; scale: number; region: Box; full: { w: number; h: number }; texts: PageText[]; cell: { w: Um; h: Um }; head: PageText }

/** The largest box of a shape (width : height, both as parts of the photo) that fits into the photo. */
const largest = (shape: number) => (shape >= 1 ? { w: 1, h: 1 / shape } : { w: shape, h: 1 });

/** The part of the photo that a patch shows. `shape`: of the patch, and the photo's size on its sheet in the same unit. */
function regionOf(T: StripSettings, cell: { w: number; h: number }, print: { w: number; h: number }): Box {
  if (T.region === 'whole') return { x: 0, y: 0, w: 1, h: 1 };
  let { w, h } = T.rect;
  if (T.shape === 'fit') {
    if (T.size === 'final') { w = Math.min(1, cell.w / print.w); h = Math.min(1, cell.h / print.h); }
    else { const m = largest((cell.w / print.w) / (cell.h / print.h)), k = clamp(Math.max(w / m.w, h / m.h), 0.08, 1); w = m.w * k; h = m.h * k; }
  }
  w = Math.min(1, w); h = Math.min(1, h);
  return { x: clamp(T.rect.x + T.rect.w / 2 - w / 2, 0, 1 - w), y: clamp(T.rect.y + T.rect.h / 2 - h / 2, 0, 1 - h), w, h };
}
/** The saved box after a move, or after its lower right corner was pulled. dx, dy: parts of the photo. */
export function movedRect(T: StripSettings, r: Box, dx: number, dy: number): Box {
  const x = clamp(r.x + dx, 0, 1 - r.w), y = clamp(r.y + dy, 0, 1 - r.h);
  return { ...T.rect, x: x + r.w / 2 - T.rect.w / 2, y: y + r.h / 2 - T.rect.h / 2 };
}
export function sizedRect(T: StripSettings, r: Box, dx: number, dy: number): Box {
  if (T.shape === 'free') return { ...r, w: clamp(r.w + dx, 0.08, 1 - r.x), h: clamp(r.h + dy, 0.08, 1 - r.y) };
  const by = Math.abs(dx / r.w) > Math.abs(dy / r.h) ? dx / r.w : dy / r.h, k = clamp(1 + by, Math.min(1, 0.08 / Math.max(r.w, r.h)), Math.min((1 - r.x) / r.w, (1 - r.y) / r.h));
  return { x: r.x, y: r.y, w: r.w * k, h: r.h * k };
}

/** The patches are as large as the paper allows. `src`: the sheet that the strip is made for. `open`: show the values of a blind test. */
export function stripLayout(cx: Ctx, T: StripSettings, sheets: Sheet[], src: Sheet | undefined = sheets[0], open = false): StripLayout | null {
  const im = T.img ? cx.photos[T.img] : undefined, m = cx.catalog.media[T.media];
  if (!im || !m?.h) return null;
  const W = Math.max(m.w, m.h), H = Math.min(m.w, m.h), pat = patches(T), n = pat.list.length, two = T.b.op !== 'none';
  let fw = 0;
  for (const sh of sheets) for (const it of layoutOf(cx, sh).items) if (it.id === T.img) fw = Math.max(fw, it.rot ? it.h : it.w);
  if (!fw) fw = inch(11);
  const print = { w: fw, h: fw * (im.px[1] / im.px[0]) };

  // The order on the paper. A blind test has its own, which is always the same for the same settings.
  const order = pat.list.map((_, i) => i);
  if (T.blind) { const q = rng(n * 31 + T.a.step * 7); for (let i = n - 1; i > 0; i--) { const j = Math.floor(q() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; } }
  const letter = (slot: number) => String.fromCharCode(65 + slot), under = order.map((pi, slot) => (T.blind && !open ? letter(slot) : pat.list[pi].label));

  // A grid has its values along two edges, so that the patches can be larger. Otherwise they are under the patches.
  const edges = two && !T.blind, tops = edges ? values(T.a).map(v => opLabel(T.a.op as Op, v)) : [], sides = edges ? values(T.b).map(v => opLabel(T.b.op as Op, v).slice(OPS[T.b.op as Op].s.length + 1)) : [];
  const min = src ? feederMargin(cx.catalog, stripSource(cx.catalog, cx.printer, T, src)) : { t: 0, b: 0, l: 0, r: 0 };
  const ml = Math.max(EDGE, min.l), mr = Math.max(EDGE, min.r), mt = Math.max(EDGE, min.t), mb = Math.max(EDGE, min.b), fixed = T.font > 0 ? T.font * PT : 0;
  const side = edges ? Math.max(...sides.concat(OPS[T.b.op as Op].s).map(s => textWidth(s, fixed || NORMAL))) + inch(0.04) : 0, aw = W - ml - mr - side;
  const headSize = fixed || NORMAL, top = mt + headSize * LINE + inch(0.03), fit = T.region === 'detail' && T.shape === 'fit';

  const tries = two ? [T.a.count] : fit ? [n] : Array.from({ length: n }, (_, i) => i + 1);
  let best: { cols: number; font: number; cell: { w: number; h: number }; region: Box; scale: number } | null = null;
  for (const cols of tries) {
    const rows = Math.ceil(n / cols), w = (aw - GAP * (cols - 1)) / cols, longest = (edges ? tops : under).reduce((a, b) => (textWidth(b, 1) > textWidth(a, 1) ? b : a), '');
    const font = fixed || clamp((NORMAL * w * 0.96) / textWidth(longest, NORMAL), SMALL, NORMAL), lab = font * LINE;
    const h = (H - mb - top - (edges ? lab : lab * rows) - GAP * (rows - 1)) / rows;
    if (w <= 0 || h <= 0) continue;
    const region = regionOf(T, { w, h }, print), room = Math.min(w / (print.w * region.w), h / (print.h * region.h)), scale = T.size === 'final' ? Math.min(1, room) : room;
    if (!best || scale > best.scale * 1.001) best = { cols, font, cell: { w, h }, region, scale };
  }
  if (!best) return null;
  const { cols, font, cell, region, scale } = best, rows = Math.ceil(n / cols), lab = font * LINE, pw = print.w * region.w * scale, ph = print.h * region.h * scale;
  const below = edges ? 0 : lab, gw = cols * pw + (cols - 1) * GAP, gh = rows * (ph + below) + (rows - 1) * GAP + (edges ? lab : 0);
  const x0 = ml + side + (aw - gw) / 2, y0 = top + (H - mb - top - gh) / 2 + (edges ? lab : 0);
  const placed = order.map((pi, slot) => ({ ...pat.list[pi], i: pi, letter: letter(slot), x: x0 + (slot % cols) * (pw + GAP), y: y0 + Math.floor(slot / cols) * (ph + below + GAP), w: pw, h: ph }));
  const label = (text: string, x: number, y: number, w: number, most = font): PageText => ({ text, x, y, w, size: Math.min(most, (font * w) / textWidth(text, font)), align: 'center', gray: 51 });
  const texts = edges
    ? [...tops.map((s, c) => label(s, x0 + c * (pw + GAP), y0 - lab * 0.5, pw)), ...sides.flatMap((s, r) => { const x = x0 - side, y = y0 + r * (ph + GAP) + ph / 2, w = side - inch(0.04), most = Math.min(font, (ph + GAP) / 2 / LINE), d = (most * LINE) / 2; return [label(OPS[T.b.op as Op].s, x, y - d, w, most), label(s, x, y + d, w, most)]; })]
    : placed.map((p, k) => label(under[k], p.x, p.y + p.h + lab * 0.52, p.w));
  return { W, H, scale, region, cell, full: { w: print.w * region.w, h: print.h * region.h }, texts, head: { text: '', x: ml, y: mt + (headSize * LINE) / 2, w: W - ml - mr, size: headSize, align: 'left', gray: 68 }, patches: placed };
}
/** The line above the patches, as large as it fits. */
export const headText = (lo: StripLayout, text: string): PageText => ({ ...lo.head, text, size: Math.min(lo.head.size, (lo.head.size * lo.head.w) / textWidth(text, lo.head.size)) });
