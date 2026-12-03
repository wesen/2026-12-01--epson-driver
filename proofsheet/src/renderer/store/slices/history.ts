import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { REASONS } from '@shared/catalog';
import type { HistoryRecord } from '@shared/types';
import { printRecorded, statusChanged, workspaceLoaded } from './data';

export interface HistoryState { records: HistoryRecord[]; counters: { ps: number; ts: number } }
const find = (s: HistoryState, id: string) => s.records.find(r => r.id === id);

const history = createSlice({
  name: 'history', initialState: { records: [], counters: { ps: 0, ts: 0 } } as HistoryState,
  reducers: {
    reasonSet: (s, a: PayloadAction<{ id: string; reason: string }>) => { const r = find(s, a.payload.id); if (r) r.reason = a.payload.reason; },
    notesSet: (s, a: PayloadAction<{ id: string; notes: string }>) => { const r = find(s, a.payload.id); if (r) r.notes = a.payload.notes; },
    pickSaved: (s, a: PayloadAction<{ id: string; pick: string }>) => { const r = find(s, a.payload.id); if (r?.strip) r.strip.pick = a.payload.pick; },
    thumbSet: (s, a: PayloadAction<{ id: string; thumb: string }>) => { const r = find(s, a.payload.id); if (r) r.thumb = a.payload.thumb; }
  },
  extraReducers: b => {
    b.addCase(workspaceLoaded, (_s, a) => a.payload.history);
    b.addCase(printRecorded, (s, a) => {
      const r = a.payload.record, n = Number(r.id.slice(3));
      if (find(s, r.id)) return;
      s.records.unshift(r);
      if (r.kind === 'strip') s.counters.ts = Math.max(s.counters.ts, n); else s.counters.ps = Math.max(s.counters.ps, n);
    });
    b.addCase(statusChanged, (s, a) => {
      const r = find(s, a.payload.id); if (!r) return;
      r.status = a.payload.status;
      if (r.status === 'rejected') r.reason ||= REASONS[0];
      const back = a.payload.released;
      if (back.length) { r.notes = `${r.notes ? r.notes + ' ' : ''}Edition number${back.length > 1 ? 's' : ''} ${back.map(e => e.n).join(', ')} released.`; r.edition = null; }
    });
  }
});
export const historyActions = history.actions;
export default history.reducer;
export const nextRecordId = (s: HistoryState, kind: 'print' | 'strip', ahead = 1) => (kind === 'strip' ? 'TS-' : 'PS-') + String((kind === 'strip' ? s.counters.ts : s.counters.ps) + ahead).padStart(4, '0');
