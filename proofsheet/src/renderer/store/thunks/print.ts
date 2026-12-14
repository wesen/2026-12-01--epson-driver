/** Printing, saving to files, and recording. */
import { nanoid } from '@reduxjs/toolkit';
import { EPSON_FEEDERS, EPSON_PIXELS, levelOf, newSheet, OPS } from '@shared/catalog';
import { checkSheet, hasErrors } from '@shared/checks';
import { adjustmentsFor, type Ctx } from '@shared/geometry';
import type { PageSpec, PrintProgress, PrintResult } from '@shared/ipc';
import { sheetPage, stripPage, type Page } from '@shared/page';
import { patches, stripSource } from '@shared/strip';
import type { EditionNumber, HistoryRecord, JobInfo, Op, Sheet } from '@shared/types';
import { IN, inch } from '@shared/units';
import { profileBytes, sourceOf } from '../../color/client';
import { computer, Helpers, howMany } from '../../color/helpers';
import type { PageColor } from '../../color/protocol';
import { pageThumb } from '../../images/thumb';
import { adjustmentsActions, nextEdition, printRecorded, statusChanged } from '../slices/data';
import { historyActions, nextRecordId } from '../slices/history';
import { jobsActions } from '../slices/live';
import { uiActions } from '../slices/ui';
import { photoNames, profileText, selectCtx, selectPrinter, selectProfile, selectSheet, selectStripSheet } from '../selectors';
import type { RootState, Thunk } from '../index';
import { problem, toast } from './app';
import { editionNumbers, printsOf } from './sheets';

export type Target = { kind: 'print'; copies: number; dryRun: boolean } | { kind: 'file'; path: string; format: 'tiff' | 'pdf' } | { kind: 'record' };
const BAND = 256, MAX_PAGE = 40000;

// ---- how a page becomes pixels ---------------------------------------------------------------------------
interface Raster { width: number; height: number; scale: number; ox: number; oy: number; ppi: number }
/** The pixels of a page. The direct ET-8550 route gets exactly the printable pixels its tool wants. */
export function rasterFor(cx: Ctx, sh: Sheet, page: { W: number; H: number }, target: Target): Raster {
  if (target.kind === 'print' && cx.printer.route.kind === 'epson') {
    const [a, b] = EPSON_PIXELS[sh.media], [width, height] = page.W > page.H ? [b, a] : [a, b], scale = 360 / IN;
    return { width, height, scale, ox: (page.W - width / scale) / 2, oy: (page.H - height / scale) / 2, ppi: 360 };
  }
  const ppi = sh.out.ppi, scale = ppi / IN;
  return { width: Math.max(1, Math.round(page.W * scale)), height: Math.max(1, Math.round(page.H * scale)), scale, ox: 0, oy: 0, ppi };
}

/** Who wants to hear about a page that is being printed. */
const reports = new Map<string, (p: PrintProgress) => void>();
export const reported = (id: string, p: PrintProgress) => reports.get(id)?.(p);

/** Pages that are under way, by the id of their card. page: the page was handed over, and this is its id. */
interface Running { stop: boolean; page: string | null }
const running = new Map<string, Running>();
/** Stop a page. The answer comes as the result of the print. */
export const cancelJob = (id: string): Thunk<Promise<void>> => async d => {
  const r = running.get(id); if (!r || r.stop) return;
  r.stop = true; d(jobsActions.canceling({ id, on: true }));
  if (!r.page) return;      // renderPage looks at `stop`
  const again = () => { r.stop = false; d(jobsActions.canceling({ id, on: false })); };
  try { if (!(await window.proofsheet.pageCancel(r.page))) again(); } catch (e) { again(); d(problem(e)); }
};
const CANCELED = new Error('Canceled');

