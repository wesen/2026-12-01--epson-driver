/** Not saved: running jobs and what is known about devices. */
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { InkResult } from '@shared/ipc';

export interface Job { id: string; title: string; phase: 'rendering' | 'sending' | 'done' | 'failed' | 'unclear'; part: number; message: string; details: string }
const jobs = createSlice({
  name: 'jobs', initialState: [] as Job[],
  reducers: {
    started: (s, a: PayloadAction<{ id: string; title: string }>) => { s.push({ ...a.payload, phase: 'rendering', part: 0, message: '', details: '' }); },
    progressed: (s, a: PayloadAction<{ id: string; part: number; phase?: Job['phase'] }>) => { const j = s.find(x => x.id === a.payload.id); if (j) { j.part = a.payload.part; if (a.payload.phase) j.phase = a.payload.phase; } },
    ended: (s, a: PayloadAction<{ id: string; phase: 'done' | 'failed' | 'unclear'; message: string; details: string }>) => { const j = s.find(x => x.id === a.payload.id); if (j) Object.assign(j, a.payload); },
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
