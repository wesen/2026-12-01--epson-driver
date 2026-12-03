/** The saved workspace: its shape, new ones, and reading old or odd files. */
import { arrangeDefaults, COLOR_DEFAULT, grid, newSheet, OUT_DEFAULT, realCatalog, settingsDefaults, stripDefaults } from '@shared/catalog';
import { DEMO_ORDER, demoAdjustments, demoArrange, demoCatalog, demoEditions, demoHistory, demoLots, demoPhotos, demoPresets, demoSheets, demoStrip } from '@shared/demo';
import { CANON_PAPERS, canonPaper, EPSON_PAPERS, POSTCARD } from '@shared/defaults';
import type { WorkspaceName } from '@shared/ipc';
import type { Adjustment, AppSettings, ArrangeSettings, Catalog, Edition, HistoryRecord, Lot, Preset, Sheet, StripSettings } from '@shared/types';
import type { CatalogState, PhotosState } from './slices/data';
import type { UiState } from './slices/ui';

export const VERSION = 1;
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

/** Read a saved file. Missing parts get their starting values. Throws when it comes from a newer version of the app. */
export function readWorkspace(json: string, name: WorkspaceName): SavedWorkspace {
  const d = JSON.parse(json) as Partial<SavedWorkspace>, base = newWorkspace(name);
  if (typeof d.version === 'number' && d.version > VERSION) throw new Error('The saved data was made by a newer version of Proofsheet.');
  const w: SavedWorkspace = { ...base, ...d, version: VERSION, settings: { ...base.settings, ...d.settings }, arrange: { ...base.arrange, ...d.arrange }, strip: { ...base.strip, ...d.strip } };
  if (!w.sheets.list.length) w.sheets = base.sheets;
  w.sheets = { list: w.sheets.list.map(s => ({ ...s, color: { ...COLOR_DEFAULT, ...s.color, bw: { ...COLOR_DEFAULT.bw, ...s.color?.bw } }, out: { ...OUT_DEFAULT, ...s.out } })), cur: Math.min(Math.max(0, w.sheets.cur), w.sheets.list.length - 1) };
  if (!w.catalog.printers[w.catalog.printer]) w.catalog = { ...w.catalog, printer: Object.keys(w.catalog.printers)[0] };
  return w;
}
