/** The saved workspace: its shape, new ones, and reading old or odd files. */
import { arrangeDefaults, COLOR_DEFAULT, EPSON_FEEDER_LIST, grid, newSheet, OUT_DEFAULT, realCatalog, settingsDefaults, stripDefaults } from '@shared/catalog';
import { DEMO_ORDER, demoAdjustments, demoArrange, demoCatalog, demoEditions, demoHistory, demoLots, demoPhotos, demoPresets, demoSheets, demoStrip } from '@shared/demo';
import { CANON_PAPERS, canonPaper, EPSON_PAPERS, POSTCARD } from '@shared/defaults';
import type { WorkspaceName } from '@shared/ipc';
import type { Adjustment, AppSettings, ArrangeSettings, Catalog, Edition, HistoryRecord, Lot, Preset, Sheet, StripSettings } from '@shared/types';
import type { CatalogState, PhotosState } from './slices/data';
import type { UiState } from './slices/ui';

/**
 * 2: the cassettes of the ET-8550. An app that only knows 1 would print their sheets from the rear feeder, so it must refuse them.
 * 3: plain paper, and the quality of the direct route. An older app would print everything with High.
 */
export const VERSION = 3;
export interface SavedWorkspace {
  version: number; settings: AppSettings; catalog: CatalogState; photos: PhotosState; sheets: { list: Sheet[]; cur: number }; presets: Preset[];
  adjustments: Record<string, Adjustment[]>; lots: Record<string, Lot>; editions: Record<string, Edition>; arrange: ArrangeSettings; strip: StripSettings;
  history: { records: HistoryRecord[]; counters: { ps: number; ts: number } }; ui: Partial<UiState> | null;
}

/** Epson's and Canon's papers. Their ICC profiles are looked for when the app first starts. */
export function startCatalog(): Catalog {
  const c = realCatalog([...EPSON_PAPERS, ...CANON_PAPERS.filter(x => x.like).map(canonPaper)]);
  return { ...c, media: { ...c.media, [POSTCARD.id]: POSTCARD } };
}
export function emptyWorkspace(): SavedWorkspace {
  const first = newSheet({ paper: 'et-premium-glossy', media: '4x6', source: 'et-rear', layout: grid(1, 1, 0.15, 0.25, { cropMarks: false }) });
  return {
    version: VERSION, settings: settingsDefaults(), catalog: { ...startCatalog(), printer: 'et8550' }, photos: { byId: {}, order: [] }, sheets: { list: [first], cur: 0 }, presets: [],
    adjustments: {}, lots: {}, editions: {}, arrange: arrangeDefaults('et-premium-glossy', 'letter'), strip: stripDefaults('4x6'), history: { records: [], counters: { ps: 0, ts: 0 } }, ui: null
  };
}
export function demoWorkspace(now: number): SavedWorkspace {
  const list = demoPhotos();
  return {
    version: VERSION, settings: { ...settingsDefaults(), catalogName: 'Spring portfolio' }, catalog: { ...demoCatalog(), printer: 'p900' }, photos: { byId: Object.fromEntries(list.map(p => [p.id, p])), order: [...DEMO_ORDER] },
    sheets: { list: demoSheets(), cur: 0 }, presets: demoPresets(now), adjustments: demoAdjustments(), lots: demoLots(), editions: demoEditions(), arrange: demoArrange(), strip: demoStrip(),
    history: { records: demoHistory(now), counters: { ps: 12, ts: 4 } }, ui: { selImg: 'dusk', selPreset: 'pfa', histSel: 'PS-0011' }
  };
}
export const newWorkspace = (n: WorkspaceName) => (n === 'demo' ? demoWorkspace(Date.now()) : emptyWorkspace());

/** From version 1: the direct route had only the rear feeder. Feeders that the user chose for a paper stay as they are. */
function withCassettes(c: CatalogState): CatalogState {
  const direct = Object.values(c.printers).filter(p => p.route.kind === 'epson'), all = EPSON_FEEDER_LIST.map(f => f.id); if (!direct.length && !c.feeders['et-rear']) return c;
  return {
    ...c, feeders: { ...Object.fromEntries(EPSON_FEEDER_LIST.map(f => [f.id, f])), ...c.feeders },
    printers: { ...c.printers, ...Object.fromEntries(direct.map(p => [p.id, { ...p, feeders: p.route.kind === 'epson' && p.route.python ? ['et-rear'] : all }])) },
    papers: { ...c.papers, ...Object.fromEntries(EPSON_PAPERS.filter(p => c.papers[p.id]?.feeds.join() === 'et-rear').map(p => [p.id, { ...c.papers[p.id], feeds: p.feeds }])) }
  };
}

/** From version 2: the direct route had no plain paper. It is added once, after the other Epson papers, so that it can be deleted. */
function withPlain(c: CatalogState): CatalogState {
  const plain = EPSON_PAPERS.find(p => p.driverName === 'plain')!; if (c.papers[plain.id] || !Object.values(c.printers).some(p => p.route.kind === 'epson')) return c;
  const list = Object.values(c.papers), at = list.findLastIndex(p => p.id.startsWith('et-')) + 1 || list.length;
  return { ...c, papers: Object.fromEntries([...list.slice(0, at), plain, ...list.slice(at)].map(p => [p.id, p])) };
}

/** Read a saved file. Missing parts get their starting values. Throws when it comes from a newer version of the app. */
export function readWorkspace(json: string, name: WorkspaceName): SavedWorkspace {
  const d = JSON.parse(json) as Partial<SavedWorkspace>, base = newWorkspace(name);
  if (typeof d.version === 'number' && d.version > VERSION) throw new Error('The saved data was made by a newer version of Proofsheet.');
  const w: SavedWorkspace = { ...base, ...d, version: VERSION, settings: { ...base.settings, ...d.settings }, arrange: { ...base.arrange, ...d.arrange }, strip: { ...base.strip, ...d.strip } };
  if ((d.version ?? 1) < 2) w.catalog = withCassettes(w.catalog);
  if ((d.version ?? 1) < 3) w.catalog = withPlain(w.catalog);
  if (!w.sheets.list.length) w.sheets = base.sheets;
  w.sheets = { list: w.sheets.list.map(s => ({ ...s, color: { ...COLOR_DEFAULT, ...s.color, bw: { ...COLOR_DEFAULT.bw, ...s.color?.bw } }, out: { ...OUT_DEFAULT, ...s.out } })), cur: Math.min(Math.max(0, w.sheets.cur), w.sheets.list.length - 1) };
  if (!w.catalog.printers[w.catalog.printer]) w.catalog = { ...w.catalog, printer: Object.keys(w.catalog.printers)[0] };
  return w;
}
