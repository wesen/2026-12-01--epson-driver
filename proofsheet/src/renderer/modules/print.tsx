import { useState, type DragEvent } from 'react';
import { BW_RANGES, CAPTION_PT, GROUPS_TEXT, LEVEL_NAMES, levelOf, levelsOf, opLabel } from '@shared/catalog';
import { hasErrors } from '@shared/checks';
import { loadedIn, loadedText } from '@shared/loaded';
import { adjustmentsFor, borderlessState, feederTakes, ppiOf, sheetSize } from '@shared/geometry';
import { captions, cropMarks } from '@shared/page';
import type { ColorMode, Intent, PageText, Sheet } from '@shared/types';
import { IN, len, size } from '@shared/units';
import { Btn, Check, Icon, KV, LenSlider, Msgs, Mut, NumSlider, Panel, Row, Seg, Select } from '../components/controls';
import { SheetPicture, Tile, useSize } from '../components/pictures';
import type { View } from '../color/protocol';
import { useAct, useApp } from '../store';
import { profileName, profileText, selectChecks, selectCtx, selectLayout, selectPaper, selectPrinter, selectProfile, selectProofState, selectSheet } from '../store/selectors';
import { adjustmentsActions, catalogActions } from '../store/slices/data';
import { sheetsActions as sh$ } from '../store/slices/sheets';
import { uiActions as ui$ } from '../store/slices/ui';
import { chooseAndImport, importDropped, findEt8550, importPreset, readInk, switchWorkspace, toast } from '../store/thunks/app';
import { applyPreset, editInArrange, sheetPaper, toStrip } from '../store/thunks/sheets';
import { saveNow } from '../boot';
import { openMenu, shortcut, type MenuItem } from '../components/Menu';
import { copyPicture, partOnPage, pastePhotos } from '../store/thunks/clipboard';

// ---- left -----------------------------------------------------------------------------------------------
export function PrintLeft() {
  const act = useAct(), presets = useApp(s => s.presets), selPreset = useApp(s => s.ui.selPreset), sheets = useApp(s => s.sheets), sheet = useApp(selectSheet), cx = useApp(selectCtx), state = useApp(s => s);
  const item = (p: (typeof presets)[number]) => <button key={p.id} className="li" data-preset={p.id} aria-current={selPreset === p.id} onClick={() => act(applyPreset(p.id))}>
    <span><span className="t">{p.name}</span><span className="m">v{p.v} · {GROUPS_TEXT.filter(([g]) => p.groups[g]).map(([g]) => g).join(', ')}</span></span></button>;
  const builtin = presets.filter(p => p.builtin), own = presets.filter(p => !p.builtin), chosen = selPreset && presets.some(p => p.id === selPreset) ? selPreset : null;
  return <>
    <Panel id="presets" title="Presets" extra={sheet.preset && sheet.dirty ? 'edited' : ''}>
      {builtin.length ? <><div className="grp">Built in</div>{builtin.map(item)}</> : null}
      <div className="grp">Yours</div>
      {own.length ? own.map(item) : <div className="mut" style={{ padding: '0 8px' }}>Save the current settings as a preset with +.</div>}
      <div className="btns">
        <Btn onClick={() => act(ui$.dialogOpened({ kind: 'preset-new' }))}>+ Save current</Btn>
        <Btn disabled={!chosen} onClick={() => act(ui$.dialogOpened({ kind: 'preset-edit', id: chosen! }))}>Edit…</Btn>
        <Btn disabled={!chosen} onClick={() => act(ui$.dialogOpened({ kind: 'preset-update', id: chosen! }))}>Update</Btn>
        <Btn onClick={() => void act(importPreset())}>Import…</Btn>
      </div>
    </Panel>
    <Panel id="queue" title="Print queue" extra={`${sheets.list.length} sheet${sheets.list.length === 1 ? '' : 's'}`}>
      {sheets.list.map((s, i) => { const n = selectLayout(state, s).items.length; return <button key={s.id} className="li" data-sheet={i} aria-current={i === sheets.cur} onClick={() => { act(sh$.selected(i)); act(ui$.cellSelected(0)); }}>
        <SheetPicture sheet={s} max={88} /><span><span className="t">Sheet {i + 1} · {n} photo{n === 1 ? '' : 's'}</span><span className="m">{cx.catalog.papers[s.paper]?.short} · {cx.catalog.media[s.media]?.label}</span>{s.lock ? <span className="m ok">Recipe of {s.lock.from}</span> : null}</span></button>; })}
      <div className="btns">
        <Btn onClick={() => act(sh$.addedEmpty())}>+ Sheet</Btn>
        <Btn onClick={() => { act(sh$.duplicated()); act(toast('Sheet duplicated')); }}>Duplicate</Btn>
        <Btn disabled={sheets.list.length < 2} onClick={() => act(sh$.removed())}>Remove</Btn>
        <Btn id="printAll" disabled={sheets.list.length < 2} onClick={() => act(ui$.dialogOpened({ kind: 'print', sheets: sheets.list.map(s => s.id) }))}>Print all…</Btn>
      </div>
    </Panel>
  </>;
}

