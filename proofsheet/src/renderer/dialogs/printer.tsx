import { useEffect, useState } from 'react';
import { EPSON_FEEDER_LIST, newId } from '@shared/catalog';
import type { FoundPrinter, PrinterJob, PrintResult } from '@shared/ipc';
import type { Printer, PrintRoute } from '@shared/types';
import { fromUnit, inch, toUnit } from '@shared/units';
import { Btn, Check, KV, Mut, Select, TextRow } from '../components/controls';
import { useAct, useApp } from '../store';
import { catalogActions } from '../store/slices/data';
import { uiActions } from '../store/slices/ui';
import { findQueues, isEt8550, readInk, toast } from '../store/thunks/app';
import { say, STATES } from '../components/Jobs';
import { Inks } from '../modules/print';
import { Cancel, Frame } from './Dialogs';

export function PrinterDialog({ id }: { id: string | null }) {
  const act = useAct(), cat = useApp(s => s.catalog), queues = useApp(s => s.devices.queues), units = useApp(s => s.settings.units);
  const [p, setP] = useState<Printer>(() => (id && cat.printers[id]) || { id: newId('pr'), name: '', route: { kind: 'cups', queue: '', options: '', noColorOptions: '' }, maxW: inch(13), borderlessWidths: [], feeders: ['auto'], abw: false });
  const set = (c: Partial<Printer>) => setP(o => ({ ...o, ...c })), route = p.route, ok = !!p.name.trim() && p.feeders.length > 0 && (route.kind !== 'cups' || !!route.queue);
  /** The direct route has its own feeders, and the older tools know only one of them. */
  const direct = (r: PrintRoute) => EPSON_FEEDER_LIST.filter(f => r.kind === 'epson' && (!r.python || f.id === 'et-rear')), kind = (r: PrintRoute) => r.kind + (r.kind === 'epson' && r.python ? ' python' : '');
  const setRoute = (r: PrintRoute) => set({ route: r, abw: r.kind === 'epson', ...(kind(r) === kind(route) ? {} : { feeders: r.kind === 'epson' ? direct(r).map(f => f.id) : route.kind === 'epson' ? ['auto'] : p.feeders }) });
  useEffect(() => { void act(findQueues()); }, [act]);
  const close = () => act(uiActions.dialogOpened({ kind: 'settings', tab: 'printers' })), save = () => { if (!ok) return; act(catalogActions.printerSaved({ ...p, name: p.name.trim() })); act(toast(`${p.name.trim()} saved`)); close(); };
  return <Frame wide title={id ? 'Edit printer' : 'New printer'} onSubmit={save} foot={<>{id && Object.keys(cat.printers).length > 1 ? <Btn onClick={() => { act(catalogActions.printerDeleted(id)); close(); }}>Delete</Btn> : null}<Btn onClick={close}>Cancel</Btn><Btn id="printerSave" pri disabled={!ok} onClick={save}>Save</Btn></>}>
    <TextRow id="prnName" label="Name" value={p.name} onChange={v => set({ name: v })} />
    <Select id="prnRoute" label="Connection" value={route.kind} options={[['epson', 'ET-8550, direct'], ['cups', 'System print queue'], ['none', 'None: save files and record only']]} onChange={v => setRoute(v === 'epson' ? { kind: 'epson', uri: '' } : v === 'cups' ? { kind: 'cups', queue: queues[0] ?? '', options: '', noColorOptions: '' } : { kind: 'none' })} />
    {route.kind === 'epson' ? <>
      <TextRow id="prnUri" label="Address" value={route.uri} placeholder="ipps://printer-name.local:631/ipp/print" onChange={v => setRoute({ ...route, uri: v.trim() })} />
      <FindPrinters onPick={(uri, name) => { setRoute({ ...route, uri }); if (!p.name.trim()) set({ name, route: { ...route, uri } }); }} />
      <Mut>Sizes 4×6, 5×7, 8×10, Letter and A4, with borders, at 360 ppi. Cassette 1 takes only 4×6 and 5×7.</Mut>
      <Check id="prnPython" label="Use the older Python tools (needs the repository, Python and Docker)" on={!!route.python} onChange={v => setRoute({ ...route, python: v })} />
    </> : route.kind === 'cups' ? <>
      <Select id="prnQueue" label="Queue" value={route.queue} options={queues.map(q => [q, q] as const)} onChange={v => setRoute({ ...route, queue: v })} />
      <TextRow id="prnOpt" label="Options" value={route.options} placeholder="For example: MediaType=PremiumGlossy" onChange={v => setRoute({ ...route, options: v })} />
      <TextRow id="prnNoColor" label="Color off" value={route.noColorOptions} placeholder="For example: EPIJ_CMat=3" onChange={v => setRoute({ ...route, noColorOptions: v })} />
      <Mut>“Color off” is added when Proofsheet handles color, so that the driver doesn’t change the paper’s numbers again. “lpoptions -p QUEUE -l” lists what a driver knows.</Mut>
    </> : <Mut>Pages can be saved as files, and prints made elsewhere can be recorded.</Mut>}
    <TextRow id="prnMax" label={`Widest (${units})`} type="number" value={String(toUnit(p.maxW, units))} onChange={v => set({ maxW: Math.max(inch(2), fromUnit(+v || 0, units)) })} />
    <div className="two">
      <div><div className="grp">Feeders</div>{(route.kind === 'epson' ? direct(route) : Object.values(cat.feeders)).map(f => <Check key={f.id} label={f.name} on={p.feeders.includes(f.id)} onChange={v => set({ feeders: v ? [...p.feeders, f.id] : p.feeders.filter(x => x !== f.id) })} />)}</div>
      <div><div className="grp">Borderless widths</div><div className="checks">{[...new Map(Object.values(cat.media).filter(m => m.w <= p.maxW).map(m => [m.w, m])).values()].sort((a, b) => a.w - b.w).map(m => <Check key={m.w} label={`${toUnit(m.w, units)} ${units}`} disabled={route.kind === 'epson'} on={route.kind !== 'epson' && p.borderlessWidths.includes(m.w)} onChange={v => set({ borderlessWidths: v ? [...p.borderlessWidths, m.w] : p.borderlessWidths.filter(x => x !== m.w) })} />)}</div></div>
    </div>
    {id && cat.printers[id] ? <><div className="grp">Printer (as last saved)</div><Inks printer={id} />
      {cat.printers[id].route.kind === 'epson' ? <div className="btns"><Btn onClick={() => act(uiActions.dialogOpened({ kind: 'tool', tool: 'nozzle-check', printer: id }))}>Nozzle check…</Btn><Btn onClick={() => act(uiActions.dialogOpened({ kind: 'tool', tool: 'clean', printer: id }))}>Clean print head…</Btn><Btn onClick={() => act(uiActions.dialogOpened({ kind: 'printer-jobs', printer: id }))}>Waiting jobs…</Btn></div> : null}</> : null}
  </Frame>;
}

