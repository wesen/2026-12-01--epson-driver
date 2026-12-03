/**
 * The prototype's made-up data. Only the Demo workspace uses it.
 * Printers, papers, lots, ink levels and photos here are not real.
 */
import { BW_DEFAULT, MEDIA, arrangeDefaults, grid, newSheet } from './catalog';
import type { Adjustment, ArrangeSettings, Catalog, ColorSettings, Edition, Feeder, HistoryRecord, Ink, Lot, OutputSettings, Paper, Photo, Preset, PresetData, Printer, PrintSizeId, Sheet, StripSettings } from './types';
import { DAY, inch } from './units';

const margins = (t: number, b: number, l: number, r: number) => ({ t: inch(t), b: inch(b), l: inch(l), r: inch(r) });
const ink = (yellow: number): Ink[] => ([['PK', '#151515', 72], ['MK', '#404040', 55], ['C', '#00a3e0', 64], ['VM', '#d6006f', 48], ['Y', '#f5d000', yellow], ['LC', '#7fd3f0', 70], ['VLM', '#f08fc0', 58], ['GY', '#8a8a8a', 81], ['LGY', '#c4c4c4', 77], ['V', '#6b4fbb', 66]] as [string, string, number][])
  .map(([name, color, level]) => ({ name, color, level }));
const P700W = [3.5, 4, 5, 8, 8.27, 8.5, 10, 11, 11.69, 13];

/** Numbers that the demo's invented ICC profiles are made from. */
export const DEMO_PAPER_LOOK: Record<string, { white: [number, number, number]; dmax: [number, number, number]; gamut: number }> = {
  rag: { white: [244, 240, 230], dmax: [46, 43, 45], gamut: 0.72 }, luster: { white: [248, 249, 251], dmax: [16, 16, 18], gamut: 0.95 },
  velvet: { white: [247, 246, 241], dmax: [42, 40, 42], gamut: 0.78 }, baryta: { white: [246, 243, 236], dmax: [13, 13, 15], gamut: 0.92 },
  canvas: { white: [242, 239, 232], dmax: [30, 30, 32], gamut: 0.84 }
};
/** Profile names from the prototype. null: none installed. */
export const DEMO_PROFILE_NAMES: Record<string, Record<string, string | null>> = {
  rag: { p900: 'SC-P900 Photo Rag 308 MK', p700: 'SC-P700 Photo Rag 308 MK' }, luster: { p900: 'SC-P900 Premium Luster PK', p700: 'SC-P700 Premium Luster PK' },
  velvet: { p900: 'SC-P900 Velvet Fine Art MK', p700: 'SC-P700 Velvet Fine Art MK' }, baryta: { p900: 'Canson BPII SC-P900 PK', p700: null },
  canvas: { p900: 'SC-P900 Canvas Satin PK', p700: 'SC-P700 Canvas Satin PK' }
};

export function demoCatalog(): Catalog {
  const feeders: Feeder[] = [
    { id: 'sheet', name: 'Sheet feeder', margin: margins(0.12, 0.12, 0.12, 0.12) }, { id: 'rear', name: 'Rear fine art feeder', margin: margins(0.12, 0.56, 0.12, 0.12) },
    { id: 'roll', name: 'Roll', margin: margins(0.12, 0.12, 0.12, 0.12), roll: true }
  ];
  const printer = (id: string, name: string, w: number, bw: number[], yellow: number): Printer =>
    ({ id, name, route: { kind: 'none' }, maxW: inch(w), borderlessWidths: bw.map(inch), feeders: ['sheet', 'rear', 'roll'], abw: false, demo: true, demoInk: ink(yellow) });
  const paper = (id: string, name: string, short: string, surface: string, black: string, oba: boolean, borderless: boolean, feeds: string[], sizes: string[], platen: string, dry: number): Paper =>
    ({ id, name, short, surface, black, oba, borderless, feeds, sizes, platen, dry, profiles: {}, demo: true });
  const printers = [printer('p900', 'SureColor P900', 17, [...P700W, 16, 16.54, 17], 12), printer('p700', 'SureColor P700', 13, P700W, 46)];
  const papers = [
    paper('rag', 'Hahnemühle Photo Rag 308', 'Photo Rag 308', 'Matte', 'MK', false, false, ['rear'], ['letter', 'a4', '13x19', '17x22', 'roll17'], 'Wide', 2),
    paper('luster', 'Epson Premium Luster', 'Premium Luster', 'Luster', 'PK', true, true, ['sheet', 'rear'], ['4x6', '5x7', '8x10', 'letter', '11x14', '13x19', '17x22', 'roll13', 'roll17'], 'Standard', 0),
    paper('velvet', 'Epson Velvet Fine Art', 'Velvet Fine Art', 'Matte', 'MK', true, true, ['rear'], ['letter', '13x19', '17x22'], 'Wide', 1),
    paper('baryta', 'Canson Baryta Photographique II', 'Baryta Photographique', 'Baryta', 'PK', false, false, ['rear'], ['letter', 'a4', '13x19', '17x22'], 'Wide', 3),
    paper('canvas', 'Epson Exhibition Canvas Satin', 'Canvas Satin', 'Canvas', 'PK', true, false, ['roll'], ['roll13', 'roll17'], 'Wider', 5)
  ];
  const by = <T extends { id: string }>(l: T[]) => Object.fromEntries(l.map(x => [x.id, x]));
  return { feeders: by(feeders), printers: by(printers), papers: by(papers), media: { ...MEDIA } };
}

