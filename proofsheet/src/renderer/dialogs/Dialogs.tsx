import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GROUPS_TEXT } from '@shared/catalog';
import type { Group } from '@shared/types';
import { dateText } from '@shared/units';
import { Btn, Check, Mut, TextRow } from '../components/controls';
import { useAct, useApp } from '../store';
import { lotsActions } from '../store/slices/data';
import { presetsActions } from '../store/slices/presets';
import { uiActions, type Dialog } from '../store/slices/ui';
import { exportPreset, removePhoto, toast } from '../store/thunks/app';
import { deletePreset, duplicatePreset, savePreset, updatePreset } from '../store/thunks/sheets';
import { CertificateDialog } from './certificate';
import { PaperDialog } from './paper';
import { PrintDialog, StripPrintDialog } from './print';
import { PrinterDialog, PrinterJobsDialog, ToolDialog } from './printer';
import { SettingsDialog } from './settings';

export function Frame({ title, children, foot, wide, onSubmit }: { title: string; children: ReactNode; foot: ReactNode; wide?: boolean; onSubmit?: () => void }) {
  const act = useAct(), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    (ref.current?.querySelector('.db input:not([type=checkbox]),.db select,.db textarea,footer button.pri') as HTMLElement | null ?? ref.current)?.focus();
    return () => before?.focus?.();
  }, []);
  return <div className="dlgw" id="dlgw" onMouseDown={e => { if (e.target === e.currentTarget) act(uiActions.dialogClosed()); }}>
    <div className={'dlg' + (wide ? ' wide' : '')} id="dlg" ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="dlgT" onKeyDown={e => { if (e.key === 'Enter' && onSubmit && (e.target as HTMLElement).matches('input')) { e.preventDefault(); onSubmit(); } }}>
      <header id="dlgT">{title}</header><div className="db">{children}</div><footer>{foot}</footer>
    </div>
  </div>;
}
export function Cancel({ text = 'Cancel' }: { text?: string }) { const act = useAct(); return <Btn onClick={() => act(uiActions.dialogClosed())}>{text}</Btn>; }

const Groups = ({ value, onChange }: { value: Record<Group, boolean>; onChange: (g: Record<Group, boolean>) => void }) => <>{GROUPS_TEXT.map(([k, t]) => <Check key={k} id={'g-' + k} label={t} on={value[k]} onChange={v => onChange({ ...value, [k]: v })} />)}</>;
const ALL = { paper: true, layout: true, color: true, output: true };

