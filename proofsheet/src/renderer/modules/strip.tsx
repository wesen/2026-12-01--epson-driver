import { useRef } from 'react';
import { OP_IDS, OPS } from '@shared/catalog';
import { headText, movedRect, patches, sizedRect } from '@shared/strip';
import type { Axis, Box, Op, StripSettings } from '@shared/types';
import { size } from '@shared/units';
import { Btn, Check, KV, Mut, NumSlider, Panel, Seg, Select } from '../components/controls';
import { Thumb, Tile, useSize } from '../components/pictures';
import { useAct, useApp } from '../store';
import { selectCtx, selectProfile, selectProofState, selectStrip, selectStripSheet } from '../store/selectors';
import { stripActions } from '../store/slices/data';
import { uiActions } from '../store/slices/ui';
import { importDropped } from '../store/thunks/app';
import { applyPick, stripHead } from '../store/thunks/print';
import { PageTexts } from './print';
import { ProofChecks } from './print';

function Region() {
  const act = useAct(), T = useApp(s => s.strip), lo = useApp(selectStrip), photo = useApp(s => (T.img ? s.photos.byId[T.img] : undefined)), ref = useRef<HTMLDivElement>(null), drag = useRef<{ kind: 'move' | 'size'; x: number; y: number; r: Box; T: StripSettings } | null>(null);
  if (!photo || !lo) return null;
  const r = lo.region, sizable = !(T.shape === 'fit' && T.size === 'final'), change = (rect: Box) => act(stripActions.changed({ rect }));
  const move = (e: React.PointerEvent) => {
    const d = drag.current, b = ref.current?.getBoundingClientRect(); if (!d || !b) return;
    const dx = (e.clientX - d.x) / b.width, dy = (e.clientY - d.y) / b.height;
    change(d.kind === 'move' ? movedRect(d.T, d.r, dx, dy) : sizedRect(d.T, d.r, dx, dy));
  };
  const start = (e: React.PointerEvent, kind: 'move' | 'size') => { e.preventDefault(); e.stopPropagation(); drag.current = { kind, x: e.clientX, y: e.clientY, r, T }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); };
  const end = () => { drag.current = null; };
  const keys = (e: React.KeyboardEvent) => {
    const k = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key]; if (!k) return;
    e.preventDefault();
    if (!e.shiftKey) change(movedRect(T, r, k[0], k[1])); else if (sizable) change(sizedRect(T, r, k[0], k[1]));
  };
  return <div className="reg" id="reg" ref={ref}><Thumb photo={photo} />{T.region === 'detail' ? <div className="rect" id="rect" tabIndex={0} aria-label="Test region. Arrow keys move it, with Shift they resize it." style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }} onPointerDown={e => start(e, 'move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onKeyDown={keys}>{sizable ? <b aria-hidden="true" onPointerDown={e => start(e, 'size')} onPointerMove={move} onPointerUp={e => { e.stopPropagation(); end(); }} /> : null}</div> : null}</div>;
}

export function StripLeft() {
  const act = useAct(), T = useApp(s => s.strip), photos = useApp(s => s.photos);
  return <Panel id="streg" title="Region">
    {photos.order.length ? <Select id="sImg" label="Photo" value={T.img ?? ''} options={photos.order.map(id => [id, photos.byId[id].name] as const)} onChange={v => act(stripActions.photoChosen(v))} /> : <Mut>Import photos first.</Mut>}
    <Seg label="Test" value={T.region} options={[['detail', 'Detail'], ['whole', 'Whole']]} onChange={v => act(stripActions.changed({ region: v }))} />
    <Region />
    {T.region === 'detail' ? <Seg label="Box shape" value={T.shape} options={[['fit', 'Fill'], ['free', 'Free']]} onChange={v => act(stripActions.changed({ shape: v }))} /> : null}
    <Seg label="Patch size" value={T.size} options={[['max', 'Largest'], ['final', 'Print size']]} onChange={v => act(stripActions.changed({ size: v }))} />
    <Mut>{T.region === 'whole' ? 'Each patch is the whole photo.' : T.shape === 'free' ? 'Drag the box over the part that matters: skin, a sky gradient, deep shadows. Drag its corner for another shape.' : T.size === 'final' ? 'Drag the box over the part that matters. It shows as much as fits at the size of the print.' : 'Drag the box over the part that matters. It keeps the shape that fills the paper.'}</Mut>
  </Panel>;
}

function AxisFields({ k, ax }: { k: 'a' | 'b'; ax: Axis }) {
  const act = useAct(), set = (change: Partial<Axis>) => act(stripActions.axisChanged({ axis: k, change })), other = useApp(s => s.strip.b.op !== 'none');
  return <>
    <Select id={'sOp' + k} label="Vary" value={ax.op} options={[...(k === 'b' ? [['none', 'Nothing'] as const] : []), ...OP_IDS.map(o => [o, OPS[o].name] as const)]} onChange={v => set({ op: v as Axis['op'] })} />
    {ax.op === 'none' ? null : <><NumSlider id={'sSt' + k} label="Step" value={ax.step} min={1} max={20} onChange={v => set({ step: v })} /><Seg label="Patches" value={ax.count} options={(k === 'a' ? (other ? [3, 5] : [3, 5, 7, 9]) : [3, 5]).map(c => [c, String(c)] as const)} onChange={v => set({ count: v })} /></>}
  </>;
}
export function StripRight() {
  const act = useAct(), state = useApp(s => s), T = state.strip, sh = selectStripSheet(state), P = state.catalog.papers[sh.paper], lot = state.lots[sh.paper]?.lot, media = Object.values(state.catalog.media).filter(m => m.h && m.w <= state.catalog.printers[state.catalog.printer].maxW && (P?.sizes.includes(m.id) ?? true));
  return <>
    <div className="rps">
      <Panel id="sta" title="First variable"><AxisFields k="a" ax={T.a} /></Panel>
      <Panel id="stb" title="Second variable"><AxisFields k="b" ax={T.b} /><Mut>Two variables print as a grid.</Mut></Panel>
      <Panel id="stp" title="Strip paper">
        <Select id="sMed" label="Size" value={T.media} options={media.map(m => [m.id, m.label] as const)} onChange={v => act(stripActions.changed({ media: v }))} />
        <KV rows={[['Prints on', `${P?.short}${lot ? ', lot ' + lot : ''}, with the color and output settings of the sheet it tests`]]} />
        <Check id="sAuto" label="Choose the text size for me" on={!T.font} onChange={v => act(stripActions.changed({ font: v ? 0 : 7 }))} />
        {T.font ? <NumSlider id="sFont" label="Text size" value={T.font} min={4} max={16} step={0.5} show={v => `${v} pt`} onChange={v => act(stripActions.changed({ font: v }))} /> : null}
        <Check id="sBl" label="Blind test (letters only until you pick)" on={T.blind} onChange={v => act(stripActions.changed({ blind: v }))} />
      </Panel>
      <Panel id="stv" title="Screen preview"><ProofChecks sheet={sh} compare={false} /></Panel>
    </div>
    <div className="rpf"><Btn id="stripPrint" pri disabled={!T.img || !state.photos.byId[T.img]} onClick={() => act(uiActions.dialogOpened({ kind: 'strip-print' }))}>Print strip…</Btn></div>
  </>;
}

export function StripCenter() {
  const act = useAct(), state = useApp(s => s), T = state.strip, ui = state.ui, cx = selectCtx(state), [ref, box] = useSize<HTMLDivElement>(), lo = selectStrip(state), photo = T.img ? cx.photos[T.img] : undefined, sh = selectStripSheet(state);
  const proof = selectProofState(state, sh), prof = selectProfile(state, sh), st = prof ? state.devices.profiles[prof.fileId] : undefined, on = ui.proof && proof.ok, shown = !T.blind || ui.revealed, pk = ui.pick >= 0 ? patches(T).list[ui.pick] : null;
  const drop = (e: React.DragEvent) => { e.preventDefault(); if (e.dataTransfer.files.length) void act(importDropped(e.dataTransfer.files)).then(ids => { if (ids[0]) act(stripActions.photoChosen(ids[0])); }); else { const id = e.dataTransfer.getData('text/plain'); if (cx.photos[id]) act(stripActions.photoChosen(id)); } };
  let page = null;
  if (lo && photo && box.w > 20) {
    const z = Math.min((box.w - 48) / lo.W, (box.h - 48) / lo.H), pw = lo.W * z, ph = lo.H * z, dpr = Math.min(2, window.devicePixelRatio || 1);
    page = <div className="page" id="page" style={{ left: (box.w - pw) / 2, top: (box.h - ph) / 2, width: pw, height: ph, background: on && st?.state === 'ok' ? st.paperRgb : '#fbfbf8' }}>
      <PageTexts texts={[headText(lo, stripHead(state)), ...lo.texts]} z={z} />
      {lo.patches.map(p => <div key={p.letter}>
        <button className="pk" data-i={p.i} aria-pressed={ui.pick === p.i} aria-label={`Patch ${p.letter}${shown ? ', ' + p.label : ''}`} style={{ left: p.x * z, top: p.y * z, width: p.w * z, height: p.h * z }} onClick={() => act(uiActions.patchPicked(p.i))}>
          <Tile photo={photo} req={{ photo: photo.id, w: Math.max(1, Math.round(p.w * z * dpr)), h: Math.max(1, Math.round(p.h * z * dpr)), crop: lo.region, rot: false, adj: [...(state.adjustments[photo.id] ?? []), ...p.adj], view: { paper: proof.ok && (ui.proof || ui.gamut) && prof ? prof.fileId : null, intent: sh.color.intent, bpc: sh.color.bpc, proof: on, gamut: ui.gamut && proof.ok, bw: sh.color.mode === 'bw' ? sh.color.bw : null } }} /></button>
      </div>)}
    </div>;
  }
  return <>
    <div className="stage" ref={ref} onClick={e => { if (!(e.target as HTMLElement).closest('button')) act(uiActions.patchPicked(-1)); }} onDragOver={e => e.preventDefault()} onDrop={drop}>{page ?? <div className="empty">{photo ? 'Choose a sheet size for the strip.' : 'Select a photo to test.'}</div>}</div>
    <div className="tbar">{lo && photo ? <>
      <span className="st">{lo.patches.length} patches · {Math.abs(lo.scale - 1) < 0.005 ? 'at the size of the print' : `at ${Math.round(lo.scale * 100)}% of the print’s size`} · each {size(lo.patches[0].w, lo.patches[0].h, state.settings.units)}</span><span className="sp" />
      {T.blind && !ui.revealed ? <Btn onClick={() => act(uiActions.stripRevealed())}>Reveal values</Btn> : null}
      <span>{pk ? <>Pick: <b>{shown ? pk.label : lo.patches.find(p => p.i === ui.pick)!.letter}</b></> : <span className="mut">Click the patch that looks right</span>}</span>
      <Btn id="previewBtn" title="Only the page, without anything around it (F)" onClick={() => act(uiActions.previewToggled(true))}>Preview</Btn>
      <Btn id="stripApply" pri disabled={!pk || !pk.adj.length} onClick={() => act(applyPick())}>Apply to {photo.name}</Btn>
    </> : null}</div>
  </>;
}
export type { Op };
