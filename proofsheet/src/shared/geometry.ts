/** Where things go on a sheet. Pure functions, same results as the prototype. */
import { CAPTION_PT } from './catalog';
import type { Adjustment, Box, Catalog, Margins, Photo, Printer, Sheet, SheetProfile } from './types';
import { IN, inch, len, PT, size, type Um, type Units } from './units';

export interface Ctx { catalog: Catalog; printer: Printer; photos: Record<string, Photo>; units: Units }

export interface Placed extends Box {
  idx: number; id: string; rot: boolean; crop: Box; capH: number; capY: number; cell: Box;
}
export interface LayoutResult { W: Um; H: Um; m: Margins; items: Placed[]; cells: { idx: number; box: Box; id: string | null }[]; used: number }

export function pageDims(cat: Catalog, sh: Pick<Sheet, 'media' | 'rollLen' | 'orient'>): { W: Um; H: Um } {
  const m = cat.media[sh.media] ?? { w: inch(8.5), h: inch(11) };
  if ('roll' in m && m.roll) return { W: m.w, H: sh.rollLen || inch(20) };
  return sh.orient === 'landscape' ? { W: m.h!, H: m.w } : { W: m.w, H: m.h! };
}

export function borderlessState(cx: Ctx, sh: Sheet): { ok: boolean; why: string } {
  const p = cx.catalog.papers[sh.paper], { W } = pageDims(cx.catalog, sh);
  if (cx.catalog.media[sh.media]?.roll) return { ok: false, why: 'Not on roll paper' };
  if (cx.printer.route.kind === 'epson') return { ok: false, why: 'Not with the direct ET-8550 route' };
  if (!p?.borderless) return { ok: false, why: `${p?.short ?? 'This paper'} can’t print borderless` };
  if (!cx.printer.borderlessWidths.some(w => Math.abs(w - W) < 300)) return { ok: false, why: `${len(W, cx.units)} isn’t a borderless width on the ${cx.printer.name}` };
  return { ok: true, why: '' };
}

export function feederMargin(cat: Catalog, source: string): Margins {
  return cat.feeders[source]?.margin ?? { t: inch(0.125), b: inch(0.125), l: inch(0.125), r: inch(0.125) };
}

/** Does a feeder take a size? */
export const feederTakes = (cat: Catalog, feeder: string, media: string) => cat.feeders[feeder]?.sizes?.includes(media) ?? true;

/** The margins that really apply: at least what the feeder needs. */
export function effectiveMargins(cx: Ctx, sh: Sheet): Margins {
  if (sh.borderless && borderlessState(cx, sh).ok) return { t: 0, b: 0, l: 0, r: 0 };
  const s = feederMargin(cx.catalog, sh.source), l = sh.layout;
  const base = l.kind === 'grid' ? { t: l.mt, b: l.mb, l: l.ml, r: l.mr } : { t: l.margin, b: l.margin, l: l.margin, r: l.margin };
  return { t: Math.max(base.t, s.t), b: Math.max(base.b, s.b), l: Math.max(base.l, s.l), r: Math.max(base.r, s.r) };
}

/** The ICC profile of a sheet in a printer: the one that an exact reprint keeps, or the paper's own. */
export function profileFor(cat: Catalog, printer: string, sh: Sheet): SheetProfile | null {
  const kept = sh.lock?.profile;
  return kept && kept.paper === sh.paper && kept.printer === printer ? kept : cat.papers[sh.paper]?.profiles[printer] ?? null;
}
export const adjustmentsFor = (sh: Sheet | null, id: string, adj: Record<string, Adjustment[]>): Adjustment[] => sh?.lock?.adj[id] ?? adj[id] ?? [];

/** Put a photo in a box: whole photo (fit) or filling the box (crop). May turn it. */
export function fitBox(px: [number, number], box: Box, fill: boolean, autoRot: boolean): Box & { rot: boolean; crop: Box } {
  let [iw, ih] = px, rot = false;
  if (autoRot && iw > ih !== box.w > box.h && iw !== ih && box.w !== box.h) { rot = true; [iw, ih] = [ih, iw]; }
  if (!fill) {
    const s = Math.min(box.w / iw, box.h / ih), w = iw * s, h = ih * s;
    return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h, rot, crop: { x: 0, y: 0, w: 1, h: 1 } };
  }
  const s = Math.max(box.w / iw, box.h / ih), cw = box.w / s / iw, ch = box.h / s / ih;
  const dc = { x: (1 - cw) / 2, y: (1 - ch) / 2, w: cw, h: ch };
  return { x: box.x, y: box.y, w: box.w, h: box.h, rot, crop: rot ? { x: dc.y, y: dc.x, w: dc.h, h: dc.w } : dc };
}