// ---- right ------------------------------------------------------------------------------------------------
export function Inks({ printer, find = false }: { printer: string; find?: boolean }) {
  const p = useApp(s => s.catalog.printers[printer]), read = useApp(s => s.devices.ink[printer]), act = useAct();
  const inks = p.demoInk ?? (read?.ok ? read.inks : null), cat = useApp(s => s.catalog), units = useApp(s => s.settings.units), direct = p.route.kind === 'epson';
  return <>
    <Row label="Inks">{inks
      ? <div className="inks" role="img" aria-label={'Ink levels: ' + inks.map(i => `${i.name} ${i.level ?? 'unknown'}`).join(', ')}>{inks.map(i => <span key={i.name} title={`${i.name} ${i.level === null ? 'unknown' : i.level + '%'}`}><i style={{ height: `${i.level ?? 0}%`, background: i.color }} /></span>)}</div>
      : <span className="mut">{read?.ok === null ? 'Asking the printer…' : read && !read.ok ? read.message : 'Not read yet'}</span>}</Row>
    {find && p.route.kind === 'epson' && !p.route.uri ? <div><Btn id="findPrinter" onClick={() => void act(findEt8550(printer))}>Find the printer…</Btn></div> : null}
    {p.demoInk ? null : <div><Btn disabled={p.route.kind === 'none' || read?.ok === null} onClick={() => void act(readInk(printer))}>{direct ? 'Read ink and paper' : 'Read ink levels'}</Btn>{read?.ok && read.state ? <span className="mut"> {read.state}</span> : null}</div>}
    {direct && read?.ok && read.loaded.length ? <div data-loaded style={{ display: 'grid', gap: 4 }}><Mut>Paper, as set on the printer:</Mut><KV rows={p.feeders.filter(f => f !== 'auto').map(f => { const l = loadedIn(f, read.loaded); return [cat.feeders[f]?.name ?? f, l ? loadedText(cat, l, units) : 'Not set']; })} /></div> : null}
    {inks?.filter(i => i.level !== null && i.level < 20).map(i => <div key={i.name} className="warn">{i.name === 'Y' ? 'Yellow' : i.name} is at {i.level}%. A new cartridge mid-edition can shift color.</div>)}
  </>;
}

