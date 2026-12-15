import type { Page } from '@shared/page';
import type { Adjustment, Box, BwSettings, Intent, Lab } from '@shared/types';
import type { SharpenAmount } from '@shared/adjust';

export type Source = { kind: 'bytes'; bytes: Uint8Array } | { kind: 'demo'; id: string; px: [number, number] };
/** How to show colors. Without a paper: as they are. With `bw`: as Epson's screen preview of Advanced B&W, without a paper. */
export interface View { paper: string | null; intent: Intent; bpc: boolean; proof: boolean; gamut: boolean; bw: BwSettings | null }
export interface TileRequest { photo: string; w: number; h: number; crop: Box; rot: boolean; adj: Adjustment[]; view: View }
export interface ProfileFacts { description: string; copyright: string; version: string; white: Lab; black: Lab; intents: ('rel' | 'per')[]; whiteRgb: [number, number, number]; blackRgb: [number, number, number] }
/** How a page is written: in a paper's numbers, or in sRGB. */
export type PageColor = { mode: 'paper'; paper: string; intent: Intent; bpc: boolean } | { mode: 'srgb' };
export interface BandRequest { page: Page; /** Pixels per micrometre. */ scale: number; width: number; height: number; /** Top left of the raster on the page. */ ox: number; oy: number; y0: number; rows: number; color: PageColor; sharpen: SharpenAmount }

export interface Calls {
  photo: { in: { key: string; source: Source }; out: { px: [number, number]; space: string; thumb: Blob } };
  drop: { in: { key: string }; out: null };
  profile: { in: { id: string; bytes: Uint8Array }; out: ProfileFacts };
  tile: { in: TileRequest; out: { bitmap: ImageBitmap; outside: number; total: number } };
  /** Open a photo for printing. Another helper can then `hold` it too. */
  full: { in: { source: Source; /** Longest side that is needed. */ max: number }; out: { bitmap: ImageBitmap; icc: Uint8Array | null } };
  hold: { in: { key: string; bitmap: ImageBitmap; icc: Uint8Array | null }; out: null };
  band: { in: BandRequest; out: Uint8Array };
  /** A photo, or the part of it that a page shows, as a PNG in sRGB. Made for the clipboard. */
  picture: { in: PictureRequest; out: Blob };
}
/** crop, rot and adj as on the page. bw: as the screen preview of Advanced B&W shows it. */
export interface PictureRequest { source: Source; crop: Box; rot: boolean; adj: Adjustment[]; bw: BwSettings | null }
export type Call = keyof Calls;
