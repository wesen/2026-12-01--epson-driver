import type { Um, Units } from './units';

export interface Margins { t: Um; b: Um; l: Um; r: Um }
export interface Box { x: number; y: number; w: number; h: number }
export type Lab = [number, number, number];
export type RGB = [number, number, number];

// ---- printers and papers -------------------------------------------------
export interface Feeder {
  id: string; name: string; margin: Margins; roll?: boolean;
  /** Sizes that it takes. Missing: all. */
  sizes?: string[];
}
export interface Media { id: string; label: string; w: Um; h?: Um; roll?: boolean }

export type PrintRoute =
  /** python: print with the older Python tools instead of the built-in way. */
  | { kind: 'epson'; uri: string; python?: boolean }
  | { kind: 'cups'; queue: string; options: string; noColorOptions: string }
  | { kind: 'none' };

export interface Printer {
  id: string; name: string; route: PrintRoute; maxW: Um; borderlessWidths: Um[];
  feeders: string[]; abw: boolean; demo?: boolean;
  /** Made-up ink levels of the demo printers. Real levels are read from the printer. */
  demoInk?: Ink[];
}
export interface Ink { name: string; color: string; level: number | null }

/** What is kept about an imported ICC file. The file itself is in the profile library. */
export interface PaperProfile {
  fileId: string; fileName: string; description: string; copyright: string; version: string;
  white: Lab; black: Lab; intents: Intent[]; demo?: boolean;
  /** Made for this other paper. Used because there is none for the right one. */
  standIn?: string;
}
export interface Paper {
  id: string; name: string; short: string; surface: string; black: string; oba: boolean | null; platen: string;
  /** Seconds between sheets. 0 means not set. */
  dry: number;
  borderless: boolean; feeds: string[]; sizes: string[];
  /** One of PAPER_NAMES, if the direct ET-8550 route knows this paper. */
  driverName?: string;
  profiles: Record<string, PaperProfile>;
  demo?: boolean;
}
export interface Catalog {
  printers: Record<string, Printer>; papers: Record<string, Paper>;
  media: Record<string, Media>; feeders: Record<string, Feeder>;
}

// ---- photos ----------------------------------------------------------------
export type PrintSizeId = '3.5x5' | '4x6' | '5x7' | '8x10' | '8x12' | '11x14' | '12x18' | 'pano';
export interface Photo {
  id: string; name: string; px: [number, number]; own: PrintSizeId;
  /** Path of the file, or null for a painted demo photo. */
  path: string | null;
  /** Name of the photo's own color space. */
  space: string;
  missing?: boolean; demo?: boolean;
}

// ---- sheets ------------------------------------------------------------------
export interface GridLayout {
  kind: 'grid'; rows: number; cols: number; mt: Um; mb: Um; ml: Um; mr: Um; linked: boolean; gutter: Um;
  fit: 'fit' | 'fill'; autoRotate: boolean; cropMarks: boolean; captions: boolean;
  /** Size of the captions in points. Older sheets have none. */
  captionPt?: number;
}
export interface PackedItem extends Box { id: string; s: number; lock: boolean }
export interface PackedLayout { kind: 'packed'; items: PackedItem[]; margin: Um; gap: Um; fill: boolean; cropMarks: boolean; captions?: false }
export type Layout = GridLayout | PackedLayout;

export type Op = 'light' | 'contrast' | 'temp' | 'tint' | 'sat';
export interface Adjustment { op: Op; v: number; from?: string }

export type Intent = 'rel' | 'per';
export type ColorMode = 'app' | 'driver' | 'bw';
export type Tone = 'darkest' | 'darker' | 'dark' | 'normal' | 'light';
export interface BwSettings {
  tone: Tone; brightness: number; contrast: number; shadow: number; highlight: number; maxDensity: number;
  horizontal: number; vertical: number; highlightPoint: 'off' | 'on' | 'full-page';
}
export interface ColorSettings { mode: ColorMode; intent: Intent; bpc: boolean; bw: BwSettings }
/** Quality of the direct ET-8550 route. See EPSON_LEVELS. */
export type EpsonLevel = 'standard' | 'high' | 'best';
/** quality: for system print queues. level: for the direct ET-8550 route. Data from before there were levels has none, and means High. */
export interface OutputSettings { quality: 'high' | 'max'; level?: EpsonLevel; ppi: 360 | 720; sharpen: 'off' | 'low' | 'standard' | 'high' }