function PaperPanel() {
  const act = useAct(), cx = useApp(selectCtx), sheet = useApp(selectSheet), P = useApp(selectPaper), lot = useApp(s => s.lots[sheet.paper]), M = cx.catalog.media[sheet.media], bl = borderlessState(cx, sheet);
  const set = (c: Parameters<typeof sh$.paperChanged>[0]) => act(sh$.paperChanged(c));
  return <Panel id="paper" title="Paper" extra={P?.short}>
    <Select id="pPaper" label="Paper" value={sheet.paper} options={Object.values(cx.catalog.papers).map(p => [p.id, p.name] as const)} onChange={v => act(sheetPaper(v))} />
    <div className="btns"><Btn onClick={() => act(ui$.dialogOpened({ kind: 'paper', id: sheet.paper, printer: cx.printer.id }))}>Edit paper…</Btn><Btn onClick={() => act(ui$.dialogOpened({ kind: 'paper', id: null, printer: cx.printer.id }))}>New paper…</Btn></div>
    <Select id="pMedia" label="Size" value={sheet.media} options={Object.values(cx.catalog.media).map(m => [m.id, m.label + (P?.sizes.includes(m.id) && m.w <= cx.printer.maxW ? '' : ' (not stocked)'), m.w > cx.printer.maxW] as const)} onChange={v => set({ media: v })} />
    <Select id="pSrc" label="Feed" value={sheet.source} options={cx.printer.feeders.map(f => { const name = cx.catalog.feeders[f]?.name ?? f, why = P && !P.feeds.includes(f) ? ' (not for this paper)' : feederTakes(cx.catalog, f, sheet.media) ? '' : ' (not for this size)'; return [f, name + why, !!why] as const; })} onChange={v => set({ source: v })} />
    {M?.roll ? <LenSlider id="pRoll" label="Length" value={sheet.rollLen} maxIn={60} onChange={v => set({ rollLen: v })} />
      : <Seg label="Orientation" value={sheet.orient} options={[['portrait', 'Portrait'], ['landscape', 'Landscape']]} onChange={v => set({ orient: v })} />}
    <Check id="pBl" label={<>Borderless{bl.ok ? null : <span className="mut"> · {bl.why}</span>}</>} on={sheet.borderless && bl.ok} disabled={!bl.ok} onChange={v => set({ borderless: v })} />
    {P ? <KV rows={[
      ['Handling', `${P.platen ? `Platen gap ${P.platen.toLowerCase()} · ` : ''}${P.dry ? `${P.dry} s drying · ` : ''}${P.black ? P.black + ' black' : P.surface}`],
      ['Box', <>{lot ? `Lot ${lot.lot} · ${lot.left === null ? 'not counted' : `${lot.left} ${lot.unit} left`}` : 'None recorded'} <button className="btn" style={{ minHeight: 22, padding: '0 8px', marginLeft: 4 }} onClick={() => act(ui$.dialogOpened({ kind: 'new-box', paper: sheet.paper }))}>New box…</button></>]
    ]} /> : null}
  </Panel>;
}

function LayoutPanel() {
  const act = useAct(), sheet = useApp(selectSheet), units = useApp(s => s.settings.units), l = sheet.layout;
  const set = (c: Parameters<typeof sh$.layoutChanged>[0]) => act(sh$.layoutChanged(c));
  if (l.kind === 'packed') return <Panel id="layout" title="Layout" extra="packed">
    <Mut>Packed by Arrange · {l.items.length} print{l.items.length === 1 ? '' : 's'} with {len(l.gap, units)} gaps.</Mut>
    <div className="btns"><Btn onClick={() => act(editInArrange())}>Edit in Arrange</Btn><Btn onClick={() => act(sh$.convertedToGrid())}>Convert to grid</Btn></div>
    <Check label="Crop marks" on={l.cropMarks} onChange={v => set({ cropMarks: v })} />
  </Panel>;
  return <Panel id="layout" title="Layout" extra={`${l.rows} × ${l.cols}`}>
    <div className="seg" role="group" aria-label="Templates">{([[1, 1, 'Single'], [2, 1, '2-up'], [2, 2, '4-up'], [3, 3, '9-up'], [4, 3, 'Contact']] as const).map(([r, c, n]) => <button key={n} aria-pressed={l.rows === r && l.cols === c} onClick={() => set({ rows: r, cols: c })}>{n}</button>)}</div>
    <NumSlider id="lRows" label="Rows" value={l.rows} min={1} max={8} onChange={v => set({ rows: v })} />
    <NumSlider id="lCols" label="Columns" value={l.cols} min={1} max={8} onChange={v => set({ cols: v })} />
    {l.linked ? <LenSlider id="lM" label="Margins" value={Math.max(l.mt, l.mb, l.ml, l.mr)} maxIn={3} onChange={v => act(sh$.allMarginsSet(v))} />
      : ([['mt', 'Top'], ['mb', 'Bottom'], ['ml', 'Left'], ['mr', 'Right']] as const).map(([k, n]) => <LenSlider key={k} label={n} value={l[k]} maxIn={3} onChange={v => set({ [k]: v })} />)}
    <Check label="Same margin on all sides" on={l.linked} onChange={v => set({ linked: v })} />
    <LenSlider id="lGap" label="Gap" value={l.gutter} maxIn={2} onChange={v => set({ gutter: v })} />
    <Seg label="Image fit" value={l.fit} options={[['fit', 'Fit'], ['fill', 'Fill and crop']]} onChange={v => set({ fit: v })} />
    <Check label="Rotate to fit cells" on={l.autoRotate} onChange={v => set({ autoRotate: v })} />
    <Check label="Crop marks" on={l.cropMarks} onChange={v => set({ cropMarks: v })} />
    <Check label="Captions (title)" on={l.captions} onChange={v => set({ captions: v })} />
    {l.captions ? <NumSlider id="lCap" label="Caption size" value={l.captionPt ?? CAPTION_PT} min={4} max={20} step={0.5} show={v => `${v} pt`} onChange={v => set({ captionPt: v })} /> : null}
  </Panel>;
}

