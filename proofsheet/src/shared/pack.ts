/** Arrange: pack prints onto few sheets. */
import { PSIZES, PSIZE_IDS } from './catalog';
import { feederMargin, feederTakes, type Ctx } from './geometry';
import type { ArrangeSettings, Box, Margins, PackedItem, PrintSizeId } from './types';
import { inch, type Um } from './units';

interface Item { id: string; w: Um; h: Um }
interface Bin { free: Box[]; items: (Box & { id: string; rot: boolean })[] }
interface Candidate { i: number; f: Box; w: number; h: number; r: boolean; s1: number; s2: number }

/** Put items into bins of W×H, in the given order. */
export function pack<T extends Item>(items: T[], W: Um, H: Um, gap: Um, algo: 'guillotine' | 'maxrects', rotate: boolean): { bins: Bin[]; un: T[] } {
  const bins: Bin[] = [], un: T[] = [], tight = algo === 'maxrects';
  const better = (c: Candidate, b: Candidate | null) => !b || c.s1 < b.s1 || (c.s1 === b.s1 && c.s2 < b.s2);
  const find = (b: Bin, it: T): Candidate | null => {
    const iw = it.w + gap, ih = it.h + gap; let best: Candidate | null = null;
    b.free.forEach((f, i) => (rotate ? [false, true] : [false]).forEach(r => {
      const w = r ? ih : iw, h = r ? iw : ih;
      if (w > f.w + 2 || h > f.h + 2) return;
      const c = { i, f, w, h, r, s1: tight ? Math.min(f.w - w, f.h - h) : f.w * f.h - w * h, s2: tight ? Math.max(f.w - w, f.h - h) : Math.min(f.w - w, f.h - h) };
      if (better(c, best)) best = c;
    }));
    return best;
  };
  const commit = (b: Bin, { i, f, w, h, r }: Candidate, it: T) => {
    b.items.push({ id: it.id, x: f.x, y: f.y, w: w - gap, h: h - gap, rot: r });
    if (tight) {
      const u = { x: f.x, y: f.y, w, h }, out: Box[] = [];
      for (const fr of b.free) {
        if (u.x >= fr.x + fr.w || u.x + u.w <= fr.x || u.y >= fr.y + fr.h || u.y + u.h <= fr.y) { out.push(fr); continue; }
        if (u.x > fr.x) out.push({ x: fr.x, y: fr.y, w: u.x - fr.x, h: fr.h });
        if (u.x + u.w < fr.x + fr.w) out.push({ x: u.x + u.w, y: fr.y, w: fr.x + fr.w - u.x - u.w, h: fr.h });
        if (u.y > fr.y) out.push({ x: fr.x, y: fr.y, w: fr.w, h: u.y - fr.y });
        if (u.y + u.h < fr.y + fr.h) out.push({ x: fr.x, y: u.y + u.h, w: fr.w, h: fr.y + fr.h - u.y - u.h });
      }
      const inside = (a: Box, c: Box) => a.x >= c.x && a.y >= c.y && a.x + a.w <= c.x + c.w && a.y + a.h <= c.y + c.h;
      b.free = out.filter((a, k) => !out.some((c, j) => j !== k && inside(a, c) && (!inside(c, a) || j < k)));
    } else {
      b.free.splice(i, 1);
      const rw = f.w - w, bh = f.h - h;
      const parts = rw < bh ? [{ x: f.x + w, y: f.y, w: rw, h }, { x: f.x, y: f.y + h, w: f.w, h: bh }] : [{ x: f.x + w, y: f.y, w: rw, h: f.h }, { x: f.x, y: f.y + h, w, h: bh }];
      for (const p of parts) if (p.w > 0 && p.h > 0) b.free.push(p);
    }
  };
  for (const it of items) {
    let best: Candidate | null = null, bin: Bin | null = null;
    for (const b of bins) { const c = find(b, it); if (c && better(c, best)) { best = c; bin = b; } }
    if (!best) { const b: Bin = { free: [{ x: 0, y: 0, w: W + gap, h: H + gap }], items: [] }, c = find(b, it); if (c) { bins.push(b); best = c; bin = b; } }
    if (best && bin) commit(bin, best, it); else un.push(it);
  }
  return { bins, un };
}

const STEP = inch(0.125);
const ORDERS: ((p: Item, q: Item) => number)[] = [
  (p, q) => q.w * q.h - p.w * p.h, (p, q) => Math.max(q.w, q.h) - Math.max(p.w, p.h), (p, q) => q.h - p.h, (p, q) => q.w - p.w, (p, q) => q.w + q.h - (p.w + p.h)
];

export interface SizedPrint extends Item { w0: Um; h0: Um; s: number; lock: boolean; over: boolean; std: boolean; unplaced?: boolean }
export interface ArrangeSheet { W: Um; H: Um; items: PackedItem[] }
export interface ArrangeResult {
  sheets: ArrangeSheet[]; un: SizedPrint[]; used: number; n: number; src: string; m: Margins; info: Record<string, SizedPrint>;
  reached: boolean; scale?: number; runs: number; orders: number;
}

