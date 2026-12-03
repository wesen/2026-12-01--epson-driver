/** Compares our color code with LittleCMS 2.16 on Epson's ET-8550 profiles, if both are on this computer. */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseProfile } from '@shared/icc/profile';
import { applyBaked, bake, gamutField, softProof, toPaper } from '@shared/icc/transform';
import { SRGB, spaceOf } from '@shared/icc/space';
import { deltaE } from '@shared/icc/math';

const dir = '/Library/Printers/EPSON/InkjetPrinter2/ICCProfiles/EP2006PM1.profiles/Contents/Resources/';
const python = process.env.PROOFSHEET_PYTHON ?? resolve(import.meta.dirname, '../../../.venv/bin/python');
const files = existsSync(dir) ? readdirSync(dir).filter(f => f.includes('ET-8550') && f.endsWith('.icc')).map(f => dir + f) : [];

describe.skipIf(!files.length || !existsSync(python))('close to LittleCMS', () => {
  const ref = files.length && existsSync(python) ? JSON.parse(execFileSync(python, ['-I', resolve(import.meta.dirname, '../icc/reference.py'), ...files], { maxBuffer: 1 << 28 }).toString()) : { answers: [] };
  const toLab = SRGB.toLab('rel'), lab = (c: number[]) => { const v = Float64Array.from(c, x => x / 255); toLab(v); return [...v]; };
  const rows: string[] = [];

  for (const a of ref.answers) {
    const name = a.path.split('Series ')[1].replace('.icc', '');
    it(`${name}, ${a.intent}${a.bpc ? ' + BPC' : ''}`, () => {
      const paper = spaceOf(parseProfile(new Uint8Array(readFileSync(a.path))));
      const device = toPaper(SRGB, paper, a.intent, a.bpc), proof = softProof(SRGB, paper, a.intent, a.bpc, SRGB);
      let dMax = 0, dSum = 0, pMax = 0, pSum = 0, worst = '';
      ref.colors.forEach((c: number[], i: number) => {
        const d = Float64Array.from(c, x => x / 255), p = d.slice();
        device(d); proof(p);
        for (let k = 0; k < 3; k++) { const e = Math.abs(d[k] * 255 - a.device[i][k]); dSum += e; if (e > dMax) dMax = e; }
        const e = deltaE(lab([...p].map(x => x * 255)), lab(a.proof[i])); pSum += e; if (e > pMax) { pMax = e; worst = `${c} → ours ${[...p].map(x => Math.round(x * 255))}, theirs ${a.proof[i]}`; }
      });
      const n = ref.colors.length;
      rows.push(`${name.padEnd(24)} ${a.intent} ${a.bpc ? 'bpc' : '   '}  device mean ${(dSum / n / 3).toFixed(2)} max ${dMax.toFixed(1)}   proof ΔE mean ${(pSum / n).toFixed(2)} max ${pMax.toFixed(1)}  ${pMax > 3 ? worst : ''}`);
      if (a.outside) {
        const out = gamutField(SRGB, paper, false); let same = 0, ours = 0, theirs = 0;
        ref.colors.forEach((c: number[], i: number) => { const o = out(Float64Array.from(c, x => x / 255)) >= 1; ours += +o; theirs += +a.outside[i]; same += +(o === a.outside[i]); });
        rows.push(`${''.padEnd(24)} gamut warning: same for ${((same / n) * 100).toFixed(1)} % of colors (outside: ours ${ours}, theirs ${theirs})`);
        expect(same / n).toBeGreaterThan(0.97);
      }
      expect(dSum / n / 3).toBeLessThan(0.6);
      expect(pSum / n).toBeLessThan(0.6);
    });
  }
  it('the 33-step screen table stays close to the exact chain', () => {
    for (const f of files.slice(0, 2)) {
      const paper = spaceOf(parseProfile(new Uint8Array(readFileSync(f)))), step = softProof(SRGB, paper, 'rel', true, SRGB), t = bake(33, step);
      const px = new Uint8ClampedArray(ref.colors.flatMap((c: number[]) => [...c, 255])); applyBaked(px, ref.colors.length, t, false);
      let sum = 0, max = 0;
      ref.colors.forEach((c: number[], i: number) => { const v = Float64Array.from(c, x => x / 255); step(v); const e = deltaE(lab([...v].map(x => x * 255)), lab([...px.subarray(i * 4, i * 4 + 3)])); sum += e; max = Math.max(max, e); });
      rows.push(`screen table vs exact: ΔE mean ${(sum / ref.colors.length).toFixed(2)} max ${max.toFixed(1)}`);
      expect(sum / ref.colors.length).toBeLessThan(0.8);
    }
  });
  it('report', () => { if (process.env.REPORT) writeFileSync(process.env.REPORT, rows.join('\n') + '\n'); });
});
