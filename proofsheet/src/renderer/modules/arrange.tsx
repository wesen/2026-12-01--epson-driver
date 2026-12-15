import { PSIZE_IDS, psLabel } from '@shared/catalog';
import { fitBox } from '@shared/geometry';
import type { PrintSizeId } from '@shared/types';
import { len, size } from '@shared/units';
import { Btn, Check, LenSlider, LockIcon, Mut, NumSlider, Panel, Row, Seg, Select } from '../components/controls';
import { Tile, useSize } from '../components/pictures';
import { useAct, useApp } from '../store';
import { selectArrange } from '../store/selectors';
import { arrangeActions as arr } from '../store/slices/data';
import { importDropped } from '../store/thunks/app';
import { openMenu, shortcut } from '../components/Menu';
import { copyPicture, partArranged, pastePhotos } from '../store/thunks/clipboard';
import { arrangePaper, sendArranged } from '../store/thunks/sheets';

const SCREEN = { paper: null, intent: 'rel', bpc: true, proof: false, gamut: false, bw: null } as const;

export function ArrangeLeft() {
  const act = useAct(), A = useApp(s => s.arrange), photos = useApp(s => s.photos), units = useApp(s => s.settings.units), r = useApp(selectArrange), own = A.mode === 'own';
  return <Panel id="arrimgs" title="Photos to arrange" extra={`${A.sel.length} of ${photos.order.length}`}>
    <div className="btns"><Btn onClick={() => act(arr.changed({ sel: [...photos.order] }))}>All</Btn><Btn onClick={() => act(arr.changed({ sel: [] }))}>None</Btn></div>
    {photos.order.map(id => {
      const im = photos.byId[id], on = A.sel.includes(id), i = on ? r.info[id] : null, lk = !!A.lock[id]; let sub = null;
      if (i?.unplaced) sub = <span className="warn">{i.lock && i.over ? 'Locked, and too big for this paper' : i.over && !A.shrinkBig ? 'Too big for this paper' : `Doesn’t fit on ${A.target} sheet${A.target === 1 ? '' : 's'}`}</span>;
      else if (i && i.s < 0.995) { const capped = i.over && (A.fit !== 'sheets' || A.method !== 'even' || i.s < (r.scale ?? 1) - 0.01); sub = <span className={capped ? 'warn' : 'ok'}>→ {size(i.w, i.h, units)} · {Math.round(i.s * 100)}%{capped ? ', shrunk to fit the paper' : ''}{A.standard && !i.std ? ', no standard size' : ''}</span>; }
      else if (i && lk) sub = <span className="mut">Locked at full size</span>;
      return <div key={id} className={'arow' + (own ? '' : ' nos')} data-photo={id}><Check label={im.name} on={on} onChange={v => act(arr.photoToggled({ id, on: v, order: photos.order }))} />
        {own ? <select aria-label={`Print size for ${im.name}`} value={A.own[id] ?? im.own} onChange={e => act(arr.ownSize({ id, size: e.target.value as PrintSizeId }))}>{PSIZE_IDS.map(k => <option key={k} value={k}>{psLabel(k)}</option>)}</select> : null}
        <button className="ib lk" aria-pressed={lk} aria-label={`${lk ? 'Unlock' : 'Lock'} the size of ${im.name}`} title={lk ? 'Size locked: never shrinks' : 'Lock this size'} onClick={() => act(arr.lockToggled(id))}><LockIcon on={lk} /></button>{sub ? <div className="sub">{sub}</div> : null}</div>;
    })}
    {photos.order.length ? null : <Mut>Import photos first.</Mut>}
  </Panel>;
}

