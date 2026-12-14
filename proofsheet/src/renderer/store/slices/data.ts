/** The saved slices, except sheets, presets and history. */
import { createAction, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { EPSON_FEEDER_LIST, PSIZE_IDS, arrangeDefaults, realCatalog, settingsDefaults, stripDefaults } from '@shared/catalog';
import { POSTCARD } from '@shared/defaults';
import type { Adjustment, AppSettings, ArrangeSettings, Axis, Catalog, Edition, EditionNumber, HistoryRecord, Lot, Paper, PaperProfile, Photo, Printer, PrintSizeId, Status, StripSettings } from '@shared/types';
import type { Um } from '@shared/units';
import type { SavedWorkspace } from '../saved';

/** A workspace was read from disk (or made new). Every saved slice takes its part. */
export const workspaceLoaded = createAction<SavedWorkspace>('workspace/loaded');
/** A print was made. Counts the paper and the edition numbers. */
export const printRecorded = createAction<{ record: HistoryRecord; sheetsUsed: number }>('history/recorded');
/** A print's status changed. `released` are edition numbers given back by a rejected print. */
export const statusChanged = createAction<{ id: string; status: Status; released: EditionNumber[] }>('history/statusChanged');

// ---- settings ------------------------------------------------------------------------------------
const settings = createSlice({
  name: 'settings', initialState: settingsDefaults(),
  reducers: { changed: (s, a: PayloadAction<Partial<AppSettings>>) => { Object.assign(s, a.payload); } },
  extraReducers: b => { b.addCase(workspaceLoaded, (_s, a) => ({ ...settingsDefaults(), ...a.payload.settings })); }
});

// ---- catalog: printers, papers, sizes, feeders --------------------------------------------------------
export interface CatalogState extends Catalog { printer: string }
const catalog = createSlice({
  name: 'catalog', initialState: { ...realCatalog([]), printer: 'et8550' } as CatalogState,
  reducers: {
    /** Default printers and papers that were not there yet. */
    defaultsAdded: (s, a: PayloadAction<{ printers: Printer[]; papers: Paper[] }>) => { for (const p of a.payload.printers) s.printers[p.id] ??= p; for (const p of a.payload.papers) s.papers[p.id] ??= p; s.media[POSTCARD.id] ??= POSTCARD; },
    printerChosen: (s, a: PayloadAction<string>) => { if (s.printers[a.payload]) s.printer = a.payload; },
    printerSaved: (s, a: PayloadAction<Printer>) => { s.printers[a.payload.id] = a.payload; if (a.payload.route.kind === 'epson') for (const f of EPSON_FEEDER_LIST) s.feeders[f.id] ??= f; },
    printerDeleted: (s, a: PayloadAction<string>) => {
      if (Object.keys(s.printers).length < 2) return;
      delete s.printers[a.payload];
      if (s.printer === a.payload) s.printer = Object.keys(s.printers)[0];
    },
    paperSaved: (s, a: PayloadAction<Paper>) => { s.papers[a.payload.id] = a.payload; },
    paperDeleted: (s, a: PayloadAction<string>) => { if (Object.keys(s.papers).length > 1) delete s.papers[a.payload]; },
    profileSet: (s, a: PayloadAction<{ paper: string; printer: string; profile: PaperProfile | null }>) => {
      const p = s.papers[a.payload.paper]; if (!p) return;
      if (a.payload.profile) p.profiles[a.payload.printer] = a.payload.profile; else delete p.profiles[a.payload.printer];
    }
  },
  extraReducers: b => { b.addCase(workspaceLoaded, (_s, a) => a.payload.catalog); }
});

// ---- photos ---------------------------------------------------------------------------------------------
export interface PhotosState { byId: Record<string, Photo>; order: string[] }
const photos = createSlice({
  name: 'photos', initialState: { byId: {}, order: [] } as PhotosState,
  reducers: {
    imported: (s, a: PayloadAction<Photo[]>) => { for (const p of a.payload) { if (!s.byId[p.id]) s.order.push(p.id); s.byId[p.id] = p; } },
    removed: (s, a: PayloadAction<string>) => { delete s.byId[a.payload]; s.order = s.order.filter(i => i !== a.payload); },
    ownSizeSet: (s, a: PayloadAction<{ id: string; own: PrintSizeId }>) => { if (s.byId[a.payload.id]) s.byId[a.payload.id].own = a.payload.own; },
    relinked: (s, a: PayloadAction<{ id: string; path: string; px: [number, number]; space: string }>) => { const p = s.byId[a.payload.id]; if (p) Object.assign(p, { path: a.payload.path, px: a.payload.px, space: a.payload.space, missing: false }); },
    missingFound: (s, a: PayloadAction<string[]>) => { for (const p of Object.values(s.byId)) { const m = a.payload.includes(p.id); if (!!p.missing !== m) p.missing = m; } }
  },
  extraReducers: b => { b.addCase(workspaceLoaded, (_s, a) => a.payload.photos); }
});

// ---- print adjustments ------------------------------------------------------------------------------------
const adjustments = createSlice({
  name: 'adjustments', initialState: {} as Record<string, Adjustment[]>,
  reducers: {
    added: (s, a: PayloadAction<{ photo: string; adj: Adjustment[]; from: string }>) => {
      const list = (s[a.payload.photo] ??= []);
      for (const d of a.payload.adj) { const ex = list.find(x => x.op === d.op); if (ex) { ex.v += d.v; ex.from = a.payload.from; } else list.push({ ...d, from: a.payload.from }); }
      s[a.payload.photo] = list.filter(x => x.v);
    },
    removed: (s, a: PayloadAction<{ photo: string; index: number }>) => { s[a.payload.photo]?.splice(a.payload.index, 1); }
  },
  extraReducers: b => { b.addCase(workspaceLoaded, (_s, a) => a.payload.adjustments); b.addCase(photos.actions.removed, (s, a) => { delete s[a.payload]; }); }
});

// ---- paper boxes ----------------------------------------------------------------------------------------------
const lots = createSlice({
  name: 'lots', initialState: {} as Record<string, Lot>,
  reducers: { opened: (s, a: PayloadAction<{ paper: string; lot: Lot }>) => { s[a.payload.paper] = a.payload.lot; } },
  extraReducers: b => {
    b.addCase(workspaceLoaded, (_s, a) => a.payload.lots);
    b.addCase(printRecorded, (s, a) => { const lot = s[a.payload.record.sheet.paper]; if (lot && lot.lot === a.payload.record.lot && lot.unit === 'sheets' && lot.left !== null) lot.left = Math.max(0, lot.left - a.payload.sheetsUsed); });
  }
});

// ---- limited editions --------------------------------------------------------------------------------------------
const editions = createSlice({
  name: 'editions', initialState: {} as Record<string, Edition>, reducers: {},
  extraReducers: b => {
    b.addCase(workspaceLoaded, (_s, a) => a.payload.editions);
    b.addCase(printRecorded, (s, a) => { for (const e of a.payload.record.edition ?? []) { const E = (s[e.img] ??= { of: e.of, used: [], released: [] }); E.released = E.released.filter(n => n !== e.n); if (!E.used.includes(e.n)) E.used.push(e.n); } });
    b.addCase(statusChanged, (s, a) => { for (const e of a.payload.released) { const E = s[e.img]; if (!E) continue; E.used = E.used.filter(n => n !== e.n); if (!E.released.includes(e.n)) E.released.push(e.n); } });
  }
});
/** The numbers that the next prints of a photo get: the lowest free ones. null when there are not enough left. `taken`: prints that are still under way. */
export function nextEditions(E: Edition | undefined, img: string, of: number, count: number, taken: number[] = []): EditionNumber[] | null {
  const size = E?.of ?? of, free: EditionNumber[] = [];
  for (let n = 1; n <= size && free.length < count; n++) if (!E?.used.includes(n) && !taken.includes(n)) free.push({ img, n, of: size });
  return free.length < count ? null : free;
}
export const nextEdition = (E: Edition | undefined, img: string, of: number): EditionNumber | null => nextEditions(E, img, of, 1)?.[0] ?? null;

// ---- arrange ---------------------------------------------------------------------------------------------------------
const arrange = createSlice({
  name: 'arrange', initialState: arrangeDefaults('et-premium-glossy', 'letter') as ArrangeSettings,
  reducers: {
    changed: (s, a: PayloadAction<Partial<ArrangeSettings>>) => { Object.assign(s, a.payload); s.target = Math.max(1, Math.min(20, s.target)); },
    photoToggled: (s, a: PayloadAction<{ id: string; on: boolean; order: string[] }>) => { const { id, on, order } = a.payload; s.sel = on ? order.filter(i => i === id || s.sel.includes(i)) : s.sel.filter(i => i !== id); },
    ownSize: (s, a: PayloadAction<{ id: string; size: PrintSizeId }>) => { if (PSIZE_IDS.includes(a.payload.size)) s.own[a.payload.id] = a.payload.size; },
    lockToggled: (s, a: PayloadAction<string>) => { if (s.lock[a.payload]) delete s.lock[a.payload]; else s.lock[a.payload] = true; }
  },
  extraReducers: b => { b.addCase(workspaceLoaded, (_s, a) => a.payload.arrange); b.addCase(photos.actions.removed, (s, a) => { s.sel = s.sel.filter(i => i !== a.payload); }); }
});

// ---- test strip ----------------------------------------------------------------------------------------------------------
const strip = createSlice({
  name: 'strip', initialState: stripDefaults('letter') as StripSettings,
  reducers: {
    photoChosen: (s, a: PayloadAction<string>) => { if (s.img !== a.payload) s.rect = { x: 0.3, y: 0.3, w: 0.34, h: 0.34 }; s.img = a.payload; },
    changed: (s, a: PayloadAction<Partial<StripSettings>>) => { Object.assign(s, a.payload); },
    axisChanged: (s, a: PayloadAction<{ axis: 'a' | 'b'; change: Partial<Axis> }>) => {
      const two = s.b.op !== 'none';
      Object.assign(s[a.payload.axis], a.payload.change);
      if (s.b.op !== 'none' && s.a.count > 5) s.a.count = 5;
      if (s.b.op === s.a.op) s.b.op = 'none';
      if (two && s.b.op === 'none') s.shape = 'fit';      // one variable: tall strips that fill the paper
    }
  },
  extraReducers: b => { b.addCase(workspaceLoaded, (_s, a) => a.payload.strip); b.addCase(photos.actions.removed, (s, a) => { if (s.img === a.payload) s.img = null; }); }
});

export const settingsActions = settings.actions, catalogActions = catalog.actions, photosActions = photos.actions, adjustmentsActions = adjustments.actions,
  lotsActions = lots.actions, arrangeActions = arrange.actions, stripActions = strip.actions;
export const dataReducers = {
  settings: settings.reducer, catalog: catalog.reducer, photos: photos.reducer, adjustments: adjustments.reducer, lots: lots.reducer, editions: editions.reducer,
  arrange: arrange.reducer, strip: strip.reducer
};
export type { Um };