function PhotoPanel() {
  const act = useAct(), state = useApp(s => s), sheet = useApp(selectSheet), units = state.settings.units, it = selectLayout(state, sheet).items.find(i => i.idx === state.ui.selCell);
  if (!it) return <Panel id="image" title="Photo"><Mut>Select a photo on the sheet.</Mut></Panel>;
  const im = state.photos.byId[it.id], adj = adjustmentsFor(sheet, it.id, state.adjustments), p = ppiOf(im, it), locked = sheet.lock?.adj[it.id] ? sheet.lock.from : null, share = state.devices.gamutShare[`${sheet.id}|${it.idx}`];
  return <Panel id="image" title="Photo">
    <KV rows={[['Photo', im.name], ['Print size', size(it.w, it.h, units) + (it.rot ? ' · rotated' : '')], ['Resolution', `${p} ppi from ${im.px[0]} × ${im.px[1]} px`, p < 200 ? 'warn' : ''], ['Color space', im.space],
      (state.ui.gamut && selectProofState(state, sheet).ok && share !== undefined) && ['Gamut', `${(share * 100).toFixed(1)} % of it is too vivid for this paper`, share > 0.02 ? 'warn' : '']]} />
    <div className="lab mut">Print adjustments{locked ? ` (locked to ${locked})` : ''}</div>
    {adj.length ? <ul className="msgs">{adj.map((a, j) => <li key={j} style={{ justifyContent: 'space-between', alignItems: 'center' }}><span>{opLabel(a.op, a.v)}{a.from ? <span className="mut"> from {a.from}</span> : null}</span>{locked ? null : <button className="ib" style={{ width: 24, height: 24 }} aria-label={`Remove ${opLabel(a.op, a.v)}`} onClick={() => act(adjustmentsActions.removed({ photo: it.id, index: j }))}>×</button>}</li>)}</ul> : <Mut>None. Make a test strip to find them.</Mut>}
    {locked ? <div><Btn onClick={() => act(sh$.unlocked())}>Unlock from {locked}</Btn></div> : null}
    <div className="btns"><Btn onClick={() => act(toStrip(it.id))}>Test strip…</Btn>{sheet.layout.kind === 'grid' ? <Btn onClick={() => act(sh$.cellCleared(it.idx))}>Remove from sheet</Btn> : null}</div>
  </Panel>;
}

/** The texts of a page, as large as they are printed. z: screen pixels per micrometre. */
export const PageTexts = ({ texts, z }: { texts: PageText[]; z: number }) => <>{texts.map((t, i) => <div key={i} className="ptext" style={{ left: t.x * z, top: t.y * z, width: t.w * z, fontSize: t.size * z, textAlign: t.align, color: `rgb(${t.gray},${t.gray},${t.gray})` }}>{t.text}</div>)}</>;

/** Soft proof and gamut warning boxes. Off, with a way out, when the paper has no ICC profile. */
export function ProofChecks({ sheet, compare = true }: { sheet: Sheet; compare?: boolean }) {
  const act = useAct(), state = useApp(s => s), ok = selectProofState(state, sheet);
  return <>
    <Check id="cProof" label="Soft proof (paper white and black)" on={state.ui.proof && ok.ok} disabled={!ok.ok} onChange={on => act(ui$.viewToggled({ key: 'proof', on }))} />
    <Check id="cGam" label="Gamut warning" on={state.ui.gamut && ok.ok} disabled={!ok.ok} onChange={on => act(ui$.viewToggled({ key: 'gamut', on }))} />
    {ok.ok && (state.ui.proof || state.ui.gamut) && selectProfile(state, sheet)?.standIn ? <div className="warn">Stand-in: this profile was made for {selectProfile(state, sheet)!.standIn}, not for this paper.</div> : null}
    {ok.ok ? compare ? <Check id="cCmp" label="Compare relative and perceptual" on={state.ui.compare} disabled={!state.ui.proof} onChange={on => act(ui$.viewToggled({ key: 'compare', on }))} /> : null : <>
      <div className="warn">{ok.why}</div>
      {sheet.color.mode !== 'bw' ? <button className="link" id="cImport" onClick={() => act(ui$.dialogOpened({ kind: 'paper', id: sheet.paper, printer: state.catalog.printer }))}>Import an ICC profile for this paper…</button> : null}
    </>}
  </>;
}

