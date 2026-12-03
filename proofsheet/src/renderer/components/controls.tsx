import { useEffect, useId, useState, type ReactNode } from 'react';
import { fromUnit, len, toUnit, type Um } from '@shared/units';
import { useAct, useApp } from '../store';
import { uiActions } from '../store/slices/ui';

export const Icon = ({ d, size = 14, w = 2.2 }: { d: string; size?: number; w?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" aria-hidden="true"><path d={d} /></svg>;
export const LockIcon = ({ on }: { on: boolean }) => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d={on ? 'M8 11V7a4 4 0 0 1 8 0v4' : 'M8 11V7a4 4 0 0 1 7.6-1.8'} /></svg>;

export function Panel({ id, title, extra, children }: { id: string; title: string; extra?: ReactNode; children: ReactNode }) {
  const closed = useApp(s => !!s.ui.collapsed[id]), act = useAct();
  return <section className={'pn' + (closed ? ' cl' : '')} data-panel={id}>
    <button className="ph" aria-expanded={!closed} onClick={() => act(uiActions.panelToggled(id))}>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 3l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
      <span>{title}</span>{extra ? <span className="ex">{extra}</span> : null}
    </button>
    <div className="pb">{children}</div>
  </section>;
}
export const Row = ({ label, children, id }: { label: string; children: ReactNode; id?: string }) => <div className="row">{id ? <label htmlFor={id}>{label}</label> : <span className="lab">{label}</span>}{children}</div>;

export type Option = readonly [value: string, text: string, disabled?: boolean];
export function Select({ label, value, options, onChange, id, bare }: { label: string; value: string; options: readonly Option[]; onChange: (v: string) => void; id?: string; bare?: boolean }) {
  const auto = useId(), me = id ?? auto;
  const box = <select id={me} value={value} aria-label={bare ? label : undefined} onChange={e => onChange(e.target.value)}>
    {options.some(o => o[0] === value) ? null : <option value={value}>—</option>}
    {options.map(([v, t, off]) => <option key={v} value={v} disabled={off}>{t}</option>)}
  </select>;
  return bare ? box : <Row label={label} id={me}>{box}</Row>;
}
export function Seg<T extends string | number>({ label, value, options, onChange, row, disabled }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; row?: boolean; disabled?: boolean }) {
  const s = <div className="seg" role="group" aria-label={label}>{options.map(([v, t]) => <button key={v} aria-pressed={v === value} disabled={disabled} onClick={() => onChange(v)}>{t}</button>)}</div>;
  return row === false ? s : <Row label={label}>{s}</Row>;
}
export const Check = ({ label, on, onChange, disabled, id }: { label: ReactNode; on: boolean; onChange: (v: boolean) => void; disabled?: boolean; id?: string }) =>
  <label className={'ck' + (disabled ? ' off' : '')}><input type="checkbox" id={id} checked={on} disabled={disabled} onChange={e => onChange(e.target.checked)} /><span>{label}</span></label>;

export function NumSlider({ label, value, min, max, step = 1, onChange, show, id }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; show?: (v: number) => string; id?: string }) {
  const auto = useId(), me = id ?? auto;
  return <div className="row sl"><label htmlFor={me}>{label}</label><input id={me} type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(+e.target.value)} /><output htmlFor={me}>{show ? show(value) : value}</output></div>;
}
export function LenSlider({ label, value, maxIn, onChange, id }: { label: string; value: Um; maxIn: number; onChange: (v: Um) => void; id?: string }) {
  const u = useApp(s => s.settings.units);
  return <NumSlider id={id} label={label} value={toUnit(value, u)} min={0} max={u === 'cm' ? +(maxIn * 2.54).toFixed(1) : maxIn} step={u === 'cm' ? 0.1 : 0.05} onChange={v => onChange(fromUnit(v, u))} show={() => len(value, u)} />;
}
export function TextRow({ label, value, onChange, id, placeholder, type = 'text' }: { label: string; value: string; onChange: (v: string) => void; id?: string; placeholder?: string; type?: string }) {
  const auto = useId(), me = id ?? auto;
  return <Row label={label} id={me}><input id={me} type={type} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} /></Row>;
}
/** Keeps what is typed, and reports it when the field is left or Enter is pressed. */
export function LateInput({ value, onDone, label, type = 'text', placeholder, id }: { value: string; onDone: (v: string) => void; label: string; type?: string; placeholder?: string; id?: string }) {
  const [v, set] = useState(value);
  useEffect(() => set(value), [value]);
  return <input id={id} aria-label={label} type={type} value={v} placeholder={placeholder} onChange={e => set(e.target.value)} onBlur={() => { if (v !== value) onDone(v); }} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
}
export const Msgs = ({ list }: { list: readonly { level: string; text: string }[] }) => list.length ? <ul className="msgs">{list.map((m, i) => <li key={i} className={m.level}>{m.text}</li>)}</ul> : null;
export const Btn = ({ children, onClick, pri, disabled, title, id, className = '' }: { children: ReactNode; onClick: () => void; pri?: boolean; disabled?: boolean; title?: string; id?: string; className?: string }) =>
  <button id={id} className={`btn${pri ? ' pri' : ''} ${className}`} disabled={disabled} title={title} onClick={onClick}>{children}</button>;
export const KV = ({ rows }: { rows: (readonly [string, ReactNode, string?] | null | false)[] }) => <dl className="kv">{rows.map(r => r && [<dt key={r[0]}>{r[0]}</dt>, <dd key={r[0] + 'd'} className={r[2]}>{r[1]}</dd>])}</dl>;
export const Mut = ({ children }: { children: ReactNode }) => <div className="mut">{children}</div>;
