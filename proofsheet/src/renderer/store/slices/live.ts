/** Not saved: running jobs and what is known about devices. */
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { InkResult, PrintProgress } from '@shared/ipc';

/** to: where the page goes. last: how many seconds the last sheet like this took. direct: the Go program talks to this printer. canceling: the user wants it to stop. */
export interface Job {
  id: string; title: string; phase: 'rendering' | 'sending' | 'done' | 'failed' | 'unclear' | 'canceled'; copies: number; direct: string | null; canceling: boolean; part: number; message: string; details: string;
  to: 'printer' | 'queue' | 'file' | 'test'; from: number; sentAt: number; until: number; last: number | null; progress: PrintProgress | null;
}
const jobs = createSlice({
  name: 'jobs', initialState: [] as Job[],
  reducers: {
    started: (s, a: PayloadAction<Pick<Job, 'id' | 'title' | 'to' | 'from' | 'last' | 'copies' | 'direct'>>) => { s.push({ ...a.payload, phase: 'rendering', canceling: false, part: 0, message: '', details: '', sentAt: 0, until: 0, progress: null }); },
    reported: (s, a: PayloadAction<{ id: string; progress: PrintProgress; at: number }>) => { const j = s.find(x => x.id === a.payload.id); if (j && j.phase === 'sending') { if (a.payload.progress.step === 'print' && !j.sentAt) j.sentAt = a.payload.at; j.progress = a.payload.progress; } },
    progressed: (s, a: PayloadAction<{ id: string; part: number; phase?: Job['phase'] }>) => { const j = s.find(x => x.id === a.payload.id); if (j) { j.part = a.payload.part; if (a.payload.phase) j.phase = a.payload.phase; } },
    ended: (s, a: PayloadAction<{ id: string; phase: 'done' | 'failed' | 'unclear' | 'canceled'; message: string; details: string; until: number }>) => { const j = s.find(x => x.id === a.payload.id); if (j) Object.assign(j, a.payload); },
    canceling: (s, a: PayloadAction<{ id: string; on: boolean }>) => { const j = s.find(x => x.id === a.payload.id); if (j) j.canceling = a.payload.on; },
    dismissed: (s, a: PayloadAction<string>) => s.filter(j => j.id !== a.payload || j.phase === 'rendering' || j.phase === 'sending')
  }
});

/** Can a profile be used? Filled in when it is loaded into the color worker. */
export type ProfileState = { state: 'loading' } | { state: 'ok'; white: [number, number, number]; black: [number, number, number]; paperRgb: string } | { state: 'bad'; message: string };
export interface DevicesState { ink: Record<string, (InkResult & { at: number }) | { ok: null; at: number }>; queues: string[]; profiles: Record<string, ProfileState>; gamutShare: Record<string, number> }
const devices = createSlice({
  name: 'devices', initialState: { ink: {}, queues: [], profiles: {}, gamutShare: {} } as DevicesState,
  reducers: {
    inkAsked: (s, a: PayloadAction<string>) => { s.ink[a.payload] = { ok: null, at: 0 }; },
    inkRead: (s, a: PayloadAction<{ printer: string; result: InkResult; at: number }>) => { s.ink[a.payload.printer] = { ...a.payload.result, at: a.payload.at }; },
    queuesFound: (s, a: PayloadAction<string[]>) => { s.queues = a.payload; },
    profileState: (s, a: PayloadAction<{ fileId: string; state: ProfileState }>) => { s.profiles[a.payload.fileId] = a.payload.state; },
    /** Share of each placed photo that the paper cannot show. */
    gamutMeasured: (s, a: PayloadAction<{ key: string; share: number }>) => { s.gamutShare[a.payload.key] = a.payload.share; }
  }
});
export const jobsActions = jobs.actions, devicesActions = devices.actions;
export const liveReducers = { jobs: jobs.reducer, devices: devices.reducer };
