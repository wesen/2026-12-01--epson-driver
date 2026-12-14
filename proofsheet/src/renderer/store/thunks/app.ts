/** Starting, switching workspaces, messages, photos, and paper profiles. */
import { newId } from '@shared/catalog';
import { DEMO_PAPER_LOOK, DEMO_PROFILE_NAMES } from '@shared/demo';
import { planDefaults } from '@shared/defaults';
import { makePaper } from '@shared/icc/make';
import type { FileInfo, FoundPrinter, WorkspaceName } from '@shared/ipc';
import type { Paper, PaperProfile, Photo, Preset } from '@shared/types';
import { call, ensurePhoto, ensureProfile, forgetAll, forgetPhoto, sourceOf, whenMissing } from '../../color/client';
import type { ProfileFacts } from '../../color/protocol';
import { newWorkspace, readWorkspace } from '../saved';
import { catalogActions, photosActions, workspaceLoaded } from '../slices/data';
import { devicesActions } from '../slices/live';
import { presetsActions } from '../slices/presets';
import { uiActions } from '../slices/ui';
import { historyActions } from '../slices/history';
import { selectCtx } from '../selectors';
import type { Thunk } from '../index';
import { sheetPage, stripPage } from '@shared/page';
import { pageThumb } from '../../images/thumb';

let toastTimer: ReturnType<typeof setTimeout>;
export const toast = (text: string, long = false): Thunk => (d, get) => {
  d(uiActions.toastShown({ text, long }));
  const id = get().ui.toasts[0]?.id;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { if (id) d(uiActions.toastGone(id)); }, long ? 9000 : 2800);
};
/** The message, without what Electron puts in front. */
export const plain = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']*': \w*(Error|Request): /, '');
export const problem = (e: unknown): Thunk => d => { d(toast(plain(e), true)); };

// ---- workspaces -------------------------------------------------------------------------------------------
export const openWorkspace = (name: WorkspaceName): Thunk<Promise<void>> => async (d, get) => {
  let note: string | null, w, r;
  try { r = await window.proofsheet.workspaceLoad(name); note = r.note; w = r.json ? readWorkspace(r.json, name) : newWorkspace(name); } catch (e) { d(uiActions.dialogOpened({ kind: 'message', title: 'Can’t open the saved data', text: plain(e) })); return; }
  const fresh = !r.json && name === 'main';
  if (!r.json && name === 'demo') w.catalog.papers = await demoProfiles(w.catalog.papers);
  forgetAll();
  d(workspaceLoaded(w));
  d(uiActions.loaded({ workspace: name, saved: w.ui }));
  whenMissing(id => { const p = get().photos.byId[id]; if (p && !p.missing) d(checkFiles()); });
  void d(checkFiles());
  void d(missingThumbs());
  if (fresh) void d(findDefaults(true));
  if (note) d(toast(note, true));
};
export const switchWorkspace = (name: WorkspaceName, save: () => Promise<void>): Thunk<Promise<void>> => async d => {
  await save(); await window.proofsheet.workspaceCurrent(name); await d(openWorkspace(name));
  d(toast(name === 'demo' ? 'Demo data opened. Nothing in it is real.' : 'Your data opened'));
};
export const resetWorkspace = (name: WorkspaceName): Thunk<Promise<void>> => async d => {
  const w = newWorkspace(name);
  if (name === 'demo') w.catalog.papers = await demoProfiles(w.catalog.papers);
  forgetAll(); d(workspaceLoaded(w)); d(uiActions.loaded({ workspace: name, saved: w.ui })); d(toast('Demo data reset')); void d(missingThumbs());
};
/** Pictures for history records that have none: the demo's. */
const missingThumbs = (): Thunk<Promise<void>> => async (d, get) => {
  for (const r of get().history.records.filter(x => !x.thumb)) {
    const s = get(), cx = selectCtx(s), known = r.imgs.filter(i => s.photos.byId[i.id]); if (!known.length) continue;
    try {
      const page = r.strip ? stripPage(cx, { ...r.strip.setup, img: known[0].id }, [r.sheet], {}, '') : sheetPage(cx, r.sheet, {});
      if (!page?.items.length) continue;
      await Promise.all([...new Set(page.items.map(i => i.photo))].map(id => ensurePhoto(s.photos.byId[id])));
      const thumb = await pageThumb(page);
      if (get().history.records.some(x => x.id === r.id)) d(historyActions.thumbSet({ id: r.id, thumb }));
    } catch { /* stays without a picture */ }
  }
};
/** The demo papers get invented profiles, so that soft proofing can be tried. */
async function demoProfiles(papers: Record<string, Paper>): Promise<Record<string, Paper>> {
  const out: Record<string, Paper> = {};
  for (const p of Object.values(papers)) {
    const profiles: Record<string, PaperProfile> = {};
    for (const [printer, name] of Object.entries(DEMO_PROFILE_NAMES[p.id] ?? {})) {
      if (!name) continue;
      const bytes = makePaper(name + ' (demo, made up)', DEMO_PAPER_LOOK[p.id]), fileName = name + ' (demo).icc', fileId = await window.proofsheet.profileStore(fileName, bytes);
      profiles[printer] = { ...profileFrom(fileId, fileName, await ensureProfile(fileId, bytes)), description: name, demo: true };
    }
    out[p.id] = { ...p, profiles };
  }
  return out;
}