/** Printers that answer on the network. Only an ET-8550 can be used directly. */
function FindPrinters({ onPick }: { onPick: (uri: string, name: string) => void }) {
  const [found, set] = useState<FoundPrinter[] | 'busy' | string | null>(null);
  const go = () => { set('busy'); window.proofsheet.printersFind().then(set, (e: Error) => set(e.message)); };
  return <><div><Btn id="prnFind" disabled={found === 'busy'} onClick={go}>{found === 'busy' ? 'Looking…' : 'Find printers'}</Btn></div>
    {Array.isArray(found) ? found.length ? <div className="lst" id="prnFound">{found.map(f => <div key={f.uri}><span className="grow">{f.name}<br /><span className="mut">{isEt8550(f) ? f.uri : `${f.model || 'Unknown model'}: not an ET-8550`}</span></span><Btn disabled={!isEt8550(f)} onClick={() => onPick(f.uri, f.name)}>Use</Btn></div>)}</div>
      : <div className="warn">No printer answered. Is it on, and on the same network? On a Mac, Proofsheet must be allowed to look at the local network (System Settings → Privacy & Security → Local Network).</div> : found && found !== 'busy' ? <div className="err">{found}</div> : null}</>;
}

/** Asks first: both use something up. */
export function ToolDialog({ tool, printer }: { tool: 'nozzle-check' | 'clean'; printer: string }) {
  const act = useAct(), p = useApp(s => s.catalog.printers[printer]), settings = useApp(s => s.settings), [state, set] = useState<'ask' | 'busy' | PrintResult>('ask'), clean = tool === 'clean';
  if (!p || p.route.kind !== 'epson') return null;
  const uri = p.route.uri, go = async () => { set('busy'); set(await window.proofsheet.printerTool(tool, uri, !!(p.route.kind === 'epson' && p.route.python), settings.toolsFolder, settings.pythonPath).catch((e: Error) => ({ state: 'failed' as const, message: e.message, details: '' }))); void act(readInk(printer)); };
  return <Frame title={clean ? 'Clean the print head?' : 'Print a nozzle check?'} foot={state === 'ask' ? <><Cancel /><Btn id="toolGo" pri disabled={!uri} onClick={() => void go()}>{clean ? 'Clean' : 'Print it'}</Btn></> : state === 'busy' ? <Btn disabled onClick={() => undefined}>Working…</Btn> : <Cancel text="Close" />}>
    <KV rows={[['Printer', p.name], ['Address', uri || 'Not set', uri ? '' : 'warn'], ['Uses up', clean ? 'Ink, and room in the waste ink box' : 'One sheet from the rear feeder, and a little ink']]} />
    {state === 'busy' ? <div className="mut">Sending. This can take a few minutes.</div> : state !== 'ask' ? <><div className={state.state === 'done' ? 'ok' : state.state === 'failed' ? 'err' : 'warn'}>{state.message}</div>{state.details ? <pre className="box">{state.details}</pre> : null}</> : null}
  </Frame>;
}

