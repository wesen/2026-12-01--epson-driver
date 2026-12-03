/** Presets, arrange, and reprints. */
import { grid, newId, newSheet, stripDefaults } from '@shared/catalog';
import type { EditionNumber, Group, HistoryRecord, Lock, Preset, PresetData, Sheet } from '@shared/types';
import { arrangeActions, catalogActions, nextEditions, stripActions } from '../slices/data';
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
/** The profile that a print was made with. Its file stays in the library when the paper gets another one. */
function keptProfile(s: RootState, r: HistoryRecord): Lock['profile'] {
  if (!r.profileId) return undefined;
  const same = Object.values(s.catalog.papers[r.sheet.paper]?.profiles ?? {}).find(p => p.fileId === r.profileId);
  return { paper: r.sheet.paper, printer: r.printer, fileId: r.profileId, description: same?.description ?? r.profile, ...(same?.standIn ? { standIn: same.standIn } : {}) };
}
export const reprintExactly = (r: HistoryRecord): Thunk => (d, get) => {
  const profile = keptProfile(get(), r);
  d(catalogActions.printerChosen(r.printer));
  d(sheetsActions.added([{ ...copy(r.sheet), id: newId('sh'), lock: { from: r.id, adj: Object.fromEntries(r.imgs.map(i => [i.id, copy(i.adj)])), ...(profile ? { profile } : {}) } }]));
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

/** How many prints of each photo a sheet makes. ids: the photo of each picture on it. */
export function printsOf(ids: string[], copies: number): Map<string, number> {
  const m = new Map<string, number>(); for (const id of ids) m.set(id, (m.get(id) ?? 0) + copies);
  return m;
}
/** A number for every print. Throws when an edition has not enough left. taken: numbers of prints that are still under way. */
export function editionNumbers(s: RootState, prints: Map<string, number>, of: number, taken: EditionNumber[]): EditionNumber[] {
  return [...prints].flatMap(([id, count]) => {
    const E = s.editions[id], mine = taken.filter(e => e.img === id).map(e => e.n), got = nextEditions(E, id, of, count, mine); if (got) return got;
    const size = E?.of ?? of, name = s.photos.byId[id].name; let left = 0; while (nextEditions(E, id, of, left + 1, mine)) left++;
    throw new Error(left ? `Only ${left} number${left > 1 ? 's are' : ' is'} left in the edition of ${name} (${size}), but this makes ${count} prints.` : `The edition of ${name} is complete (${size} of ${size}).`);
  });
}
