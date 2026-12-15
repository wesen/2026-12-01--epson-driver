/** Plain paper, quality and copies of the direct ET-8550 route. */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { EPSON_FEEDERS, EPSON_LEVELS, EPSON_PIXELS, levelOf, levelsOf, newSheet, PAPER_NAMES } from '@shared/catalog';
import { checkSheet } from '@shared/checks';
import { loadedProblem } from '@shared/loaded';
import type { HistoryRecord, OutputSettings, Printer, Sheet } from '@shared/types';
import { epsonArgs } from '../../src/main/print/epson';
import { makeStore, toSaved } from '../../src/renderer/store';
import { demoWorkspace, emptyWorkspace, readWorkspace, type SavedWorkspace } from '../../src/renderer/store/saved';
import { selectCtx, selectSheet } from '../../src/renderer/store/selectors';
import { catalogActions, workspaceLoaded } from '../../src/renderer/store/slices/data';
import { lastTime, numbersOf } from '../../src/renderer/store/thunks/print';

vi.hoisted(() => { (globalThis as { Worker?: unknown }).Worker ??= class { postMessage() {} addEventListener() {} }; });

const main = () => { const s = makeStore(null); s.dispatch(workspaceLoaded(emptyWorkspace())); return s; };
const errors = (s: ReturnType<typeof main>, sh: Partial<Sheet> = {}) => checkSheet(selectCtx(s.getState()), { ...selectSheet(s.getState()), ...sh }, {}).filter(c => c.level === 'err').map(c => c.text);
/** Jobs that are equal to those of Epson's driver. The Go test builds each of them. */
const compared = Object.keys(JSON.parse(readFileSync(new URL('../../backend/escpr/testdata/choices.json', import.meta.url), 'utf8')) as object).map(k => k.split(' '));
const plain: Partial<Sheet> = { paper: 'et-plain', media: 'letter', source: 'et-cassette2' };
const out = (level?: OutputSettings['level']): OutputSettings => ({ quality: 'max', ppi: 360, sharpen: 'off', ...(level ? { level } : {}) });

describe('quality', () => {
  it('the app offers exactly the levels that were compared with Epson’s driver', () => {
    expect(Object.keys(EPSON_LEVELS)).toEqual([...PAPER_NAMES]);
    expect(PAPER_NAMES.flatMap(p => EPSON_LEVELS[p].map(l => `${p} ${l}`)).sort()).toEqual([...new Set(compared.map(k => `${k[0]} ${k[3]}`))].sort());
  });
  it('is High when nothing was chosen, or when the paper does not have the level', () => {
    const c = emptyWorkspace().catalog, p = c.printers.et8550, python: Printer = { ...p, route: { kind: 'epson', uri: '', python: true } }, P = (n: string) => c.papers['et-' + n];
    for (const n of PAPER_NAMES) { expect(levelOf(P(n), p, out())).toBe('high'); expect(levelsOf(P(n), python)).toEqual(['high']); }
    expect(levelOf(P('plain'), p, out('best'))).toBe('best'); expect(levelOf(P('matte'), p, out('best'))).toBe('high'); expect(levelOf(P('matte'), p, out('standard'))).toBe('standard');
    expect(levelOf(P('velvet-fine-art'), p, out('standard'))).toBe('high'); expect(levelOf(P('plain'), python, out('best'))).toBe('high'); expect(levelOf(undefined, p, out('best'))).toBe('high');
  });
});

