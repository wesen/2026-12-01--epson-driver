import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { newSheet } from '@shared/catalog';
import { toCsv } from '@shared/csv';
import type { HistoryRecord } from '@shared/types';
import { Workspaces } from '../../src/main/workspace';
import { makeStore, toSaved } from '../../src/renderer/store';
import { demoWorkspace, emptyWorkspace, readWorkspace } from '../../src/renderer/store/saved';
import { changesSince, selectHistoryRows, selectSheet } from '../../src/renderer/store/selectors';
import { adjustmentsActions, catalogActions, lotsActions, nextEdition, photosActions, printRecorded, statusChanged, stripActions, workspaceLoaded } from '../../src/renderer/store/slices/data';
import { nextRecordId } from '../../src/renderer/store/slices/history';
import { presetsActions } from '../../src/renderer/store/slices/presets';
import { sheetsActions } from '../../src/renderer/store/slices/sheets';
import { uiActions } from '../../src/renderer/store/slices/ui';

const demo = () => { const s = makeStore(null); s.dispatch(workspaceLoaded(demoWorkspace(1.75e12))); s.dispatch(uiActions.loaded({ workspace: 'demo', saved: null })); return s; };
const rec = (o: Partial<HistoryRecord> = {}): HistoryRecord => ({ id: 'PS-0013', kind: 'print', t: 1, printer: 'p900', printerName: 'P', status: 'kept', reason: '', notes: '', sheet: newSheet({ paper: 'rag', media: '13x19', source: 'fine' }), paperName: 'Rag', imgs: [{ id: 'dusk', name: 'Dusk ridge', adj: [] }], lot: '7B1124', preset: null, edition: null, profile: '', profileId: null, job: { route: 'record', state: 'done', message: '', copies: 1 }, thumb: '', ...o });

describe('counting', () => {
  it('a print takes sheets from its box, never below zero', () => {
    const s = demo(), before = s.getState().lots.rag.left!;
    s.dispatch(printRecorded({ record: rec(), sheetsUsed: 3 }));
    expect(s.getState().lots.rag.left).toBe(before - 3);
    s.dispatch(printRecorded({ record: rec({ id: 'PS-0014' }), sheetsUsed: 99 }));
    expect(s.getState().lots.rag.left).toBe(0);
    s.dispatch(lotsActions.opened({ paper: 'rag', lot: { lot: 'X', left: 25, unit: 'sheets' } }));
    expect(s.getState().lots.rag).toEqual({ lot: 'X', left: 25, unit: 'sheets' });
  });
  it('rolls are not counted in sheets', () => { const s = demo(), b = s.getState().lots.canvas; s.dispatch(printRecorded({ record: rec({ sheet: newSheet({ paper: 'canvas', media: 'roll17', source: 'roll' }) }), sheetsUsed: 1 })); expect(s.getState().lots.canvas).toEqual(b); });
  it('edition numbers: next, sold out, given back, reused', () => {
    expect(nextEdition(undefined, 'a', 2)).toEqual({ img: 'a', n: 1, of: 2 });
    const s = demo(), one = { img: 'salt', n: 1, of: 2 };
    s.dispatch(printRecorded({ record: rec({ edition: [one] }), sheetsUsed: 1 }));
    s.dispatch(printRecorded({ record: rec({ id: 'PS-0014', edition: [{ img: 'salt', n: 2, of: 2 }] }), sheetsUsed: 1 }));
    expect(nextEdition(s.getState().editions.salt, 'salt', 9)).toBeNull();
    s.dispatch(statusChanged({ id: 'PS-0013', status: 'rejected', released: [one] }));
    const r = s.getState().history.records.find(x => x.id === 'PS-0013')!;
    expect([r.status, r.reason, r.edition, r.notes]).toEqual(['rejected', 'Head strike', null, 'Edition number 1 released.']);
    expect(nextEdition(s.getState().editions.salt, 'salt', 9)).toEqual(one);
  });
  it('record numbers go on counting', () => { const s = demo(); expect(nextRecordId(s.getState().history, 'print')).toBe('PS-0013'); s.dispatch(printRecorded({ record: rec(), sheetsUsed: 1 })); expect(nextRecordId(s.getState().history, 'print')).toBe('PS-0014'); s.dispatch(printRecorded({ record: rec(), sheetsUsed: 1 })); expect(s.getState().history.records.filter(x => x.id === 'PS-0013')).toHaveLength(1); });
});

describe('presets', () => {
  it('keep every version with its settings', () => {
    const s = demo(), p = s.getState().presets[0], color = { ...selectSheet(s.getState()).color, intent: 'per' as const };
    s.dispatch(presetsActions.versionSaved({ id: p.id, data: { ...p.data, color }, note: 'n', t: 5 }));
    const q = s.getState().presets[0];
    expect(q.v).toBe(p.v + 1); expect(q.versions.at(-1)!.data.color!.intent).toBe('per'); expect(q.versions.slice(0, -1)).toEqual(p.versions);
  });
  it('change only the groups they include', () => {
    const s = demo(), p = s.getState().presets[0], before = selectSheet(s.getState());
    s.dispatch(sheetsActions.presetApplied({ ...p, id: 'x', groups: { paper: false, layout: false, color: true, output: false }, data: { ...p.data, color: { ...before.color, bpc: false } } }));
    const after = selectSheet(s.getState());
    expect(after.color.bpc).toBe(false); expect([after.paper, after.layout, after.out]).toEqual([before.paper, before.layout, before.out]);
    s.dispatch(sheetsActions.layoutChanged({ rows: 3 })); expect(selectSheet(s.getState()).dirty).toBe(true);
  });
});

