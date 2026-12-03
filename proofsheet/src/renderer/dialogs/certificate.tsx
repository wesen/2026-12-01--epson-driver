/** A certificate, or a label for the back of a print, as a PDF. */
import { useState } from 'react';
import type { HistoryRecord } from '@shared/types';
import { Btn, Check, KV, Seg, Select, TextRow } from '../components/controls';
import { useAct, useApp, type RootState } from '../store';
import { layoutOf } from '@shared/geometry';
import { selectCtx } from '../store/selectors';
import { uiActions } from '../store/slices/ui';
import { problem, toast } from '../store/thunks/app';
import { size } from '@shared/units';
import { Cancel, Frame } from './Dialogs';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function certificateRows(s: RootState, r: HistoryRecord, photo: string, recipe: boolean, n?: number): [string, string][] {
  const cx = selectCtx(s), it = layoutOf(cx, r.sheet).items.find(i => i.id === photo), mine = r.edition?.filter(x => x.img === photo) ?? [], e = mine.find(x => x.n === n) ?? mine[0];
  const rows: [string, string][] = [['Title', r.imgs.find(i => i.id === photo)?.name ?? '']];
  if (e) rows.push(['Edition', `${e.n} of ${e.of}`]);
  if (it) rows.push(['Image size', size(it.w, it.h, s.settings.units)]);
  rows.push(['Paper', r.paperName + (r.lot ? `, lot ${r.lot}` : '')], ['Printer', r.printerName], ['Printed', new Date(r.t).toLocaleDateString([], { dateStyle: 'long' })], ['Record', r.id]);
  if (recipe) rows.push(['Color', r.profile], ['Output', `${r.sheet.out.ppi} ppi, ${r.sheet.out.sharpen} sharpening`]);
  return rows;
}
export function certificateHtml(kind: 'certificate' | 'label', artist: string, rows: [string, string][], demo: boolean): string {
  const big = kind === 'certificate';
  return `<!doctype html><meta charset="utf-8"><title>${big ? 'Certificate' : 'Back label'}</title><style>@page{size:Letter;margin:${big ? '1in' : '.5in'}}body{font:${big ? '12pt/1.5 Georgia,serif' : '9pt/1.35 system-ui,sans-serif'};color:#111;margin:0}h1{font-size:${big ? '24pt' : '11pt'};font-weight:400;margin:0 0 ${big ? '28pt' : '4pt'}}dl{display:grid;grid-template-columns:auto 1fr;gap:${big ? '6pt 24pt' : '2pt 10pt'};margin:0}dt{color:#666}dd{margin:0}.box{${big ? '' : 'width:3.6in;border:.5pt solid #999;padding:10pt'}}.sig{margin-top:70pt;border-top:.75pt solid #111;width:3in;padding-top:4pt;color:#666}</style><div class="box"><h1>${big ? 'Certificate of print' : esc(rows[0]?.[1] ?? '')}</h1><dl>${artist ? `<dt>Artist</dt><dd>${esc(artist)}</dd>` : ''}${rows.slice(big ? 0 : 1).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${demo ? '<p>Made from demo data. Not a real print.</p>' : ''}${big ? '<div class="sig">Signature and date</div>' : ''}</div>`;
}
export function CertificateDialog({ record }: { record: string }) {
  const act = useAct(), state = useApp(s => s), r = state.history.records.find(x => x.id === record), [kind, setKind] = useState<'certificate' | 'label'>('certificate'), [artist, setArtist] = useState(''), [photo, setPhoto] = useState(r?.imgs[0]?.id ?? ''), [recipe, setRecipe] = useState(true), [number, setNumber] = useState<number>();
  if (!r) return null;
  const numbers = r.edition?.filter(x => x.img === photo).map(x => x.n) ?? [], rows = certificateRows(state, r, photo, recipe, number), go = async () => { try { const p = await window.proofsheet.savePdf('Save PDF', `${r.id}-${kind}.pdf`, certificateHtml(kind, artist.trim(), rows, !!r.demo)); if (p) { act(uiActions.dialogClosed()); act(toast('PDF saved')); } } catch (e) { act(problem(e)); } };
  return <Frame title={`From ${r.id}`} foot={<><Cancel /><Btn id="certSave" pri onClick={() => void go()}>Save PDF…</Btn></>}>
    <Seg label="Make" value={kind} options={[['certificate', 'Certificate'], ['label', 'Back label']]} onChange={setKind} />
    {r.imgs.length > 1 ? <Seg label="Photo" value={photo} options={r.imgs.map(i => [i.id, i.name] as const)} onChange={setPhoto} /> : null}
    {numbers.length > 1 ? <Select id="certNumber" label="Number" value={String(number !== undefined && numbers.includes(number) ? number : numbers[0])} options={numbers.map(x => [String(x), String(x)] as const)} onChange={v => setNumber(+v)} /> : null}
    <TextRow id="certArtist" label="Artist" value={artist} onChange={setArtist} /><Check label="Include color and output settings" on={recipe} onChange={setRecipe} />
    <div className="facts"><KV rows={rows} /></div>
  </Frame>;
}
