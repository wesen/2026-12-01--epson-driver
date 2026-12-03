import { describe, expect, it } from 'vitest';
import { CAPTION_PT, grid, newSheet } from '@shared/catalog';
import { demoCatalog, demoPhotos, demoSheets, demoStrip } from '@shared/demo';
import { feederMargin, layoutOf, type Ctx } from '@shared/geometry';
import { captions, stripPage } from '@shared/page';
import { movedRect, sizedRect, stripLayout, stripSource } from '@shared/strip';
import type { Box, StripSettings } from '@shared/types';
import { inch, PT, rng, textWidth } from '@shared/units';
import { loadPrototype } from './prototype';

const catalog = demoCatalog(), photos = Object.fromEntries(demoPhotos().map(p => [p.id, p])), cx: Ctx = { catalog, printer: catalog.printers.p900, photos, units: 'in' };
/** The same with the ET-8550’s margins. The demo printer’s rear feeder needs 0.56 in at the bottom. */
const small: Ctx = { ...cx, catalog: { ...catalog, feeders: Object.fromEntries(Object.entries(catalog.feeders).map(([k, f]) => [k, { ...f, margin: { t: 3000, b: 3000, l: 3000, r: 3000 } }])) } };
const sheets = demoSheets(), ids = Object.keys(photos), proto = loadPrototype(); proto.S.sheets = JSON.parse(JSON.stringify(sheets));
const r = rng(11), pick = <T,>(l: readonly T[]) => l[Math.floor(r() * l.length)];
const random = (): StripSettings => {
  const two = r() < 0.5, w = 0.1 + r() * 0.5, h = 0.1 + r() * 0.5;
  return { ...demoStrip(), img: pick(ids), region: pick(['detail', 'detail', 'whole'] as const), a: { op: 'light', step: 1 + Math.floor(r() * 20), count: two ? pick([3, 5]) : pick([3, 5, 7, 9]) }, b: { op: two ? pick(['temp', 'sat'] as const) : 'none', step: 13, count: pick([3, 5]) },
    media: pick(['4x6', '5x7', 'letter', '13x19']), blind: r() < 0.3, shape: pick(['fit', 'free'] as const), size: pick(['max', 'final'] as const), font: pick([0, 0, 4, 7, 16]), rect: { x: r() * (1 - w), y: r() * (1 - h), w, h } };
};
const apart = (a: Box, b: Box) => a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1;
/** The box that a text takes. Texts are drawn narrower when they are too wide. */
const textBox = (t: { text: string; x: number; y: number; w: number; size: number; align: string }): Box => { const w = Math.min(t.w, textWidth(t.text, t.size)); return { x: t.align === 'center' ? t.x + (t.w - w) / 2 : t.x, y: t.y - t.size / 2, w, h: t.size }; };