async function renderPage(s: RootState, run: Running, sh: Sheet, page: Page, target: Target, title: string, progress: (part: number, sending?: boolean) => void, report: (p: PrintProgress) => void): Promise<PrintResult> {
  const cx = selectCtx(s), r = rasterFor(cx, sh, page, target), route = cx.printer.route, profile = selectProfile(s, sh), api = window.proofsheet;
  if (r.width > MAX_PAGE || r.height > MAX_PAGE) throw new Error('This page is too long for that resolution. Choose 360 ppi or a shorter page.');
  const color: PageColor = sh.color.mode === 'app' && profile ? { mode: 'paper', paper: profile.fileId, intent: sh.color.intent, bpc: sh.color.bpc } : { mode: 'srgb' };
  let spec: PageSpec['target'], embed: string | null = null;
  if (target.kind === 'file') { spec = { kind: 'file', path: target.path, format: target.format }; embed = color.mode === 'paper' ? color.paper : 'sRGB'; }
  else if (target.kind === 'print' && route.kind === 'cups') {
    // Paper numbers go out untagged, so that nothing converts them again.
    spec = { kind: 'cups', queue: route.queue, options: [route.options, color.mode === 'paper' ? route.noColorOptions : ''].join(' ').trim(), copies: target.copies, media: { w: page.W, h: page.H } };
    embed = color.mode === 'paper' ? null : 'sRGB';
  } else if (target.kind === 'print' && route.kind === 'epson') spec = { kind: 'epson', uri: route.uri, paper: s.catalog.papers[sh.paper].driverName ?? '', size: sh.media, feeder: EPSON_FEEDERS[sh.source]?.job ?? '', level: levelOf(s.catalog.papers[sh.paper], cx.printer, sh.out), copies: target.copies, bw: sh.color.mode === 'bw' ? sh.color.bw : null, dryRun: target.dryRun, python: !!route.python };
  else throw new Error('This printer has no connection. Save a file, or record the print only.');

  // Load only as much of each photo as the page needs.
  const photos = [...new Set(page.items.map(i => i.photo))].map(key => {
    const uses = page.items.filter(i => i.photo === key), need = Math.max(...uses.map(i => { const [w, h] = i.rot ? [i.h, i.w] : [i.w, i.h]; return Math.max((w * r.scale) / i.crop.w, (h * r.scale) / i.crop.h); }));
    const photo = s.photos.byId[key], max = Math.ceil(need * 1.5), whole = photo.px[0] * photo.px[1] * 4;
    return { key, photo, max, whole, bytes: whole * Math.min(1, max / Math.max(...photo.px)) ** 2 };
  });
  const bands = Math.ceil(r.height / BAND), pc = computer(), helpers = new Helpers(howMany({ ...pc, bands, photoBytes: photos.reduce((a, p) => a + p.bytes, 0) }));
  let finishing = false, id: string | null = null;
  try {
    id = await api.pageBegin({ width: r.width, height: r.height, ppi: r.ppi, title, embed, target: spec }, s.settings.toolsFolder, s.settings.pythonPath);
    if (color.mode === 'paper') await helpers.all('profile', { id: color.paper, bytes: await profileBytes(color.paper) });
    // A few photos are opened at the same time, if the memory allows it.
    const together = Math.min(helpers.count, howMany({ ...pc, bands: 99, photoBytes: Math.max(...photos.map(p => p.whole)) })), todo = [...photos];
    await Promise.all(Array.from({ length: together }, async (_, h) => { for (let p; (p = todo.shift());) await helpers.hold(p.key, await helpers.call(h, 'full', { source: await sourceOf(p.photo), max: p.max })); }));
    // The helpers work ahead. The parts go out in order.
    const ahead = new Map<number, Promise<Uint8Array>>(); let asked = 0;
    const go = () => { if (run.stop) throw CANCELED; };
    for (let n = 0; n < bands; n++) {
      go();
      for (; asked < bands && asked < n + helpers.count + 2; asked++) ahead.set(asked, helpers.call(asked, 'band', { page, scale: r.scale, width: r.width, height: r.height, ox: r.ox, oy: r.oy, y0: asked * BAND, rows: Math.min(BAND, r.height - asked * BAND), color, sharpen: sh.out.sharpen }));
      const b = await ahead.get(n)!; ahead.delete(n);
      await api.pageBand(id, b); progress(Math.min(1, ((n + 1) * BAND) / r.height));
    }
    helpers.end();      // printing takes minutes; the memory is not needed for that
    go(); finishing = true; run.page = id; progress(1, true); reports.set(id, report);
    return await api.pageFinish(id);
  } catch (e) {
    if (id && !finishing) await api.pageCancel(id).catch(() => undefined);
    if (e === CANCELED) return { state: 'canceled', message: `Canceled. Nothing was ${target.kind === 'file' ? 'saved' : 'printed'}.`, details: '', pages: 0 };
    throw e;
  } finally { if (id) reports.delete(id); helpers.end(); }
}

