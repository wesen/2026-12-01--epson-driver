/// <reference lib="webworker" />
import { applyAdjustments, sharpen } from '@shared/adjust';
import { applyBw, bwTable } from '@shared/bwpreview';
import { readPaperProfile } from '@shared/icc/facts';
import { parseProfile } from '@shared/icc/profile';
import { DISPLAY_P3, SRGB, spaceOf, type Space } from '@shared/icc/space';
import { applyBaked, bake, gamutField, softProof, toPaper, toSpace, type Baked } from '@shared/icc/transform';
import { decode, shrink } from '../images/decode';
import { paint } from '../images/paint';
import type { BandRequest, Call, Calls, PictureRequest, Source, TileRequest } from './protocol';

interface Held { bitmap: ImageBitmap; space: string; px: [number, number]; name: string; icc: Uint8Array | null }
const PROXY = 1400, small = new Map<string, Held>(), full = new Map<string, { bitmap: ImageBitmap; space: string }>(), spaces = new Map<string, Space>([['sRGB', SRGB]]), tables = new Map<string, Baked>();

async function hash(b: Uint8Array) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>))].slice(0, 8).map(x => x.toString(16)).join(''); }

/** The space of a photo with this embedded profile. One that is not usable counts as sRGB. */
async function photoSpace(icc: Uint8Array | null): Promise<string> {
  if (icc) try { const key = await hash(icc); if (!spaces.has(key)) spaces.set(key, spaceOf(parseProfile(icc))); return key; } catch { /* sRGB */ }
  return 'sRGB';
}
async function open(source: Source): Promise<Held> {
  if (source.kind === 'demo') { const bitmap = paint(source.id, source.px).transferToImageBitmap(); return { bitmap, space: 'sRGB', px: source.px, name: 'sRGB', icc: null }; }
  const d = await decode(source.bytes), space = await photoSpace(d.icc);
  return { bitmap: d.bitmap, space, px: [d.bitmap.width, d.bitmap.height], name: space === 'sRGB' ? 'sRGB' : d.spaceName, icc: d.icc };
}

/** Tables are kept; the oldest goes when there are many. */
function table(key: string, make: () => Baked): Baked {
  let t = tables.get(key);
  if (t) { tables.delete(key); tables.set(key, t); return t; }
  t = make();
  if (tables.size > 24) tables.delete(tables.keys().next().value!);
  tables.set(key, t);
  return t;
}
function need(id: string): Space { const s = spaces.get(id); if (!s) throw new Error('The paper profile is not loaded.'); return s; }

/** Draw part of a photo, turned if needed, at exactly w×h pixels. Untouched numbers. */
function drawPart(x: OffscreenCanvasRenderingContext2D, b: ImageBitmap, crop: { x: number; y: number; w: number; h: number }, rot: boolean, dx: number, dy: number, w: number, h: number) {
  const sx = crop.x * b.width, sy = crop.y * b.height, sw = crop.w * b.width, sh = crop.h * b.height;
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  if (!rot) { x.drawImage(b, sx, sy, sw, sh, dx, dy, w, h); return; }
  x.save(); x.translate(dx + w, dy); x.rotate(Math.PI / 2); x.drawImage(b, sx, sy, sw, sh, 0, 0, h, w); x.restore();
}

function tile(r: TileRequest) {
  const held = small.get(r.photo); if (!held) throw new Error('This photo is not loaded.');
  const w = Math.max(1, Math.round(r.w)), h = Math.max(1, Math.round(r.h)), c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true })!;
  x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
  drawPart(x, held.bitmap, r.crop, r.rot, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h), v = r.view, paper = !v.bw && v.paper && (v.proof || v.gamut) ? v.paper : null;
  let src = need(held.space);
  applyAdjustments(d.data, r.adj);
  if (v.bw) {
    // The printer gets sRGB and makes the grays from that.
    if (held.space !== 'sRGB') applyBaked(d.data, w, table('print|' + held.space, () => bake(65, toSpace(src, SRGB))), false);
    applyBw(d.data, bwTable(v.bw)); src = SRGB;
  }
  const key = [v.bw ? 'sRGB' : held.space, paper, v.intent, v.bpc, v.proof, v.gamut].join('|');
  const t = table(key, () => paper ? bake(33, v.proof ? softProof(src, need(paper), v.intent, v.bpc) : toSpace(src, DISPLAY_P3), gamutField(src, need(paper), v.bpc)) : bake(33, toSpace(src, DISPLAY_P3)));
  const outside = applyBaked(d.data, w, t, v.gamut);
  const o = new OffscreenCanvas(w, h), ox = o.getContext('2d', { colorSpace: 'display-p3' })!;
  ox.putImageData(new ImageData(d.data, w, h, { colorSpace: 'display-p3' }), 0, 0);
  return { bitmap: o.transferToImageBitmap(), outside: paper ? outside : 0, total: w * h };
}

