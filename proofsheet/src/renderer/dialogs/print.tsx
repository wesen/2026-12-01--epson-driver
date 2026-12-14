import { useEffect, useState } from 'react';
import { checkSheet, hasErrors } from '@shared/checks';
import { layoutOf } from '@shared/geometry';
import { loadedIn, loadedText } from '@shared/loaded';
import { LEVEL_NAMES, levelOf, MAX_COPIES } from '@shared/catalog';
import type { Paper, Printer, Sheet } from '@shared/types';
import { Btn, Check, KV, Msgs, Mut, Row, Seg } from '../components/controls';
import { useAct, useApp } from '../store';
import { profileText, selectCtx, selectLoaded, selectStripSheet } from '../store/selectors';
import { nextEdition, nextEditions } from '../store/slices/data';
import { nextRecordId } from '../store/slices/history';
import { readInk } from '../store/thunks/app';
import { printSheets, printStrip, stripSheet, type Target } from '../store/thunks/print';
import { printsOf } from '../store/thunks/sheets';
import { Cancel, Frame } from './Dialogs';

type How = 'print' | 'file' | 'record';

/** Where it goes: printer, file or only the history. Returns the target, or null when a file dialog was cancelled. */
function useTarget(name: string) {
  const printer = useApp(s => s.catalog.printers[s.catalog.printer]), can = printer.route.kind !== 'none', [how, setHow] = useState<How>(can ? 'print' : 'record'), [format, setFormat] = useState<'tiff' | 'pdf'>('tiff'), [wanted, setCopies] = useState(1), [dry, setDry] = useState(false);
  const several = how === 'print' && (printer.route.kind === 'cups' || (printer.route.kind === 'epson' && !printer.route.python)), copies = several ? wanted : 1;
  // The paper may have changed since the printer was asked last. Print waits for the answer, or nobody would see the warning.
  const act = useAct(), read = useApp(s => s.devices.ink[printer.id]), uri = printer.route.kind === 'epson' ? printer.route.uri : '', [asked, setAsked] = useState(!uri);
  useEffect(() => { if (uri) void act(readInk(printer.id)).finally(() => setAsked(true)); }, [act, uri, printer.id]);
  const make = async (): Promise<Target | null> => {
    if (how === 'record') return { kind: 'record' };
    if (how === 'print') return { kind: 'print', copies, dryRun: printer.route.kind === 'epson' && dry };
    const path = await window.proofsheet.savePath('Save page', `${name}.${format === 'tiff' ? 'tif' : 'pdf'}`, format === 'tiff' ? 'tif' : 'pdf');
    return path ? { kind: 'file', path, format } : null;
  };
  const fields = <>
    <Seg label="Do" value={how} options={[...(can ? [['print', 'Print'] as const] : []), ['file', 'Save as file'], ['record', 'Record only']]} onChange={setHow} />
    {how === 'file' ? <><Seg label="File" value={format} options={[['tiff', 'TIFF'], ['pdf', 'PDF']]} onChange={setFormat} /><Mut>A file is not a print, so it isn’t written into History.</Mut></> : null}
    {several ? <Row label="Copies" id="pdN"><input id="pdN" type="number" min={1} max={MAX_COPIES} value={copies} style={{ maxWidth: 100 }} onChange={e => setCopies(Math.max(1, Math.min(MAX_COPIES, Math.round(+e.target.value) || 1)))} /></Row> : null}
    {how === 'print' && printer.route.kind === 'epson' ? <Check id="pdDry" label="Only build the job, don’t print (to test)" on={dry} onChange={setDry} /> : null}
    {how === 'record' ? <Mut>{can ? 'Writes the full recipe into History, for a print made elsewhere. ' : `${printer.name} has no connection${printer.demo ? ', because it is a demo printer' : ''}. `}Uses a sheet from the box{can ? '' : ' and numbers the edition'}.</Mut> : null}
  </>;
  return { how, fields, make, waits: how === 'print' && !dry && !asked, paper: (sh: Sheet) => <LoadedRow sheet={sh} asked={asked} failed={read?.ok === false ? read.message : ''} />, copies, dry: how === 'print' && dry, verb: how === 'file' ? 'Save…' : how === 'record' ? 'Record' : dry ? 'Build' : 'Print' };
}

/** What is set for a sheet's feeder on the printer. */
function LoadedRow({ sheet, asked, failed }: { sheet: Sheet; asked: boolean; failed: string }) {
  const cat = useApp(s => s.catalog), units = useApp(s => s.settings.units), loaded = useApp(selectLoaded), l = loadedIn(sheet.source, loaded);
  return <span id="pdLoaded">{!asked ? 'Asking the printer…' : failed || (!loaded?.length ? 'The printer does not tell' : sheet.source === 'auto' ? 'The printer chooses' : l ? loadedText(cat, l, units) : 'Not set')}</span>;
}

const quality = (printer: Printer, paper: Paper | undefined, sh: Sheet): [string, string] | null => (printer.route.kind === 'epson' ? ['Quality', LEVEL_NAMES[levelOf(paper, printer, sh.out)]] : null);

