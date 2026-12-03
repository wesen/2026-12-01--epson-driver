/** Paper editor. Here ICC profiles are imported, one for each printer. */
import { useEffect, useState } from 'react';
import { newId } from '@shared/catalog';
import type { InstalledProfile } from '@shared/ipc';
import type { Lab, Paper, PaperProfile } from '@shared/types';
import { Btn, Check, KV, Mut, Select, TextRow } from '../components/controls';
import { useAct, useApp } from '../store';
import { catalogActions } from '../store/slices/data';
import { uiActions } from '../store/slices/ui';
import { pickProfile, toast } from '../store/thunks/app';
import { PAPER_NAMES } from '@shared/catalog';
import { Frame } from './Dialogs';

const labText = (l: Lab) => `L* ${l[0].toFixed(1)}, a* ${l[1].toFixed(1)}, b* ${l[2].toFixed(1)}`;

export function ProfileFactsView({ p }: { p: PaperProfile }) {
  const st = useApp(s => s.devices.profiles[p.fileId]);
  return <div className="facts" data-profile={p.fileId}>
    <KV rows={[
      ['Profile', p.description], ['File', p.fileName], !!p.standIn && ['Stand-in', `Made for ${p.standIn}, not for this paper. Colors may be off.`, 'warn'], !!p.demo && ['Note', 'Made up for the demo. Not a measured paper.', 'warn'], ['Version', p.version], !!p.copyright && ['Maker', p.copyright.slice(0, 120)],
      ['Paper white', <>{st?.state === 'ok' ? <span className="swatch" style={{ background: st.paperRgb }} /> : null} {labText(p.white)}</>], ['Black', labText(p.black)],
      ['Intents', p.intents.map(i => (i === 'rel' ? 'Relative' : 'Perceptual')).join(', ')]
    ]} />
    {st?.state === 'bad' ? <div className="err">{st.message}</div> : null}
    {p.white[0] < 80 ? <div className="warn">This paper white is unusually dark. Is it the right profile?</div> : null}
    {p.black[0] > 40 ? <div className="warn">This black is unusually light. Is it the right profile?</div> : null}
  </div>;
}

function Installed({ onPick }: { onPick: (path: string) => void }) {
  const [list, set] = useState<InstalledProfile[] | null>(null), [q, setQ] = useState('');
  useEffect(() => { let on = true; void window.proofsheet.profilesInstalled().then(l => on && set(l), () => on && set([])); return () => { on = false; }; }, []);
  if (!list) return <Mut>Looking for installed profiles…</Mut>;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), rows = list.filter(p => words.every(w => (p.description + ' ' + p.path).toLowerCase().includes(w)));
  return <><input type="search" value={q} placeholder="Search, for example: ET-8550 matte" aria-label="Search installed profiles" onChange={e => setQ(e.target.value)} />
    <div className="lst" id="installed">{rows.slice(0, 200).map(p => <button key={p.path} onClick={() => onPick(p.path)}><span className="grow">{p.description}<br /><span className="mut" style={{ fontSize: 11 }}>{p.path}</span></span></button>)}{rows.length ? null : <div className="mut">{list.length ? 'None match.' : 'No RGB paper profiles are installed on this computer.'}</div>}</div></>;
}