export interface PaintSpec {
  sky?: [string, string]; sun?: [number, number, number, string]; ridges?: [string, number, number, number, number, number?][]; water?: [string, string, number];
  trees?: [string, number]; fog?: number; stars?: number; flowers?: [string, number]; salt?: number; rock?: [string, string];
}
export const DEMO_PAINT: Record<string, PaintSpec> = {
  dusk: { sky: ['#f4c58f', '#df7a5c'], sun: [0.68, 0.34, 0.05, '#fff0c9'], ridges: [['#b26f7d', 0.6, 0.09, 1.7, 11], ['#7a4a69', 0.72, 0.08, 2.3, 23], ['#3b2b45', 0.86, 0.05, 1.2, 37, 1]] },
  coast: { sky: ['#22325a', '#93b3d1'], sun: [0.25, 0.4, 0.018, '#f3f1e6'], ridges: [['#2c3d5d', 0.56, 0.05, 1.1, 5, 1]], water: ['#56759a', '#16213a', 0.6] },
  dune: { sky: ['#f6d8a8', '#f1b273'], ridges: [['#e2a061', 0.58, 0.07, 1, 7, 1], ['#c47b3f', 0.72, 0.08, 0.8, 13, 1], ['#8e4a24', 0.88, 0.06, 1.1, 19, 1]] },
  mist: { sky: ['#dfe5dc', '#b9c7b6'], ridges: [['#9fb09b', 0.62, 0.05, 1.4, 3, 1], ['#71866f', 0.74, 0.05, 1.9, 9, 1]], trees: ['#2f4434', 0.8], fog: 0.3 },
  night: { sky: ['#0b1022', '#2d3c66'], sun: [0.72, 0.3, 0.025, '#efe9d2'], stars: 1, ridges: [['#18213d', 0.55, 0.07, 1.3, 29]], water: ['#1f2b4b', '#090e1b', 0.58] },
  poppy: { sky: ['#b9d4ea', '#eef2f2'], ridges: [['#8aa65a', 0.55, 0.03, 1, 5, 1], ['#5f7f33', 0.64, 0.02, 1, 8, 1]], flowers: ['#e3231a', 0.6] },
  harbor: { sky: ['#a9b2b8', '#d4d9db'], ridges: [['#8e989e', 0.6, 0.02, 1, 4, 1]], water: ['#b5bdc1', '#7e898f', 0.62], fog: 0.22 },
  granite: { rock: ['#a29d95', '#55514c'] },
  salt: { sky: ['#9cc3e4', '#e3eef5'], ridges: [['#c9cfd6', 0.52, 0.012, 1, 6, 1]], salt: 1 },
  pine: { sky: ['#f3e3c4', '#c8d9d6'], ridges: [['#6f8a78', 0.5, 0.06, 1.2, 14], ['#3f5c49', 0.66, 0.07, 1.8, 21]], trees: ['#1f3527', 0.8] },
  glacier: { sky: ['#6fb0e6', '#d5ebf7'], ridges: [['#eaf4f9', 0.5, 0.08, 1.2, 31], ['#2fa6dc', 0.7, 0.06, 1.6, 17, 1], ['#126a9a', 0.84, 0.04, 1.1, 41, 1]] },
  canyon: { sky: ['#6fb3ea', '#f2d7b0'], ridges: [['#e8521f', 0.42, 0.12, 1.4, 7], ['#c8380f', 0.6, 0.12, 1.9, 15], ['#7a2410', 0.82, 0.1, 1.2, 27]] }
};
const PHOTOS: [string, string, [number, number], PrintSizeId][] = [
  ['dusk', 'Dusk ridge', [6000, 4000], '8x12'], ['coast', 'Blue hour coast', [6000, 4000], '8x12'], ['dune', 'Dune line', [6000, 4000], '11x14'], ['mist', 'Forest mist', [6000, 4000], '8x10'],
  ['night', 'Night lake', [7200, 2400], 'pano'], ['poppy', 'Poppy field', [6000, 4000], '5x7'], ['harbor', 'Harbor fog', [2400, 1600], '12x18'], ['granite', 'Granite wall', [4000, 5000], '8x10'],
  ['salt', 'Salt flats', [6000, 4000], '5x7'], ['pine', 'Pine ridge', [4000, 6000], '5x7'], ['glacier', 'Glacier tongue', [6000, 4000], '8x12'], ['canyon', 'Red canyon', [4000, 6000], '8x10']
];
export const demoPhotos = (): Photo[] => PHOTOS.map(([id, name, px, own]) => ({ id, name, px, own, path: null, space: 'sRGB', demo: true }));
export const DEMO_ORDER = PHOTOS.map(p => p[0]);

