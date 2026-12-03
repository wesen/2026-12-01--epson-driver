/** Reads ICC profiles, versions 2 and 4. */
import type { Vec3 } from './math';

export class IccError extends Error {}

export interface IccProfile {
  bytes: Uint8Array; view: DataView; size: number;
  /** For example "4.2". */
  version: string; major: number;
  /** 'prtr' paper, 'mntr' screen, 'scnr' scanner, 'spac' color space, … */
  deviceClass: string;
  /** 'RGB', 'CMYK', 'GRAY', … */
  space: string;
  /** 'Lab' or 'XYZ' */
  pcs: string;
  tags: Map<string, { offset: number; size: number }>;
  description: string; copyright: string;
  /** Media white, relative to D50. */
  white: Vec3;
}

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const sig = (b: Uint8Array, at: number) => ascii(b, at, 4).trimEnd();
export const s15 = (v: DataView, at: number) => v.getInt32(at) / 65536;

export function parseProfile(bytes: Uint8Array): IccProfile {
  if (bytes.length < 132 || ascii(bytes, 36, 4) !== 'acsp') throw new IccError('This is not an ICC profile.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), size = view.getUint32(0);
  if (size > bytes.length) throw new IccError('This profile is damaged: the file is shorter than it says.');
  const tags: IccProfile['tags'] = new Map(), n = view.getUint32(128);
  if (n > 200 || 132 + n * 12 > size) throw new IccError('This profile is damaged: its table of contents is wrong.');
  for (let i = 0; i < n; i++) {
    const at = 132 + i * 12, offset = view.getUint32(at + 4), length = view.getUint32(at + 8);
    if (offset + length > size || length < 8) throw new IccError('This profile is damaged: a part lies outside the file.');
    tags.set(ascii(bytes, at, 4), { offset, size: length });
  }
  const p: IccProfile = {
    bytes, view, size, version: `${bytes[8]}.${bytes[9] >> 4}`, major: bytes[8], deviceClass: sig(bytes, 12), space: sig(bytes, 16), pcs: sig(bytes, 20), tags,
    description: '', copyright: '', white: [0.9642, 1, 0.8249]
  };
  p.description = readText(p, 'desc'); p.copyright = readText(p, 'cprt');
  p.white = readXyz(p, 'wtpt') ?? p.white;
  return p;
}

export function readXyz(p: IccProfile, tag: string): Vec3 | null {
  const t = p.tags.get(tag);
  if (!t || t.size < 20 || sig(p.bytes, t.offset) !== 'XYZ') return null;
  return [s15(p.view, t.offset + 8), s15(p.view, t.offset + 12), s15(p.view, t.offset + 16)];
}

export function readText(p: IccProfile, tag: string): string {
  const t = p.tags.get(tag);
  if (!t) return '';
  const { bytes, view } = p, at = t.offset, end = at + t.size, type = sig(bytes, at), clean = (s: string) => s.replace(/\0[\s\S]*$/, '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim();
  if (type === 'desc' && t.size >= 12) return clean(new TextDecoder('latin1').decode(bytes.subarray(at + 12, Math.min(end, at + 12 + view.getUint32(at + 8)))));
  if (type === 'text') return clean(new TextDecoder('latin1').decode(bytes.subarray(at + 8, end)));
  if (type === 'mluc' && t.size >= 28) {
    const n = view.getUint32(at + 8); let pick = -1;
    for (let i = 0; i < n && at + 16 + i * 12 + 12 <= end; i++) { const lang = ascii(bytes, at + 16 + i * 12, 2); if (pick < 0 || lang === 'en') { pick = i; if (lang === 'en') break; } }
    if (pick < 0) return '';
    const e = at + 16 + pick * 12, length = view.getUint32(e + 4), off = at + view.getUint32(e + 8);
    if (off + length > end) return '';
    return clean(new TextDecoder('utf-16be').decode(bytes.subarray(off, off + length)));
  }
  return '';
}