export function PrintDialog({ ids }: { ids: string[] }) {
  const act = useAct(), state = useApp(s => s), cx = selectCtx(state), list = state.sheets.list.filter(s => ids.includes(s.id)), sh = list[0], many = list.length > 1, [ed, setEd] = useState(false), [of, setOf] = useState(String(state.settings.editionSize));
  const n = sh ? state.sheets.list.indexOf(sh) + 1 : 0, t = useTarget(`sheet-${n}`);
  if (!sh) return null;
  const direct = cx.printer.route.kind === 'epson' && !!cx.printer.route.uri, P = cx.catalog.papers[sh.paper], lot = state.lots[sh.paper]?.lot, all = list.map(s => ({ s, n: state.sheets.list.indexOf(s) + 1, checks: checkSheet(cx, s, state.lots, selectLoaded(state)), photos: [...new Set(layoutOf(cx, s).items.map(i => i.id))] }));
  const checks = many ? all.flatMap(a => a.checks.map(c => ({ ...c, text: `Sheet ${a.n}: ${c.text}` }))) : all[0].checks, blocked = t.how === 'print' ? hasErrors(checks) || all.some(a => !a.photos.length) : t.how === 'file' ? many || !all[0].photos.length || !!cx.photos[all[0].photos.find(i => cx.photos[i].missing) ?? ''] : all.every(a => !a.photos.length);
  const size = Math.max(1, Math.min(999, Math.round(+of) || 25)), can = !t.dry && t.how !== 'file';
  const go = async () => { const target = await t.make(); if (target) void act(printSheets(list.map(s => s.id), target, ed && can ? { of: size } : null)); };
  return <Frame title={many ? `Print ${list.length} sheets` : `Print sheet ${n}`} foot={<><Cancel /><Btn id="doPrint" pri disabled={blocked || t.waits} onClick={() => void go()}>{t.verb}</Btn></>}>
    <KV rows={many ? [['Printer', cx.printer.name], ['Sheets', all.map(a => <div key={a.s.id}>Sheet {a.n}: {cx.catalog.papers[a.s.paper]?.short}, {cx.catalog.media[a.s.media]?.label}, {a.photos.length} photo{a.photos.length === 1 ? '' : 's'}</div>)]] : [
      ['Printer', `${cx.printer.name} · ${cx.catalog.feeders[sh.source]?.name ?? sh.source}`], ['Paper', `${P?.name} · ${cx.catalog.media[sh.media]?.label}${lot ? ' · lot ' + lot : ''}`], direct ? ['On the printer', t.paper(sh)] : null, quality(cx.printer, P, sh),
      ['Color', profileText(state, sh) + (sh.color.mode === 'app' ? ` · ${sh.color.intent === 'rel' ? 'Relative' : 'Perceptual'}` : '')], ['Photos', all[0].photos.map(i => cx.photos[i].name).join(', ') || 'None']]} />
    {checks.length ? <Msgs list={checks} /> : <div className="ok">All checks pass.</div>}
    {t.fields}
    {many && t.how === 'file' ? <div className="warn">Save one sheet at a time.</div> : null}
    {can ? <>
      <Check id="pdEd" label="Number as a limited edition" on={ed} onChange={setEd} />
      <Row label="Edition size" id="pdOf"><input id="pdOf" type="number" min={1} max={999} value={of} disabled={!ed} style={{ maxWidth: 100 }} onChange={e => setOf(e.target.value)} /></Row>
      {ed && !many ? <Mut>{[...printsOf(layoutOf(cx, sh).items.map(i => i.id), t.copies)].map(([i, count]) => { const e = nextEditions(state.editions[i], i, size, count); return `${cx.photos[i].name}: ${e ? `${e.map(x => x.n).join(', ')} of ${e[0].of}` : nextEdition(state.editions[i], i, size) ? `not enough numbers left for ${count} prints` : 'sold out'}`; }).join(' · ')}</Mut> : null}
    </> : null}
    {t.how === 'print' && !t.dry ? <Mut>Printing starts as soon as you press Print. The exact recipe is kept in History.</Mut> : null}
  </Frame>;
}

export function StripPrintDialog() {
  const act = useAct(), state = useApp(s => s), cx = selectCtx(state), photo = state.strip.img ? cx.photos[state.strip.img] : undefined, src = selectStripSheet(state), id = nextRecordId(state.history, 'strip'), t = useTarget(id);
  if (!photo) return null;
  const sh = { ...stripSheet(state), cells: [photo.id] }, checks = checkSheet(cx, sh, state.lots, selectLoaded(state)).filter(c => !/prints at|no photos/.test(c.text)), P = cx.catalog.papers[sh.paper], lot = state.lots[sh.paper]?.lot;
  const go = async () => { const target = await t.make(); if (target) void act(printStrip(target)); };
  return <Frame title={`Print test strip ${id}`} foot={<><Cancel /><Btn id="doPrint" pri disabled={t.how === 'print' ? hasErrors(checks) || t.waits : t.how === 'file' && !!photo.missing} onClick={() => void go()}>{t.verb}</Btn></>}>
    <KV rows={[['Printer', `${cx.printer.name} · ${cx.catalog.feeders[sh.source]?.name ?? sh.source}`], ['Paper', `${P?.name} · ${cx.catalog.media[sh.media]?.label}${lot ? ' · lot ' + lot : ''}`], cx.printer.route.kind === 'epson' && cx.printer.route.uri ? ['On the printer', t.paper(sh)] : null, quality(cx.printer, P, sh), ['Photo', photo.name], ['Color', profileText(state, src)]]} />
    {checks.length ? <Msgs list={checks} /> : <div className="ok">All checks pass.</div>}
    {t.fields}
  </Frame>;
}
