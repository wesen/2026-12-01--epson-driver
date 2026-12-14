import { useMemo } from 'react';
import { LEVEL_NAMES, REASONS } from '@shared/catalog';
import { layoutOf } from '@shared/geometry';
import { toCsv } from '@shared/csv';
import type { HistoryRecord, Status } from '@shared/types';
import { dateText, len, size } from '@shared/units';
import { Btn, KV, Msgs, Panel, Seg, Select } from '../components/controls';
import { useAct, useApp, type RootState } from '../store';
import { adjustmentText, changesSince, photoNames, selectCtx, selectHistoryRows, selectRecord, statusText } from '../store/selectors';
import { historyActions } from '../store/slices/history';
import { uiActions } from '../store/slices/ui';
import { problem, toast } from '../store/thunks/app';
import { setStatus } from '../store/thunks/print';
import { openStrip, reprintExactly, reprintToday } from '../store/thunks/sheets';

const csvOf = (s: RootState) => toCsv([['id', 'date', 'photos', 'paper', 'lot', 'preset', 'edition', 'status', 'notes', 'printer', 'sent as'],
  ...selectHistoryRows(s).map(r => [r.id, new Date(r.t).toLocaleString(), photoNames(r), r.paperName, r.lot, r.preset ? `${r.preset.name} v${r.preset.v}` : '', r.edition ? r.edition.map(e => `${e.n}/${e.of}`).join(' ') : '', statusText(r), r.notes, r.printerName, r.job.route])]);
const statusClass = (r: HistoryRecord) => (r.status === 'rejected' ? 'warn' : r.status === 'kept' ? 'ok' : 'mut');

export function HistoryLeft() {
  const act = useAct(), f = useApp(s => s.ui.histFilter), q = useApp(s => s.ui.histQuery), n = useApp(selectHistoryRows).length;
  return <Panel id="hfilt" title="Filter" extra={`${n} print${n === 1 ? '' : 's'}`}>
    <input type="search" id="hq" placeholder="Photo, paper, lot, ID or note" value={q} aria-label="Search history" onChange={e => act(uiActions.historyFiltered({ query: e.target.value }))} />
    <Seg row={false} label="Show" value={f} options={[['all', 'All'], ['kept', 'Kept'], ['rejected', 'Rejects'], ['tests', 'Strips']]} onChange={v => act(uiActions.historyFiltered({ filter: v }))} />
    <div className="btns"><Btn onClick={() => void act(async (d, get) => { await window.proofsheet.copyText(csvOf(get())); d(toast('History copied as CSV')); })}>Copy as CSV</Btn>
      <Btn onClick={() => void act(async (d, get) => { try { const p = await window.proofsheet.saveText('Export history', 'proofsheet-history.csv', csvOf(get())); if (p) d(toast('History exported')); } catch (e) { d(problem(e)); } })}>Export CSV…</Btn></div>
  </Panel>;
}

export function HistoryCenter() {
  const act = useAct(), rows = useApp(selectHistoryRows), all = useApp(s => s.history.records), cat = useApp(s => s.catalog), sel = useApp(s => s.ui.histSel);
  return <>
    <div className="stage">{rows.length ? <div className="tw"><table className="tbl"><thead><tr><th></th><th>ID</th><th>Photo</th><th>Printed</th><th>Paper</th><th>Preset</th><th>Edition</th><th>Status</th></tr></thead><tbody>{rows.map(r => <tr key={r.id} data-record={r.id} aria-selected={sel === r.id} tabIndex={0} onClick={() => act(uiActions.recordSelected(r.id))} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(uiActions.recordSelected(r.id)); } }}>
      <td>{r.thumb ? <img src={r.thumb} alt="" /> : null}</td><td>{r.id}</td><td className="tr">{photoNames(r)}</td><td>{dateText(r.t)}</td><td className="tr">{cat.papers[r.sheet.paper]?.short ?? r.paperName} <span className="mut">{r.lot ? '· ' + r.lot : ''}</span></td><td className="tr">{r.preset ? `${r.preset.name} v${r.preset.v}` : <span className="mut">None</span>}</td><td>{r.edition ? r.edition.map(e => `${e.n}/${e.of}`).join(', ') : <span className="mut">—</span>}</td>
      <td className={statusClass(r)} title={statusText(r)}>{r.status === 'rejected' ? 'Rejected' : r.status === 'test' ? 'Strip' + (r.strip?.pick ? ' · ' + r.strip.pick : '') : statusText(r)}</td></tr>)}</tbody></table></div> : <div className="empty">{all.length ? 'No prints match.' : 'Nothing printed yet. Each print is written down here with its full recipe.'}</div>}</div>
    <div className="tbar"><span className="st">{all.length} record{all.length === 1 ? '' : 's'} · {all.filter(r => r.status === 'kept').length} kept · {all.filter(r => r.status === 'rejected').length} rejected</span></div>
  </>;
}

