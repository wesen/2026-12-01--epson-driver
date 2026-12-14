/** The paper that someone set for each feeder on the ET-8550's screen. The printer does not look at the paper itself. */
import { EPSON_FEEDERS } from './catalog';
import type { Catalog, Paper, Sheet } from './types';
import { size, type Um, type Units } from './units';

/** source and type are the printer's names: "main", "stationery". */
export interface LoadedPaper { source: string; type: string; w: Um; h: Um }

type Kind = 'plain' | 'coated' | 'glossy' | 'semigloss' | 'luster' | 'matte' | 'fine art' | 'other';
/** The printer has three names for glossy paper. Which one belongs to which Epson paper is not known, so only kinds are compared. */
const TYPES: Record<string, [Kind, string]> = {
  stationery: ['plain', 'plain paper'], 'stationery-letterhead': ['other', 'letterhead'], 'stationery-lightweight': ['other', 'thin paper'], 'stationery-coated': ['coated', 'coated paper'],
  photographic: ['glossy', 'photo paper'], 'photographic-glossy': ['glossy', 'glossy photo paper'], 'photographic-high-gloss': ['glossy', 'high gloss photo paper'], 'photographic-semi-gloss': ['semigloss', 'semigloss'],
  'photographic-matte': ['matte', 'matte'], 'com.epson-luster': ['luster', 'luster'], 'com.epson-velvet-fine-art': ['fine art', 'Velvet Fine Art'], envelope: ['other', 'envelope']
};
const KINDS: Record<string, Kind[]> = {
  'premium-glossy': ['glossy'], 'photo-paper-glossy': ['glossy'], 'ultra-glossy': ['glossy'], 'premium-semigloss': ['semigloss'], matte: ['matte'], 'velvet-fine-art': ['fine art'], 'photo-quality-ink-jet': ['coated', 'matte'], plain: ['plain']
};
/** Luster has no setting of its own in the print job, but it has one on the printer. */
const kinds = (P: Paper) => (P.driverName ? [...KINDS[P.driverName] ?? [], ...(/lust/i.test(P.surface) ? ['luster'] : [])] : []);

const near = (a: Um, b: Um | undefined) => b !== undefined && Math.abs(a - b) <= 1000;
const fits = (cat: Catalog, sh: Pick<Sheet, 'media' | 'paper'>, l: LoadedPaper) => {
  const M = cat.media[sh.media], P = cat.papers[sh.paper], want = P ? kinds(P) : [], kind = TYPES[l.type]?.[0];
  return near(l.w, M?.w) && near(l.h, M?.h) && (!kind || !want.length || want.includes(kind));
};

/** "Letter 8.5 × 11 in, luster" */
export function loadedText(cat: Catalog, l: LoadedPaper, units: Units): string {
  return `${Object.values(cat.media).find(m => near(l.w, m.w) && near(l.h, m.h))?.label ?? size(l.w, l.h, units)}, ${TYPES[l.type]?.[1] ?? l.type}`;
}
/** What is set for a feeder. null: the printer says nothing about it. */
export const loadedIn = (feeder: string, loaded: LoadedPaper[] | undefined) => loaded?.find(l => l.source === EPSON_FEEDERS[feeder]?.source) ?? null;

/** Why the paper set on the printer does not fit a sheet, or null. loaded: undefined when the printer was not asked. */
export function loadedProblem(cat: Catalog, sh: Sheet, loaded: LoadedPaper[] | undefined, units: Units): string | null {
  if (!loaded?.length || !EPSON_FEEDERS[sh.source]) return null;
  const want = `${cat.media[sh.media]?.label}, ${cat.papers[sh.paper]?.short}`, name = cat.feeders[sh.source]?.name ?? sh.source, wait = 'The printer may stop and wait for someone at its screen.';
  if (sh.source === 'auto') return loaded.some(l => Object.values(EPSON_FEEDERS).some(f => f.source === l.source) && fits(cat, sh, l)) ? null : `No feeder of the printer is set to ${want}. ${wait}`;
  const l = loadedIn(sh.source, loaded);
  return !l ? `No paper is set for ${name} on the printer. ${wait}` : fits(cat, sh, l) ? null : `The printer’s ${name.toLowerCase()} is set to ${loadedText(cat, l, units)}. This sheet is ${want}. ${wait}`;
}
