import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { WorkspaceName } from '@shared/ipc';
import type { Group, PaperProfile, StripSettings } from '@shared/types';

export type Module = 'print' | 'arrange' | 'test-strip' | 'history';
export const MODULES: [Module, string][] = [['print', 'Print'], ['arrange', 'Arrange'], ['test-strip', 'Test Strip'], ['history', 'History']];
export type Dialog =
  | { kind: 'print'; sheets: string[] } | { kind: 'strip-print' } | { kind: 'settings'; tab?: string }
  | { kind: 'preset-new' } | { kind: 'preset-edit'; id: string } | { kind: 'preset-update'; id: string }
  | { kind: 'new-box'; paper: string } | { kind: 'paper'; id: string | null; printer: string; back?: boolean } | { kind: 'printer'; id: string | null }
  | { kind: 'message'; title: string; text: string } | { kind: 'photo-remove'; id: string } | { kind: 'certificate'; record: string } | { kind: 'tool'; tool: 'nozzle-check' | 'clean'; printer: string } | { kind: 'printer-jobs'; printer: string };
export type Zoom = 'fit' | '100' | 'actual';

export interface UiState {
  ready: boolean; workspace: WorkspaceName; module: Module; selImg: string | null; selCell: number; guides: boolean; proof: boolean; gamut: boolean; compare: boolean; zoom: Zoom;
  collapsed: Record<string, boolean>; drawer: boolean; dialog: Dialog | null; toasts: { id: number; text: string; long: boolean }[]; nextToast: number; selPreset: string | null;
  histFilter: 'all' | 'kept' | 'rejected' | 'tests'; histQuery: string; histSel: string | null; pick: number; revealed: boolean; preview: boolean;
}
const initialState: UiState = {
  ready: false, workspace: 'main', module: 'print', selImg: null, selCell: 0, guides: false, proof: false, gamut: false, compare: false, zoom: 'fit',
  collapsed: {}, drawer: false, dialog: null, toasts: [], nextToast: 1, selPreset: null, histFilter: 'all', histQuery: '', histSel: null, pick: -1, revealed: false, preview: false
};

const ui = createSlice({
  name: 'ui', initialState,
  reducers: {
    loaded: (s, a: PayloadAction<{ workspace: WorkspaceName; saved: Partial<UiState> | null }>) => ({ ...initialState, toasts: s.toasts, nextToast: s.nextToast, ...a.payload.saved, dialog: null, drawer: false, pick: -1, revealed: false, ready: true, workspace: a.payload.workspace }),
    moduleOpened: (s, a: PayloadAction<Module>) => { s.module = a.payload; s.drawer = false; s.preview = false; },
    /** Only the page, without anything around it. */
    previewToggled: (s, a: PayloadAction<boolean | undefined>) => { s.preview = (a.payload ?? !s.preview) && (s.module === 'print' || s.module === 'test-strip'); },
    photoSelected: (s, a: PayloadAction<string | null>) => { s.selImg = a.payload; },
    cellSelected: (s, a: PayloadAction<number>) => { s.selCell = a.payload; },
    viewToggled: (s, a: PayloadAction<{ key: 'guides' | 'proof' | 'gamut' | 'compare'; on: boolean }>) => { s[a.payload.key] = a.payload.on; },
    zoomChanged: (s, a: PayloadAction<Zoom>) => { s.zoom = a.payload; },
    panelToggled: (s, a: PayloadAction<string>) => { s.collapsed[a.payload] = !s.collapsed[a.payload]; },
    drawerToggled: (s, a: PayloadAction<boolean | undefined>) => { s.drawer = a.payload ?? !s.drawer; },
    dialogOpened: (s, a: PayloadAction<Dialog>) => { s.dialog = a.payload; },
    dialogClosed: s => { s.dialog = null; },
    toastShown: (s, a: PayloadAction<{ text: string; long?: boolean }>) => { s.toasts = [{ id: s.nextToast++, text: a.payload.text, long: !!a.payload.long }]; },
    toastGone: (s, a: PayloadAction<number>) => { s.toasts = s.toasts.filter(t => t.id !== a.payload); },
    presetSelected: (s, a: PayloadAction<string | null>) => { s.selPreset = a.payload; },
    historyFiltered: (s, a: PayloadAction<{ filter?: UiState['histFilter']; query?: string }>) => { if (a.payload.filter) s.histFilter = a.payload.filter; if (a.payload.query !== undefined) s.histQuery = a.payload.query; },
    recordSelected: (s, a: PayloadAction<string | null>) => { s.histSel = a.payload; },
    patchPicked: (s, a: PayloadAction<number>) => { s.pick = a.payload; },
    stripRevealed: s => { s.revealed = true; },
    stripReset: s => { s.pick = -1; s.revealed = false; }
  },
  extraReducers: b => {
    b.addMatcher(a => typeof a.type === 'string' && a.type.startsWith('strip/'), s => { s.pick = -1; s.revealed = false; });
  }
});
export const uiActions = ui.actions;
export default ui.reducer;

/** What is kept of this slice between runs. */
export const uiSaved = (s: UiState): Partial<UiState> => ({ module: s.module, guides: s.guides, proof: s.proof, gamut: s.gamut, zoom: s.zoom, collapsed: s.collapsed, selImg: s.selImg, selPreset: s.selPreset, histSel: s.histSel });
export type { Group, PaperProfile, StripSettings };
