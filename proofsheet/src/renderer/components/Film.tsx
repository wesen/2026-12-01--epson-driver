import { useMemo, useState } from 'react';
import { layoutOf } from '@shared/geometry';
import { useAct, useApp } from '../store';
import { selectCtx } from '../store/selectors';
import { arrangeActions, stripActions } from '../store/slices/data';
import { uiActions } from '../store/slices/ui';
import { chooseAndImport, importDropped, relinkPhoto } from '../store/thunks/app';
import { Btn } from './controls';
import { Thumb } from './pictures';

export function Film() {
  const act = useAct(), photos = useApp(s => s.photos), sel = useApp(s => s.ui.selImg), module = useApp(s => s.ui.module), name = useApp(s => s.settings.catalogName), adj = useApp(s => s.adjustments), [over, setOver] = useState(false);
  const sheets = useApp(s => s.sheets.list), cx = useApp(selectCtx), used = useMemo(() => { const u: Record<string, number> = {}; sheets.forEach(sh => { for (const id of new Set(layoutOf(cx, sh).items.map(i => i.id))) u[id] = (u[id] ?? 0) + 1; }); return u; }, [sheets, cx]);
  const pick = (id: string) => { act(uiActions.photoSelected(id)); if (module === 'test-strip') act(stripActions.photoChosen(id)); else if (module === 'arrange') act((d, get) => { const on = !get().arrange.sel.includes(id); d(arrangeActions.photoToggled({ id, on, order: photos.order })); }); };
  return <footer className={'film' + (over ? ' drop' : '')} id="film" onDragOver={e => { e.preventDefault(); setOver(e.dataTransfer.types.includes('Files')); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) void act(importDropped(e.dataTransfer.files)); }}>
    <div className="fh"><span>{name} · {photos.order.length} photo{photos.order.length === 1 ? '' : 's'}{sel && photos.byId[sel] ? ` · ${photos.byId[sel].name} selected` : ''}</span><span style={{ flex: 1 }} /><span className="mut">Drag onto a sheet, or drop files here</span>
      {sel && photos.byId[sel]?.missing ? <Btn onClick={() => void act(relinkPhoto(sel))}>Find file…</Btn> : null}
      {sel && photos.byId[sel] ? <Btn onClick={() => act(uiActions.dialogOpened({ kind: 'photo-remove', id: sel }))}>Remove…</Btn> : null}
      <Btn id="importBtn" onClick={() => void act(chooseAndImport())}>Import photos…</Btn></div>
    <div className="fs" id="fs" role="listbox" aria-label="Photos">{photos.order.map(id => { const p = photos.byId[id]; return <div key={id} className={'ft' + (p.missing ? ' gone' : '')} draggable tabIndex={0} data-photo={id} role="option" aria-selected={sel === id} aria-pressed={sel === id} title={[p.missing ? 'The file is missing' : '', used[id] ? `On ${used[id]} sheet${used[id] > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ') || undefined}
      onClick={() => pick(id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(id); } }} onDragStart={e => { e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'copy'; }}>
      <span className="im"><Thumb photo={p} /></span><em>{p.name}</em>{adj[id]?.length ? <i title="Has print adjustments" /> : null}</div>; })}</div>
  </footer>;
}
