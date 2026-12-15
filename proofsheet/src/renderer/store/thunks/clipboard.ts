/** Paste photos into the library, and copy photos and pictures out of the app. */
import { adjustmentsFor } from '@shared/geometry';
import type { Box } from '@shared/types';
import { pictureOf } from '../../color/client';
import type { PictureRequest } from '../../color/protocol';
import { selectLayout, selectSheet } from '../selectors';
import { sheetsActions } from '../slices/sheets';
import { uiActions } from '../slices/ui';
import type { RootState as State, Thunk } from '../index';
import { importFiles, toast } from './app';

/** Photo files, or a picture, from the clipboard. With a cell: one pasted photo is put there. */
export const pastePhotos = (cell?: number): Thunk<Promise<string[]>> => async (d, get) => {
  let r;
  try { r = await window.proofsheet.photosPaste(); } catch (e) { d(toast(`Couldn’t paste: ${(e as Error).message}`, true)); return []; }
  if (r.kind === 'none') { d(toast('The clipboard has no picture or photo file.', true)); return []; }
  const ids = await d(importFiles(r.files));
  if (cell !== undefined && ids.length === 1 && selectSheet(get()).layout.kind === 'grid') { d(sheetsActions.photoPlaced({ photo: ids[0], cell })); d(uiActions.cellSelected(cell)); }
  return ids;
};

export type Part = Omit<PictureRequest, 'source'>;
/** What a cell of the current sheet shows, as on the page. */
export function partOnPage(s: State, cell: number): { id: string; part: Part } | null {
  const sh = selectSheet(s), it = selectLayout(s, sh).items.find(i => i.idx === cell);
  return it ? { id: it.id, part: { crop: it.crop, rot: it.rot, adj: adjustmentsFor(sh, it.id, s.adjustments), bw: sh.color.mode === 'bw' ? sh.color.bw : null } } : null;
}
/** A print on a sheet of Arrange: shown without the color settings of a sheet. */
export const partArranged = (crop: Box, rot: boolean, s: State, id: string): Part => ({ crop, rot, adj: s.adjustments[id] ?? [], bw: null });

/** The whole photo, or with a part: the picture as it is on a page. */
export const copyPicture = (id: string, part?: Part): Thunk<Promise<void>> => async (d, get) => {
  const p = get().photos.byId[id]; if (!p) return;
  if (p.missing) { d(toast(`The file of ${p.name} is missing.`, true)); return; }
  try {
    await window.proofsheet.imageCopy(await pictureOf(p, part));
    d(toast(part ? `Picture of ${p.name} copied` : `${p.name} copied`));
  } catch (e) { d(toast(`Couldn’t copy ${p.name}: ${(e as Error).message}`, true)); }
};
