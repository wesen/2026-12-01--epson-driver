import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { EPSON_FEEDER_LIST, EPSON_FEEDERS, EPSON_PIXELS, newSheet, PAPER_NAMES } from '@shared/catalog';
import { checkSheet } from '@shared/checks';
import { stripSource } from '@shared/strip';
import type { Printer, Sheet } from '@shared/types';
import { makeStore, toSaved } from '../../src/renderer/store';
import { demoWorkspace, emptyWorkspace, readWorkspace, VERSION, type SavedWorkspace } from '../../src/renderer/store/saved';
import { selectCtx, selectSheet } from '../../src/renderer/store/selectors';
import { catalogActions, workspaceLoaded } from '../../src/renderer/store/slices/data';
import { sheetsActions } from '../../src/renderer/store/slices/sheets';

vi.hoisted(() => { (globalThis as { Worker?: unknown }).Worker ??= class { postMessage() {} addEventListener() {} }; });

const main = () => { const s = makeStore(null); s.dispatch(workspaceLoaded(emptyWorkspace())); return s; };
const errors = (s: ReturnType<typeof main>, sh: Partial<Sheet> = {}) => checkSheet(selectCtx(s.getState()), { ...selectSheet(s.getState()), ...sh }, {}).filter(c => c.level === 'err').map(c => c.text);
const ALL = ['et-rear', 'et-cassette1', 'et-cassette2', 'auto'];

describe('feeders of the ET-8550', () => {
  it('the app allows exactly what the Go program allows', () => {
    // The Go test compares the same file with what it accepts and refuses.
    const go = Object.keys(JSON.parse(readFileSync(new URL('../../backend/escpr/testdata/feeders.json', import.meta.url), 'utf8')) as object), s = main(), ok: string[] = [];
    expect(EPSON_FEEDER_LIST.map(f => f.id)).toEqual(Object.keys(EPSON_FEEDERS)); expect(Object.keys(EPSON_FEEDERS)).toEqual(ALL);
    for (const paper of ['premium-glossy', 'velvet-fine-art']) for (const media of Object.keys(EPSON_PIXELS)) for (const f of ALL)
      if (!errors(s, { paper: 'et-' + paper, media, source: f }).length) ok.push(`${EPSON_FEEDERS[f].job} ${paper} ${media}`);
    expect(ok.sort()).toEqual(go.sort());
  });
  it('says what is wrong', () => {
    const s = main();
    expect(errors(s, { source: 'et-cassette1', media: 'letter' })).toEqual(['Cassette 1 doesn’t take Letter 8.5 × 11 in']);
    expect(errors(s, { source: 'roll' }).join()).toContain('can’t use the roll');
    // A paper that the user allowed to feed from anywhere, but that Epson does not.
    s.dispatch(catalogActions.paperSaved({ ...s.getState().catalog.papers['et-velvet-fine-art'], feeds: ALL })); expect(errors(s, { paper: 'et-velvet-fine-art', source: 'et-cassette2', media: 'letter' })).toEqual(['Epson does not allow Velvet Fine Art in Cassette 2']);
    const p = s.getState().catalog.printers.et8550; s.dispatch(catalogActions.printerSaved({ ...p, route: { kind: 'epson', uri: '', python: true } })); expect(errors(s, { source: 'et-cassette2' })).toEqual(['The older Python tools print only from the rear feeder']); expect(errors(s)).toEqual([]);
  });
  it('a sheet leaves a feeder that does not take its new size or paper, and otherwise stays', () => {
    const s = main(), source = () => selectSheet(s.getState()).source, change = (c: Parameters<typeof sheetsActions.paperChanged>[0]) => { s.dispatch(sheetsActions.paperChanged(c)); return source(); };
    expect(source()).toBe('et-rear'); expect(change({ source: 'et-cassette1' })).toBe('et-cassette1'); expect(change({ media: '5x7' })).toBe('et-cassette1'); expect(change({ media: 'letter' })).toBe('et-rear');
    expect(change({ source: 'et-cassette2' })).toBe('et-cassette2'); expect(change({ media: 'a4' })).toBe('et-cassette2'); expect(change({ paper: 'et-velvet-fine-art' })).toBe('et-rear');
  });
  it('a test strip stays in the feeder of its sheet, if its size fits', () => {
    const c = emptyWorkspace().catalog, src = newSheet({ paper: 'et-matte', media: '4x6', source: 'et-cassette1' }), strip = emptyWorkspace().strip;
    expect(stripSource(c, c.printers.et8550, { ...strip, media: '4x6' }, src)).toBe('et-cassette1'); expect(stripSource(c, c.printers.et8550, { ...strip, media: 'letter' }, src)).toBe('et-rear');
  });
  it('a printer with the direct route brings its feeders along, also into the demo data', () => {
    const s = makeStore(null); s.dispatch(workspaceLoaded(demoWorkspace(1))); const p: Printer = { ...emptyWorkspace().catalog.printers.et8550, id: 'mine' }; s.dispatch(catalogActions.printerSaved(p));
    for (const f of ALL) expect(s.getState().catalog.feeders[f]?.name).toBeTruthy(); expect(s.getState().catalog.feeders.sheet.name).toBe('Sheet feeder');
  });
  it('every Epson paper knows its feeders', () => { const c = emptyWorkspace().catalog; for (const n of PAPER_NAMES) expect(c.papers['et-' + n].feeds).toEqual(n === 'velvet-fine-art' ? ['et-rear', 'auto'] : ALL); expect(c.papers['ca-photo-paper-pro-platinum'].feeds).toEqual(['et-rear', 'auto']); });
});

