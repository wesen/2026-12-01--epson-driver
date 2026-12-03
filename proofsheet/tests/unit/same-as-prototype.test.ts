import { describe, expect, it } from 'vitest';
import { applyAdjustments } from '@shared/adjust';
import { grid, newSheet, PSIZE_IDS } from '@shared/catalog';
import { checkSheet } from '@shared/checks';
import { demoArrange, demoCatalog, demoLots, demoPhotos, demoSheets, demoStrip } from '@shared/demo';
import { fitBox, layoutOf, ppiOf, type Ctx } from '@shared/geometry';
import { arrange, pack } from '@shared/pack';
import { stripLayout } from '@shared/strip';
import type { ArrangeSettings, Sheet } from '@shared/types';
import { inch, rng } from '@shared/units';
import { loadPrototype } from './prototype';

const proto = loadPrototype();
const catalog = demoCatalog();
const photos = Object.fromEntries(demoPhotos().map(p => [p.id, p]));
const cx = (printer = 'p900'): Ctx => ({ catalog, printer: catalog.printers[printer], photos, units: 'in' });
const r = rng(42), pick = <T,>(l: T[]) => l[Math.floor(r() * l.length)];
const ids = Object.keys(photos);

function randomSheet(): Sheet {
  const rows = 1 + Math.floor(r() * 5), cols = 1 + Math.floor(r() * 5);
  const media = pick(Object.keys(catalog.media));
  return newSheet({
    paper: pick(Object.keys(catalog.papers)), media, source: pick(['sheet', 'rear', 'roll']), orient: pick(['portrait', 'landscape']), borderless: r() < 0.3, rollLen: inch(5 + r() * 30),
    layout: grid(rows, cols, r(), r() * 0.5, { fit: pick(['fit', 'fill']), autoRotate: r() < 0.5 }),
    cells: Array.from({ length: rows * cols }, () => (r() < 0.2 ? null : pick(ids)))
  });
}
const strip = (o: any) => JSON.parse(JSON.stringify(o));