const TONES = [['darkest', 'Darkest'], ['darker', 'Darker (Epson’s default)'], ['dark', 'Dark'], ['normal', 'Normal'], ['light', 'Light']] as const;
function ColorPanel() {
  const act = useAct(), state = useApp(s => s), sheet = useApp(selectSheet), printer = useApp(selectPrinter), c = sheet.color, prof = selectProfile(state, sheet);
  const modes: [ColorMode, string][] = [['app', 'Proofsheet'], ['driver', 'Printer'], ...(printer.abw ? [['bw', 'B&W'] as [ColorMode, string]] : [])];
  const bwRow = (k: keyof typeof BW_RANGES, label: string) => <NumSlider key={k} label={label} value={c.bw[k]} min={BW_RANGES[k][0]} max={BW_RANGES[k][1]} onChange={v => act(sh$.bwChanged({ [k]: v }))} />;
  return <Panel id="color" title="Color" extra={c.mode === 'app' ? (c.intent === 'rel' ? 'Relative' : 'Perceptual') : c.mode === 'bw' ? 'Advanced B&W' : 'Driver'}>
    <Seg label="Handled by" value={c.mode} options={modes} onChange={v => act(sh$.colorChanged({ mode: v }))} />
    {c.mode === 'app' ? <>
      <KV rows={[['Profile', prof ? profileName(prof) + (sheet.lock && prof === sheet.lock.profile ? ` (locked to ${sheet.lock.from})` : '') : 'None imported for this paper', prof ? '' : 'warn']]} />
      <Seg label="Intent" value={c.intent} options={[['rel', 'Relative'], ['per', 'Perceptual']] as [Intent, string][]} onChange={v => act(sh$.colorChanged({ intent: v }))} />
      <Mut>{c.intent === 'rel' ? 'Printable colors stay exact; the few the paper can’t reach are clipped.' : 'Everything shifts slightly so vivid areas keep their detail.'}</Mut>
      <Check id="cBpc" label="Black point compensation" on={c.bpc} onChange={v => act(sh$.colorChanged({ bpc: v }))} />
    </> : c.mode === 'driver' ? <Mut>The printer’s driver picks the color settings for this paper. Use it for papers without a profile.</Mut> : <>
      <Select label="Tone" value={c.bw.tone} options={TONES} onChange={v => act(sh$.bwChanged({ tone: v as typeof c.bw.tone }))} />
      {bwRow('brightness', 'Brightness')}{bwRow('contrast', 'Contrast')}{bwRow('shadow', 'Shadows')}{bwRow('highlight', 'Highlights')}{bwRow('maxDensity', 'Max density')}{bwRow('horizontal', 'Tint left–right')}{bwRow('vertical', 'Tint down–up')}
      <Select label="Highlight pt." value={c.bw.highlightPoint} options={[['off', 'Off'], ...(c.bw.highlightPoint === 'on' || (printer.route.kind === 'epson' && printer.route.python) ? [['on', 'On (photo only)'] as const] : []), ['full-page', 'Full page']]} onChange={v => act(sh$.bwChanged({ highlightPoint: v as typeof c.bw.highlightPoint }))} />
      <Mut>The screen shows what Epson Print Layout’s preview would show. The printer makes the grays, so the paper looks a little different.</Mut>
    </>}
    <ProofChecks sheet={sheet} />
  </Panel>;
}

