import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { grid, newId } from '@shared/catalog';
import { fixCells } from '@shared/geometry';
import type { BwSettings, ColorSettings, GridLayout, OutputSettings, Preset, Sheet } from '@shared/types';
import { photosActions, workspaceLoaded } from './data';

export interface SheetsState { list: Sheet[]; cur: number }
const cur = (s: SheetsState) => s.list[s.cur];
const touch = (sh: Sheet) => { if (sh.preset) sh.dirty = true; };

const sheets = createSlice({
  name: 'sheets', initialState: { list: [], cur: 0 } as SheetsState,
  reducers: {
    selected: (s, a: PayloadAction<number>) => { if (s.list[a.payload]) s.cur = a.payload; },
    stepped: (s, a: PayloadAction<number>) => { const n = s.list.length; if (n) s.cur = (s.cur + a.payload + n) % n; },
    /** New sheets at the end. The first of them becomes the current one. */
    added: (s, a: PayloadAction<Sheet[]>) => { if (!a.payload.length) return; s.cur = s.list.length; s.list.push(...a.payload); },
    addedEmpty: {
      prepare: () => ({ payload: newId('sh') }),
      reducer: (s, a: PayloadAction<string>) => {
        const b = cur(s); if (!b) return;
        s.list.push({ ...b, id: a.payload, layout: b.layout.kind === 'grid' ? b.layout : grid(1, 1, 1, 0.5), cells: [], preset: null, dirty: false, lock: null });
        s.cur = s.list.length - 1; fixCells(cur(s));
      }
    },
    duplicated: { prepare: () => ({ payload: newId('sh') }), reducer: (s, a: PayloadAction<string>) => { const c = cur(s); if (!c) return; s.list.splice(s.cur + 1, 0, { ...c, id: a.payload }); s.cur++; } },
    removed: s => { if (s.list.length < 2) return; s.list.splice(s.cur, 1); s.cur = Math.max(0, s.cur - 1); },

    paperChanged: (s, a: PayloadAction<Partial<Pick<Sheet, 'paper' | 'media' | 'source' | 'orient' | 'borderless' | 'rollLen'>>>) => { const sh = cur(s); Object.assign(sh, a.payload); touch(sh); },
    layoutChanged: (s, a: PayloadAction<Partial<GridLayout>>) => {
      const sh = cur(s), l = sh.layout; if (l.kind !== 'grid') { if (a.payload.cropMarks !== undefined) l.cropMarks = a.payload.cropMarks; touch(sh); return; }
      Object.assign(l, a.payload);
      if (a.payload.linked) l.mt = l.mb = l.ml = l.mr = Math.max(l.mt, l.mb, l.ml, l.mr);
      fixCells(sh); touch(sh);
    },
    allMarginsSet: (s, a: PayloadAction<number>) => { const sh = cur(s); if (sh.layout.kind === 'grid') { sh.layout.mt = sh.layout.mb = sh.layout.ml = sh.layout.mr = a.payload; touch(sh); } },
    convertedToGrid: s => {
      const sh = cur(s); if (sh.layout.kind !== 'packed') return;
      const ids = sh.layout.items.map(i => i.id), c = Math.ceil(Math.sqrt(ids.length)) || 1;
      sh.layout = grid(Math.max(1, Math.ceil(ids.length / c)), c, 0.5, 0.25, { fit: 'fill' }); sh.cells = ids; fixCells(sh);
    },
    colorChanged: (s, a: PayloadAction<Partial<ColorSettings>>) => { const sh = cur(s); Object.assign(sh.color, a.payload); touch(sh); },
    bwChanged: (s, a: PayloadAction<Partial<BwSettings>>) => { const sh = cur(s); Object.assign(sh.color.bw, a.payload); touch(sh); },
    outChanged: (s, a: PayloadAction<Partial<OutputSettings>>) => { const sh = cur(s); Object.assign(sh.out, a.payload); touch(sh); },

    /** Put a photo in a cell. Without a cell: the first empty one, or a new row. */
    photoPlaced: (s, a: PayloadAction<{ photo: string; cell: number | null }>) => {
      const sh = cur(s); if (sh.layout.kind !== 'grid') return;
      let i = a.payload.cell ?? sh.cells.indexOf(null);
      if (i < 0) { sh.layout.rows++; fixCells(sh); i = sh.cells.indexOf(null); }
      sh.cells[i] = a.payload.photo; touch(sh);
    },
    cellCleared: (s, a: PayloadAction<number>) => { const sh = cur(s); if (sh.layout.kind === 'grid' && sh.cells[a.payload]) { sh.cells[a.payload] = null; touch(sh); } },

    presetApplied: (s, a: PayloadAction<Preset>) => {
      const sh = cur(s), { data: d, groups: g, id, v } = a.payload;
      if (g.paper && d.paper) Object.assign(sh, d.paper);
      if (g.layout && d.layout) { const cells = sh.layout.kind === 'grid' ? sh.cells : sh.layout.items.map(i => i.id); sh.layout = { ...d.layout }; sh.cells = cells.filter(Boolean); fixCells(sh); }
      if (g.color && d.color) sh.color = structuredClone(d.color);
      if (g.output && d.output) sh.out = { ...d.output };
      sh.preset = { id, v }; sh.dirty = false;
    },
    presetLinked: (s, a: PayloadAction<{ id: string; v: number }>) => { const sh = cur(s); sh.preset = a.payload; sh.dirty = false; },
    presetGone: (s, a: PayloadAction<string>) => { for (const sh of s.list) if (sh.preset?.id === a.payload) sh.preset = null; },
    unlocked: s => { cur(s).lock = null; }
  },
  extraReducers: b => {
    b.addCase(workspaceLoaded, (_s, a) => a.payload.sheets);
    b.addCase(photosActions.removed, (s, a) => { for (const sh of s.list) { sh.cells = sh.cells.map(c => (c === a.payload ? null : c)); if (sh.layout.kind === 'packed') sh.layout.items = sh.layout.items.filter(i => i.id !== a.payload); } });
  }
});
export const sheetsActions = sheets.actions;
export default sheets.reducer;