describe('rules across slices', () => {
  it('changing the printer makes sheets possible again', () => {
    const s = demo(); s.dispatch(sheetsActions.paperChanged({ paper: 'canvas', media: 'roll17' })); expect(selectSheet(s.getState()).source).toBe('roll');
    s.dispatch(catalogActions.printerChosen('p700'));
    const sh = selectSheet(s.getState()), st = s.getState(); expect(st.catalog.media[sh.media].w).toBeLessThanOrEqual(st.catalog.printers.p700.maxW);
  });
  it('a removed photo leaves every sheet, strip and arrangement', () => {
    const s = demo(); s.dispatch(stripActions.photoChosen('dusk')); s.dispatch(photosActions.removed('dusk'));
    const st = s.getState(); expect(JSON.stringify([st.sheets, st.strip.img, st.arrange.sel, st.adjustments, st.photos])).not.toContain('"dusk"');
  });
  it('adjustments with the same name add up, and zero disappears', () => {
    const s = demo(), add = (v: number) => s.dispatch(adjustmentsActions.added({ photo: 'salt', adj: [{ op: 'temp', v }], from: 'TS-1' }));
    add(4); add(3); expect(s.getState().adjustments.salt).toEqual([{ op: 'temp', v: 7, from: 'TS-1' }]); add(-7); expect(s.getState().adjustments.salt).toEqual([]);
  });
  it('history: search, and what changed', () => {
    const s = demo(), found = (query: string) => { s.dispatch(uiActions.historyFiltered({ query })); return selectHistoryRows(s.getState()).map(r => r.id); };
    expect(found('night')).toEqual(['PS-0009', 'PS-0012']); expect(found('5c0711')).toEqual(['PS-0012']);
    const old = s.getState().history.records.find(r => r.id === 'PS-0007')!;
    expect(changesSince(s.getState(), old).map(x => x.text).join('\n')).toMatch(/Paper is now lot 7B1124; this print used 7A0913/);
  });
});

describe('saving', () => {
  it('a saved workspace reads back the same', () => { const s = demo(), w = toSaved(s.getState()); expect(readWorkspace(JSON.stringify(w), 'demo')).toEqual(JSON.parse(JSON.stringify(w))); });
  it('missing parts get starting values, a newer file is refused', () => {
    const w = emptyWorkspace(), got = readWorkspace(JSON.stringify({ version: 1, sheets: { list: [{ ...w.sheets.list[0], color: undefined }], cur: 9 } }), 'main');
    expect(got.sheets.cur).toBe(0); expect(got.sheets.list[0].color.mode).toBe('driver'); expect(got.catalog.printer).toBe('et8550');
    expect(() => readWorkspace('{"version":99}', 'main')).toThrow(/newer version/);
  });
  it('saves once, after the last of many changes, and not for opened dialogs', async () => {
    vi.useFakeTimers();
    try {
      const save = vi.fn(async () => undefined), s = makeStore(save); s.dispatch(workspaceLoaded(demoWorkspace(1))); s.dispatch(uiActions.loaded({ workspace: 'demo', saved: null }));
      for (let i = 0; i < 20; i++) { s.dispatch(sheetsActions.allMarginsSet(i)); await vi.advanceTimersByTimeAsync(100); }
      expect(save).not.toHaveBeenCalled(); await vi.advanceTimersByTimeAsync(400); expect(save).toHaveBeenCalledTimes(1);
      s.dispatch(uiActions.dialogOpened({ kind: 'preset-new' })); await vi.advanceTimersByTimeAsync(900); expect(save).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
  it('on disk: whole files only, a backup, and a damaged file is kept aside', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ps-ws-')), w = new Workspaces(dir);
    expect(await w.load('main')).toEqual({ json: null, note: null });
    await w.save('main', '{"version":1,"a":1}'); await w.save('main', '{"version":1,"a":2}');
    expect((await w.load('main')).json).toBe('{"version":1,"a":2}');
    const file = readdirSync(dir, { recursive: true }).map(String).find(f => /main.*\.json$/.test(f) && !/bak|backup|old|damaged/.test(f))!;
    writeFileSync(join(dir, file), '{"version":1,"a":'); const r = await w.load('main');
    expect(r.json === null || JSON.parse(r.json).a === 1 || JSON.parse(r.json).a === 2).toBe(true); expect(r.note).toBeTruthy();
    expect(readdirSync(dir, { recursive: true }).map(String).some(f => { try { return readFileSync(join(dir, f), 'utf8') === '{"version":1,"a":'; } catch { return false; } })).toBe(true);
  });
});

it('CSV: quotes, and no formulas', () => { expect(toCsv([['a"b', '=1+1', '-5', '+x']])).toBe('"a""b","\'=1+1","-5","\'+x"'); });
