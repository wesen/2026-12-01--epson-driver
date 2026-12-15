import { createSelector } from '@reduxjs/toolkit';
import { checkSheet } from '@shared/checks';
import { layoutOf, profileFor, type Ctx } from '@shared/geometry';
import { arrange } from '@shared/pack';
import { opLabel } from '@shared/catalog';
import { sheetFor, stripLayout } from '@shared/strip';
import type { HistoryRecord, Sheet, SheetProfile } from '@shared/types';
import type { RootState } from './index';

type S = RootState;
export const selectPrinter = (s: S) => s.catalog.printers[s.catalog.printer];
export const selectCtx = createSelector([(s: S) => s.catalog, selectPrinter, (s: S) => s.photos.byId, (s: S) => s.settings.units], (catalog, printer, photos, units): Ctx => ({ catalog, printer, photos, units }));
export const selectSheet = (s: S): Sheet => s.sheets.list[s.sheets.cur];
export const selectSheetById = (s: S, id: string) => s.sheets.list.find(x => x.id === id);
export const selectPaper = (s: S) => s.catalog.papers[selectSheet(s).paper];
/** Layout of any sheet. Kept as long as neither the sheet nor the catalog changes. */
export const selectLayout = createSelector([selectCtx, (_s: S, sh: Sheet) => sh], layoutOf);
/** The paper that is set on the chosen printer, as it said last. undefined: not asked. */
export const selectLoaded = (s: S) => { const r = s.devices.ink[s.catalog.printer]; return r?.ok ? r.loaded : undefined; };
export const selectChecks = createSelector([selectCtx, (_s: S, sh: Sheet) => sh, (s: S) => s.lots, selectLoaded], checkSheet);
export const selectArrange = createSelector([selectCtx, (s: S) => s.arrange], arrange);
export const selectStripSheet = createSelector([selectCtx, (s: S) => s.sheets.list, (s: S) => s.strip.img, selectSheet], sheetFor);
export const selectStrip = createSelector([selectCtx, (s: S) => s.strip, (s: S) => s.sheets.list, selectStripSheet, (s: S) => s.ui.revealed], stripLayout);
/** The ICC profile for a sheet's paper in the chosen printer. */
export const selectProfile = (s: S, sh: Sheet) => profileFor(s.catalog, s.catalog.printer, sh);

/** Can this sheet be soft proofed? */
export function selectProofState(s: S, sh: Sheet): { ok: boolean; why: string } {
  const p = selectProfile(s, sh);
  if (sh.color.mode === 'bw') return { ok: false, why: 'Not for Advanced B&W: the paper’s profile describes color printing.' };
  if (!p) return { ok: false, why: 'Needs an ICC profile for this paper.' };
  const st = s.devices.profiles[p.fileId];
  return st?.state === 'bad' ? { ok: false, why: st.message } : { ok: true, why: '' };
}

export const statusText = (r: HistoryRecord) => (r.status === 'kept' ? 'Kept' : r.status === 'rejected' ? 'Rejected · ' + r.reason : r.status === 'test' ? 'Test strip' + (r.strip?.pick ? ' · picked ' + r.strip.pick : '') : 'Proof');
export const photoNames = (r: HistoryRecord) => { const n = r.imgs.map(i => i.name); return n.length > 2 ? `${n[0]} + ${n.length - 1} more` : n.join(', '); };

export const selectHistoryRows = createSelector([(s: S) => s.history.records, (s: S) => s.ui.histFilter, (s: S) => s.ui.histQuery], (records, f, query) => {
  const q = query.trim().toLowerCase();
  return records.filter(r => (f === 'all' || (f === 'tests' ? r.status === 'test' || r.status === 'proof' : r.status === f)) && (!q || [r.id, r.paperName, r.lot, r.notes, ...r.imgs.map(i => i.name)].join(' ').toLowerCase().includes(q)));
});
export const selectRecord = (s: S) => s.history.records.find(r => r.id === s.ui.histSel) ?? null;

export const profileName = (p: SheetProfile | null) => (p ? p.description + (p.standIn ? ' (stand-in)' : '') : null);
export const profileText = (s: S, sh: Sheet) => sh.color.mode === 'app' ? profileName(selectProfile(s, sh)) ?? 'No profile' : sh.color.mode === 'bw' ? 'Advanced Black & White' : 'Printer driver, automatic';

/** What is different now from when a print was made. */
export function changesSince(s: S, r: HistoryRecord): { level: 'warn' | 'ok'; text: string }[] {
  const out: { level: 'warn' | 'ok'; text: string }[] = [], warn = (text: string) => out.push({ level: 'warn', text }), P = s.catalog.papers[r.sheet.paper], lot = s.lots[r.sheet.paper]?.lot ?? '';
  if (!P) warn('The paper is no longer in your list');
  if (lot !== r.lot) warn(lot ? `Paper is now lot ${lot}; this print used ${r.lot || 'an unknown lot'}. Run a test strip before matching it.` : `This print used lot ${r.lot}. No box is recorded now.`);
  if (!s.catalog.printers[r.printer]) warn(`The printer ${r.printerName} is no longer in your list`);
  if (r.sheet.color.mode === 'app' && P) {
    const now = P.profiles[r.printer];
    if (!now) warn('Profile changed: now none'); else if (r.profileId ? now.fileId !== r.profileId : now.description !== r.profile) warn(`Profile changed: now ${now.description}${r.profileId ? '. Reprint exactly keeps the old one.' : ''}`);
  }
  if (r.preset) { const p = s.presets.find(x => x.id === r.preset!.id); if (!p) warn(`${r.preset.name} was deleted. Reprint exactly still works.`); else if (p.v !== r.preset.v) warn(`${p.name} is now v${p.v}; this print used v${r.preset.v}. Reprint exactly keeps v${r.preset.v}.`); }
  if (r.kind !== 'strip') for (const i of r.imgs) {
    const photo = s.photos.byId[i.id]; if (!photo) { warn(`${i.name} is no longer in your photos`); continue; }
    if (photo.missing) warn(`The file of ${i.name} is missing`);
    const key = (l: { op: string; v: number }[]) => JSON.stringify(l.map(a => [a.op, a.v]));
    if (key(s.adjustments[i.id] ?? []) !== key(i.adj)) warn(`${photo.name} has different print adjustments now`);
  }
  const printer = s.catalog.printers[r.printer], ink = s.devices.ink[r.printer], levels = printer?.demoInk ?? (ink?.ok ? ink.inks : []);
  for (const k of levels) if (k.level !== null && k.level < 20) warn(`${k.name === 'Y' ? 'Yellow' : k.name} ink is at ${k.level}%`);
  if (!out.length) out.push({ level: 'ok', text: 'Nothing that affects color has changed.' });
  return out;
}
export const adjustmentText = (adj: HistoryRecord['imgs'][0]['adj']) => adj.map(a => opLabel(a.op, a.v)).join(', ');
