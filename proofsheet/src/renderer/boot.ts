/** The one store of this window, and saving. */
import { makeStore, toSaved, type RootState } from './store';
import { uiActions } from './store/slices/ui';

let lastFailed = false;
async function write(s: RootState) {
  if (!s.ui.ready) return;
  try { await window.proofsheet.workspaceSave(s.ui.workspace, JSON.stringify(toSaved(s))); lastFailed = false; }
  catch (e) {
    console.error('save failed', e);
    if (!lastFailed) store.dispatch(uiActions.dialogOpened({ kind: 'message', title: 'Can’t save', text: `Your last changes are not on disk: ${(e as Error).message}` }));
    lastFailed = true;
  }
}
export const store = makeStore(write);
export const saveNow = () => write(store.getState());