// ---- photos --------------------------------------------------------------------------------------------------
const checkFiles = (): Thunk<Promise<void>> => async (d, get) => {
  const list = Object.values(get().photos.byId).filter(p => p.path); if (!list.length) return;
  const there = await window.proofsheet.photoExists(list.map(p => p.path!)), gone = list.filter((_, i) => !there[i]).map(p => p.id);
  if (list.some((p, i) => !!p.missing !== !there[i])) d(photosActions.missingFound(gone));
};
export const importFiles = (files: FileInfo[]): Thunk<Promise<string[]>> => async (d, get) => {
  const known = new Set(Object.values(get().photos.byId).map(p => p.path)), ids: string[] = [], bad: string[] = [];
  for (const f of files) {
    if (known.has(f.path)) continue;
    known.add(f.path);
    const id = newId('p');
    try {
      const source = await sourceOf({ id, path: f.path } as Photo), r = await call('photo', { key: id, source });
      d(photosActions.imported([{ id, name: f.name, path: f.path, px: r.px, own: '8x10', space: r.space }]));
      await window.proofsheet.thumbWrite(id, new Uint8Array(await r.thumb.arrayBuffer()));
      ids.push(id);
    } catch (e) { bad.push(`${f.name}: ${(e as Error).message}`); }
  }
  if (ids.length) d(uiActions.photoSelected(ids[0]));
  d(toast(bad.length ? `Couldn’t read ${bad.join('; ')}` : ids.length ? `${ids.length} photo${ids.length > 1 ? 's' : ''} imported` : files.length ? 'Already imported' : 'Those files aren’t photos that Proofsheet can read', bad.length > 0));
  return ids;
};
export const chooseAndImport = (): Thunk<Promise<void>> => async d => { const f = await window.proofsheet.photosChoose(); if (f.length) await d(importFiles(f)); };
export const importDropped = (list: FileList): Thunk<Promise<string[]>> => async d => d(importFiles(await window.proofsheet.photosRegister([...list].map(f => window.proofsheet.pathOf(f)).filter(Boolean))));
export const relinkPhoto = (id: string): Thunk<Promise<void>> => async (d, get) => {
  const [f] = await window.proofsheet.photosChoose(), p = get().photos.byId[id]; if (!f || !p) return;
  try {
    const r = await call('photo', { key: id, source: await sourceOf({ ...p, path: f.path }) });
    if (Math.abs(r.px[0] / r.px[1] - p.px[0] / p.px[1]) > 0.01) { d(toast('That photo has a different shape, so it can’t be the same one.', true)); return; }
    forgetPhoto(id); d(photosActions.relinked({ id, path: f.path, px: r.px, space: r.space })); d(toast(`${p.name} found again`));
  } catch (e) { d(problem(e)); }
};
export const removePhoto = (id: string): Thunk => (d, get) => { if (get().ui.selImg === id) d(uiActions.photoSelected(null)); d(photosActions.removed(id)); forgetPhoto(id); };