describe('test strips on paper', () => {
  it('random strips stay on the paper, and no patch or text covers another', () => {
    for (let i = 0; i < 600; i++) {
      const T = random(), page = stripPage(cx, T, sheets, {}, 'TS-0001 · Some photo, detail · Brightness steps of 7 × Warmth steps of 13 · Matte · driver color · 12/3/2026', sheets[0])!, m = feederMargin(catalog, stripSource(catalog, cx.printer, T, sheets[0]));
      const all: Box[] = [...page.items, ...page.texts.map(textBox)];
      for (const b of all) { expect(b.x).toBeGreaterThanOrEqual(m.l - 1); expect(b.y).toBeGreaterThanOrEqual(m.t - 1); expect(b.x + b.w).toBeLessThanOrEqual(page.W - m.r + 1); expect(b.y + b.h).toBeLessThanOrEqual(page.H - m.b + 1); }
      all.forEach((a, k) => { for (const b of all.slice(k + 1)) expect(apart(a, b), JSON.stringify([T, a, b])).toBe(true); });
      for (const t of page.texts) expect(textWidth(t.text, t.size)).toBeLessThanOrEqual(t.w * 1.001);
    }
  });
  it('a patch keeps the proportions of the photo', () => {
    for (let i = 0; i < 300; i++) {
      const T = random(), lo = stripLayout(cx, T, sheets)!, [pw, ph] = photos[T.img!].px, p = lo.patches[0];
      expect(p.w / p.h).toBeCloseTo((lo.region.w * pw) / (lo.region.h * ph), 4);
      for (const k of ['x', 'y'] as const) { expect(lo.region[k]).toBeGreaterThanOrEqual(0); expect(lo.region[k] + lo.region[k === 'x' ? 'w' : 'h']).toBeLessThanOrEqual(1.0000001); }
      if (T.size === 'final') expect(lo.scale).toBeLessThanOrEqual(1.0000001);
    }
  });
  it('patches are never smaller than in the prototype', () => {
    for (let i = 0; i < 300; i++) {
      const T = { ...random(), font: 0, size: 'max' as const }; proto.S.st = JSON.parse(JSON.stringify(T));
      const theirs = proto.stripLayout(); if (theirs.scale <= 0.05) continue;      // there the prototype's patches leave the page
      const a = stripLayout(small, T, sheets)!.patches[0], b = theirs.patches[0];
      expect(a.w * a.h, JSON.stringify(T)).toBeGreaterThanOrEqual(b.w * b.h * 0.999);
    }
  });
  it('one variable: tall strips next to each other that fill a 4x6', () => {
    const lo = stripLayout(small, { ...demoStrip(), media: '4x6' }, sheets)!, p = lo.patches;
    expect(new Set(p.map(x => x.y)).size).toBe(1); expect(p[0].h).toBeGreaterThan(2.5 * p[0].w);
    expect(p.reduce((s, x) => s + x.w * x.h, 0) / (lo.W * lo.H)).toBeGreaterThan(0.75);
    expect(p[4].x + p[4].w - p[0].x).toBeGreaterThan(inch(5.6)); expect(p[0].h).toBeGreaterThan(inch(3.4));
  });
  it('two variables: the values are at the edges, and 25 patches fill most of a 4x6', () => {
    const T: StripSettings = { ...demoStrip(), media: '4x6', a: { op: 'light', step: 7, count: 5 }, b: { op: 'temp', step: 13, count: 5 } }, lo = stripLayout(small, T, sheets)!;
    expect(lo.texts.map(t => t.text)).toEqual(['B −14', 'B −7', 'B 0', 'B +7', 'B +14', ...['−26', '−13', '0', '+13', '+26'].flatMap(v => ['Warm', v])]);
    expect(lo.patches.reduce((s, x) => s + x.w * x.h, 0) / (lo.W * lo.H)).toBeGreaterThan(0.65);
    expect(Math.max(...lo.texts.map(t => t.size / PT))).toBeLessThanOrEqual(7);
  });
  it('a blind test shows letters, and its values only when asked', () => {
    const T: StripSettings = { ...demoStrip(), blind: true, b: { op: 'temp', step: 13, count: 3 } };
    expect(stripLayout(cx, T, sheets)!.texts.map(t => t.text)).toEqual([...'ABCDEFGHIJKLMNO']);
    expect(stripLayout(cx, T, sheets, sheets[0], true)!.texts.map(t => t.text)).toContain('Current');
  });
  it('the text has the chosen size if there is room', () => {
    for (const font of [4, 6, 9]) expect(stripLayout(cx, { ...demoStrip(), font }, sheets)!.texts[0].size).toBeCloseTo(font * PT);
  });
  it('moving and resizing the box', () => {
    for (let i = 0; i < 300; i++) {
      const T: StripSettings = { ...random(), region: 'detail' }, a = stripLayout(cx, T, sheets)!.region, moved = stripLayout(cx, { ...T, rect: movedRect(T, a, 0.1, -0.05) }, sheets)!.region;
      expect(moved.w).toBeCloseTo(a.w, 6); expect(moved.x).toBeCloseTo(Math.min(1 - a.w, a.x + 0.1), 6); expect(moved.y).toBeCloseTo(Math.max(0, Math.min(1 - a.h, a.y - 0.05)), 6);
      if (T.shape === 'fit' && T.size === 'final') continue;
      const want = sizedRect(T, a, -0.04, -0.04), got = stripLayout(cx, { ...T, rect: want }, sheets)!.region;
      if (T.shape === 'fit') expect(got.w / got.h).toBeCloseTo(a.w / a.h, 5);
      expect(got.x).toBeCloseTo(want.x, 5); expect(got.y).toBeCloseTo(want.y, 5);
    }
  });
});

describe('captions', () => {
  const sh = (captionPt?: number) => newSheet({ paper: 'baryta', media: 'letter', source: 'sheet', layout: grid(2, 2, 0.5, 0.2, { captions: true, ...(captionPt ? { captionPt } : {}) }), cells: ids.slice(0, 4) });
  it('have the chosen size, and older sheets get the usual one', () => {
    for (const pt of [undefined, 4, 9, 14]) { const s = sh(pt); for (const t of captions(cx, layoutOf(cx, s))) expect(t.size).toBeCloseTo((pt ?? CAPTION_PT) * PT, 0); }
  });
  it('get smaller instead of wider than their cell', () => {
    const s = sh(20); s.layout = { ...s.layout, cols: 8, rows: 4 } as typeof s.layout;
    for (const t of captions(cx, layoutOf(cx, s))) expect(textWidth(t.text, t.size)).toBeLessThanOrEqual(t.w * 1.001);
  });
});