export function PaperDialog({ id, printer: start, back }: { id: string | null; printer: string; back?: boolean }) {
  const act = useAct(), cat = useApp(s => s.catalog), current = useApp(s => s.sheets.list[s.sheets.cur].paper), demo = useApp(s => s.ui.workspace === 'demo'), used = useApp(s => s.sheets.list.some(sh => sh.paper === id));
  const [p, setP] = useState<Paper>(() => (id && cat.papers[id]) || { ...cat.papers[current], id: newId('pa'), name: '', short: '', profiles: {}, driverName: undefined, dry: 0, platen: '', oba: null, demo: undefined });
  const [printer, setPrinter] = useState(start), [list, setList] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const set = (c: Partial<Paper>) => setP(o => ({ ...o, ...c })), flip = (k: 'sizes' | 'feeds', v: string, on: boolean) => set({ [k]: on ? [...p[k], v] : p[k].filter(x => x !== v) });
  const profile = p.profiles[printer], ok = p.name.trim() && p.sizes.length && p.feeds.length;
  const close = () => act(back ? uiActions.dialogOpened({ kind: 'settings', tab: 'papers' }) : uiActions.dialogClosed());
  const pick = async (path?: string) => {
    setError(''); setBusy(true);
    try { const got = await act(pickProfile(path)); if (got) { setP(o => ({ ...o, profiles: { ...o.profiles, [printer]: got } })); setList(false); } }
    catch (e) { setError((e as Error).message.replace(/^Error invoking remote method '[^']*': \w*: /, '')); }
    setBusy(false);
  };
  const save = () => {
    if (!ok || busy) return;
    const name = p.name.trim(); act(catalogActions.paperSaved({ ...p, name, short: p.short.trim() || name })); act(toast(`${name} saved`)); close();
  };
  return <Frame wide title={id ? 'Edit paper' : 'New paper'} onSubmit={save} foot={<>
    {id && Object.keys(cat.papers).length > 1 ? <Btn disabled={used} title={used ? 'A sheet in the queue uses this paper' : undefined} onClick={() => { act(catalogActions.paperDeleted(id)); close(); }}>Delete</Btn> : null}
    <Btn onClick={close}>Cancel</Btn><Btn id="paperSave" pri disabled={!ok || busy} onClick={save}>{busy ? 'Importing…' : 'Save'}</Btn></>}>
    {demo ? <div className="warn">This is the demo workspace. Its papers are made up.</div> : null}
    <div className="two">
      <TextRow id="ppName" label="Name" value={p.name} onChange={v => set({ name: v })} placeholder="Maker and paper" /><TextRow id="ppShort" label="Short name" value={p.short} onChange={v => set({ short: v })} placeholder="Shown in lists" />
      <TextRow id="ppSurface" label="Surface" value={p.surface} onChange={v => set({ surface: v })} />
      <Select id="ppBlack" label="Black ink" value={p.black} options={[['', 'Not known or none'], ['PK', 'Photo black (PK)'], ['MK', 'Matte black (MK)']]} onChange={v => set({ black: v })} />
      <Select id="ppOba" label="Brighteners" value={p.oba === null ? 'unknown' : p.oba ? 'yes' : 'no'} options={[['unknown', 'Not known'], ['no', 'None'], ['yes', 'Contains brighteners']]} onChange={v => set({ oba: v === 'unknown' ? null : v === 'yes' })} />
      <TextRow id="ppPlaten" label="Platen gap" value={p.platen} onChange={v => set({ platen: v })} placeholder="Empty: not set" />
      <TextRow id="ppDry" label="Drying (s)" type="number" value={String(p.dry)} onChange={v => set({ dry: Math.max(0, Math.round(+v) || 0) })} />
      <Select id="ppDriver" label="Epson media" value={p.driverName ?? ''} options={[['', 'None'], ...PAPER_NAMES.map(n => [n, n] as const)]} onChange={v => set({ driverName: v || undefined })} />
    </div>
    <Mut>“Epson media” is what the direct ET-8550 route tells the printer.</Mut>
    <Check id="ppBl" label="Borderless is possible on this paper" on={p.borderless} onChange={v => set({ borderless: v })} />
    <div className="two">
      <div><div className="grp">Sizes you have</div><div className="checks">{Object.values(cat.media).map(m => <Check key={m.id} label={m.label} on={p.sizes.includes(m.id)} onChange={v => flip('sizes', m.id, v)} />)}</div></div>
      <div><div className="grp">Feeders it may use</div><div className="checks">{Object.values(cat.feeders).map(f => <Check key={f.id} label={f.name} on={p.feeds.includes(f.id)} onChange={v => flip('feeds', f.id, v)} />)}</div></div>
    </div>
    <div className="grp">ICC profile (needed for soft proof and gamut warning)</div>
    <Select id="ppPrinter" label="In printer" value={printer} options={Object.values(cat.printers).map(x => [x.id, x.name + (p.profiles[x.id] ? ' · profile set' : '')] as const)} onChange={v => { setPrinter(v); setError(''); }} />
    {profile ? <ProfileFactsView p={profile} /> : <Mut>No profile for this paper in this printer. Get it from the paper’s maker, or make one with a measuring device.</Mut>}
    <div className="btns"><Btn id="iccImport" disabled={busy} onClick={() => void pick()}>{profile ? 'Replace…' : 'Import ICC profile…'}</Btn><Btn id="iccInstalled" disabled={busy} onClick={() => setList(!list)}>{list ? 'Hide list' : 'Installed profiles…'}</Btn>
      {profile ? <Btn id="iccRemove" onClick={() => setP(o => { const profiles = { ...o.profiles }; delete profiles[printer]; return { ...o, profiles }; })}>Remove</Btn> : null}</div>
    {error ? <div className="err" id="iccError" role="alert">{error}</div> : null}
    {list ? <Installed onPick={path => void pick(path)} /> : null}
  </Frame>;
}
