/** Finds the ICC profile inside a photo file. */
const text = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

export type PhotoKind = 'jpeg' | 'png' | 'webp' | 'tiff' | 'other';
export function kindOf(b: Uint8Array): PhotoKind {
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg';
  if (b[0] === 0x89 && text(b, 1, 3) === 'PNG') return 'png';
  if (text(b, 0, 4) === 'RIFF' && text(b, 8, 4) === 'WEBP') return 'webp';
  if ((text(b, 0, 2) === 'II' && b[2] === 42) || (text(b, 0, 2) === 'MM' && b[3] === 42)) return 'tiff';
  return 'other';
}

async function inflate(b: Uint8Array): Promise<Uint8Array> {
  const s = new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** The embedded profile, or null. Damaged data gives null. */
export async function embeddedProfile(b: Uint8Array): Promise<Uint8Array | null> {
  try {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    switch (kindOf(b)) {
      case 'jpeg': {
        const parts: Uint8Array[] = []; let total = 0;
        for (let at = 2; at + 4 < b.length && b[at] === 0xff;) {
          const m = b[at + 1]; if (m === 0xda || m === 0xd9) break;
          const n = v.getUint16(at + 2);
          if (m === 0xe2 && n > 16 && text(b, at + 4, 11) === 'ICC_PROFILE') { parts[b[at + 16] - 1] = b.subarray(at + 18, at + 2 + n); total = b[at + 17]; }
          at += 2 + n;
        }
        if (!total || parts.filter(Boolean).length !== total) return null;
        const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0;
        for (const p of parts) { out.set(p, o); o += p.length; }
        return out;
      }
      case 'png':
        for (let at = 8; at + 12 <= b.length;) {
          const n = v.getUint32(at), t = text(b, at + 4, 4);
          if (t === 'iCCP') { const d = b.subarray(at + 8, at + 8 + n), z = d.indexOf(0); return z < 0 ? null : await inflate(d.subarray(z + 2)); }
          if (t === 'IDAT' || t === 'IEND') return null;
          at += 12 + n;
        }
        return null;
      case 'webp':
        for (let at = 12; at + 8 <= b.length;) {
          const n = v.getUint32(at + 4, true);
          if (text(b, at, 4) === 'ICCP') return b.slice(at + 8, at + 8 + n);
          at += 8 + n + (n & 1);
        }
        return null;
      default: return null;
    }
  } catch { return null; }
}
