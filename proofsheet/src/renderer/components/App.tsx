import { useEffect } from 'react';
import { saveNow } from '../boot';
import { Dialogs } from '../dialogs/Dialogs';
import { ArrangeCenter, ArrangeLeft, ArrangeRight } from '../modules/arrange';
import { HistoryCenter, HistoryLeft, HistoryRight } from '../modules/history';
import { PrintCenter, PrintLeft, PrintRight } from '../modules/print';
import { StripCenter, StripLeft, StripRight } from '../modules/strip';
import { useAct, useApp } from '../store';
import { selectProfile, selectSheet, selectStripSheet } from '../store/selectors';
import { sheetsActions } from '../store/slices/sheets';
import { MODULES, uiActions, type Module } from '../store/slices/ui';
import { chooseAndImport, loadProfile, switchWorkspace } from '../store/thunks/app';
import { reported } from '../store/thunks/print';
import { Icon } from './controls';
import { Film } from './Film';
import { Jobs } from './Jobs';

const PARTS: Record<Module, [() => React.ReactNode, () => React.ReactNode, () => React.ReactNode]> = {
  print: [PrintLeft, PrintCenter, PrintRight], arrange: [ArrangeLeft, ArrangeCenter, ArrangeRight], 'test-strip': [StripLeft, StripCenter, StripRight], history: [HistoryLeft, HistoryCenter, HistoryRight]
};
const GEAR = 'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z';

function Toasts() { const t = useApp(s => s.ui.toasts[0]); return <div className={'toast' + (t ? ' on' : '')} id="toast" role="status" aria-live="polite">{t?.text ?? ''}</div>; }

export function App() {
  const act = useAct(), ui = useApp(s => s.ui), name = useApp(s => s.settings.catalogName), sheet = useApp(selectSheet), profile = useApp(s => { const sh = ui.ready ? (s.ui.module === 'test-strip' ? selectStripSheet(s) : selectSheet(s)) : null; return sh ? selectProfile(s, sh)?.fileId ?? null : null; });

  useEffect(() => { if (profile) void act(loadProfile(profile)); }, [profile, act]);
  useEffect(() => { document.title = `Proofsheet${ui.workspace === 'demo' ? ' – demo data' : ''}`; }, [ui.workspace]);
  useEffect(() => {
    window.proofsheet.onProgress(reported);
    window.proofsheet.onMenu(c => act((d, get) => {
      if (get().ui.dialog && !c.startsWith('module')) return;
      if (c === 'import') void d(chooseAndImport());
      else if (c === 'settings') d(uiActions.dialogOpened({ kind: 'settings' }));
      else if (c === 'print') d(get().ui.module === 'test-strip' ? uiActions.dialogOpened({ kind: 'strip-print' }) : uiActions.dialogOpened({ kind: 'print', sheets: [selectSheet(get()).id] }));
      else if (c === 'print-all') d(uiActions.dialogOpened({ kind: 'print', sheets: get().sheets.list.map(s => s.id) }));
      else if (c === 'preview') d(uiActions.previewToggled());
      else if (c.startsWith('module:')) d(uiActions.moduleOpened(c.slice(7) as Module));
    }));
    const keys = (e: KeyboardEvent) => act((d, get) => {
      const s = get(), t = e.target as HTMLElement;
      if (e.key === 'Escape') { if (s.ui.dialog) d(uiActions.dialogClosed()); else if (s.ui.preview) d(uiActions.previewToggled(false)); else if (s.ui.drawer) d(uiActions.drawerToggled(false)); else if (s.ui.module === 'print') d(uiActions.cellSelected(-1)); else d(uiActions.patchPicked(-1)); return; }
      if (!s.ui.dialog && e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey && !e.altKey && !t.closest('input:not([type=range]):not([type=checkbox]),select,textarea')) { d(uiActions.previewToggled()); return; }
      if (s.ui.dialog || s.ui.module !== 'print' || t.closest('input,select,textarea,.sel')) return;
      if (e.key === 'ArrowRight') { d(sheetsActions.stepped(1)); d(uiActions.cellSelected(0)); }
      else if (e.key === 'ArrowLeft') { d(sheetsActions.stepped(-1)); d(uiActions.cellSelected(0)); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && !s.ui.preview) d(sheetsActions.cellCleared(s.ui.selCell));
    });
    document.addEventListener('keydown', keys);
    // A file dropped beside the targets must not replace the window's page.
    const stop = (e: DragEvent) => e.preventDefault();
    window.addEventListener('dragover', stop); window.addEventListener('drop', stop);
    return () => { document.removeEventListener('keydown', keys); window.removeEventListener('dragover', stop); window.removeEventListener('drop', stop); };
  }, [act]);

  if (!ui.ready || !sheet) return <><div className="empty" style={{ height: '100%', display: 'grid', placeItems: 'center' }}>Opening…</div><Dialogs /></>;
  const [Left, Center, Right] = PARTS[ui.module];
  return <>
    <div id="app" className={(ui.drawer ? 'lpo' : '') + (ui.preview ? ' preview' : '')} data-module={ui.module} inert={!!ui.dialog} onClick={e => { if (ui.preview) { act(uiActions.previewToggled(false)); return; } const t = e.target as HTMLElement; if (ui.drawer && !t.closest('.lp') && !t.closest('.menu')) act(uiActions.drawerToggled(false)); }}>
      <header className="top">
        <button className="ib menu" aria-label="Show presets and queue" onClick={() => act(uiActions.drawerToggled())}><Icon d="M4 6h16M4 12h16M4 18h16" size={18} w={2} /></button>
        <div className="brand"><b>Proofsheet</b><span id="catName">{name}</span></div>
        {ui.workspace === 'demo' ? <button className="demo" style={{ border: 0, cursor: 'pointer' }} title="Everything here is made up. Click to go back to your own data." onClick={() => void act(switchWorkspace('main', saveNow))}>Demo data · leave</button> : null}
        <nav className="mods" aria-label="Modules">{MODULES.map(([m, t]) => <button key={m} data-m={m} aria-current={ui.module === m ? 'page' : undefined} onClick={() => act(uiActions.moduleOpened(m))}>{t}</button>)}</nav>
        <button className="ib" id="settingsBtn" aria-label="Settings and about" onClick={() => act(uiActions.dialogOpened({ kind: 'settings' }))}><Icon d={GEAR} size={18} w={1.8} /></button>
      </header>
      <aside className="lp" id="lp" aria-label="Presets and queue"><Left /></aside>
      <main className="work" key={ui.module} inert={ui.preview}><Center /></main>
      <aside className="rp" id="rp" aria-label="Settings"><Right /></aside>
      <Film />
    </div>
    <Dialogs />{ui.preview ? null : <><Jobs /><Toasts /></>}
  </>;
}