/** What a sheet needs to know about its ICC profile. */
export type SheetProfile = Pick<PaperProfile, 'fileId' | 'description' | 'standIn'>;
/** An exact reprint. profile: the one the print was made with, for that paper in that printer. */
export interface Lock { from: string; adj: Record<string, Adjustment[]>; profile?: SheetProfile & { paper: string; printer: string } }
export interface Sheet {
  id: string; paper: string; media: string; source: string; orient: 'portrait' | 'landscape'; borderless: boolean; rollLen: Um;
  layout: Layout; cells: (string | null)[]; preset: { id: string; v: number } | null; dirty: boolean; lock: Lock | null;
  color: ColorSettings; out: OutputSettings;
}

// ---- presets -------------------------------------------------------------------
export type Group = 'paper' | 'layout' | 'color' | 'output';
export const GROUPS: Group[] = ['paper', 'layout', 'color', 'output'];
export interface PresetData {
  paper?: Pick<Sheet, 'paper' | 'media' | 'source' | 'orient' | 'borderless'>; layout?: GridLayout; color?: ColorSettings; output?: OutputSettings;
}
export interface PresetVersion { v: number; t: number; note: string; data: PresetData }
export interface Preset {
  id: string; name: string; builtin: boolean; v: number; groups: Record<Group, boolean>; data: PresetData; versions: PresetVersion[];
}

// ---- counting things --------------------------------------------------------------
export interface Lot { lot: string; left: number | null; unit: 'sheets' | 'ft' }
export interface Edition { of: number; used: number[]; released: number[] }
export interface EditionNumber { img: string; n: number; of: number }

// ---- history ----------------------------------------------------------------------
export type Status = 'kept' | 'rejected' | 'proof' | 'test';
export interface StripInfo { op: string; step: number; count: number; region: string; pick: string | null; setup: StripSettings }
/** seconds: from the click to the end. */
/** canceled: `copies` were printed before that. */
export interface JobInfo { route: 'epson' | 'cups' | 'file' | 'record'; state: 'done' | 'unclear' | 'canceled'; message: string; copies: number; seconds?: number }
export interface HistoryRecord {
  id: string; kind: 'print' | 'strip'; t: number; printer: string; printerName: string; status: Status; reason: string; notes: string;
  sheet: Sheet; paperName: string; imgs: { id: string; name: string; adj: Adjustment[] }[]; lot: string;
  preset: { id: string; name: string; v: number } | null; edition: EditionNumber[] | null; profile: string; profileId: string | null;
  strip?: StripInfo; job: JobInfo; thumb: string; demo?: boolean;
}

// ---- arrange and test strip ----------------------------------------------------------
export interface ArrangeSettings {
  sel: string[]; own: Record<string, PrintSizeId>; paper: string; media: string; mode: 'own' | 'fixed'; size: PrintSizeId; gap: Um; margin: Um;
  rotate: boolean; keep: boolean; algo: 'guillotine' | 'maxrects'; fill: boolean; fit: 'sheets' | 'asset'; target: number; minScale: number;
  method: 'even' | 'biggest'; standard: boolean; shrinkBig: boolean; lock: Record<string, boolean>;
}
/** Text on a page. y: its middle. It is made narrower if it is wider than w. */
export interface PageText { text: string; x: Um; y: Um; w: Um; size: Um; align: 'left' | 'center'; gray: number }
export interface Axis { op: Op | 'none'; step: number; count: number }
export interface StripSettings {
  img: string | null; region: 'detail' | 'whole'; rect: Box; a: Axis; b: Axis; media: string; blind: boolean;
  /** fit: the box has the shape of the patches, so that they fill the paper. */
  shape: 'fit' | 'free';
  /** max: patches as large as the paper allows. final: never larger than on the photo's sheet. */
  size: 'max' | 'final';
  /** Text size in points. 0: what fits. */
  font: number;
}

export interface AppSettings {
  units: Units; catalogName: string; toolsFolder: string; pythonPath: string; editionSize: number;
}
