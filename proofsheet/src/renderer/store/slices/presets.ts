import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { Group, Preset, PresetData } from '@shared/types';
import { workspaceLoaded } from './data';

const presets = createSlice({
  name: 'presets', initialState: [] as Preset[],
  reducers: {
    created: (s, a: PayloadAction<Preset>) => { s.push(a.payload); },
    edited: (s, a: PayloadAction<{ id: string; name: string; groups: Record<Group, boolean> }>) => { const p = s.find(x => x.id === a.payload.id); if (p) { if (a.payload.name.trim()) p.name = a.payload.name.trim(); p.groups = a.payload.groups; } },
    /** A new version. Earlier versions stay, so old prints can be repeated. */
    versionSaved: (s, a: PayloadAction<{ id: string; data: PresetData; note: string; t: number }>) => {
      const p = s.find(x => x.id === a.payload.id); if (!p) return;
      p.v++; p.data = a.payload.data; p.versions.push({ v: p.v, t: a.payload.t, note: a.payload.note, data: a.payload.data });
    },
    deleted: (s, a: PayloadAction<string>) => s.filter(p => p.id !== a.payload || p.builtin)
  },
  extraReducers: b => { b.addCase(workspaceLoaded, (_s, a) => a.payload.presets); }
});
export const presetsActions = presets.actions;
export default presets.reducer;
