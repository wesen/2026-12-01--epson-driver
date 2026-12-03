/** What to draw on a printed page, in micrometres. Used for sheets and strips, on paper and in files. */
import { adjustmentsFor, layoutOf, type Ctx, type LayoutResult } from './geometry';
import { headText, stripLayout } from './strip';
import type { Adjustment, Box, PageText, Sheet, StripSettings } from './types';
import { inch, textWidth, type Um } from './units';

export interface PageItem extends Box { photo: string; crop: Box; rot: boolean; adj: Adjustment[] }
export interface PageLine { x0: Um; y0: Um; x1: Um; y1: Um }
export interface Page { W: Um; H: Um; items: PageItem[]; texts: PageText[]; lines: PageLine[] }

/** Crop marks around a print: a gap, then a short line, at each corner. */
export function cropMarks(b: Box): PageLine[] {
  const a = inch(0.06), n = inch(0.22), x1 = b.x + b.w, y1 = b.y + b.h;
  return ([[b.x, b.y, -1, -1], [x1, b.y, 1, -1], [b.x, y1, -1, 1], [x1, y1, 1, 1]] as const).flatMap(([x, y, sx, sy]) => [
    { x0: x + sx * a, y0: y, x1: x + sx * (a + n), y1: y }, { x0: x, y0: y + sy * a, x1: x, y1: y + sy * (a + n) }]);
}

/** Captions get smaller when they are wider than their cell. */
export const captions = (cx: Ctx, lo: LayoutResult): PageText[] => lo.items.filter(i => i.capH).map(i => {
  const text = cx.photos[i.id].name, size = i.capH / 1.6;
  return { text, x: i.cell.x, y: i.capY + i.capH * 0.5, w: i.cell.w, size: Math.min(size, (size * i.cell.w) / textWidth(text, size)), align: 'center', gray: 85 };
});

export function sheetPage(cx: Ctx, sh: Sheet, adj: Record<string, Adjustment[]>): Page {
  const lo = layoutOf(cx, sh);
  return {
    W: lo.W, H: lo.H,
    items: lo.items.map(i => ({ photo: i.id, x: i.x, y: i.y, w: i.w, h: i.h, crop: i.crop, rot: i.rot, adj: adjustmentsFor(sh, i.id, adj) })),
    texts: captions(cx, lo),
    lines: sh.layout.cropMarks ? lo.items.flatMap(cropMarks) : []
  };
}

export interface StripPage extends Page { head: string }
export function stripPage(cx: Ctx, T: StripSettings, sheets: Sheet[], adj: Record<string, Adjustment[]>, head: string, src?: Sheet, open = false): StripPage | null {
  const lo = stripLayout(cx, T, sheets, src, open); if (!lo || !T.img) return null;
  const own = adj[T.img] ?? [];
  return {
    W: lo.W, H: lo.H, head, lines: [],
    items: lo.patches.map(p => ({ photo: T.img!, x: p.x, y: p.y, w: p.w, h: p.h, crop: lo.region, rot: false, adj: [...own, ...p.adj] })),
    texts: [headText(lo, head), ...lo.texts]
  };
}
