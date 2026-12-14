import type { AppSettings, ArrangeSettings, BwSettings, Catalog, ColorSettings, EpsonLevel, Feeder, GridLayout, Media, Op, OutputSettings, Paper, PrintSizeId, Printer, Sheet, StripSettings } from './types';
import { inch, type Um } from './units';

const even = (v: number) => ({ t: inch(v), b: inch(v), l: inch(v), r: inch(v) });

export const MEDIA: Record<string, Media> = Object.fromEntries(([
  ['4x6', '4 × 6 in', 4, 6], ['5x7', '5 × 7 in', 5, 7], ['8x10', '8 × 10 in', 8, 10], ['letter', 'Letter 8.5 × 11 in', 8.5, 11],
  ['a4', 'A4 210 × 297 mm', 0, 0], ['11x14', '11 × 14 in', 11, 14], ['13x19', 'Super B 13 × 19 in', 13, 19], ['17x22', '17 × 22 in', 17, 22],
  ['roll13', '13 in roll', 13, 0], ['roll17', '17 in roll', 17, 0]
] as [string, string, number, number][]).map(([id, label, w, h]) => [id,
  id === 'a4' ? { id, label, w: 210000, h: 297000 } : id.startsWith('roll') ? { id, label, w: inch(w), roll: true } : { id, label, w: inch(w), h: inch(h) }]));

export const PSIZES: Record<PrintSizeId, [number, number]> = {
  '3.5x5': [3.5, 5], '4x6': [4, 6], '5x7': [5, 7], '8x10': [8, 10], '8x12': [8, 12], '11x14': [11, 14], '12x18': [12, 18], pano: [5, 15]
};
export const PSIZE_IDS = Object.keys(PSIZES) as PrintSizeId[];
export const psLabel = (k: string) => (k === 'pano' ? 'Pano 5×15' : k.replace('x', '×'));

export const OPS: Record<Op, { name: string; s: string }> = {
  light: { name: 'Brightness', s: 'B' }, contrast: { name: 'Contrast', s: 'C' }, temp: { name: 'Warmth', s: 'Warm' },
  tint: { name: 'Tint', s: 'Tint' }, sat: { name: 'Saturation', s: 'Sat' }
};
export const OP_IDS = Object.keys(OPS) as Op[];
export const signed = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
export const opLabel = (op: Op, v: number) => OPS[op].s + ' ' + signed(v);
export const GROUPS_TEXT = [['paper', 'Printer and paper'], ['layout', 'Layout'], ['color', 'Color'], ['output', 'Print job']] as const;
export const REASONS = ['Head strike', 'Banding', 'Color off', 'Dust or spots', 'Paper damage', 'Other'];

// ---- ET-8550, direct route: what tools/epson_print.py can do -------------------------------
/** Printable pixels at 360 ppi (half of PAGE_SIZES in tools/epson_native.py). */
export const EPSON_PIXELS: Record<string, [number, number]> = {
  '4x6': [1356, 2076], '5x7': [1716, 2438], '8x10': [2796, 3516], letter: [2976, 3876], a4: [2892, 4125]
};
/** The printer cannot reach this much of each edge: 8.4 points. */
export const EPSON_MARGIN: Um = Math.round((8.4 / 72) * 25400);
/** Papers where a 4×6 Advanced B&W print was compared with Epson's, by eye. */
export const EPSON_COMPARED = new Set(['premium-glossy', 'premium-semigloss', 'photo-paper-glossy', 'matte']);
/** Paper names that tools/epson_print.py knows. */
export const PYTHON_PAPERS = ['premium-glossy', 'premium-semigloss', 'photo-paper-glossy', 'ultra-glossy', 'matte', 'velvet-fine-art', 'photo-quality-ink-jet'] as const;
/** The papers of the direct route (backend/escpr/settings.go). */
export const PAPER_NAMES = [...PYTHON_PAPERS, 'plain'] as const;
export const EPSON_NO_BW = new Set(['photo-quality-ink-jet', 'plain']);
/** The quality levels that Epson's driver has for each paper. Every paper has High, and the older Python tools know only that. */
export const EPSON_LEVELS: Record<(typeof PAPER_NAMES)[number], EpsonLevel[]> = {
  'premium-glossy': ['standard', 'high'], 'premium-semigloss': ['standard', 'high'], 'photo-paper-glossy': ['standard', 'high'], 'ultra-glossy': ['standard', 'high', 'best'],
  matte: ['standard', 'high'], 'velvet-fine-art': ['high'], 'photo-quality-ink-jet': ['standard', 'high'], plain: ['standard', 'high', 'best']
};
export const LEVEL_NAMES: Record<EpsonLevel, string> = { standard: 'Standard', high: 'High', best: 'Best' };
export const levelsOf = (paper: Paper | undefined, printer: Printer): EpsonLevel[] => (printer.route.kind === 'epson' && !printer.route.python && EPSON_LEVELS[paper?.driverName as keyof typeof EPSON_LEVELS]) || ['high'];
/** The level that a sheet prints with: the chosen one, or High if the paper does not have it. */
export const levelOf = (paper: Paper | undefined, printer: Printer, out: OutputSettings): EpsonLevel => (out.level && levelsOf(paper, printer).includes(out.level) ? out.level : 'high');
/** Copies in one job. */
export const MAX_COPIES = 99;
export const BW_RANGES = {
  brightness: [-25, 25], contrast: [-25, 25], shadow: [-25, 25], highlight: [-25, 25], maxDensity: [-50, 0], horizontal: [-75, 75], vertical: [-75, 75]
} as const;