// ---- records ---------------------------------------------------------------------------------------------------
function makeRecord(s: RootState, sh: Sheet, page: Page, o: Partial<HistoryRecord> & { id: string; thumb: string; job: JobInfo }): HistoryRecord {
  const printer = s.catalog.printers[s.catalog.printer], preset = sh.preset ? s.presets.find(p => p.id === sh.preset!.id) : null;
  return {
    kind: 'print', t: Date.now(), printer: printer.id, printerName: printer.name, status: 'kept', reason: '', notes: '', sheet: structuredClone(sh), paperName: s.catalog.papers[sh.paper]?.name ?? '',
    imgs: [...new Set(page.items.map(i => i.photo))].map(id => ({ id, name: s.photos.byId[id]?.name ?? id, adj: structuredClone(adjustmentsFor(sh, id, s.adjustments)) })),
    lot: s.lots[sh.paper]?.lot ?? '', preset: sh.preset ? { id: sh.preset.id, name: preset?.name ?? '', v: sh.preset.v } : null, edition: null,
    profile: profileText(s, sh), profileId: sh.color.mode === 'app' ? selectProfile(s, sh)?.fileId ?? null : null, ...(printer.demo ? { demo: true } : {}), ...o
  };
}
const routeName = (s: RootState, t: Target): JobInfo['route'] => (t.kind === 'record' ? 'record' : t.kind === 'file' ? 'file' : s.catalog.printers[s.catalog.printer].route.kind === 'epson' ? 'epson' : 'cups');

/** How long the last job with this size, paper, quality and number of copies took on this printer. */
export function lastTime(s: RootState, sh: Sheet, copies: number): number | null {
  const bw = (x: Sheet) => x.color.mode === 'bw', P = s.catalog.papers[sh.paper], level = (x: Sheet) => levelOf(P, s.catalog.printers[s.catalog.printer], x.out);
  return s.history.records.find(r => r.job.seconds && r.job.state === 'done' && r.job.copies === copies && r.printer === s.catalog.printer && r.sheet.media === sh.media && r.sheet.paper === sh.paper && r.sheet.out.quality === sh.out.quality && level(r.sheet) === level(sh) && bw(r.sheet) === bw(sh))?.job.seconds ?? null;
}

/**
 * Do it, and write it down. A failed job leaves no record. A saved file is not a print, so it isn't recorded either.
 * s: everything as it was at the start. The user may change it while the job runs, but the record says what was printed.
 */
