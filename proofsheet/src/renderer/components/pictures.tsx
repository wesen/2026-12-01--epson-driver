import { memo, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { sheetPage, type Page } from '@shared/page';
import type { Photo, Sheet } from '@shared/types';
import { onThumbs, thumbUrl, tile, tileKey, wantThumb } from '../color/client';
import type { TileRequest } from '../color/protocol';
import { drawPage } from '../images/thumb';
import { useAct, useApp } from '../store';
import { selectCtx } from '../store/selectors';
import { devicesActions } from '../store/slices/live';

export function useThumb(p: Photo | undefined): string | undefined {
  const url = useSyncExternalStore(onThumbs, () => (p ? thumbUrl(p.id) : undefined));
  useEffect(() => { if (p && !url) wantThumb(p); }, [p, url]);
  return url;
}
export function Thumb({ photo }: { photo: Photo }) {
  const url = useThumb(photo);
  return url ? <img src={url} alt="" draggable={false} /> : <span className="mut">{photo.missing ? 'Missing' : '…'}</span>;
}

/** A part of a photo, with adjustments, as paper or screen would show it. */
export const Tile = memo(function Tile({ photo, req, shareKey }: { photo: Photo; req: TileRequest; shareKey?: string }) {
  const ref = useRef<HTMLCanvasElement>(null), key = tileKey(req), act = useAct(), [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      tile(photo, req).then(t => {
        const c = ref.current; if (!live || !c) return;
        c.width = t.bitmap.width; c.height = t.bitmap.height;
        c.getContext('2d', { colorSpace: 'display-p3' })!.drawImage(t.bitmap, 0, 0);
        c.dataset.ready = key; setError(null);
        if (shareKey) act(devicesActions.gamutMeasured({ key: shareKey, share: t.outside / t.total }));
      }, e => { if (live) setError((e as Error).message); });
    }, 15);
    return () => { live = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, photo.path, shareKey]);
  return <><canvas ref={ref} className="tile" />{error ? <span className="miss">{photo.missing ? 'Missing photo' : error}</span> : null}</>;
}, (a, b) => a.photo === b.photo && a.shareKey === b.shareKey && tileKey(a.req) === tileKey(b.req));

/** Small picture of a page, drawn from thumbnails. */
export function PagePicture({ page, max }: { page: Page; max: number }) {
  const ref = useRef<HTMLCanvasElement>(null), photos = useApp(s => s.photos.byId), tick = useSyncExternalStore(onThumbs, () => [...new Set(page.items.map(i => i.photo))].map(id => thumbUrl(id) ?? '').join());
  useEffect(() => { for (const i of page.items) if (photos[i.photo]) wantThumb(photos[i.photo]); }, [page, photos]);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const s = max / Math.max(page.W, page.H); c.width = Math.max(2, Math.round(page.W * s)); c.height = Math.max(2, Math.round(page.H * s));
    void drawPage(c.getContext('2d')!, page, s);
  }, [page, max, tick]);
  const s = max / 2 / Math.max(page.W, page.H);
  return <canvas ref={ref} style={{ width: page.W * s, height: page.H * s, flex: 'none', boxShadow: '0 1px 3px #000' }} />;
}
export function SheetPicture({ sheet, max }: { sheet: Sheet; max: number }) {
  const cx = useApp(selectCtx), [page, set] = useState(() => sheetPage(cx, sheet, {}));
  useEffect(() => set(sheetPage(cx, sheet, {})), [cx, sheet]);
  return <PagePicture page={page} max={max} />;
}

/** Size of an element, kept up to date. */
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null), [size, set] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const e = ref.current; if (!e) return;
    const o = new ResizeObserver(() => set({ w: e.clientWidth, h: e.clientHeight })); o.observe(e); set({ w: e.clientWidth, h: e.clientHeight });
    return () => o.disconnect();
  }, []);
  return [ref, size] as const;
}