function JobPanel() {
  const act = useAct(), sheet = useApp(selectSheet), printer = useApp(selectPrinter), P = useApp(s => s.catalog.papers[sheet.paper]), o = sheet.out, direct = printer.route.kind === 'epson', levels = levelsOf(P, printer), set = (c: Parameters<typeof sh$.outChanged>[0]) => act(sh$.outChanged(c));
  return <Panel id="job" title="Print job">
    {direct ? <>
      <Seg label="Quality" value={levelOf(P, printer, o)} options={levels.map(l => [l, LEVEL_NAMES[l]] as const)} onChange={v => set({ level: v })} />
      <Mut>{levels.length > 1 ? '' : `There is only one quality for ${printer.route.kind === 'epson' && printer.route.python ? 'the older Python tools' : P?.short ?? 'this paper'}. `}The direct ET-8550 route always prints at 360 ppi. The resolution below is for saved files.</Mut>
    </> : <Seg label="Quality" value={o.quality} options={[['high', 'High'], ['max', 'Max']]} onChange={v => set({ quality: v })} />}
    <Seg label="Resolution" value={o.ppi} options={[[360, '360 ppi'], [720, '720 ppi']]} onChange={v => set({ ppi: v })} />
    <Select id="jSharp" label="Sharpening" value={o.sharpen} options={[['off', 'Off'], ['low', 'Low'], ['standard', 'Standard'], ['high', 'High']]} onChange={v => set({ sharpen: v as typeof o.sharpen })} />
  </Panel>;
}

export function PrintRight() {
  const act = useAct(), state = useApp(s => s), sheet = useApp(selectSheet), printer = useApp(selectPrinter), checks = selectChecks(state, sheet), lo = selectLayout(state, sheet), it = lo.items.find(i => i.idx === state.ui.selCell) ?? lo.items[0];
  return <>
    <div className="rps">
      {checks.length ? <div className="pb" style={{ background: '#20201c', borderBottom: '1px solid var(--ln)' }}><Msgs list={checks} /></div> : null}
      <Panel id="printer" title="Printer" extra={printer.name}>
        <Select id="pPrinter" label="Printer" value={printer.id} options={Object.values(state.catalog.printers).map(p => [p.id, p.name] as const)} onChange={v => act(catalogActions.printerChosen(v))} />
        <Inks printer={printer.id} find />
      </Panel>
      <PaperPanel /><LayoutPanel /><PhotoPanel /><ColorPanel /><JobPanel />
    </div>
    <div className="rpf">
      <Btn disabled={!lo.items.length} onClick={() => act(toStrip(it?.id ?? null))}>Test strip…</Btn>
      <Btn id="printBtn" pri disabled={hasErrors(checks) && !lo.items.length} onClick={() => act(ui$.dialogOpened({ kind: 'print', sheets: [sheet.id] }))}>Print…</Btn>
    </div>
  </>;
}

// ---- center --------------------------------------------------------------------------------------------------
/** The screen's CSS pixels per inch, for "actual size". */
const CSS_PPI = 96;

