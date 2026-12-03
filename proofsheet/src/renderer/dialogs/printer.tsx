import { useEffect, useState } from 'react';
import { newId } from '@shared/catalog';
import type { PrintResult } from '@shared/ipc';
import type { Printer, PrintRoute } from '@shared/types';
import { fromUnit, inch, toUnit } from '@shared/units';
import { Btn, Check, KV, Mut, Select, TextRow } from '../components/controls';
import { useAct, useApp } from '../store';
import { catalogActions } from '../store/slices/data';
import { uiActions } from '../store/slices/ui';
import { findQueues, readInk, toast } from '../store/thunks/app';
import { Inks } from '../modules/print';
import { Cancel, Frame } from './Dialogs';

export function PrinterDialog({ id }: { id: string | null }) {
  const act = useAct(), cat = useApp(s => s.catalog), queues = useApp(s => s.devices.queues), units = useApp(s => s.settings.units);
  const [p, setP] = useState<Printer>(() => (id && cat.printers[id]) || { id: newId('pr'), name: '', route: { kind: 'cups', queue: '', options: '', noColorOptions: '' }, maxW: inch(13), borderlessWidths: [], feeders: ['auto'], abw: false });
  const set = (c: Partial<Printer>) => setP(o => ({ ...o, ...c })), route = p.route, setRoute = (r: PrintRoute) => set({ route: r, abw: r.kind === 'epson' }), ok = !!p.name.trim() && p.feeders.length > 0 && (route.kind !== 'cups' || !!route.queue);
  useEffect(() => { void act(findQueues()); }, [act]);
  const close = () => act(uiActions.dialogOpened({ kind: 'settings', tab: 'printers' })), save = () => { if (!ok) return; act(catalogActions.printerSaved({ ...p, name: p.name.trim() })); act(toast(`${p.name.trim()} saved`)); close(); };
  return <Frame wide title={id ? 'Edit printer' : 'New printer'} onSubmit={save} foot={<>{id && Object.keys(cat.printers).length > 1 ? <Btn onClick={() => { act(catalogActions.printerDeleted(id)); close(); }}>Delete</Btn> : null}<Btn onClick={close}>Cancel</Btn><Btn id="printerSave" pri disabled={!ok} onClick={save}>Save</Btn></>}>
    <TextRow id="prnName" label="Name" value={p.name} onChange={v => set({ name: v })} />
    <Select id="prnRoute" label="Connection" value={route.kind} options={[['epson', 'ET-8550, direct (Epson tools of this repository)'], ['cups', 'System print queue'], ['none', 'None: save files and record only']]} onChange={v => setRoute(v === 'epson' ? { kind: 'epson', uri: '' } : v === 'cups' ? { kind: 'cups', queue: queues[0] ?? '', options: '', noColorOptions: '' } : { kind: 'none' })} />
    {route.kind === 'epson' ? <>
      <TextRow id="prnUri" label="Address" value={route.uri} placeholder="ipps://printer-name.local:631/ipp/print" onChange={v => setRoute({ ...route, uri: v.trim() })} />
      <Mut>Sizes 4×6, 5×7, 8×10, Letter and A4 from the rear feeder, with borders, at 360 ppi. Needs the tools folder, Python and Docker (Settings → Epson tools).</Mut>
    </> : route.kind === 'cups' ? <>
      <Select id="prnQueue" label="Queue" value={route.queue} options={queues.map(q => [q, q] as const)} onChange={v => setRoute({ ...route, queue: v })} />
      <TextRow id="prnOpt" label="Options" value={route.options} placeholder="For example: MediaType=PremiumGlossy" onChange={v => setRoute({ ...route, options: v })} />
      <TextRow id="prnNoColor" label="Color off" value={route.noColorOptions} placeholder="For example: EPIJ_CMat=3" onChange={v => setRoute({ ...route, noColorOptions: v })} />
      <Mut>“Color off” is added when Proofsheet handles color, so that the driver doesn’t change the paper’s numbers again. “lpoptions -p QUEUE -l” lists what a driver knows.</Mut>
    </> : <Mut>Pages can be saved as files, and prints made elsewhere can be recorded.</Mut>}
    <TextRow id="prnMax" label={`Widest (${units})`} type="number" value={String(toUnit(p.maxW, units))} onChange={v => set({ maxW: Math.max(inch(2), fromUnit(+v || 0, units)) })} />
    <div className="two">
      <div><div className="grp">Feeders</div>{Object.values(cat.feeders).map(f => <Check key={f.id} label={f.name} on={p.feeders.includes(f.id)} onChange={v => set({ feeders: v ? [...p.feeders, f.id] : p.feeders.filter(x => x !== f.id) })} />)}</div>
      <div><div className="grp">Borderless widths</div><div className="checks">{[...new Map(Object.values(cat.media).filter(m => m.w <= p.maxW).map(m => [m.w, m])).values()].sort((a, b) => a.w - b.w).map(m => <Check key={m.w} label={`${toUnit(m.w, units)} ${units}`} disabled={route.kind === 'epson'} on={route.kind !== 'epson' && p.borderlessWidths.includes(m.w)} onChange={v => set({ borderlessWidths: v ? [...p.borderlessWidths, m.w] : p.borderlessWidths.filter(x => x !== m.w) })} />)}</div></div>
    </div>
    {id && cat.printers[id] ? <><div className="grp">Printer (as last saved)</div><Inks printer={id} />
      {cat.printers[id].route.kind === 'epson' ? <div className="btns"><Btn onClick={() => act(uiActions.dialogOpened({ kind: 'tool', tool: 'nozzle-check', printer: id }))}>Nozzle check…</Btn><Btn onClick={() => act(uiActions.dialogOpened({ kind: 'tool', tool: 'clean', printer: id }))}>Clean print head…</Btn></div> : null}</> : null}
  </Frame>;
}

/** Asks first: both use something up. */
export function ToolDialog({ tool, printer }: { tool: 'nozzle-check' | 'clean'; printer: string }) {
  const act = useAct(), p = useApp(s => s.catalog.printers[printer]), settings = useApp(s => s.settings), [state, set] = useState<'ask' | 'busy' | PrintResult>('ask'), clean = tool === 'clean';
  if (!p || p.route.kind !== 'epson') return null;
  const uri = p.route.uri, go = async () => { set('busy'); set(await window.proofsheet.printerTool(tool, uri, settings.toolsFolder, settings.pythonPath).catch((e: Error) => ({ state: 'failed' as const, message: e.message, details: '' }))); void act(readInk(printer)); };
  return <Frame title={clean ? 'Clean the print head?' : 'Print a nozzle check?'} foot={state === 'ask' ? <><Cancel /><Btn id="toolGo" pri disabled={!uri} onClick={() => void go()}>{clean ? 'Clean' : 'Print it'}</Btn></> : state === 'busy' ? <Btn disabled onClick={() => undefined}>Working…</Btn> : <Cancel text="Close" />}>
    <KV rows={[['Printer', p.name], ['Address', uri || 'Not set', uri ? '' : 'warn'], ['Uses up', clean ? 'Ink, and room in the waste ink box' : 'One sheet from the rear feeder, and a little ink']]} />
    {state === 'busy' ? <div className="mut">Sending. This can take a few minutes.</div> : state !== 'ask' ? <><div className={state.state === 'done' ? 'ok' : state.state === 'failed' ? 'err' : 'warn'}>{state.message}</div>{state.details ? <pre className="box">{state.details}</pre> : null}</> : null}
  </Frame>;
}