describe('same results as the prototype', () => {
  it('fitBox', () => {
    for (let i = 0; i < 2000; i++) {
      const px: [number, number] = [1 + Math.floor(r() * 9000), 1 + Math.floor(r() * 9000)], box = { x: r() * 1e5, y: r() * 1e5, w: 1 + r() * 4e5, h: 1 + r() * 4e5 };
      const fill = r() < 0.5, rot = r() < 0.5;
      expect(fitBox(px, box, fill, rot)).toEqual(proto.fitBox({ px }, box, fill, rot));
    }
  });
  it('layout and ppi of random sheets', () => {
    for (let i = 0; i < 800; i++) {
      const sh = randomSheet(), ours = layoutOf(cx(), sh), theirs = proto.layoutOf(strip(sh));
      expect(strip(ours)).toEqual(strip(theirs));
      ours.items.forEach((it, k) => expect(ppiOf(photos[it.id], it)).toBe(proto.ppiOf(theirs.items[k])));
    }
  });
  it('checks, apart from texts that changed on purpose', () => {
    proto.S.lots = demoLots();
    for (let i = 0; i < 400; i++) {
      const sh = randomSheet(); sh.color = { ...sh.color, mode: 'driver' }; proto.S.color.mgr = 'driver';
      const ours = checkSheet(cx(), sh, demoLots()).map(c => [c.level, c.text]);
      const theirs = proto.validate(strip(sh)).map(([l, t]: string[]) => [l, t.replace(' in this prototype', '')]);
      const seen = new Set<string>(), once = theirs.filter(([, t]: string[]) => !seen.has(t) && seen.add(t));
      expect(ours).toEqual(once);
    }
  });
  it('packing', () => {
    for (let i = 0; i < 300; i++) {
      const items = Array.from({ length: 1 + Math.floor(r() * 20) }, (_, k) => ({ id: 'i' + k, w: inch(1 + r() * 14), h: inch(1 + r() * 14) }));
      const args = [items, inch(12), inch(18), inch(r() * 0.5), pick(['guillotine', 'maxrects'] as const), r() < 0.5] as const;
      expect(strip(pack(...args))).toEqual(strip(proto.pack(...args)));
    }
  });
  it('arrange with random settings', () => {
    const go = (A: ArrangeSettings) => {
      proto.S.arr = strip(A);
      const ours = arrange(cx(), A), theirs = proto.arrangeResult();
      for (const k of ['sheets', 'used', 'n', 'm', 'reached', 'runs', 'orders', 'src'] as const) expect(strip(ours)[k], k).toEqual(strip(theirs)[k]);
      expect(ours.scale).toBe(theirs.scale);
      expect(ours.un.map(u => u.id)).toEqual(theirs.un.map((u: any) => u.id));
      for (const id of Object.keys(theirs.info)) { const { k: _k, ...t } = theirs.info[id]; expect(strip(ours.info[id])).toEqual(strip(t)); }
    };
    go(demoArrange());
    for (let i = 0; i < 120; i++) {
      const paper = pick(Object.keys(catalog.papers));
      go({
        ...demoArrange(), paper, media: pick(catalog.papers[paper].sizes), sel: ids.filter(() => r() < 0.7), own: Object.fromEntries(ids.filter(() => r() < 0.3).map(id => [id, pick(PSIZE_IDS)])),
        mode: pick(['own', 'fixed']), size: pick(PSIZE_IDS), gap: inch(pick([0, 0.125, 0.25, 0.5])), margin: inch(pick([0, 0.25, 0.5, 1])), rotate: r() < 0.5, keep: r() < 0.3,
        algo: pick(['guillotine', 'maxrects']), fit: pick(['sheets', 'asset']), target: 1 + Math.floor(r() * 6), minScale: pick([0.4, 0.7, 1]), method: pick(['even', 'biggest']),
        standard: r() < 0.5, shrinkBig: r() < 0.5, lock: Object.fromEntries(ids.filter(() => r() < 0.2).map(id => [id, true]))
      });
    }
  });
  it('test strips', () => {
    const sheets = demoSheets(); proto.S.sheets = strip(sheets);
    for (let i = 0; i < 300; i++) {
      const T = { ...demoStrip(), img: pick(ids), region: pick(['detail', 'whole'] as const), a: { op: pick(['light', 'temp'] as const), step: 1 + Math.floor(r() * 20), count: pick([3, 5, 7, 9]) },
        b: { op: pick(['none', 'sat', 'tint'] as const), step: 5, count: pick([3, 5]) }, media: pick(['4x6', '5x7', 'letter', '13x19']), blind: r() < 0.5, rect: { x: r() * 0.5, y: r() * 0.5, w: 0.1 + r() * 0.4, h: 0.1 + r() * 0.4 } };
      proto.S.st = strip(T);
      // Where the patches go changed on purpose (see strip.test.ts). Which patches, and in which order, did not.
      const what = (p: any) => [p.i, p.letter, p.lab ?? p.label, p.adj];
      expect(strip(stripLayout(cx(), T, sheets)!.patches.map(what))).toEqual(strip(proto.stripLayout().patches.map(what)));
    }
  });
  it('the five adjustments', () => {
    for (let i = 0; i < 60; i++) {
      const adj = (['light', 'contrast', 'temp', 'tint', 'sat'] as const).filter(() => r() < 0.6).map(op => ({ op, v: Math.round((r() - 0.5) * 60) }));
      const px = Uint8ClampedArray.from({ length: 400 }, (_, k) => (k % 4 === 3 ? 255 : Math.floor(r() * 256))), a = px.slice(), b = px.slice();
      applyAdjustments(a, adj); proto.process(b, 10, { adj });
      expect([...a]).toEqual([...b]);
    }
  });
});
