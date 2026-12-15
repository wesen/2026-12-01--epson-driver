/** Every call the window may make. Main checks all arguments again. */
import type { LoadedPaper } from './loaded';
import type { EpsonLevel, Ink, PrintRoute } from './types';

export type WorkspaceName = 'main' | 'demo';
export interface FileInfo { path: string; name: string; size: number }
/** What was on the clipboard: photo files, a picture (now a file), or nothing usable. */
export interface Pasted { kind: 'files' | 'picture' | 'none'; files: FileInfo[] }
export interface LoadedWorkspace { json: string | null; note: string | null }
export interface ProfileFile { fileId: string; fileName: string; bytes: Uint8Array }
export interface InstalledProfile { path: string; fileName: string; description: string; size: number }
/** loaded: empty when the printer does not tell. */
export type InkResult = { ok: true; inks: Ink[]; state: string; loaded: LoadedPaper[] } | { ok: false; message: string };

/** A finished page is sent in bands of rows, then used. */
export interface PageSpec {
  width: number; height: number; ppi: number; title: string;
  /** Profile to embed in files: an id in the library, 'sRGB', or null for none. */
  embed: string | null;
  target:
    | { kind: 'file'; path: string; format: 'tiff' | 'pdf' }
    | { kind: 'cups'; queue: string; options: string; copies: number; media: { w: number; h: number } }
    | { kind: 'epson'; uri: string; paper: string; size: string; /** See EPSON_FEEDERS. */ feeder: string; level: EpsonLevel; copies: number; bw: EpsonBw | null; dryRun: boolean; python: boolean };
}
export interface EpsonBw { tone: string; brightness: number; contrast: number; shadow: number; highlight: number; maxDensity: number; horizontal: number; vertical: number; highlightPoint: string }
/** 'unclear': something may have printed. Never retried automatically. 'canceled': `pages` were printed before. */
export interface PrintResult { state: 'done' | 'failed' | 'unclear' | 'canceled'; message: string; details: string; pages?: number }
/** A job that the printer has not finished. Anyone may have sent it. pages: printed, -1 when not told. */
export interface PrinterJob { id: number; name: string; user: string; state: string; reasons: string[]; pages: number }
/** What the printer is doing with a page. check: is it ready. send: the data goes to it. print: it has all of it. */
export interface PrintProgress { step: 'check' | 'send' | 'print'; sent: number; total: number; job: number; state: string; pages: number; reasons: string[] }
export interface FoundPrinter { name: string; model: string; uri: string }
export interface ToolsInfo { ok: boolean; folder: string; python: string; message: string }
export type MenuCommand = 'import' | 'settings' | 'print' | 'print-all' | 'preview' | 'module:print' | 'module:arrange' | 'module:test-strip' | 'module:history';

export interface Api {
  workspaceLoad(name: WorkspaceName): Promise<LoadedWorkspace>;
  workspaceSave(name: WorkspaceName, json: string): Promise<void>;
  workspaceCurrent(name?: WorkspaceName): Promise<WorkspaceName>;

  photosChoose(): Promise<FileInfo[]>;
  photosRegister(paths: string[]): Promise<FileInfo[]>;
  /** Photo files from the clipboard, or a picture there, saved as a file first. */
  photosPaste(): Promise<Pasted>;
  /** Put a picture on the clipboard. */
  imageCopy(png: Uint8Array): Promise<void>;
  photoRead(path: string): Promise<Uint8Array>;
  photoExists(paths: string[]): Promise<boolean[]>;
  thumbRead(key: string): Promise<Uint8Array | null>;
  thumbWrite(key: string, bytes: Uint8Array): Promise<void>;

  profileChoose(): Promise<ProfileFile | null>;
  profilesInstalled(): Promise<InstalledProfile[]>;
  profileImportPath(path: string): Promise<ProfileFile>;
  profileRead(fileId: string): Promise<Uint8Array | null>;
  profileStore(fileName: string, bytes: Uint8Array): Promise<string>;

  saveText(title: string, name: string, text: string): Promise<string | null>;
  openText(title: string, extension: string): Promise<{ name: string; text: string } | null>;
  copyText(text: string): Promise<void>;
  savePath(title: string, name: string, extension: string): Promise<string | null>;
  savePdf(title: string, name: string, html: string): Promise<string | null>;
  chooseFolder(title: string): Promise<string | null>;

  queues(): Promise<string[]>;
  ink(route: PrintRoute): Promise<InkResult>;
  toolsCheck(folder: string, python: string): Promise<ToolsInfo>;
  printersFind(): Promise<FoundPrinter[]>;
  /** With python: the older Python tools. */
  printerTool(tool: 'nozzle-check' | 'clean', uri: string, usePython: boolean, folder: string, python: string): Promise<PrintResult>;
  printerJobs(uri: string): Promise<PrinterJob[]>;
  /** name: the one that the user saw. The number alone may mean another job by now. */
  printerJobCancel(uri: string, job: number, name: string): Promise<PrintResult>;
  pageBegin(spec: PageSpec, folder: string, python: string): Promise<string>;
  pageBand(id: string, rgb: Uint8Array): Promise<void>;
  pageFinish(id: string): Promise<PrintResult>;
  /** Stops a page at any time. False: too late, or not possible on this route. The result of pageFinish says what was printed. */
  pageCancel(id: string): Promise<boolean>;
}

export const API_NAMES: (keyof Api)[] = [
  'workspaceLoad', 'workspaceSave', 'workspaceCurrent', 'photosChoose', 'photosRegister', 'photosPaste', 'imageCopy', 'photoRead', 'photoExists', 'thumbRead', 'thumbWrite',
  'profileChoose', 'profilesInstalled', 'profileImportPath', 'profileRead', 'profileStore', 'saveText', 'openText', 'copyText', 'savePath', 'savePdf', 'chooseFolder',
  'queues', 'ink', 'toolsCheck', 'printersFind', 'printerTool', 'printerJobs', 'printerJobCancel', 'pageBegin', 'pageBand', 'pageFinish', 'pageCancel'
];

export interface Bridge extends Api {
  /** Path of a file dropped on the window. */
  pathOf(file: File): string;
  platform: string;
  onMenu(f: (c: MenuCommand) => void): void;
  /** The progress of pages that are being printed. id: from pageBegin. */
  onProgress(f: (id: string, p: PrintProgress) => void): void;
  /** Called when the window is closing: save, then resolve. */
  onClosing(f: () => Promise<void>): void;
}