async function output(d: Parameters<Thunk>[0], get: () => RootState, s: RootState, sh: Sheet, page: Page, target: Target, title: string, kind: 'print' | 'strip', more: (job: JobInfo) => Partial<HistoryRecord>): Promise<HistoryRecord | null> {
  // What is written down is what was printed, also when the paper does not have the chosen level.
  if (routeName(s, target) === 'epson') sh = { ...sh, out: { ...sh.out, level: levelOf(s.catalog.papers[sh.paper], s.catalog.printers[s.catalog.printer], sh.out) } };
  let job: JobInfo = { route: routeName(s, target), state: 'done', message: 'Recorded only. Proofsheet did not print it.', copies: target.kind === 'print' ? target.copies : 1 };
  if (target.kind !== 'record') {
    const id = nanoid(), from = Date.now(), printer = s.catalog.printers[s.catalog.printer], route = printer.route.kind, run: Running = { stop: false, page: null };
    running.set(id, run);
    d(jobsActions.started({ id, title, from, to: target.kind === 'file' ? 'file' : target.dryRun ? 'test' : route === 'cups' ? 'queue' : 'printer', copies: job.copies, direct: target.kind === 'print' && !target.dryRun && printer.route.kind === 'epson' && !printer.route.python ? printer.id : null, last: target.kind === 'print' && !target.dryRun ? lastTime(s, sh, target.copies) : null }));
    let last = 0;
    try {
      const r = await renderPage(s, run, sh, page, target, title, (part, sending) => { if (sending || part - last > 0.02) { last = part; d(jobsActions.progressed({ id, part, phase: sending ? 'sending' : undefined })); } }, p => d(jobsActions.reported({ id, progress: p, at: Date.now() })));
      const until = Date.now();
      d(jobsActions.ended({ id, phase: r.state, message: r.message, details: r.details, until }));
      const pages = r.pages ?? 0;
      if (r.state === 'canceled' && !pages) return null;      // the card says it
      if (r.state === 'failed' || target.kind === 'file' || (target.kind === 'print' && target.dryRun)) { d(toast(r.message, true)); return null; }
      job = { ...job, state: r.state, message: r.message, seconds: Math.round((until - from) / 1000), ...(r.state === 'canceled' ? { copies: Math.min(pages, job.copies) } : {}) };
    } catch (e) {
      d(jobsActions.ended({ id, phase: 'failed', message: (e as Error).message, details: '', until: Date.now() })); d(problem(e)); return null;
    } finally { running.delete(id); }
  }
  // The number is taken last, right before the record is kept. Another job may have ended meanwhile.
  const thumb = await pageThumb(page), record = makeRecord(s, sh, page, { id: nextRecordId(get().history, kind), kind, thumb, job, ...more(job) });
  if (job.state === 'unclear') record.notes = `Not sure it printed: ${job.message}`;
  if (job.state === 'canceled') record.notes = job.message;
  d(printRecorded({ record, sheetsUsed: job.copies }));
  d(uiActions.recordSelected(record.id));
  return record;
}

/** The edition numbers of the first pages, when the others were not printed. ids: the photo of each picture on a page. */
export function numbersOf(numbers: EditionNumber[], ids: string[], pages: number): EditionNumber[] {
  const left = printsOf(ids, pages);
  return numbers.filter(e => { const n = left.get(e.img) ?? 0; left.set(e.img, n - 1); return n > 0; });
}
/** Edition numbers of prints that are still under way. */
let taken: EditionNumber[] = [];

export const printSheets = (ids: string[], target: Target, edition: { of: number } | null): Thunk<Promise<void>> => async (d, get) => {
  d(uiActions.dialogClosed());
  const done: HistoryRecord[] = [];
  for (const id of ids) {
    const s = get(), sh = s.sheets.list.find(x => x.id === id); if (!sh) continue;
    const cx = selectCtx(s), checks = checkSheet(cx, sh, s.lots), name = `Sheet ${s.sheets.list.indexOf(sh) + 1}`;
    if (target.kind !== 'record' && target.kind !== 'file' && hasErrors(checks)) { d(toast(`${name}: ${checks.find(c => c.level === 'err')!.text}`, true)); break; }
    const page = sheetPage(cx, sh, s.adjustments); if (!page.items.length) { d(toast(`${name} has no photos`)); continue; }
    let numbers: EditionNumber[] | null = null, r: HistoryRecord | null;
    if (edition) try { numbers = editionNumbers(s, printsOf(page.items.map(i => i.photo), target.kind === 'print' ? target.copies : 1), edition.of, taken); } catch (e) { d(problem(e)); break; }
    const mine = numbers ?? []; taken = [...taken, ...mine];
    try { r = await output(d, get, s, sh, page, target, `Proofsheet ${name}`, 'print', job => ({ edition: numbers && numbersOf(numbers, page.items.map(i => i.photo), job.copies) })); } finally { taken = taken.filter(e => !mine.includes(e)); }
    if (r) { done.push(r); if (r.job.state !== 'done') break; } else if (target.kind === 'print') break;
  }
  if (done.length === 1) { const r = done[0]; d(toast(r.job.state !== 'done' ? `${r.id}: ${r.job.message}` : `${r.id} recorded${r.edition ? ' · edition ' + r.edition.map(e => e.n + '/' + e.of).join(', ') : ''}`, r.job.state !== 'done')); }
  else if (done.length) d(toast(`${done.length} sheets recorded`));
};

