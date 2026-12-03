/** Photo bytes to pixels. Colors are not changed here: the numbers stay as they are in the file. */
import { embeddedProfile, kindOf } from '@shared/embedded';
import { parseProfile } from '@shared/icc/profile';
import { readTiff } from '@shared/tiffread';

export interface Decoded { bitmap: ImageBitmap; icc: Uint8Array | null; spaceName: string }

const NO_CHANGE: ImageBitmapOptions = { colorSpaceConversion: 'none', imageOrientation: 'from-image', premultiplyAlpha: 'none' };

/** Turn a picture as its TIFF orientation tag says. */
function upright(src: OffscreenCanvas, o: number): OffscreenCanvas {
  if (o < 2 || o > 8) return src;
  const w = src.width, h = src.height, c = new OffscreenCanvas(o > 4 ? h : w, o > 4 ? w : h), x = c.getContext('2d')!;
  const m = ([[], [], [-1, 0, 0, 1, w, 0], [-1, 0, 0, -1, w, h], [1, 0, 0, -1, 0, h], [0, 1, 1, 0, 0, 0], [0, 1, -1, 0, h, 0], [0, -1, -1, 0, h, w], [0, -1, 1, 0, 0, w]] as number[][])[o];
  x.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]); x.drawImage(src, 0, 0);
  return c;
}

export async function decode(bytes: Uint8Array): Promise<Decoded> {
  let icc: Uint8Array | null, bitmap: ImageBitmap;
  const kind = kindOf(bytes);
  if (kind === 'tiff') {
    const t = await readTiff(bytes), c = new OffscreenCanvas(t.width, t.height);
    c.getContext('2d')!.putImageData(new ImageData(t.rgba as Uint8ClampedArray<ArrayBuffer>, t.width, t.height), 0, 0);
    bitmap = upright(c, t.orientation).transferToImageBitmap(); icc = t.icc;
  } else {
    // Where we can't read the embedded profile, the browser converts to sRGB itself.
    const own = kind !== 'other'; icc = own ? await embeddedProfile(bytes) : null;
    bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>]), own ? NO_CHANGE : { imageOrientation: 'from-image' });
  }
  let spaceName = 'sRGB';
  if (icc) try {
    const p = parseProfile(icc);
    if (p.space !== 'RGB' && p.space !== 'GRAY') throw new Error(`${p.space} photos can’t be used. Save it as RGB.`);
    spaceName = p.description || 'Embedded profile';
  } catch (e) { if (/photos can’t/.test(String(e))) throw e; icc = null; }
  return { bitmap, icc, spaceName };
}

/** Make a smaller copy. */
export async function shrink(b: ImageBitmap, max: number): Promise<ImageBitmap> {
  const s = Math.min(1, max / Math.max(b.width, b.height)); if (s === 1) return b;
  const out = await createImageBitmap(b, { resizeWidth: Math.max(1, Math.round(b.width * s)), resizeHeight: Math.max(1, Math.round(b.height * s)), resizeQuality: 'high', colorSpaceConversion: 'none' });
  b.close();
  return out;
}