const plainError = (e: unknown) => (e as Error).message.replace(/^Error invoking remote method '[^']*': (\w*: )?/, '');
/** Everything that the printer has not finished, from any program. A stuck job can be taken away here, without the printer's screen. */
export function PrinterJobsDialog({ printer }: { printer: string }) {
  const act = useAct(), p = useApp(s => s.catalog.printers[printer]), uri = p?.route.kind === 'epson' ? p.route.uri : '';
  const [jobs, set] = useState<PrinterJob[] | null>(null), [busy, setBusy] = useState<'list' | number | null>('list'), [note, setNote] = useState<{ look: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const read = async () => { setBusy('list'); try { set(await window.proofsheet.printerJobs(uri)); } catch (e) { set(null); setNote({ look: 'err', text: `The list can’t be read: ${plainError(e)}` }); } setBusy(null); };
  useEffect(() => { void read(); }, [uri]);
  const cancel = async (j: PrinterJob) => {
    setBusy(j.id); setNote(null);
    const r = await window.proofsheet.printerJobCancel(uri, j.id, j.name).catch(e => ({ state: 'failed' as const, message: plainError(e) }));
    setNote({ look: r.state === 'done' ? 'ok' : r.state === 'failed' ? 'err' : 'warn', text: r.message }); await read(); void act(readInk(printer));
  };
  if (!p) return null;
  return <Frame title={`Waiting jobs · ${p.name}`} foot={<><Btn id="pjRead" disabled={busy !== null} onClick={() => { setNote(null); void read(); }}>Read again</Btn><Cancel text="Close" /></>}>
    {jobs?.length ? <div className="lst" id="pjList">{jobs.map(j => <div key={j.id}><span className="grow">{j.name || 'No name'}<br /><span className="mut">{[`Job ${j.id}`, j.user && `from ${j.user}`, STATES[j.state] ?? j.state, ...say(j.reasons), j.pages > 0 && `${j.pages} page${j.pages > 1 ? 's' : ''} printed`].filter(Boolean).join(' · ')}</span></span><Btn disabled={busy !== null} onClick={() => void cancel(j)}>{busy === j.id ? 'Canceling…' : 'Cancel job'}</Btn></div>)}</div>
      : busy === 'list' ? <Mut>Asking the printer…</Mut> : jobs ? <div id="pjNone">No job is waiting at the printer.</div> : null}
    {note ? <div className={note.look} role="status">{note.text}</div> : null}
    <Mut>These are all jobs that the printer has not finished, also from other programs and computers. A sheet that the printer has already taken may still come out.</Mut>
  </Frame>;
}
