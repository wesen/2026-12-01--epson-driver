/** All lengths are whole micrometres. */
export type Um = number;
export type Units = 'in' | 'cm';

export const IN = 25400;
export const DAY = 864e5;
/** One point: 1/72 inch. */
export const PT = IN / 72;
/** About how wide a text is. A little more than in the usual fonts. */
export const textWidth = (text: string, size: Um) => (text.length * 0.6 + (text.match(/[MWmw×]/g)?.length ?? 0) * 0.35) * size;
export const inch = (v: number): Um => Math.round(v * IN);
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** "1.25 in" or "3.2 cm" */
export const len = (um: Um, units: Units) =>
  units === 'cm' ? (um / 10000).toFixed(1) + ' cm' : +(um / IN).toFixed(2) + ' in';

export const size = (w: Um, h: Um, units: Units) =>
  units === 'cm' ? `${(w / 10000).toFixed(1)} × ${(h / 10000).toFixed(1)} cm` : `${+(w / IN).toFixed(2)} × ${+(h / IN).toFixed(2)} in`;

export const toUnit = (um: Um, units: Units) => (units === 'cm' ? +(um / 10000).toFixed(2) : +(um / IN).toFixed(3));
export const fromUnit = (v: number, units: Units): Um => Math.round(v * (units === 'cm' ? 10000 : IN));

/** Repeatable random numbers (same generator as the prototype). */
export function rng(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export function dateText(t: number, now = Date.now()) {
  const d = new Date(t), n = new Date(now);
  if (d.toDateString() === n.toDateString()) return 'Today ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === n.getFullYear() ? undefined : 'numeric' });
}
