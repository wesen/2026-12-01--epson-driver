/** Checks an ICC file that the user wants for a paper, and says what is wrong in plain words. */
import type { Lab } from '../types';
import { IccError, parseProfile, type IccProfile } from './profile';
import { DISPLAY_P3, spaceOf, SRGB, type Space } from './space';
import { paperLook } from './transform';

const CLASSES: Record<string, string> = { mntr: 'a screen', scnr: 'a scanner or camera', spac: 'a color space', link: 'a link between two devices', abst: 'an effect', nmcl: 'named colors' };

export interface PaperFacts { space: Space; profile: IccProfile; white: Lab; black: Lab; intents: ('rel' | 'per')[]; whiteRgb: [number, number, number]; blackRgb: [number, number, number] }

export function readPaperProfile(bytes: Uint8Array): PaperFacts {
  const p = parseProfile(bytes);
  if (p.deviceClass !== 'prtr') throw new IccError(`This is a profile for ${CLASSES[p.deviceClass] ?? 'something else'}, not for a paper.`);
  if (p.space !== 'RGB') throw new IccError(`This is a ${p.space === 'GRAY' ? 'gray' : p.space} profile. Proofsheet sends RGB to the printer, so it needs an RGB paper profile.`);
  for (const d of ['A2B', 'B2A']) if (![0, 1].some(i => p.tags.has(d + i))) throw new IccError(`This profile can’t be used for a soft proof: its ${d === 'A2B' ? 'printer-to-color' : 'color-to-printer'} table (${d}) is missing.`);
  const space = spaceOf(p), v = new Float64Array(3);
  for (const i of ['rel', 'per'] as const) { v.fill(0.5); space.toLab(i)(v); v[0] = 50; v[1] = v[2] = 0; space.fromLab(i)(v); if (v.some(x => !Number.isFinite(x))) throw new IccError('This profile is damaged: its tables give no numbers.'); }
  const { white, black } = paperLook(space);
  const rgb = (lab: Lab, s: Space): [number, number, number] => { const x = Float64Array.from(lab); s.fromLab('rel')(x); return [...x].map(c => Math.round(Math.max(0, Math.min(1, c)) * 255)) as [number, number, number]; };
  const intents = (['rel', 'per'] as const).filter(i => p.tags.has(i === 'rel' ? 'B2A1' : 'B2A0'));
  return { space, profile: p, white, black, intents, whiteRgb: rgb(white, SRGB), blackRgb: rgb(black, SRGB) };
}
export { DISPLAY_P3 };