/**
 * The feeders that the direct route can use: the ones in Epson's driver for the ET-8550.
 * job: the name in the print job (backend/escpr/settings.go). source: what the printer calls it. not: papers that must not go in.
 */
export const EPSON_FEEDERS: Record<string, { job: 'rear' | 'cassette1' | 'cassette2' | 'auto'; source: string; not?: string[] }> = {
  'et-rear': { job: 'rear', source: 'rear' }, 'et-cassette1': { job: 'cassette1', source: 'photo', not: ['velvet-fine-art'] },
  'et-cassette2': { job: 'cassette2', source: 'main', not: ['velvet-fine-art'] }, auto: { job: 'auto', source: 'auto' }
};
const epsonMargin = { t: EPSON_MARGIN, b: EPSON_MARGIN, l: EPSON_MARGIN, r: EPSON_MARGIN };
/** In the order of EPSON_FEEDERS. The sizes are from the printer's own table. */
export const EPSON_FEEDER_LIST: Feeder[] = [
  { id: 'et-rear', name: 'Rear feeder', margin: epsonMargin },
  { id: 'et-cassette1', name: 'Cassette 1', margin: epsonMargin, sizes: ['4x6', '5x7'] },
  { id: 'et-cassette2', name: 'Cassette 2', margin: epsonMargin, sizes: ['4x6', '5x7', '8x10', 'letter', 'a4'] },
  { id: 'auto', name: 'Printer’s choice', margin: even(0.125) }
];

/** Printers, feeders and sizes. The papers come from defaults.ts. */
export function realCatalog(papers: Paper[]): Catalog {
  const feeders: Feeder[] = [...EPSON_FEEDER_LIST, { id: 'roll', name: 'Roll', margin: even(0.125), roll: true }];
  const printers: Printer[] = [
    { id: 'et8550', name: 'Epson ET-8550', route: { kind: 'epson', uri: '' }, maxW: inch(13), borderlessWidths: [], feeders: Object.keys(EPSON_FEEDERS), abw: true }
  ];
  return {
    feeders: Object.fromEntries(feeders.map(f => [f.id, f])), printers: Object.fromEntries(printers.map(p => [p.id, p])),
    papers: Object.fromEntries(papers.map(p => [p.id, p])), media: { ...MEDIA }
  };
}

// ---- starting values ---------------------------------------------------------------------
export const BW_DEFAULT: BwSettings = { tone: 'darker', brightness: 0, contrast: 0, shadow: 0, highlight: 0, maxDensity: 0, horizontal: 0, vertical: 0, highlightPoint: 'off' };
export const COLOR_DEFAULT: ColorSettings = { mode: 'driver', intent: 'rel', bpc: true, bw: BW_DEFAULT };
export const OUT_DEFAULT: OutputSettings = { quality: 'max', ppi: 360, sharpen: 'standard' };

export const grid = (rows: number, cols: number, margin: number, gutter: number, extra: Partial<GridLayout> = {}): GridLayout => ({
  kind: 'grid', rows, cols, mt: inch(margin), mb: inch(margin), ml: inch(margin), mr: inch(margin), linked: true, gutter: inch(gutter),
  fit: 'fit', autoRotate: true, cropMarks: true, captions: false, ...extra
});

let counter = 0;
export const newId = (prefix: string) => prefix + Date.now().toString(36) + (counter++).toString(36) + Math.random().toString(36).slice(2, 5);

export const newSheet = (o: Partial<Sheet> & Pick<Sheet, 'paper' | 'media' | 'source'>): Sheet => ({
  id: newId('sh'), orient: 'portrait', borderless: false, rollLen: inch(24), layout: grid(1, 1, 0.5, 0.25), cells: [null],
  preset: null, dirty: false, lock: null, color: COLOR_DEFAULT, out: OUT_DEFAULT, ...o
});

export const arrangeDefaults = (paper: string, media: string): ArrangeSettings => ({
  sel: [], own: {}, paper, media, mode: 'own', size: '5x7', gap: inch(0.25), margin: inch(0.5), rotate: true, keep: false, algo: 'guillotine',
  fill: true, fit: 'asset', target: 1, minScale: 0.7, method: 'even', standard: false, shrinkBig: true, lock: {}
});
export const stripDefaults = (media: string): StripSettings => ({
  img: null, region: 'detail', rect: { x: 0.3, y: 0.3, w: 0.34, h: 0.34 }, a: { op: 'light', step: 5, count: 5 }, b: { op: 'none', step: 5, count: 3 },
  media, blind: false, shape: 'fit', size: 'max', font: 0
});
/** Points. */
export const CAPTION_PT = 7;
export const settingsDefaults = (): AppSettings => ({ units: 'in', catalogName: 'My photos', toolsFolder: '', pythonPath: '', editionSize: 25 });
