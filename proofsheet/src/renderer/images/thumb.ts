/** A small picture of a page, for History. Made from the thumbnails. */
import type { Page } from '@shared/page';
import { thumbUrl } from '../color/client';

const load = (url: string) => new Promise<HTMLImageElement | null>(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = url; });

export async function drawPage(x: CanvasRenderingContext2D, page: Page, s: number, paper = '#fbfbf8') {
  x.fillStyle = paper; x.fillRect(0, 0, page.W * s, page.H * s);
  const pics = new Map<string, HTMLImageElement | null>();
  for (const id of new Set(page.items.map(i => i.photo))) { const u = thumbUrl(id); pics.set(id, u ? await load(u) : null); }
  for (const it of page.items) {
    const im = pics.get(it.photo), cr = it.crop;
    if (!im) { x.fillStyle = '#bbb'; x.fillRect(it.x * s, it.y * s, it.w * s, it.h * s); continue; }
    const w = im.naturalWidth, h = im.naturalHeight;
    x.save();
    if (it.rot) { x.translate((it.x + it.w) * s, it.y * s); x.rotate(Math.PI / 2); x.drawImage(im, cr.x * w, cr.y * h, cr.w * w, cr.h * h, 0, 0, it.h * s, it.w * s); }
    else x.drawImage(im, cr.x * w, cr.y * h, cr.w * w, cr.h * h, it.x * s, it.y * s, it.w * s, it.h * s);
    x.restore();
  }
}
export async function pageThumb(page: Page, max = 140): Promise<string> {
  const s = max / Math.max(page.W, page.H), c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(page.W * s)); c.height = Math.max(2, Math.round(page.H * s));
  await drawPage(c.getContext('2d')!, page, s);
  return c.toDataURL('image/jpeg', 0.82);
}