const ROUTES = { epson: 'ET-8550, direct', cups: 'System print queue', file: 'Saved as a file', record: 'Recorded only' };
export function HistoryRight() {
  const act = useAct(), state = useApp(s => s), r = selectRecord(state), units = state.settings.units, cx = selectCtx(state), lo = useMemo(() => { try { return r ? layoutOf(cx, r.sheet) : null; } catch { return null; } }, [cx, r]);
  if (!r) return <><div className="rps"><div className="pb mut">Select a print to see its full recipe.</div></div><div className="rpf" /></>;
  const sh = r.sheet, M = cx.catalog.media[sh.media], c = sh.color, demo = !!r.demo;
  return <>
    <div className="rps">
      <Panel id="hrec" title={`${r.id} recipe`}>
        {r.thumb ? <img src={r.thumb} alt="" style={{ alignSelf: 'center', maxWidth: '100%', maxHeight: 150, boxShadow: '0 2px 8px #000' }} /> : null}
        <KV rows={[
          ['Printed', new Date(r.t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })], ['Printer', r.printerName], ['Sent', `${demo ? 'Demo, not a real print' : ROUTES[r.job.route]}${r.job.copies > 1 ? ` · ${r.job.copies} copies` : ''}${r.job.state === 'unclear' ? ' · not sure it printed' : r.job.state === 'canceled' ? ' · then canceled' : ''}`, r.job.state !== 'done' ? 'warn' : ''],
          ['Photos', r.imgs.map(i => <div key={i.id}>{i.name}{i.adj.length ? <span className="mut"> ({adjustmentText(i.adj)})</span> : null}</div>)],
          ['Paper', `${r.paperName}${r.lot ? ' · lot ' + r.lot : ''}`], ['Size', `${M?.label ?? sh.media}${M?.roll ? ` · ${len(sh.rollLen, units)} long` : ''} · ${cx.catalog.feeders[sh.source]?.name ?? sh.source}`],
          ['Layout', `${sh.layout.kind === 'grid' ? `${sh.layout.rows} × ${sh.layout.cols}, ${sh.layout.fit}, ${len(sh.layout.mt, units)} margins` : 'Packed'}${lo?.items.length ? ' · ' + size(lo.items[0].w, lo.items[0].h, units) : ''}`],
          ['Color', `${r.profile}${c.mode === 'app' ? ` · ${c.intent === 'rel' ? 'Relative' : 'Perceptual'}${c.bpc ? ' · BPC' : ''}` : c.mode === 'bw' ? ` · ${c.bw.tone}` : ''}`],
          ['Output', `${r.job.route === 'epson' ? `${LEVEL_NAMES[sh.out.level ?? 'high']} · 360 ppi` : `${sh.out.quality === 'max' ? 'Max' : 'High'} · ${sh.out.ppi} ppi`} · ${sh.out.sharpen} sharpening`], ['Preset', r.preset ? `${r.preset.name} v${r.preset.v}` : 'None'],
          !!r.strip && ['Strip', `${r.strip.op} steps of ${r.strip.step}, ${r.strip.count} patches, ${r.strip.region}; picked ${r.strip.pick ?? 'not yet'}`],
          ['Edition', r.edition ? r.edition.map(e => <div key={`${e.img} ${e.n}`}>{r.imgs.find(i => i.id === e.img)?.name} {e.n} of {e.of}</div>) : 'Not numbered']
        ]} />
        {r.kind === 'print' ? <div><Btn onClick={() => act(uiActions.dialogOpened({ kind: 'certificate', record: r.id }))}>Certificate or back label…</Btn></div> : null}
      </Panel>
      <Panel id="hdiff" title="Changed since this print"><Msgs list={changesSince(state, r)} /></Panel>
      <Panel id="hnote" title="Status and notes">
        {r.kind === 'strip' ? null : <Seg label="Status" value={r.status as Status} options={[['kept', 'Kept'], ['rejected', 'Rejected'], ['proof', 'Proof']]} onChange={v => act(setStatus(r.id, v))} />}
        {r.status === 'rejected' ? <Select id="hReason" label="Reason" value={r.reason} options={REASONS.map(x => [x, x] as const)} onChange={v => act(historyActions.reasonSet({ id: r.id, reason: v }))} /> : null}
        <label htmlFor="hNotes" className="mut">Notes</label><textarea id="hNotes" value={r.notes} onChange={e => act(historyActions.notesSet({ id: r.id, notes: e.target.value }))} />
      </Panel>
    </div>
    <div className="rpf">{r.kind === 'strip' ? <Btn onClick={() => act(openStrip(r))}>Open in Test Strip</Btn> : <><Btn title="Reprint with today’s settings" onClick={() => act(reprintToday(r))}>Today’s settings</Btn><Btn pri onClick={() => act(reprintExactly(r))}>Reprint exactly</Btn></>}</div>
  </>;
}