function SheetView({ intent, box }: { intent?: Intent; box: { w: number; h: number } }) {
  const act = useAct(), state = useApp(s => s), sheet = useApp(selectSheet), lo = selectLayout(state, sheet), [over, setOver] = useState<number | null>(null);
  const { ui, photos } = state, proof = selectProofState(state, sheet), prof = selectProfile(state, sheet), profState = prof ? state.devices.profiles[prof.fileId] : undefined;
  if (box.w < 20 || box.h < 20) return null;
  const fit = Math.min((box.w - 48) / lo.W, (box.h - 48) / lo.H), dpr = Math.min(2, window.devicePixelRatio || 1);
  const z = ui.zoom === 'fit' || ui.preview ? fit : ui.zoom === 'actual' ? CSS_PPI / IN : sheet.out.ppi / IN / dpr, pw = lo.W * z, ph = lo.H * z;
  const on = ui.proof && proof.ok, bg = on && profState?.state === 'ok' ? profState.paperRgb : '#fbfbf8';
  const view: View = { paper: proof.ok && (ui.proof || ui.gamut) && prof ? prof.fileId : null, intent: intent ?? sheet.color.intent, bpc: sheet.color.bpc, proof: on, gamut: ui.gamut && proof.ok, bw: sheet.color.mode === 'bw' ? sheet.color.bw : null };
  const place = (cell: number | null, id: string) => { if (sheet.layout.kind !== 'grid') { act(toast('Packed sheets are edited in Arrange')); return; } act(sh$.photoPlaced({ photo: id, cell })); if (cell !== null) act(ui$.cellSelected(cell)); act(toast(`${photos.byId[id].name} placed`)); };
  const drop = async (e: DragEvent, cell: number | null) => {
    e.preventDefault(); e.stopPropagation(); setOver(null);
    if (e.dataTransfer.files.length) { const ids = await act(importDropped(e.dataTransfer.files)); if (ids.length === 1) place(cell, ids[0]); else ids.forEach(id => act(sh$.photoPlaced({ photo: id, cell: null }))); return; }
    const id = e.dataTransfer.getData('text/plain'); if (photos.byId[id]) place(cell, id);
  };
  const dnd = (cell: number) => ({ onDragOver: (e: DragEvent) => { e.preventDefault(); setOver(cell); }, onDragLeave: () => setOver(null), onDrop: (e: DragEvent) => void drop(e, cell) });
  const path = sheet.layout.cropMarks ? lo.items.flatMap(cropMarks).map(l => `M${l.x0 * z} ${l.y0 * z}L${l.x1 * z} ${l.y1 * z}`).join('') : '';
  const pos = (b: { x: number; y: number; w: number; h: number }) => ({ left: b.x * z, top: b.y * z, width: b.w * z, height: b.h * z });
  const paste = (cell?: number): MenuItem => ({ id: 'mPaste', label: cell === undefined ? 'Paste photos' : 'Paste here', keys: shortcut('V'), run: () => void act(pastePhotos(cell)) });
  const itemMenu = (e: React.MouseEvent, idx: number, id: string) => {
    act(ui$.cellSelected(idx));
    const missing = photos.byId[id].missing, run = (whole: boolean) => act((d, get) => { const p = partOnPage(get(), idx); if (p) void d(copyPicture(p.id, whole ? undefined : p.part)); });
    openMenu(e, [{ id: 'mCopyPic', label: 'Copy picture', keys: shortcut('C'), disabled: missing, run: () => run(false) }, { id: 'mCopy', label: 'Copy whole photo', disabled: missing, run: () => run(true) }, null, paste()]);
  };
  return <div className="page" id={intent === 'per' ? 'page2' : 'page'} data-proof={on} style={{ left: Math.max(24, (box.w - pw) / 2), top: Math.max(24, (box.h - ph) / 2), width: pw, height: ph, background: bg, marginRight: 24, marginBottom: 24 }} onDragOver={e => e.preventDefault()} onDrop={e => void drop(e, null)}>
    {ui.guides ? <div className="guide" style={{ left: lo.m.l * z, top: lo.m.t * z, right: lo.m.r * z, bottom: lo.m.b * z }} /> : null}
    {sheet.layout.kind === 'grid' ? lo.cells.filter(c => !c.id).map(c => <button key={'c' + c.idx} className={'cellb' + (over === c.idx ? ' over' : '')} data-cell={c.idx} style={pos(c.box)} {...dnd(c.idx)} onContextMenu={e => { act(ui$.cellSelected(c.idx)); openMenu(e, [paste(c.idx)]); }}
      onClick={() => { if (ui.selImg && photos.byId[ui.selImg]) act(sh$.photoPlaced({ photo: ui.selImg, cell: c.idx })); act(ui$.cellSelected(c.idx)); }}>
      {c.box.w * z > 70 ? (ui.selImg && photos.byId[ui.selImg] ? <span>Click to place<br />{photos.byId[ui.selImg].name}</span> : 'Drop a photo') : '+'}</button>) : null}
    {lo.items.map(it => <button key={'p' + it.idx} className={'pl pk' + (over === it.idx ? ' drop' : '')} data-cell={it.idx} data-photo={it.id} aria-label={photos.byId[it.id].name} style={pos(it)} {...dnd(it.idx)} onClick={() => act(ui$.cellSelected(it.idx))} onContextMenu={e => itemMenu(e, it.idx, it.id)}>
      <Tile photo={photos.byId[it.id]} shareKey={view.gamut && !intent ? `${sheet.id}|${it.idx}` : undefined} req={{ photo: it.id, w: Math.round(Math.min(1400, it.w * z * dpr)), h: Math.round(Math.min(1400, it.h * z * dpr)), crop: it.crop, rot: it.rot, adj: adjustmentsFor(sheet, it.id, state.adjustments), view }} /></button>)}
    <PageTexts texts={captions(selectCtx(state), lo)} z={z} />
    {lo.items.filter(i => i.idx === ui.selCell).map(it => <div key="sel" className="selo" style={pos(it)} />)}
    {path ? <svg className="ovl" width={pw} height={ph} aria-hidden="true"><path d={path} stroke="#222" strokeWidth="0.8" fill="none" /></svg> : null}
  </div>;
}

