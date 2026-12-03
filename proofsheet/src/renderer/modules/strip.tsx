import { useRef, useState } from 'react';
import { OP_IDS, OPS } from '@shared/catalog';
import { patches } from '@shared/strip';
import type { Axis, Box, Op } from '@shared/types';
import { clamp, inch, size } from '@shared/units';
import { Btn, Check, KV, Mut, NumSlider, Panel, Seg, Select } from '../components/controls';
import { Thumb, Tile, useSize } from '../components/pictures';
import { useAct, useApp } from '../store';
import { selectCtx, selectProfile, selectProofState, selectStrip, selectStripSheet } from '../store/selectors';
import { stripActions } from '../store/slices/data';
import { uiActions } from '../store/slices/ui';
import { importDropped } from '../store/thunks/app';
import { applyPick, stripHead } from '../store/thunks/print';
import { ProofChecks } from './print';

function Region() {
  const act = useAct(), T = useApp(s => s.strip), photo = useApp(s => (T.img ? s.photos.byId[T.img] : undefined)), ref = useRef<HTMLDivElement>(null), [live, setLive] = useState<Box | null>(null), drag = useRef<{ kind: 'move' | 'size'; x: number; y: number; r: Box } | null>(null);
  if (!photo) return null;
  const r = live ?? T.rect;
  const move = (e: React.PointerEvent) => {
    const d = drag.current, b = ref.current?.getBoundingClientRect(); if (!d || !b) return;
    const dx = (e.clientX - d.x) / b.width, dy = (e.clientY - d.y) / b.height;
    setLive(d.kind === 'move' ? { ...d.r, x: clamp(d.r.x + dx, 0, 1 - d.r.w), y: clamp(d.r.y + dy, 0, 1 - d.r.h) } : { ...d.r, w: clamp(d.r.w + dx, 0.08, 1 - d.r.x), h: clamp(d.r.h + dy, 0.08, 1 - d.r.y) });
  };
  const start = (e: React.PointerEvent, kind: 'move' | 'size') => { e.preventDefault(); e.stopPropagation(); drag.current = { kind, x: e.clientX, y: e.clientY, r: { ...T.rect } }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); };
  const end = () => { drag.current = null; if (live) act(stripActions.changed({ rect: live })); setLive(null); };
  const keys = (e: React.KeyboardEvent) => {
    const k = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key]; if (!k) return;
    e.preventDefault();
    act(stripActions.changed({ rect: e.shiftKey ? { ...r, w: clamp(r.w + k[0], 0.08, 1 - r.x), h: clamp(r.h + k[1], 0.08, 1 - r.y) } : { ...r, x: clamp(r.x + k[0], 0, 1 - r.w), y: clamp(r.y + k[1], 0, 1 - r.h) } }));
  };
  return <div className="reg" id="reg" ref={ref}><Thumb photo={photo} />{T.region === 'detail' ? <div className="rect" id="rect" tabIndex={0} aria-label="Test region. Arrow keys move it, with Shift they resize it." style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }} onPointerDown={e => start(e, 'move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onKeyDown={keys}><b aria-hidden="true" onPointerDown={e => start(e, 'size')} onPointerMove={move} onPointerUp={e => { e.stopPropagation(); end(); }} /></div> : null}</div>;
}

export function StripLeft() {
  const act = useAct(), T = useApp(s => s.strip), photos = useApp(s => s.photos);
  return <Panel id="streg" title="Region">
    {photos.order.length ? <Select id="sImg" label="Photo" value={T.img ?? ''} options={photos.order.map(id => [id, photos.byId[id].name] as const)} onChange={v => act(stripActions.photoChosen(v))} /> : <Mut>Import photos first.</Mut>}
    <Seg label="Test" value={T.region} options={[['detail', 'Detail'], ['whole', 'Whole']]} onChange={v => act(stripActions.changed({ region: v }))} />
    <Region />
    <Mut>{T.region === 'detail' ? 'Drag the box over the part that matters: skin, a sky gradient, deep shadows. Patches print it at final size.' : 'Each patch is the whole photo, scaled to fit.'}</Mut>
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
      <div style={{ position: 'absolute', left: inch(0.4) * z, right: inch(0.4) * z, top: inch(0.22) * z, color: '#444', fontSize: Math.max(7, inch(0.11) * z), lineHeight: 1.35 }}>{stripHead(state)}</div>
      {lo.patches.map(p => <div key={p.letter}>
        <button className="pk" data-i={p.i} aria-pressed={ui.pick === p.i} aria-label={`Patch ${p.letter}${shown ? ', ' + p.label : ''}`} style={{ left: p.x * z, top: p.y * z, width: p.w * z, height: p.h * z }} onClick={() => act(uiActions.patchPicked(p.i))}>
          <Tile photo={photo} req={{ photo: photo.id, w: Math.max(1, Math.round(p.w * z * dpr)), h: Math.max(1, Math.round(p.h * z * dpr)), crop: lo.region, rot: false, adj: [...(state.adjustments[photo.id] ?? []), ...p.adj], view: { paper: proof.ok && (ui.proof || ui.gamut) && prof ? prof.fileId : null, intent: sh.color.intent, bpc: sh.color.bpc, proof: on, gamut: ui.gamut && proof.ok, gray: sh.color.mode === 'bw' } }} /></button>
        <div className="plabel" style={{ left: p.x * z, width: p.w * z, right: 'auto', top: (p.y + p.h + inch(0.06)) * z, fontSize: Math.max(7, inch(0.12) * z) }}>{shown ? p.label : p.letter}</div>
      </div>)}
    </div>;
  }
  return <>
    <div className="stage" ref={ref} onDragOver={e => e.preventDefault()} onDrop={drop}>{page ?? <div className="empty">{photo ? 'Choose a sheet size for the strip.' : 'Select a photo to test.'}</div>}</div>
    <div className="tbar">{lo && photo ? <>
      <span className="st">{lo.patches.length} patches · {lo.scale >= 0.999 ? 'at final print size' : `scaled to ${Math.round(lo.scale * 100)}% to fit`} · region {size(lo.full.w, lo.full.h, state.settings.units)}</span><span className="sp" />
      {T.blind && !ui.revealed ? <Btn onClick={() => act(uiActions.stripRevealed())}>Reveal values</Btn> : null}
      <span>{pk ? <>Pick: <b>{shown ? pk.label : lo.patches.find(p => p.i === ui.pick)!.letter}</b></> : <span className="mut">Click the patch that looks right</span>}</span>
      <Btn id="stripApply" pri disabled={!pk || !pk.adj.length} onClick={() => act(applyPick())}>Apply to {photo.name}</Btn>
    </> : null}</div>
  </>;
}
export type { Op };