const color = (mode: ColorSettings['mode'], intent: ColorSettings['intent']): ColorSettings => ({ mode, intent, bpc: true, bw: BW_DEFAULT });
const out = (quality: OutputSettings['quality'], sharpen: OutputSettings['sharpen']): OutputSettings => ({ quality, ppi: 360, sharpen });
const sheet = (o: Partial<Sheet> = {}) => newSheet({ paper: 'rag', media: '13x19', source: 'rear', layout: grid(2, 1, 1, 0.5), cells: [null, null], color: color('app', 'rel'), out: out('max', 'standard'), ...o });
const contact = () => grid(4, 3, 0.4, 0.2, { fit: 'fill', captions: true, cropMarks: false });

export function demoPresets(now: number): Preset[] {
  const p = (id: string, name: string, groups: ('paper' | 'layout' | 'color' | 'output')[], data: PresetData, versions: [number, number, string][]): Preset => ({
    id, name, builtin: true, v: versions[versions.length - 1][0], data, groups: { paper: groups.includes('paper'), layout: groups.includes('layout'), color: groups.includes('color'), output: groups.includes('output') },
    versions: versions.map(([v, days, note]) => ({ v, t: now - days * DAY, note, data }))
  });
  const all = ['paper', 'layout', 'color', 'output'] as ('paper' | 'layout' | 'color' | 'output')[];
  return [
    p('pfa', 'Fine art · 13×19 Photo Rag', all, { paper: { paper: 'rag', media: '13x19', source: 'rear', orient: 'portrait', borderless: false }, layout: grid(2, 1, 1, 0.5), color: color('app', 'rel'), output: out('max', 'standard') },
      [[1, 112, 'Created from sheet settings'], [2, 61, 'Drying time raised after scuffing'], [3, 18, 'Profile updated to the paper maker’s new release']]),
    p('pproof', 'Proofs · Letter Luster contact sheet', all, { paper: { paper: 'luster', media: 'letter', source: 'sheet', orient: 'portrait', borderless: false }, layout: contact(), color: color('driver', 'per'), output: out('high', 'low') }, [[5, 31, 'Captions on']]),
    p('pcanvas', 'Canvas · 17 in roll panorama', all, { paper: { paper: 'canvas', media: 'roll17', source: 'roll', orient: 'portrait', borderless: false }, layout: grid(1, 1, 1.5, 0, { cropMarks: false }), color: color('app', 'per'), output: out('high', 'high') }, [[1, 18, 'Created from sheet settings']]),
    p('pbl', 'Borderless 8×10 Luster', ['paper', 'layout'], { paper: { paper: 'luster', media: '8x10', source: 'sheet', orient: 'portrait', borderless: true }, layout: grid(1, 1, 0, 0, { fit: 'fill', cropMarks: false }) }, [[2, 9, 'Layout group added']])
  ];
}
export const demoSheets = (): Sheet[] => [
  sheet({ cells: ['dusk', 'dune'], preset: { id: 'pfa', v: 3 } }),
  sheet({ paper: 'luster', media: 'letter', source: 'sheet', layout: grid(2, 2, 0.5, 0.25, { fit: 'fill' }), cells: ['coast', 'mist', 'salt', 'glacier'] }),
  sheet({ paper: 'luster', media: 'letter', source: 'sheet', layout: contact(), cells: DEMO_ORDER.slice(0, 12), preset: { id: 'pproof', v: 5 }, color: color('driver', 'per'), out: out('high', 'low') }),
  sheet({ paper: 'baryta', layout: grid(1, 1, 1.25, 0), cells: ['canyon'] })
];
export const demoLots = (): Record<string, Lot> => ({
  rag: { lot: '7B1124', left: 18, unit: 'sheets' }, luster: { lot: '3A0402', left: 44, unit: 'sheets' }, velvet: { lot: '2C0811', left: 9, unit: 'sheets' },
  baryta: { lot: 'B21-0417', left: 12, unit: 'sheets' }, canvas: { lot: '5C0711', left: 38, unit: 'ft' }
});
export const demoAdjustments = (): Record<string, Adjustment[]> => ({ dusk: [{ op: 'light', v: 5, from: 'TS-0003' }] });
export const demoEditions = (): Record<string, Edition> => ({ dusk: { of: 25, used: [1, 2], released: [] }, dune: { of: 25, used: [1], released: [] } });
export const demoArrange = (): ArrangeSettings => ({
  ...arrangeDefaults('rag', '13x19'), sel: ['dusk', 'coast', 'dune', 'mist', 'poppy', 'granite', 'salt', 'pine', 'glacier', 'canyon', 'harbor', 'night'],
  fit: 'sheets', target: 4, lock: { dune: true }
});
export const demoStrip = (): StripSettings => ({ img: 'dusk', region: 'detail', rect: { x: 0.55, y: 0.16, w: 0.34, h: 0.34 }, a: { op: 'light', step: 5, count: 5 }, b: { op: 'none', step: 5, count: 3 }, media: 'letter', blind: false, shape: 'fit', size: 'max', font: 0 });