export function arrange(cx: Ctx, A: ArrangeSettings): ArrangeResult {
  const { catalog } = cx, M = catalog.media[A.media] ?? catalog.media.letter, roll = !!M.roll, P = catalog.papers[A.paper];
  const isRoll = (f: string) => !!catalog.feeders[f]?.roll;
  const src = (roll ? cx.printer.feeders.find(isRoll) ?? 'roll' : P?.feeds.find(f => !isRoll(f) && cx.printer.feeders.includes(f) && feederTakes(catalog, f, A.media)) ?? P?.feeds.find(f => !isRoll(f))) ?? cx.printer.feeders[0];
  const sm = feederMargin(catalog, src);
  const m = { t: Math.max(A.margin, sm.t), b: Math.max(A.margin, sm.b), l: Math.max(A.margin, sm.l), r: Math.max(A.margin, sm.r) };
  const W = M.w, H = roll ? inch(60) : M.h!, bw = W - m.l - m.r, bh = H - m.t - m.b;
  const base = A.sel.filter(id => cx.photos[id]).map(id => {
    const im = cx.photos[id], k: PrintSizeId = A.mode === 'own' ? A.own[id] ?? im.own ?? '5x7' : A.size, [a, b] = PSIZES[k], land = im.px[0] >= im.px[1];
    return { id, w0: inch(land ? b : a), h0: inch(land ? a : b), lock: !!A.lock[id] };
  });
  type Base = (typeof base)[number];
  const capOf = (b: Base) => Math.min(1, Math.max(Math.min(bw / b.w0, bh / b.h0), A.rotate ? Math.min(bw / b.h0, bh / b.w0) : 0));
  const snap = (b: Base, w: Um, h: Um) => {
    const asp = b.w0 / b.h0; let best: { w: Um; h: Um } | null = null;
    for (const k of PSIZE_IDS) {
      const [p, q] = PSIZES[k], sw = inch(asp >= 1 ? q : p), sh = inch(asp >= 1 ? p : q);
      if (sw <= w + 2 && sh <= h + 2 && Math.abs(sw / sh - asp) / asp <= 0.12 && (!best || sw * sh > best.w * best.h)) best = { w: sw, h: sh };
    }
    return best;
  };
  const sized = (f: (b: Base) => number): SizedPrint[] => base.map(b => {
    const cap = capOf(b), over = cap < 0.999; let s = b.lock ? 1 : f(b);
    if (over && A.shrinkBig && !b.lock) s = Math.min(s, Math.floor(cap * 200) / 200);
    let w = b.w0, h = b.h0, std = true;
    if (s < 0.999) {
      w = Math.max(STEP, Math.round((b.w0 * s) / STEP) * STEP); h = Math.max(STEP, Math.round((b.h0 * s) / STEP) * STEP);
      if (A.standard) { const sn = snap(b, w, h); if (sn) { w = sn.w; h = sn.h; } else std = false; }
    }
    return { id: b.id, w, h, w0: b.w0, h0: b.h0, s: w / b.w0, lock: b.lock, over, std };
  });
  let runs = 0;
  type Run = { bins: Bin[]; un: SizedPrint[]; last: number; items: SizedPrint[]; scale?: number };
  const run = (items: SizedPrint[]): Run => {
    runs++; let best: Run | null = null;
    for (const f of A.keep ? [null] : ORDERS) {
      const res = pack(f ? items.slice().sort(f) : items, bw, bh, A.gap, A.algo, A.rotate);
      const last = res.bins.length ? res.bins[res.bins.length - 1].items.reduce((s, i) => s + i.w * i.h, 0) : 0;
      if (!best || res.un.length < best.un.length || (res.un.length === best.un.length && (res.bins.length < best.bins.length || (res.bins.length === best.bins.length && last < best.last)))) best = { ...res, last, items };
    }
    return best!;
  };
  const ok = (x: Run) => !x.un.length && x.bins.length <= A.target;
  let r: Run, kept: Run | null = null;
  const keep = (x: Run) => { if (!kept || x.un.length < kept.un.length || (x.un.length === kept.un.length && x.bins.length < kept.bins.length)) kept = x; };
  if (A.fit !== 'sheets') r = run(sized(() => 1));
  else if (A.method === 'even') {
    for (let s = 1; ; s = Math.round((s - 0.01) * 100) / 100) { const at = s; r = run(sized(() => at)); r.scale = s; keep(r); if (ok(r) || s <= A.minScale + 1e-9) break; }
  } else {
    const free = base.filter(b => !b.lock), mx = free.length ? Math.max(...free.map(b => Math.max(b.w0, b.h0))) : 0;
    for (let cap = mx; ; cap -= inch(0.25)) { const at = cap; r = run(sized(b => Math.max(A.minScale, Math.min(1, at / Math.max(b.w0, b.h0))))); keep(r); if (ok(r) || cap <= mx * A.minScale || cap <= inch(1)) break; }
  }
  if (A.fit === 'sheets' && !ok(r) && kept) r = kept;
  const info: Record<string, SizedPrint> = {};
  for (const i of r.items) info[i.id] = i;
  for (const u of r.un) if (info[u.id]) info[u.id].unplaced = true;
  const sheets = r.bins.map(b => {
    const used = Math.max(...b.items.map(i => i.y + i.h)), length = roll ? used + m.t + m.b : H;
    return { W, H: length, items: b.items.map(i => ({ id: i.id, x: i.x + m.l, y: i.y + m.t, w: i.w, h: i.h, s: info[i.id].s, lock: info[i.id].lock })) };
  });
  const area = r.items.filter(i => !i.unplaced).reduce((s, i) => s + i.w * i.h, 0), paperArea = sheets.reduce((s, b) => s + b.W * b.H, 0);
  return { sheets, un: r.un, used: paperArea ? area / paperArea : 0, n: base.length, src, m, info, reached: A.fit !== 'sheets' || ok(r), scale: r.scale, runs, orders: A.keep ? 1 : ORDERS.length };
}
