/** A menu for a right click, drawn by the app (design D4). One at a time. */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';

export interface MenuItem { label: string; run: () => void; keys?: string; disabled?: boolean; id?: string }
interface Open { x: number; y: number; items: (MenuItem | null)[]; back: HTMLElement | null }
let show: (m: Open | null) => void = () => undefined;

const mac = window.proofsheet?.platform === 'darwin';
/** The shortcut as the system writes it: "Ctrl+C", or "⌘C" on a Mac. */
export const shortcut = (key: string) => (mac ? '⌘' : 'Ctrl+') + key;

/** Open the menu where the mouse is. A menu key or Shift+F10 opens it at the element. null is a line between items. */
export function openMenu(e: MouseEvent, items: (MenuItem | null)[]) {
  e.preventDefault(); e.stopPropagation();
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), byKey = e.clientX === 0 && e.clientY === 0;
  show({ x: byKey ? r.left + 8 : e.clientX, y: byKey ? r.top + 8 : e.clientY, items, back: document.activeElement as HTMLElement | null });
}

export function ContextMenu() {
  const [m, setM] = useState<Open | null>(null), ref = useRef<HTMLDivElement>(null), [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => { show = o => { setAt(null); setM(o); }; return () => { show = () => undefined; }; }, []);
  // Measured while hidden, then put inside the window. A hidden button can't take the focus, so the first item gets it after.
  useLayoutEffect(() => {
    const el = ref.current; if (!m || !el) return;
    const r = el.getBoundingClientRect();
    setAt({ left: Math.max(4, Math.min(m.x, innerWidth - r.width - 4)), top: Math.max(4, Math.min(m.y, innerHeight - r.height - 4)) });
  }, [m]);
  useEffect(() => { if (at) ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus(); }, [at]);
  useEffect(() => {
    if (!m) return;
    const close = () => setM(null), down = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close(); };
    window.addEventListener('mousedown', down, true); window.addEventListener('wheel', close, true); window.addEventListener('blur', close); window.addEventListener('resize', close);
    return () => { window.removeEventListener('mousedown', down, true); window.removeEventListener('wheel', close, true); window.removeEventListener('blur', close); window.removeEventListener('resize', close); };
  }, [m]);
  if (!m) return null;
  const close = (focusBack: boolean) => { setM(null); if (focusBack) m.back?.focus(); };
  const keys = (e: KeyboardEvent) => {
    e.stopPropagation();
    const b = [...ref.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')], i = b.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(true); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); b[(i + (e.key === 'ArrowDown' ? 1 : b.length - 1)) % b.length]?.focus(); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); b[e.key === 'Home' ? 0 : b.length - 1]?.focus(); }
  };
  return <div className="cmenu" role="menu" ref={ref} style={at ?? { left: m.x, top: m.y, visibility: 'hidden' }} onKeyDown={keys} onContextMenu={e => e.preventDefault()}>
    {m.items.map((it, i) => it ? <button key={i} id={it.id} role="menuitem" disabled={it.disabled} onMouseEnter={e => e.currentTarget.focus()} onClick={() => { close(true); it.run(); }}><span>{it.label}</span>{it.keys ? <kbd>{it.keys}</kbd> : null}</button> : <hr key={i} />)}
  </div>;
}