export function demoHistory(now: number): HistoryRecord[] {
  const names = Object.fromEntries(PHOTOS.map(p => [p[0], p[1]])), papers = demoCatalog().papers, HOUR = 36e5;
  const one = grid(1, 1, 1.25, 0);
  const make = (id: string, t: number, sh: Sheet, imgs: { id: string; adj?: Adjustment[] }[], o: Partial<HistoryRecord>): HistoryRecord => ({
    id, t, kind: 'print', printer: 'p900', printerName: 'SureColor P900', status: 'kept', reason: '', notes: '', sheet: sh, paperName: papers[sh.paper].name,
    imgs: imgs.map(i => ({ id: i.id, name: names[i.id], adj: i.adj ?? [] })), lot: '', preset: null, edition: null,
    profile: sh.color.mode === 'app' ? DEMO_PROFILE_NAMES[sh.paper].p900! : 'Printer driver, automatic', profileId: null,
    job: { route: 'record', state: 'done', message: 'Demo record', copies: 1 }, thumb: '', demo: true, ...o
  });
  const fa = (v: number) => ({ id: 'pfa', name: 'Fine art · 13×19 Photo Rag', v }), dusk5 = [{ op: 'light' as const, v: 5, from: 'TS-0003' }];
  const land = (cells: string[]) => sheet({ orient: 'landscape', layout: one, cells });
  return [
    make('PS-0007', now - 18 * DAY, land(['dusk']), [{ id: 'dusk' }], { lot: '7A0913', preset: fa(2), edition: [{ img: 'dusk', n: 1, of: 25 }], notes: 'First of the edition. A touch dark under gallery light.' }),
    make('PS-0008', now - 4 * DAY, land(['dune']), [{ id: 'dune' }], { lot: '7B1124', preset: fa(3), edition: [{ img: 'dune', n: 1, of: 25 }], notes: 'Signed and sleeved.' }),
    make('PS-0009', now - 2 * DAY, sheet({ paper: 'luster', media: 'letter', source: 'sheet', layout: contact(), cells: DEMO_ORDER.slice(0, 12), color: color('driver', 'per'), out: out('high', 'low') }), DEMO_ORDER.slice(0, 12).map(id => ({ id })), { status: 'proof', lot: '3A0402', preset: { id: 'pproof', name: 'Proofs · Letter Luster contact sheet', v: 5 }, notes: 'Contact sheet for picking the edition.' }),
    make('TS-0003', now - 3 * HOUR, sheet({ media: 'letter', orient: 'landscape', cells: [] }), [{ id: 'dusk' }], { kind: 'strip', status: 'test', lot: '7B1124', strip: { op: 'Brightness', step: 5, count: 5, region: 'detail', pick: 'B +5', setup: demoStrip() }, notes: 'Judged under the gallery track lights after 15 minutes.' }),
    make('PS-0010', now - 2.5 * HOUR, land(['dusk']), [{ id: 'dusk', adj: dusk5 }], { status: 'rejected', reason: 'Head strike', lot: '7B1124', preset: fa(3), notes: 'Scuff on the lower edge. Sheet had curled.' }),
    make('PS-0011', now - 2 * HOUR, land(['dusk']), [{ id: 'dusk', adj: dusk5 }], { lot: '7B1124', preset: fa(3), edition: [{ img: 'dusk', n: 2, of: 25 }], notes: 'Matches the strip pick.' }),
    make('PS-0012', now - 20 * DAY, sheet({ paper: 'canvas', media: 'roll17', source: 'roll', rollLen: inch(9), layout: grid(1, 1, 1.5, 0, { cropMarks: false }), cells: ['night'], color: color('app', 'per') }), [{ id: 'night' }], { lot: '5C0711', preset: { id: 'pcanvas', name: 'Canvas · 17 in roll panorama', v: 1 }, notes: 'Wrapped by the framer.' })
  ].sort((a, b) => b.t - a.t);
}