export function PrintCenter() {
  const act = useAct(), state = useApp(s => s), sheet = useApp(selectSheet), [ref, box] = useSize<HTMLDivElement>(), { ui, sheets } = state, proof = selectProofState(state, sheet), lo = selectLayout(state, sheet), P = state.catalog.papers[sheet.paper];
  const empty = !state.photos.order.length, compare = ui.compare && ui.proof && proof.ok;
  return <>
    <div className={'stage' + (ui.zoom === 'fit' || ui.preview ? '' : ' scroll')} ref={ref} onClick={e => { if (!(e.target as HTMLElement).closest('button')) act(ui$.cellSelected(-1)); }} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (e.dataTransfer.files.length) void act(importDropped(e.dataTransfer.files)); }} onContextMenu={e => openMenu(e, [{ id: 'mPaste', label: 'Paste photos', keys: shortcut('V'), run: () => void act(pastePhotos()) }])}>
      {compare ? <div className="cmp">{(['rel', 'per'] as Intent[]).map(i => <div key={i}><span className="lb">{i === 'rel' ? 'Relative' : 'Perceptual'}</span><SheetView intent={i} box={{ w: box.w / 2 - 1, h: box.h }} /></div>)}</div> : <SheetView box={box} />}
      {empty && !compare ? <div className="hello" style={{ pointerEvents: 'none' }}><div style={{ pointerEvents: 'auto', background: 'rgba(28,28,28,.94)', padding: 24, borderRadius: 8, display: 'grid', gap: 12, justifyItems: 'center' }}><h1>Start with your photos</h1><Mut>Drop or paste files here, or import them.</Mut><div className="btns"><Btn pri onClick={() => void act(chooseAndImport())}>Import photos…</Btn><Btn onClick={() => void act(switchWorkspace('demo', saveNow))}>Try the demo</Btn></div></div></div> : null}
    </div>
    <div className="tbar">
      <button className="ib" aria-label="Previous sheet" onClick={() => { act(sh$.stepped(-1)); act(ui$.cellSelected(0)); }}><Icon d="M15 18l-6-6 6-6" /></button>
      <span style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>Sheet {sheets.cur + 1} of {sheets.list.length}</span>
      <button className="ib" aria-label="Next sheet" onClick={() => { act(sh$.stepped(1)); act(ui$.cellSelected(0)); }}><Icon d="M9 18l6-6-6-6" /></button>
      <span className="st">{sheetSize(selectCtx(state), sheet)} · {P?.short} · {Math.round(lo.used * 100)}% covered</span>
      {ui.proof && proof.ok ? <span className="st ok">Soft proof: {profileName(selectProfile(state, sheet))}</span> : null}
      <span className="sp" />
      <Btn id="previewBtn" title="Only the page, without anything around it (F)" onClick={() => act(ui$.previewToggled(true))}>Preview</Btn>
      <Seg row={false} label="Zoom" value={ui.zoom} options={[['fit', 'Fit'], ['actual', 'Actual size'], ['100', '100 %']]} onChange={v => act(ui$.zoomChanged(v))} />
      <Check id="tG" label="Margins" on={ui.guides} onChange={on => act(ui$.viewToggled({ key: 'guides', on }))} />
      <Check id="tP" label="Soft proof" on={ui.proof && proof.ok} disabled={!proof.ok} onChange={on => act(ui$.viewToggled({ key: 'proof', on }))} />
      <Check id="tW" label="Gamut warning" on={ui.gamut && proof.ok} disabled={!proof.ok} onChange={on => act(ui$.viewToggled({ key: 'gamut', on }))} />
    </div>
  </>;
}
export { profileText };
