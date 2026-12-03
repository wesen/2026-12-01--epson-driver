import { useEffect, useState } from 'react';
import type { ToolsInfo } from '@shared/ipc';
import type { Units } from '@shared/units';
import { saveNow } from '../boot';
import { Btn, LateInput, Mut, Row, Seg } from '../components/controls';
import { useAct, useApp } from '../store';
import { profileName } from '../store/selectors';
import { settingsActions } from '../store/slices/data';
import { uiActions } from '../store/slices/ui';
import { findDefaults, resetWorkspace, switchWorkspace } from '../store/thunks/app';
import { Cancel, Frame } from './Dialogs';

const TABS = [['general', 'General'], ['printers', 'Printers'], ['papers', 'Papers'], ['tools', 'Python tools'], ['data', 'Data']] as const;

function General() {
  const act = useAct(), s = useApp(x => x.settings), set = (c: Parameters<typeof settingsActions.changed>[0]) => act(settingsActions.changed(c));
  return <>
    <Seg label="Units" value={s.units} options={[['in', 'Inches'], ['cm', 'Centimeters']] as [Units, string][]} onChange={units => set({ units })} />
    <Row label="Collection"><LateInput label="Collection name" value={s.catalogName} onDone={v => set({ catalogName: v.trim() || 'My photos' })} /></Row>
    <Row label="Edition size"><LateInput label="Usual edition size" type="number" value={String(s.editionSize)} onDone={v => set({ editionSize: Math.max(1, Math.min(999, Math.round(+v) || 25)) })} /></Row>
  </>;
}
function Printers() {
  const act = useAct(), cat = useApp(s => s.catalog);
  return <><div className="lst">{Object.values(cat.printers).map(p => <div key={p.id}><span className="grow">{p.name}<br /><span className="mut">{p.route.kind === 'epson' ? `Direct · ${p.route.uri || 'no address yet'}` : p.route.kind === 'cups' ? `Queue ${p.route.queue}` : p.demo ? 'Demo, not real' : 'No connection'}</span></span><Btn onClick={() => act(uiActions.dialogOpened({ kind: 'printer', id: p.id }))}>Edit…</Btn></div>)}</div>
    <div><Btn onClick={() => act(uiActions.dialogOpened({ kind: 'printer', id: null }))}>New printer…</Btn></div></>;
}
function Papers() {
  const act = useAct(), cat = useApp(s => s.catalog), demo = useApp(s => s.ui.workspace === 'demo');
  return <><div className="lst">{Object.values(cat.papers).map(p => <div key={p.id}><span className="grow">{p.name}<br /><span className="mut">{Object.entries(p.profiles).map(([k, v]) => `${cat.printers[k]?.name ?? k}: ${profileName(v)}`).join(' · ') || 'No ICC profile'}</span></span><Btn onClick={() => act(uiActions.dialogOpened({ kind: 'paper', id: p.id, printer: cat.printer, back: true }))}>Edit…</Btn></div>)}</div>
    <div><Btn onClick={() => act(uiActions.dialogOpened({ kind: 'paper', id: null, printer: cat.printer, back: true }))}>New paper…</Btn> {demo ? null : <Btn id="findProfiles" onClick={() => void act(findDefaults())}>Find profiles on this computer</Btn>}</div></>;
}
function Tools() {
  const act = useAct(), s = useApp(x => x.settings), [info, setInfo] = useState<ToolsInfo | null>(null);
  useEffect(() => { let on = true; setInfo(null); void window.proofsheet.toolsCheck(s.toolsFolder, s.pythonPath).then(i => on && setInfo(i)); return () => { on = false; }; }, [s.toolsFolder, s.pythonPath]);
  return <>
    <Mut>Printing on the ET-8550 is built in and needs nothing here. The older Python tools of the epson-driver repository can be used instead: Settings → Printers → Edit.</Mut>
    <Row label="Folder"><LateInput label="Folder of the repository" value={s.toolsFolder} placeholder="Found automatically" onDone={v => act(settingsActions.changed({ toolsFolder: v.trim() }))} /><Btn onClick={() => void window.proofsheet.chooseFolder('Folder of the epson-driver repository').then(f => { if (f) act(settingsActions.changed({ toolsFolder: f })); })}>Choose…</Btn></Row>
    <Row label="Python"><LateInput label="Python program" value={s.pythonPath} placeholder="The repository’s .venv, or python3" onDone={v => act(settingsActions.changed({ pythonPath: v.trim() }))} /></Row>
    {info ? <div className={info.ok ? 'ok' : 'warn'}>{info.message}{info.ok ? <><br /><span className="mut">{info.folder}</span></> : null}</div> : <Mut>Checking…</Mut>}
  </>;
}
function Data() {
  const act = useAct(), demo = useApp(s => s.ui.workspace === 'demo'), [sure, setSure] = useState(false);
  return <>
    <Mut>{demo ? 'You are looking at demo data: made-up printers, papers, inks, photos and history. Your own data is separate and untouched.' : 'Your own photos, papers and history. Kept on this computer only.'}</Mut>
    <div className="btns"><Btn id="switchData" onClick={() => void act(switchWorkspace(demo ? 'main' : 'demo', saveNow))}>{demo ? 'Back to your own data' : 'Open the demo'}</Btn>
      {demo ? sure ? <Btn onClick={() => void act(resetWorkspace('demo'))}>Really reset</Btn> : <Btn onClick={() => setSure(true)}>Reset demo data</Btn> : null}</div>
    <Mut>Proofsheet never uses the internet. Photos stay where they are; only their paths and small previews are kept.</Mut>
  </>;
}
export function SettingsDialog({ tab: start }: { tab?: string }) {
  const [tab, setTab] = useState<string>(start ?? 'general');
  return <Frame wide title="Settings" foot={<Cancel text="Done" />}>
    <div className="tabs" role="tablist">{TABS.map(([k, t]) => <button key={k} role="tab" data-tab={k} aria-selected={tab === k} onClick={() => setTab(k)}>{t}</button>)}</div>
    {tab === 'general' ? <General /> : tab === 'printers' ? <Printers /> : tab === 'papers' ? <Papers /> : tab === 'tools' ? <Tools /> : <Data />}
  </Frame>;
}