function PresetNew() {
  const act = useAct(), [name, setName] = useState(''), [g, setG] = useState<Record<Group, boolean>>(ALL), ok = () => { if (name.trim()) act(savePreset(name.trim(), g)); };
  return <Frame title="Save preset" onSubmit={ok} foot={<><Cancel /><Btn pri disabled={!name.trim()} onClick={ok}>Save</Btn></>}>
    <TextRow id="prName" label="Name" value={name} onChange={setName} /><Mut>Include these groups. A preset only changes the groups it includes.</Mut><Groups value={g} onChange={setG} />
  </Frame>;
}
function PresetEdit({ id }: { id: string }) {
  const act = useAct(), p = useApp(s => s.presets.find(x => x.id === id)), [name, setName] = useState(p?.name ?? ''), [g, setG] = useState(p?.groups ?? ALL); if (!p) return null;
  const ok = () => { act(presetsActions.edited({ id, name, groups: g })); act(uiActions.dialogClosed()); };
  return <Frame title="Edit preset" onSubmit={ok} foot={<>{p.builtin ? null : <Btn onClick={() => act(deletePreset(id))}>Delete</Btn>}<Btn onClick={() => act(duplicatePreset(id))}>Duplicate</Btn><Btn onClick={() => void act(exportPreset(p))}>Export…</Btn><Cancel /><Btn pri onClick={ok}>Save</Btn></>}>
    <TextRow id="prName" label="Name" value={name} onChange={setName} /><Mut>Groups this preset changes</Mut><Groups value={g} onChange={setG} /><Mut>Versions</Mut>
    <ul className="msgs">{[...p.versions].reverse().map(v => <li key={v.v} className="mut"><span><b style={{ color: 'var(--tx)' }}>v{v.v}</b> · {v.note} · {dateText(v.t)}</span></li>)}</ul>
  </Frame>;
}
function PresetUpdate({ id }: { id: string }) {
  const act = useAct(), p = useApp(s => s.presets.find(x => x.id === id)), [note, setNote] = useState(''); if (!p) return null;
  const ok = () => act(updatePreset(id, note));
  return <Frame title={`Update ${p.name}`} onSubmit={ok} foot={<><Cancel /><Btn pri onClick={ok}>Save v{p.v + 1}</Btn></>}>
    <Mut>Saves the current sheet’s settings as version {p.v + 1}. Prints made with earlier versions keep pointing to them.</Mut><TextRow id="upNote" label="What changed" value={note} onChange={setNote} />
  </Frame>;
}
function NewBox({ paper }: { paper: string }) {
  const act = useAct(), name = useApp(s => s.catalog.papers[paper]?.short), [lot, setLot] = useState(''), [n, setN] = useState('25');
  const ok = () => { const t = lot.trim(); if (!t) return; act(lotsActions.opened({ paper, lot: { lot: t, left: Math.max(1, Math.round(+n) || 25), unit: 'sheets' } })); act(uiActions.dialogClosed()); act(toast('New box recorded: lot ' + t)); };
  return <Frame title={`Open a new box of ${name}`} onSubmit={ok} foot={<><Cancel /><Btn pri disabled={!lot.trim()} onClick={ok}>Use this box</Btn></>}>
    <Mut>Record the lot number printed on the box. History compares it with earlier prints.</Mut><TextRow id="nbLot" label="Lot" value={lot} onChange={setLot} /><TextRow id="nbN" label="Sheets" type="number" value={n} onChange={setN} />
  </Frame>;
}
function PhotoRemove({ id }: { id: string }) {
  const act = useAct(), p = useApp(s => s.photos.byId[id]); if (!p) return null;
  return <Frame title={`Remove ${p.name}?`} foot={<><Cancel /><Btn pri onClick={() => { act(removePhoto(id)); act(uiActions.dialogClosed()); }}>Remove</Btn></>}>
    <div>Takes the photo out of Proofsheet and off its sheets, with its print adjustments. History stays. The file itself is not touched.</div>
  </Frame>;
}
const Message = ({ title, text }: { title: string; text: string }) => <Frame title={title} foot={<Cancel text="OK" />}><div>{text}</div></Frame>;

function one(d: Dialog): ReactNode {
  switch (d.kind) {
    case 'print': return <PrintDialog ids={d.sheets} />;
    case 'strip-print': return <StripPrintDialog />;
    case 'settings': return <SettingsDialog tab={d.tab} />;
    case 'preset-new': return <PresetNew />;
    case 'preset-edit': return <PresetEdit id={d.id} />;
    case 'preset-update': return <PresetUpdate id={d.id} />;
    case 'new-box': return <NewBox paper={d.paper} />;
    case 'paper': return <PaperDialog id={d.id} printer={d.printer} back={d.back} />;
    case 'printer': return <PrinterDialog id={d.id} />;
    case 'photo-remove': return <PhotoRemove id={d.id} />;
    case 'certificate': return <CertificateDialog record={d.record} />;
    case 'tool': return <ToolDialog tool={d.tool} printer={d.printer} />;
    case 'printer-jobs': return <PrinterJobsDialog printer={d.printer} />;
    case 'message': return <Message title={d.title} text={d.text} />;
  }
}
export function Dialogs() { const d = useApp(s => s.ui.dialog); return d ? <div key={JSON.stringify(d)}>{one(d)}</div> : null; }
