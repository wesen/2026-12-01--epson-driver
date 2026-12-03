/** Checks on what the window sends. */
export class BadRequest extends Error {}
export const str = (v: unknown, max = 4096): string => { if (typeof v !== 'string' || v.length > max) throw new BadRequest('Expected text.'); return v; };
export const bytes = (v: unknown, max: number): Uint8Array => {
  if (!(v instanceof Uint8Array) || v.length > max) throw new BadRequest('Expected data.');
  return v;
};
export const list = (v: unknown, max = 10000): unknown[] => { if (!Array.isArray(v) || v.length > max) throw new BadRequest('Expected a list.'); return v; };
export const int = (v: unknown, lo: number, hi: number): number => { if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw new BadRequest(`Expected a whole number from ${lo} to ${hi}.`); return v; };
export const oneOf = <T extends string>(v: unknown, all: readonly T[]): T => { if (!all.includes(v as T)) throw new BadRequest('Expected one of ' + all.join(', ')); return v as T; };
export const name = (v: unknown): string => { const s = str(v, 200); if (!/^[\w.-]+$/.test(s) || s.startsWith('.')) throw new BadRequest('Expected a simple name.'); return s; };