async function thumb(held: Held): Promise<Blob> {
  const s = Math.min(1, 320 / Math.max(held.bitmap.width, held.bitmap.height)), w = Math.max(1, Math.round(held.bitmap.width * s)), h = Math.max(1, Math.round(held.bitmap.height * s));
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true })!;
  x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); drawPart(x, held.bitmap, { x: 0, y: 0, w: 1, h: 1 }, false, 0, 0, w, h);
  if (held.space !== 'sRGB') { const d = x.getImageData(0, 0, w, h); applyBaked(d.data, w, table(held.space + '|thumb', () => bake(33, toSpace(need(held.space), SRGB))), false); x.putImageData(d, 0, 0); }
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
}

/** Some rows of a page, as RGB bytes. */
function band(r: BandRequest): Uint8Array {
  const { page, scale, width, rows, y0 } = r, out = new Uint8Array(width * rows * 3).fill(255);
  const px = (v: number, o: number) => Math.round((v - o) * scale);
  for (const it of page.items) {
    const held = full.get(it.photo); if (!held) throw new Error('A photo is not loaded.');
    const x0 = px(it.x, r.ox), t0 = px(it.y, r.oy), w = px(it.x + it.w, r.ox) - x0, h = px(it.y + it.h, r.oy) - t0;
    if (w < 1 || h < 1) continue;
    // One more row above and below, for sharpening.
    const a = Math.max(t0, y0 - 1), b = Math.min(t0 + h, y0 + rows + 1);
    if (b <= a || t0 + h <= y0 || t0 >= y0 + rows) continue;
    const c = new OffscreenCanvas(w, b - a), x = c.getContext('2d', { willReadFrequently: true })!;
    x.fillStyle = '#fff'; x.fillRect(0, 0, w, b - a);
    drawPart(x, held.bitmap, it.crop, it.rot, 0, t0 - a, w, h);
    const d = x.getImageData(0, 0, w, b - a);
    applyAdjustments(d.data, it.adj); sharpen(d.data, w, b - a, r.sharpen);
    const src = need(held.space), col = r.color;
    if (col.mode === 'paper') applyBaked(d.data, w, table(['print', held.space, col.paper, col.intent, col.bpc].join('|'), () => bake(65, toPaper(src, need(col.paper), col.intent, col.bpc))), false);
    else if (held.space !== 'sRGB') applyBaked(d.data, w, table('print|' + held.space, () => bake(65, toSpace(src, SRGB))), false);
    for (let y = Math.max(a, y0); y < Math.min(b, y0 + rows); y++) for (let i = Math.max(0, -x0); i < w && x0 + i < width; i++) {
      const s = ((y - a) * w + i) * 4, o = ((y - y0) * width + x0 + i) * 3;
      out[o] = d.data[s]; out[o + 1] = d.data[s + 1]; out[o + 2] = d.data[s + 2];
    }
  }
  const top = r.oy + y0 / scale, bottom = r.oy + (y0 + rows) / scale, near = 400 + Math.max(0, ...page.texts.map(t => t.size));
  const lines = page.lines.filter(l => Math.max(l.y0, l.y1) >= top - near && Math.min(l.y0, l.y1) <= bottom + near), texts = page.texts.filter(t => t.y >= top - near && t.y <= bottom + near);
  if (lines.length || texts.length) {
    const c = new OffscreenCanvas(width, rows), x = c.getContext('2d', { willReadFrequently: true })!;
    x.setTransform(1, 0, 0, 1, 0, -y0);
    const pt = 25400 / 72, lw = Math.max(1, Math.round(0.5 * pt * scale)); x.fillStyle = 'rgb(34,34,34)';
    for (const l of lines) { const X0 = px(Math.min(l.x0, l.x1), r.ox), Y0 = px(Math.min(l.y0, l.y1), r.oy), X1 = px(Math.max(l.x0, l.x1), r.ox), Y1 = px(Math.max(l.y0, l.y1), r.oy); x.fillRect(X0, Y0, Math.max(lw, X1 - X0), Math.max(lw, Y1 - Y0)); }
    x.textBaseline = 'middle';
    for (const t of texts) { x.fillStyle = `rgb(${t.gray},${t.gray},${t.gray})`; x.font = `${t.size * scale}px sans-serif`; x.textAlign = t.align; x.fillText(t.text, (t.x + (t.align === 'center' ? t.w / 2 : 0) - r.ox) * scale, (t.y - r.oy) * scale, t.w * scale); }
    const d = x.getImageData(0, 0, width, rows).data;
    for (let i = 0, o = 0; i < d.length; i += 4, o += 3) { const al = d[i + 3]; if (!al) continue; const k = al / 255; for (let j = 0; j < 3; j++) out[o + j] = out[o + j] * (1 - k) + d[i + j] * k; }
  }
  return out;
}

