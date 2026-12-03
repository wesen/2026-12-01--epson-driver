import { combineReducers, configureStore, createListenerMiddleware, createNextState, type UnknownAction } from '@reduxjs/toolkit';
import { useDispatch, useSelector } from 'react-redux';
import { fixSheet } from '@shared/geometry';
import { dataReducers, workspaceLoaded } from './slices/data';
import history from './slices/history';
import { liveReducers } from './slices/live';
import presets from './slices/presets';
import sheets from './slices/sheets';
import ui, { uiActions, uiSaved } from './slices/ui';
import { VERSION, type SavedWorkspace } from './saved';

const slices = combineReducers({ ui, ...dataReducers, sheets, presets, history, ...liveReducers });
export type RootState = ReturnType<typeof slices>;

/**
 * Runs the slices, then one rule that needs several of them: after a sheet, printer, or paper
 * changes, sheets are made possible again (size, feeder, borderless).
 */
export function rootReducer(state: RootState | undefined, action: UnknownAction): RootState {
  const next = slices(state, action);
  if (state && next.sheets === state.sheets && next.catalog === state.catalog) return next;
  const printer = next.catalog.printers[next.catalog.printer]; if (!printer) return next;
  const everything = !state || next.catalog !== state.catalog, before = new Set(state?.sheets.list);
  const cx = { catalog: next.catalog, printer, photos: next.photos.byId, units: next.settings.units };
  const fixed = createNextState(next.sheets, d => { d.list.forEach((sh, i) => { if (everything || !before.has(next.sheets.list[i])) fixSheet(cx, sh); }); });
  return fixed === next.sheets ? next : { ...next, sheets: fixed };
}

export const toSaved = (s: RootState): SavedWorkspace => ({
  version: VERSION, settings: s.settings, catalog: s.catalog, photos: s.photos, sheets: s.sheets, presets: s.presets, adjustments: s.adjustments, lots: s.lots, editions: s.editions,
  arrange: s.arrange, strip: s.strip, history: s.history, ui: uiSaved(s.ui)
});

export type Save = (s: RootState) => Promise<void>;
/** `save` is called 400 ms after the last change to saved data. */
export function makeStore(save: Save | null, delay = 400) {
  const listener = createListenerMiddleware();
  const SKIP = /^(jobs|devices)\/|^ui\/(dialog|toast|drawer|patch|strip)/;
  if (save) listener.startListening({
    predicate: (a, now, then) => now !== then && !workspaceLoaded.match(a) && !uiActions.loaded.match(a) && !SKIP.test(a.type) && (now as RootState).ui.ready,
    effect: async (_a, api) => { api.cancelActiveListeners(); await api.delay(delay); await save(api.getState() as RootState); }
  });
  return configureStore({ reducer: rootReducer, middleware: d => d({ immutableCheck: false, serializableCheck: { warnAfter: 200 } }).prepend(listener.middleware) });
}
export type AppStore = ReturnType<typeof makeStore>;
export type AppDispatch = AppStore['dispatch'];
export type Thunk<R = void> = (dispatch: AppDispatch, getState: () => RootState) => R;
export const useApp = useSelector.withTypes<RootState>();
export const useAct = useDispatch.withTypes<AppDispatch>();