describe('data saved by version 1', () => {
  /** As the app before this change saved it. */
  const old = () => {
    const w = JSON.parse(JSON.stringify(emptyWorkspace())) as SavedWorkspace; w.version = 1;
    delete w.catalog.feeders['et-cassette1']; delete w.catalog.feeders['et-cassette2']; w.catalog.printers.et8550.feeders = ['et-rear'];
    for (const p of Object.values(w.catalog.papers)) if (p.id.startsWith('et-')) p.feeds = ['et-rear'];
    return w;
  };
  it('gets the cassettes', () => {
    const got = readWorkspace(JSON.stringify(old()), 'main'), now = emptyWorkspace(); expect(got.version).toBe(2); expect(got.catalog).toEqual(now.catalog); expect(Object.keys(got.catalog.feeders)).toEqual(Object.keys(now.catalog.feeders)); expect(got.sheets.list[0].source).toBe('et-rear');
  });
  it('keeps what the user chose, and other printers', () => {
    const w = old(), cups: Printer = { ...w.catalog.printers.et8550, id: 'c', name: 'Other', route: { kind: 'cups', queue: 'q', options: '', noColorOptions: '' }, feeders: ['auto'] };
    w.catalog.printers.c = cups; w.catalog.printers.py = { ...w.catalog.printers.et8550, id: 'py', route: { kind: 'epson', uri: 'ipps://a/b', python: true } }; w.catalog.papers['et-matte'].feeds = ['auto']; w.catalog.papers.mine = { ...w.catalog.papers['et-matte'], id: 'mine', feeds: ['et-rear'] };
    const { catalog: c } = readWorkspace(JSON.stringify(w), 'main'); expect(c.printers.c).toEqual(cups); expect(c.printers.py.feeders).toEqual(['et-rear']); expect(c.papers['et-matte'].feeds).toEqual(['auto']); expect(c.papers.mine.feeds).toEqual(['et-rear']); expect(c.papers['et-ultra-glossy'].feeds).toEqual(ALL);
  });
  it('happens once: a feeder that is taken away later stays away', () => {
    const s = main(), p = s.getState().catalog.printers.et8550; s.dispatch(catalogActions.printerSaved({ ...p, feeders: ['et-rear'] })); const w = toSaved(s.getState()); expect(w.version).toBe(VERSION);
    expect(readWorkspace(JSON.stringify(w), 'main').catalog.printers.et8550.feeders).toEqual(['et-rear']);
  });
  it('demo data without such a printer does not change', () => { const w = { ...demoWorkspace(1), version: 1 }; expect(readWorkspace(JSON.stringify(w), 'demo').catalog).toEqual(JSON.parse(JSON.stringify(w.catalog))); });
});