/** Larger pictures are made smaller: a picture this big takes 256 MB while it is made. */
const PICTURE_AREA = 64e6, PICTURE_SIDE = 16384;
async function picture(r: PictureRequest): Promise<Blob> {
  const h = await open(r.source);
  try {
    const b = h.bitmap, sw = r.crop.w * b.width, sh = r.crop.h * b.height, [w0, h0] = r.rot ? [sh, sw] : [sw, sh];
    const s = Math.min(1, PICTURE_SIDE / Math.max(w0, h0), Math.sqrt(PICTURE_AREA / (w0 * h0))), w = Math.max(1, Math.round(w0 * s)), hh = Math.max(1, Math.round(h0 * s));
    const c = new OffscreenCanvas(w, hh), x = c.getContext('2d', { willReadFrequently: true })!;
    x.fillStyle = '#fff'; x.fillRect(0, 0, w, hh); drawPart(x, b, r.crop, r.rot, 0, 0, w, hh);
    // The same steps as for printing: adjustments on the photo's numbers, then sRGB, then the grays.
    if (r.adj.length || h.space !== 'sRGB' || r.bw) {
      const d = x.getImageData(0, 0, w, hh);
      applyAdjustments(d.data, r.adj);
      if (h.space !== 'sRGB') applyBaked(d.data, w, table('print|' + h.space, () => bake(65, toSpace(need(h.space), SRGB))), false);
      if (r.bw) applyBw(d.data, bwTable(r.bw));
      x.putImageData(d, 0, 0);
    }
    return await c.convertToBlob({ type: 'image/png' });
  } finally { h.bitmap.close(); }
}

const handlers: { [K in Call]: (a: Calls[K]['in']) => Calls[K]['out'] | Promise<Calls[K]['out']> } = {
  async photo({ key, source }) {
    const h = await open(source), held = { ...h, bitmap: await shrink(h.bitmap, PROXY) };
    small.get(key)?.bitmap.close(); small.set(key, held);
    return { px: held.px, space: held.name, thumb: await thumb(held) };
  },
  drop({ key }) { small.get(key)?.bitmap.close(); small.delete(key); return null; },
  profile({ id, bytes }) {
    const f = readPaperProfile(bytes); spaces.set(id, f.space);
    return { description: f.profile.description, copyright: f.profile.copyright, version: f.profile.version, white: f.white, black: f.black, intents: f.intents, whiteRgb: f.whiteRgb, blackRgb: f.blackRgb };
  },
  tile,
  async full({ source, max }) { const h = await open(source); return { bitmap: await shrink(h.bitmap, max), icc: h.icc }; },
  async hold({ key, bitmap, icc }) { full.set(key, { bitmap, space: await photoSpace(icc) }); return null; },
  band,
  picture
};

self.onmessage = async (e: MessageEvent<{ id: number; call: Call; arg: never }>) => {
  const { id, call, arg } = e.data;
  try {
    const out = await (handlers[call] as (a: never) => unknown)(arg);
    const move: Transferable[] = call === 'full' ? [(out as Calls['full']['out']).bitmap] : call === 'tile' ? [(out as Calls['tile']['out']).bitmap] : call === 'band' ? [(out as Uint8Array<ArrayBuffer>).buffer] : [];
    self.postMessage({ id, out }, { transfer: move });
  } catch (err) { self.postMessage({ id, error: err instanceof Error ? err.message : String(err) }); }
};