export function ArrangeRight() {
  const act = useAct(), A = useApp(s => s.arrange), cat = useApp(s => s.catalog), r = useApp(selectArrange), P = cat.papers[A.paper], fit = A.fit === 'sheets', set = (c: Parameters<typeof arr.changed>[0]) => act(arr.changed(c));
  const sizes = (P?.sizes ?? []).filter(k => cat.media[k] && cat.media[k].w <= cat.printers[cat.printer].maxW);
  return <>
    <div className="rps">
      <Panel id="arrpaper" title="Paper" extra={P?.short}>
        <Select id="aPaper" label="Paper" value={A.paper} options={Object.values(cat.papers).map(p => [p.id, p.name] as const)} onChange={v => act(arrangePaper(v))} />
        <Select id="aMedia" label="Sheet or roll" value={A.media} options={sizes.map(k => [k, cat.media[k].label] as const)} onChange={v => set({ media: v })} />
        <LenSlider id="aMar" label="Margin" value={A.margin} maxIn={2} onChange={v => set({ margin: v })} /><LenSlider id="aGap" label="Gap" value={A.gap} maxIn={1} onChange={v => set({ gap: v })} />
      </Panel>
      <Panel id="arrsize" title="Print sizes" extra={fit ? 'fit to ' + A.target : 'as set'}>
        <Seg label="Sizes from" value={A.mode} options={[['own', 'Each photo'], ['fixed', 'One size']]} onChange={v => set({ mode: v })} />
        {A.mode === 'fixed' ? <Select id="aSize" label="Size" value={A.size} options={PSIZE_IDS.map(k => [k, psLabel(k)] as const)} onChange={v => set({ size: v as PrintSizeId })} /> : null}
        <Seg label="Scale" value={A.fit} options={[['asset', 'As set'], ['sheets', 'Fit to sheets']]} onChange={v => set({ fit: v })} />
        {fit ? <>
          <Row label="Sheets"><div className="step"><button className="btn" aria-label="Fewer sheets" disabled={A.target <= 1} onClick={() => set({ target: A.target - 1 })}>−</button><output aria-live="polite">{A.target}</output><button className="btn" aria-label="More sheets" onClick={() => set({ target: A.target + 1 })}>+</button></div></Row>
          <NumSlider id="aMin" label="Smallest" value={Math.round(A.minScale * 100)} min={40} max={100} step={5} show={v => v + '%'} onChange={v => set({ minScale: v / 100 })} />
          <Seg label="Shrink" value={A.method} options={[['even', 'All evenly'], ['biggest', 'Biggest first']]} onChange={v => set({ method: v })} />
          <Mut>{A.method === 'even' ? 'Every unlocked print shrinks by the same amount, so sizes stay in proportion.' : 'Only the largest prints shrink until everything fits. Small prints keep their size.'}</Mut>
        </> : null}
        <Check id="aStd" label="Only standard sizes (stock frames and mats)" on={A.standard} onChange={v => set({ standard: v })} />
        <Check id="aBig" label="Shrink prints too big for the paper" on={A.shrinkBig} onChange={v => set({ shrinkBig: v })} />
        {fit ? <div className={r.reached ? 'ok' : 'warn'}>{r.reached ? `Fits ${r.sheets.length} sheet${r.sheets.length === 1 ? '' : 's'}${A.method === 'even' ? ` with prints at ${Math.round((r.scale ?? 1) * 100)}%` : ''}.` : `Needs ${r.sheets.length}${r.un.length ? '+' : ''} sheets even at ${Math.round(A.minScale * 100)}%. Allow smaller prints, unlock a photo or add a sheet.`}</div> : null}
        <Mut>Lock a photo on the left to keep its size.</Mut>
      </Panel>
      <Panel id="arrset" title="Packing" extra={A.algo === 'guillotine' ? 'easy to cut' : 'tightest'}>
        <Seg label="Method" value={A.algo} options={[['guillotine', 'Easy to cut'], ['maxrects', 'Tightest']]} onChange={v => set({ algo: v })} />
        <Mut>{A.algo === 'guillotine' ? 'Every cut runs edge to edge, so a paper trimmer can separate the prints.' : 'Packs closer; some prints may need a knife to separate.'}</Mut>
        <Check id="aRot" label="Rotate prints to save paper" on={A.rotate} onChange={v => set({ rotate: v })} /><Check id="aKeep" label="Keep the order on the left" on={A.keep} onChange={v => set({ keep: v })} /><Check id="aFill" label="Crop photos to fill their print size" on={A.fill} onChange={v => set({ fill: v })} />
      </Panel>
    </div>
    <div className="rpf"><Btn id="arrSend" pri disabled={!r.sheets.length} onClick={() => act(sendArranged())}>Send {r.sheets.length} sheet{r.sheets.length === 1 ? '' : 's'} to the queue</Btn></div>
  </>;
}

