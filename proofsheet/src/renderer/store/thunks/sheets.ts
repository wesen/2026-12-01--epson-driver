/** Presets, arrange, and reprints. */
import { grid, newId, newSheet, stripDefaults } from '@shared/catalog';
import type { Group, HistoryRecord, Preset, PresetData, Sheet } from '@shared/types';
import { arrangeActions, catalogActions, nextEdition, stripActions } from '../slices/data';
import { presetsActions } from '../slices/presets';
import { sheetsActions } from '../slices/sheets';
import { uiActions } from '../slices/ui';
import { selectArrange, selectSheet } from '../selectors';
import type { RootState, Thunk } from '../index';
import { toast } from './app';

const copy = <T,>(x: T): T => structuredClone(x);
export function presetData(sh: Sheet): PresetData {
  return copy({ paper: { paper: sh.paper, media: sh.media, source: sh.source, orient: sh.orient, borderless: sh.borderless }, layout: sh.layout.kind === 'grid' ? sh.layout : grid(1, 1, 1, 0.5), color: sh.color, output: sh.out });
}
export const applyPreset = (id: string): Thunk => (d, get) => {
  const p = get().presets.find(x => x.id === id); if (!p) return;
  d(sheetsActions.presetApplied(p)); d(uiActions.presetSelected(id)); d(toast(`Applied ${p.name} v${p.v}`));
};
export const savePreset = (name: string, groups: Record<Group, boolean>): Thunk => (d, get) => {
  const s = get(), data = presetData(selectSheet(s)), p: Preset = { id: newId('u'), name, builtin: false, v: 1, groups, data, versions: [{ v: 1, t: Date.now(), note: 'Created from sheet ' + (s.sheets.cur + 1), data }] };
  d(presetsActions.created(p)); d(sheetsActions.presetLinked({ id: p.id, v: 1 })); d(uiActions.presetSelected(p.id)); d(uiActions.dialogClosed()); d(toast('Saved preset ' + name));
};
export const updatePreset = (id: string, note: string): Thunk => (d, get) => {
  const s = get(), p = s.presets.find(x => x.id === id); if (!p) return;
  d(presetsActions.versionSaved({ id, data: presetData(selectSheet(s)), note: note.trim() || 'Updated from sheet ' + (s.sheets.cur + 1), t: Date.now() }));
  d(sheetsActions.presetLinked({ id, v: p.v + 1 })); d(uiActions.dialogClosed()); d(toast(`${p.name} is now v${p.v + 1}`));
};
export const duplicatePreset = (id: string): Thunk => (d, get) => {
  const p = get().presets.find(x => x.id === id); if (!p) return;
  const c: Preset = { ...copy(p), id: newId('u'), name: p.name + ' copy', builtin: false, v: 1, versions: [{ v: 1, t: Date.now(), note: `Copy of ${p.name} v${p.v}`, data: copy(p.data) }] };
  d(presetsActions.created(c)); d(uiActions.presetSelected(c.id)); d(uiActions.dialogClosed()); d(toast(`Copied as ${c.name}`));
};
export const deletePreset = (id: string): Thunk => (d, get) => {
  if (get().presets.find(p => p.id === id)?.builtin) return;
  d(presetsActions.deleted(id)); d(sheetsActions.presetGone(id)); d(uiActions.presetSelected(null)); d(uiActions.dialogClosed());
};

// ---- arrange ---------------------------------------------------------------------------------------------
export const sendArranged = (): Thunk => (d, get) => {
  const s = get(), r = selectArrange(s), A = s.arrange, sh = selectSheet(s); if (!r.sheets.length) return;
  d(sheetsActions.added(r.sheets.map(x => newSheet({
    paper: A.paper, media: A.media, source: r.src, rollLen: x.H, color: copy(sh.color), out: copy(sh.out), cells: [],
    layout: { kind: 'packed', items: x.items, margin: A.margin, gap: A.gap, fill: A.fill, cropMarks: true }
  }))));
  d(uiActions.cellSelected(0)); d(uiActions.moduleOpened('print')); d(toast(`${r.sheets.length} sheet${r.sheets.length === 1 ? '' : 's'} added to the queue`));
};
export const editInArrange = (): Thunk => (d, get) => {
  const sh = selectSheet(get()); if (sh.layout.kind !== 'packed') return;
  d(arrangeActions.changed({ sel: [...new Set(sh.layout.items.map(i => i.id))], paper: sh.paper, media: sh.media })); d(uiActions.moduleOpened('arrange'));
};
/** Changing the paper may make the chosen size impossible. */
export const arrangePaper = (paper: string): Thunk => (d, get) => {
  const s = get(), P = s.catalog.papers[paper], maxW = s.catalog.printers[s.catalog.printer].maxW, ok = P.sizes.filter(k => s.catalog.media[k] && s.catalog.media[k].w <= maxW);
  d(arrangeActions.changed({ paper, ...(ok.includes(s.arrange.media) ? {} : { media: ok[0] ?? 'letter' }) }));
};
export const sheetPaper = (paper: string): Thunk => (d, get) => {
  const s = get(), sh = selectSheet(s), P = s.catalog.papers[paper], maxW = s.catalog.printers[s.catalog.printer].maxW;
  d(sheetsActions.paperChanged(P.sizes.includes(sh.media) ? { paper } : { paper, media: P.sizes.find(k => s.catalog.media[k] && s.catalog.media[k].w <= maxW) ?? sh.media }));
};

// ---- from history ------------------------------------------------------------------------------------------
export const reprintExactly = (r: HistoryRecord): Thunk => d => {
  d(catalogActions.printerChosen(r.printer));
  d(sheetsActions.added([{ ...copy(r.sheet), id: newId('sh'), lock: { from: r.id, adj: Object.fromEntries(r.imgs.map(i => [i.id, copy(i.adj)])) } }]));
  d(uiActions.cellSelected(0)); d(uiActions.moduleOpened('print')); d(toast(`Sheet added with the exact recipe of ${r.id}`));
};
export const reprintToday = (r: HistoryRecord): Thunk => d => {
  d(sheetsActions.added([{ ...copy(r.sheet), id: newId('sh'), lock: null, preset: null, dirty: false }]));
  d(uiActions.cellSelected(0)); d(uiActions.moduleOpened('print')); d(toast(`Sheet added from ${r.id} with today’s settings`));
};
export const openStrip = (r: HistoryRecord): Thunk => (d, get) => {
  if (!get().photos.byId[r.imgs[0]?.id]) { d(toast('The photo of this strip is gone.')); return; }
  d(stripActions.changed({ ...stripDefaults('4x6'), ...copy(r.strip!.setup), img: r.imgs[0].id })); d(uiActions.moduleOpened('test-strip'));
};
export const toStrip = (photo: string | null): Thunk => d => { if (photo) d(stripActions.photoChosen(photo)); d(uiActions.moduleOpened('test-strip')); };

/** Edition numbers for the photos of a sheet. Throws when an edition is sold out. */
export function editionNumbers(s: RootState, ids: string[], of: number) {
  return ids.map(id => { const e = nextEdition(s.editions[id], id, of); if (!e) throw new Error(`The edition of ${s.photos.byId[id].name} is complete (${s.editions[id].of} of ${s.editions[id].of}).`); return e; });
}
