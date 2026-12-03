import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEMO_PAPER_LOOK } from '@shared/demo';
import { readPaperProfile } from '@shared/icc/facts';
import { makePaper, makeSrgb } from '@shared/icc/make';
import { deltaE } from '@shared/icc/math';
import { parseProfile } from '@shared/icc/profile';
import { SRGB, spaceOf } from '@shared/icc/space';
import { gamutField, softProof, toPaper } from '@shared/icc/transform';

const python = process.env.PROOFSHEET_PYTHON ?? resolve(import.meta.dirname, '../../../.venv/bin/python');

describe('profiles we make', () => {
  it('sRGB reads back as sRGB', () => {
    const s = spaceOf(parseProfile(makeSrgb()));
    for (const c of [[0, 0, 0], [1, 1, 1], [0.2, 0.5, 0.9], [1, 0, 0]]) { const a = Float64Array.from(c), b = a.slice(); s.toLab('rel')(a); SRGB.toLab('rel')(b); expect(deltaE(a, b)).toBeLessThan(0.05); }
  });
  it('a paper has the white and black it was made from', () => {
    const f = readPaperProfile(makePaper('Test', DEMO_PAPER_LOOK.rag));
    f.whiteRgb.forEach((v, i) => expect(Math.abs(v - DEMO_PAPER_LOOK.rag.white[i])).toBeLessThanOrEqual(1));
    expect(f.black[0]).toBeGreaterThan(15);
    expect(f.intents).toEqual(['rel', 'per']);
    expect(f.profile.description).toBe('Test');
  });
  it('vivid colors are outside a matte paper, gray is inside', () => {
    const out = gamutField(SRGB, spaceOf(parseProfile(makePaper('T', DEMO_PAPER_LOOK.rag))), true);
    expect(out(Float64Array.from([1, 0, 0]))).toBeGreaterThan(1);
    expect(out(Float64Array.from([0.5, 0.5, 0.5]))).toBeLessThan(1);
  });
  it.skipIf(!existsSync(python))('versions 2 and 4: LittleCMS agrees', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ps-icc-')), files = (['v2', 'v4'] as const).map(k => { const f = join(dir, k + '.icc'); writeFileSync(f, makePaper('Test ' + k, DEMO_PAPER_LOOK.velvet, k)); return f; });
    const ref = JSON.parse(execFileSync(python, ['-I', resolve(import.meta.dirname, '../icc/reference.py'), ...files], { maxBuffer: 1 << 28 }).toString());
    const lab = (c: number[]) => { const v = Float64Array.from(c, x => x / 255); SRGB.toLab('rel')(v); return v; };
    for (const a of ref.answers) {
      const s = spaceOf(parseProfile(new Uint8Array(readFileSync(a.path)))), dev = toPaper(SRGB, s, a.intent, a.bpc), proof = softProof(SRGB, s, a.intent, a.bpc, SRGB); let d = 0, e = 0, max = 0;
      ref.colors.forEach((c: number[], i: number) => { const v = Float64Array.from(c, x => x / 255), p = v.slice(); dev(v); proof(p); for (let k = 0; k < 3; k++) { const z = Math.abs(v[k] * 255 - a.device[i][k]); d += z; max = Math.max(max, z); } e += deltaE(lab([...p].map(x => x * 255)), lab(a.proof[i])); });
      const where = `${a.path.slice(-6)} ${a.intent} ${a.bpc}`;
      expect(d / ref.colors.length / 3, where).toBeLessThan(0.6); expect(max, where).toBeLessThan(3); expect(e / ref.colors.length, where).toBeLessThan(0.6);
    }
  });
});

describe('refuses what it cannot use, in plain words', () => {
  const good = () => makePaper('T', DEMO_PAPER_LOOK.rag);
  const change = (f: (b: Uint8Array) => void) => { const b = good(); f(b); return b; };
  const put = (b: Uint8Array, at: number, s: string) => [...s].forEach((c, i) => { b[at + i] = c.charCodeAt(0); });
  it.each([
    ['a text file', new TextEncoder().encode('hello'.repeat(100)), /not an ICC profile/],
    ['a screen profile', makeSrgb(), /for a screen, not for a paper/],
    ['a CMYK profile', change(b => put(b, 16, 'CMYK')), /CMYK profile/],
    ['a cut file', good().slice(0, 5000), /shorter than it says/],
    ['a missing table', change(b => { for (let i = 0; i < 7; i++) if (String.fromCharCode(...b.subarray(132 + i * 12, 135 + i * 12)) === 'B2A') put(b, 132 + i * 12, 'zzz'); }), /color-to-printer table \(B2A\) is missing/],
    ['a tag outside the file', change(b => { b[132 + 3 * 12 + 4] = 0xff; }), /outside the file/]
  ])('%s', (_n, bytes, message) => { expect(() => readPaperProfile(bytes)).toThrow(message); });
  it('never crashes in a strange way on damaged files', () => {
    const whole = good(); let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 400; i++) {
      const b = whole.slice(); for (let k = 0; k < 6; k++) b[Math.floor(r() * 700)] = Math.floor(r() * 256);
      try { readPaperProfile(b); } catch (e) { expect((e as Error).constructor.name + (e as Error).message).toMatch(/^(IccError|Error)|damaged|profile/); }
    }
  });
});

it('the sRGB profile inside the Go program is ours', () => { expect(Buffer.from(makeSrgb()).equals(readFileSync('backend/server/srgb.icc'))).toBe(true); });