export function ArrangeCenter() {
  const act = useAct(), A = useApp(s => s.arrange), cat = useApp(s => s.catalog), photos = useApp(s => s.photos), adj = useApp(s => s.adjustments), units = useApp(s => s.settings.units), r = useApp(selectArrange), [ref, box] = useSize<HTMLDivElement>();
  const P = cat.papers[A.paper], M = cat.media[A.media], maxH = Math.max(1, ...r.sheets.map(s => s.H)), perRow = Math.max(1, Math.min(r.sheets.length, Math.floor((box.w - 48) / 240)));
  const z = r.sheets.length ? Math.min((box.w - 48 - (perRow - 1) * 24) / perRow / r.sheets[0].W, (box.h - 90) / maxH, (260 / r.sheets[0].W) * 1.4) : 0;
  const scaled = Object.values(r.info).filter(i => i.s < 0.995 && !i.unplaced), locked = A.sel.filter(id => A.lock[id]).length;
  const scaleText = A.fit === 'sheets' ? (A.method === 'even' ? `prints at ${Math.round((r.scale ?? 1) * 100)}%` : `${scaled.length} largest shrunk`) : scaled.length ? `${scaled.length} shrunk to fit the paper` : 'prints at full size';
  return <>
    <div className="stage" ref={ref} onDragOver={e => e.preventDefault()} onDrop={e => {
      e.preventDefault();
      const add = (ids: string[]) => ids.forEach(id => act(arr.photoToggled({ id, on: true, order: [...photos.order, ...ids] })));
      if (e.dataTransfer.files.length) void act(importDropped(e.dataTransfer.files)).then(add); else { const id = e.dataTransfer.getData('text/plain'); if (photos.byId[id]) add([id]); }
    }}>
      {!r.sheets.length ? <div className="empty">{r.un.length ? 'None of the selected prints fit this paper. Pick a bigger sheet, smaller sizes, or turn on shrinking.' : 'Select photos on the left to arrange them.'}</div> : box.w > 20 && z > 0 ? <div className="bins">{r.sheets.map((s, i) => <div key={i} className="bin">
        <div className="pg" style={{ width: s.W * z, height: s.H * z, background: '#fbfbf8' }}>{s.items.map((it, k) => {
          const f = fitBox(photos.byId[it.id].px, it, A.fill, true), show = (it.s < 0.995 || it.lock) && it.w * z > 50;
          const missing = photos.byId[it.id].missing, menu = (e: React.MouseEvent) => openMenu(e, [
            { id: 'mCopyPic', label: 'Copy picture', disabled: missing, run: () => act((d, get) => void d(copyPicture(it.id, partArranged(f.crop, f.rot, get(), it.id)))) },
            { id: 'mCopy', label: 'Copy whole photo', disabled: missing, run: () => void act(copyPicture(it.id)) }, null,
            { id: 'mPaste', label: 'Paste photos', keys: shortcut('V'), run: () => void act(pastePhotos()) }]);
          return <div key={k}><div data-photo={it.id} onContextMenu={menu} style={{ position: 'absolute', left: f.x * z, top: f.y * z, width: f.w * z, height: f.h * z }}><Tile photo={photos.byId[it.id]} req={{ photo: it.id, w: Math.max(1, Math.round(f.w * z * 1.5)), h: Math.max(1, Math.round(f.h * z * 1.5)), crop: f.crop, rot: f.rot, adj: adj[it.id] ?? [], view: SCREEN }} /></div>
            {show ? <span className="badge" style={{ left: it.x * z + 4, top: it.y * z + 4 }}>{it.lock ? <LockIcon on /> : null}{it.s < 0.995 ? Math.round(it.s * 100) + '%' : ''}</span> : null}</div>;
        })}</div>
        <div className="cp"><b>Sheet {i + 1}</b><span>{s.items.length} print{s.items.length === 1 ? '' : 's'} · {Math.round((s.items.reduce((a, it) => a + it.w * it.h, 0) / (s.W * s.H)) * 100)}%{M?.roll ? ` · ${len(s.H, units)} long` : ''}</span></div>
      </div>)}</div> : null}
    </div>
    <div className="tbar">{r.sheets.length ? <><span className="st" title={`Best of ${r.orders} orderings at ${r.runs} scale${r.runs === 1 ? '' : 's'}`}>{r.sheets.length} sheet{r.sheets.length === 1 ? '' : 's'} of {P?.short} {M?.label} · {Math.round(r.used * 100)}% of the paper used · {scaleText}{locked ? ` · ${locked} locked` : ''} · one print per sheet would take {r.n}</span>
      {r.un.length ? <span className="warn">{r.un.length} not placed: {r.un.map(u => photos.byId[u.id].name).join(', ')}</span> : null}</> : null}</div>
  </>;
}