describe('plain paper', () => {
  it('goes into the feeders and sizes that Epson’s driver takes', () => {
    const s = main(), ok: string[] = [];
    for (const media of Object.keys(EPSON_PIXELS)) for (const [f, E] of Object.entries(EPSON_FEEDERS)) if (!errors(s, { paper: 'et-plain', media, source: f }).length) ok.push(`${media} ${E.job}`);
    expect(ok.sort()).toEqual([...new Set(compared.filter(k => k[0] === 'plain').map(k => `${k[1]} ${k[2]}`))].sort());
  });
  it('has no Advanced B&W', () => { const s = main(), sh = selectSheet(s.getState()); expect(errors(s, plain)).toEqual([]); expect(errors(s, { ...plain, color: { ...sh.color, mode: 'bw' } })).toEqual(['Epson does not allow Advanced B&W on Plain paper']); });
  it('fits what the printer calls stationery, and not letterhead or photo paper', () => {
    const cat = emptyWorkspace().catalog, why = (type: string) => loadedProblem(cat, newSheet({ paper: 'et-plain', media: 'letter', source: 'et-cassette2' }), [{ source: 'main', type, w: 215900, h: 279400 }], 'in');
    expect(why('stationery')).toBeNull(); expect(why('stationery-letterhead')).toContain('set to Letter 8.5 × 11 in, letterhead. This sheet is Letter 8.5 × 11 in, Plain paper.'); expect(why('photographic')).toContain('photo paper');
  });
  it('is refused with the older Python tools, as are copies and other levels', () => {
    const s = main(), p = s.getState().catalog.printers.et8550; s.dispatch(catalogActions.printerSaved({ ...p, route: { kind: 'epson', uri: '', python: true } })); expect(errors(s, { ...plain, source: 'et-rear' })).toEqual(['The older Python tools can’t print on Plain paper']);
    const t = { uri: 'ipps://a/b', paper: 'matte', size: '4x6', feeder: 'rear', level: 'high', copies: 1, bw: null, dryRun: false }; expect(epsonArgs('p', 'w', t)).toContain('matte');
    for (const bad of [{ paper: 'plain' }, { level: 'standard' }, { copies: 2 }, { feeder: 'cassette2' }]) expect(() => epsonArgs('p', 'w', { ...t, ...bad })).toThrow();
  });
});

describe('data saved by version 2', () => {
  const old = (w = emptyWorkspace()) => { const o = JSON.parse(JSON.stringify(w)) as SavedWorkspace; o.version = 2; delete o.catalog.papers['et-plain']; return o; }, ids = (w: SavedWorkspace) => Object.keys(w.catalog.papers);
  it('gets plain paper, after the other Epson papers', () => { const got = readWorkspace(JSON.stringify(old()), 'main'), now = emptyWorkspace(); expect(got.catalog).toEqual(now.catalog); expect(ids(got)).toEqual(ids(now)); expect(ids(got).indexOf('et-plain')).toBe(ids(got).findIndex(i => i.startsWith('ca-')) - 1); });
  it('happens once, so it can be deleted', () => { const s = main(); s.dispatch(catalogActions.paperDeleted('et-plain')); expect(ids(readWorkspace(JSON.stringify(toSaved(s.getState())), 'main'))).not.toContain('et-plain'); });
  it('a paper of the user with the same id stays as it is', () => { const w = old(); w.catalog.papers['et-plain'] = { ...w.catalog.papers['et-matte'], id: 'et-plain', name: 'Mine' }; expect(readWorkspace(JSON.stringify(w), 'main').catalog.papers['et-plain'].name).toBe('Mine'); });
  it('demo data gets it only with a real ET-8550', () => {
    const w = old(demoWorkspace(1)); expect(ids(readWorkspace(JSON.stringify(w), 'demo'))).toEqual(ids(w));
    w.catalog.printers.mine = { ...emptyWorkspace().catalog.printers.et8550, id: 'mine' }; expect(ids(readWorkspace(JSON.stringify(w), 'demo'))).toEqual([...ids(w), 'et-plain']);
  });
});

it('the time of the last print is only used for the same quality and copies', () => {
  const s = main(), sh = { ...selectSheet(s.getState()), ...plain }, record = (level: OutputSettings['level'], copies: number, seconds: number) => ({ printer: 'et8550', sheet: { ...sh, out: out(level) }, job: { route: 'epson', state: 'done', message: '', copies, seconds } }) as HistoryRecord;
  const state = { ...s.getState(), history: { ...s.getState().history, records: [record('best', 1, 90), record(undefined, 1, 40), record('high', 3, 100), record('standard', 1, 15)] } }, time = (level: OutputSettings['level'], copies: number) => lastTime(state, { ...sh, out: out(level) }, copies);
  expect([time('high', 1), time(undefined, 1), time('best', 1), time('standard', 1), time('high', 3), time('best', 3)]).toEqual([40, 40, 90, 15, 100, null]);
});

it('when a job is canceled, only the printed pages use numbers of an edition', () => {
  // Three copies of a page with photo a twice and b once.
  const n = (img: string, from: number, count: number) => Array.from({ length: count }, (_, i) => ({ img, n: from + i, of: 50 })), all = [...n('a', 4, 6), ...n('b', 1, 3)], page = ['a', 'b', 'a'];
  expect(numbersOf(all, page, 3)).toEqual(all); expect(numbersOf(all, page, 1)).toEqual([...n('a', 4, 2), ...n('b', 1, 1)]); expect(numbersOf(all, page, 2)).toEqual([...n('a', 4, 4), ...n('b', 1, 2)]); expect(numbersOf(all, page, 0)).toEqual([]);
});