export function layoutOf(cx: Ctx, sh: Sheet): LayoutResult {
  const { W, H } = pageDims(cx.catalog, sh), m = effectiveMargins(cx, sh), l = sh.layout;
  const items: Placed[] = [], cells: LayoutResult['cells'] = [];
  if (l.kind === 'grid') {
    const cw = (W - m.l - m.r - l.gutter * (l.cols - 1)) / l.cols, ch = (H - m.t - m.b - l.gutter * (l.rows - 1)) / l.rows;
    for (let r = 0; r < l.rows; r++) for (let c = 0; c < l.cols; c++) {
      const idx = r * l.cols + c, box = { x: m.l + c * (cw + l.gutter), y: m.t + r * (ch + l.gutter), w: cw, h: ch }, id = sh.cells[idx];
      const capH = l.captions ? Math.min((l.captionPt ?? CAPTION_PT) * PT * 1.6, ch * 0.3) : 0, inner = { x: box.x, y: box.y, w: box.w, h: box.h - capH };
      const photo = id ? cx.photos[id] : undefined;
      cells.push({ idx, box, id: photo ? id! : null });
      if (photo && cw > 0 && ch > 0) items.push({ idx, id: photo.id, capY: box.y + box.h - capH, capH, cell: box, ...fitBox(photo.px, inner, l.fit === 'fill', l.autoRotate) });
    }
  } else {
    l.items.forEach((it, idx) => {
      const photo = cx.photos[it.id], box = { x: it.x, y: it.y, w: it.w, h: it.h };
      if (photo) items.push({ idx, id: it.id, capH: 0, capY: 0, cell: box, ...fitBox(photo.px, box, l.fill !== false, true) });
    });
  }
  return { W, H, m, items, cells, used: items.reduce((s, i) => s + i.w * i.h, 0) / (W * H) };
}

/** Photo pixels per printed inch. */
export function ppiOf(photo: Photo, it: Pick<Placed, 'rot' | 'crop' | 'w'>): number {
  const src = it.rot ? photo.px[1] * it.crop.h : photo.px[0] * it.crop.w;
  return Math.round(src / (it.w / IN));
}

/** Make a sheet possible again after a change: size, feeder, borderless, number of cells. Changes the sheet. */
export function fixSheet(cx: Pick<Ctx, 'catalog' | 'printer' | 'units' | 'photos'>, sh: Sheet): void {
  const P = cx.catalog.papers[sh.paper]; if (!P) return;
  const media = cx.catalog.media, M = media[sh.media];
  if (!M || M.w > cx.printer.maxW) sh.media = P.sizes.find(k => media[k] && media[k].w <= cx.printer.maxW) ?? 'letter';
  const feeds = P.feeds.filter(f => cx.printer.feeders.includes(f) && feederTakes(cx.catalog, f, sh.media)), isRoll = (f: string) => !!cx.catalog.feeders[f]?.roll;
  const usable = feeds.length ? feeds : P.feeds;
  if (media[sh.media]?.roll) sh.source = usable.find(isRoll) ?? cx.printer.feeders.find(isRoll) ?? 'roll';
  else if (isRoll(sh.source) || !usable.includes(sh.source)) sh.source = usable.find(f => !isRoll(f)) ?? cx.printer.feeders.find(f => !isRoll(f)) ?? sh.source;
  if (sh.borderless && !borderlessState(cx, sh).ok) sh.borderless = false;
  fixCells(sh);
}
export function fixCells(sh: Sheet): void {
  if (sh.layout.kind !== 'grid') return;
  const n = sh.layout.rows * sh.layout.cols;
  sh.cells = sh.cells.slice(0, n);
  while (sh.cells.length < n) sh.cells.push(null);
}

export const sheetSize = (cx: Ctx, sh: Sheet) => { const { W, H } = pageDims(cx.catalog, sh); return size(W, H, cx.units); };