// ---- test strips ----------------------------------------------------------------------------------------------------
export function stripSheet(s: RootState): Sheet {
  const T = s.strip, src = selectStripSheet(s), M = s.catalog.media[T.media], source = stripSource(s.catalog, selectPrinter(s), T, src);
  return newSheet({ paper: src.paper, media: T.media, source, orient: M?.h && M.h > M.w ? 'landscape' : 'portrait', cells: [], color: structuredClone(src.color), out: structuredClone(src.out) });
}
export function stripHead(s: RootState): string {
  const T = s.strip, photo = T.img ? s.photos.byId[T.img] : null; if (!photo) return '';
  const sh = selectStripSheet(s), lot = s.lots[sh.paper]?.lot;
  return `${nextRecordId(s.history, 'strip')} · ${photo.name}, ${T.region === 'detail' ? 'detail' : 'whole photo'} · ${OPS[T.a.op as Op].name} steps of ${T.a.step}${T.b.op !== 'none' ? ` × ${OPS[T.b.op].name} steps of ${T.b.step}` : ''} · ${s.catalog.papers[sh.paper].short}${lot ? ' lot ' + lot : ''} · ${sh.color.mode === 'app' ? profileText(s, sh) : sh.color.mode === 'bw' ? 'Advanced B&W' : 'driver color'} · ${new Date().toLocaleDateString()}`;
}
export const selectStripPage = (s: RootState) => stripPage(selectCtx(s), s.strip, s.sheets.list, s.adjustments, stripHead(s), selectStripSheet(s));

export const printStrip = (target: Target): Thunk<Promise<void>> => async (d, get) => {
  d(uiActions.dialogClosed());
  const s = get(), page = selectStripPage(s), T = s.strip; if (!page || !T.img) return;
  const sh = stripSheet(s), own = structuredClone(s.adjustments[T.img] ?? []), name = s.photos.byId[T.img].name;
  const r = await output(d, get, s, sh, page, target, `Proofsheet strip ${name}`, 'strip', () => ({
    status: 'test', imgs: [{ id: T.img!, name, adj: own }],
    strip: { op: OPS[T.a.op as Op].name + (T.b.op !== 'none' ? ' × ' + OPS[T.b.op].name : ''), step: T.a.step, count: patches(T).list.length, region: T.region === 'detail' ? 'detail' : 'whole photo', pick: null, setup: structuredClone(T) }
  }));
  if (r) d(toast(r.job.state !== 'done' ? `${r.id}: ${r.job.message}` : `${r.id} recorded. Pick a patch once it dries.`, r.job.state !== 'done'));
};
export const applyPick = (): Thunk => (d, get) => {
  const s = get(), T = s.strip, pk = patches(T).list[s.ui.pick]; if (!pk || !T.img || !pk.adj.length) return;
  // The newest strip of this photo with the same settings.
  const key = (x: typeof T) => JSON.stringify([x.img, x.a, x.b, x.region, x.rect, x.blind]), from = s.history.records.find(r => r.kind === 'strip' && r.strip && key(r.strip.setup) === key(T));
  d(adjustmentsActions.added({ photo: T.img, adj: pk.adj, from: from?.id ?? 'test strip' }));
  if (from) d(historyActions.pickSaved({ id: from.id, pick: pk.label }));
  d(uiActions.stripReset()); d(toast(`${pk.label} applied to ${s.photos.byId[T.img].name}`));
};

// ---- history ---------------------------------------------------------------------------------------------------------------
export const setStatus = (id: string, status: HistoryRecord['status']): Thunk => (d, get) => {
  const r = get().history.records.find(x => x.id === id); if (!r) return;
  d(statusChanged({ id, status, released: status === 'rejected' ? r.edition ?? [] : [] }));
};
export { nextEdition, photoNames, selectSheet, inch };