// ---- paper profiles ---------------------------------------------------------------------------------------------
const rgbText = (c: number[]) => `rgb(${c.join(',')})`;
function profileFrom(fileId: string, fileName: string, f: ProfileFacts): PaperProfile {
  return { fileId, fileName, description: f.description || fileName, copyright: f.copyright, version: f.version, white: f.white, black: f.black, intents: f.intents };
}
/** Load a profile into the worker and note if it can be used. */
export const loadProfile = (fileId: string): Thunk<Promise<void>> => async (d, get) => {
  if (get().devices.profiles[fileId]) return;
  d(devicesActions.profileState({ fileId, state: { state: 'loading' } }));
  try { const f = await ensureProfile(fileId); d(devicesActions.profileState({ fileId, state: { state: 'ok', white: f.white, black: f.black, paperRgb: rgbText(f.whiteRgb) } })); }
  catch (e) { d(devicesActions.profileState({ fileId, state: { state: 'bad', message: (e as Error).message } })); }
};
/** Let the user pick an ICC file (or take one from the list of installed ones). Throws with a plain message when it can't be used. */
export const pickProfile = (path?: string): Thunk<Promise<PaperProfile | null>> => async d => {
  const f = path ? await window.proofsheet.profileImportPath(path) : await window.proofsheet.profileChoose();
  if (!f) return null;
  const facts = await ensureProfile(f.fileId, f.bytes);
  d(devicesActions.profileState({ fileId: f.fileId, state: { state: 'ok', white: facts.white, black: facts.black, paperRgb: rgbText(facts.whiteRgb) } }));
  return profileFrom(f.fileId, f.fileName, facts);
};
/** Look for Epson's and Canon's ICC profiles on this computer and give them to their papers. Only fills gaps. */
export const findDefaults = (quiet = false): Thunk<Promise<number>> => async (d, get) => {
  if (get().ui.workspace !== 'main') return 0;
  const [installed, queues] = await Promise.all([window.proofsheet.profilesInstalled().catch(() => []), window.proofsheet.queues().catch(() => [])]), plan = planDefaults(get().catalog, installed, queues);
  if (plan.printers.length || plan.papers.length) d(catalogActions.defaultsAdded(plan));
  let n = 0; const bad: string[] = [];
  for (const p of plan.profiles) {
    if (get().ui.workspace !== 'main') return n;
    try { const got = await d(pickProfile(p.path)); if (got) { d(catalogActions.profileSet({ paper: p.paper, printer: p.printer, profile: p.standIn ? { ...got, standIn: p.standIn } : got })); n++; } }
    catch (e) { bad.push(`${p.path.split('/').pop()}: ${(e as Error).message}`); }
  }
  if (bad.length) d(toast(`Some profiles can’t be used. ${bad.join('; ')}`, true));
  else if (n) d(toast(`ICC profiles found for ${n} papers`));
  else if (!quiet) d(toast('No more ICC profiles were found on this computer'));
  return n;
};
export const setProfile = (paper: string, printer: string, profile: PaperProfile | null): Thunk => d => { d(catalogActions.profileSet({ paper, printer, profile })); };

// ---- printers -------------------------------------------------------------------------------------------------------
export const readInk = (printer: string): Thunk<Promise<void>> => async (d, get) => {
  const p = get().catalog.printers[printer]; if (!p || p.demoInk) return;
  d(devicesActions.inkAsked(printer));
  const result = await window.proofsheet.ink(p.route).catch((e: Error) => ({ ok: false as const, message: e.message }));
  d(devicesActions.inkRead({ printer, result, at: Date.now() }));
};
export const isEt8550 = (f: FoundPrinter) => /ET-?8550/i.test(`${f.model} ${f.name}`);
/** Look for the ET-8550 and use it, if there is exactly one. */
export const findEt8550 = (printer: string): Thunk<Promise<void>> => async (d, get) => {
  d(toast('Looking for the printer…'));
  try {
    const all = (await window.proofsheet.printersFind()).filter(isEt8550), p = get().catalog.printers[printer];
    if (all.length !== 1 || p?.route.kind !== 'epson') { d(toast(all.length ? 'More than one ET-8550 answered. Choose one.' : 'No ET-8550 answered. Is it on, and on the same network?', true)); d(uiActions.dialogOpened({ kind: 'printer', id: printer })); return; }
    d(catalogActions.printerSaved({ ...p, route: { ...p.route, uri: all[0].uri } })); d(toast(`Found ${all[0].name}`)); void d(readInk(printer));
  } catch (e) { d(problem(e)); }
};
export const findQueues = (): Thunk<Promise<void>> => async d => { d(devicesActions.queuesFound(await window.proofsheet.queues().catch(() => []))); };

// ---- preset files ------------------------------------------------------------------------------------------------------
export const exportPreset = (p: Preset): Thunk<Promise<void>> => async d => {
  const path = await window.proofsheet.saveText('Export preset', `${p.name}.proofsheet`, JSON.stringify({ proofsheetPreset: 1, name: p.name, groups: p.groups, data: p.data, versions: p.versions, v: p.v }, null, 2));
  if (path) d(toast('Preset exported'));
};
export const importPreset = (): Thunk<Promise<void>> => async d => {
  const f = await window.proofsheet.openText('Import preset', 'proofsheet'); if (!f) return;
  try {
    const j = JSON.parse(f.text) as Partial<Preset> & { proofsheetPreset?: number };
    if (j.proofsheetPreset !== 1 || typeof j.name !== 'string' || !j.data || !j.groups) throw new Error('This is not a Proofsheet preset.');
    const v = Number.isInteger(j.v) && j.v! > 0 ? j.v! : 1, p: Preset = { id: newId('u'), name: j.name.slice(0, 200), builtin: false, v, groups: { paper: !!j.groups.paper, layout: !!j.groups.layout, color: !!j.groups.color, output: !!j.groups.output }, data: j.data, versions: Array.isArray(j.versions) && j.versions.length ? j.versions : [{ v, t: Date.now(), note: 'Imported', data: j.data }] };
    d(presetsActions.created(p)); d(uiActions.presetSelected(p.id)); d(toast(`Imported ${p.name}`));
  } catch (e) { d(problem(e instanceof SyntaxError ? new Error('This is not a Proofsheet preset.') : e)); }
};
