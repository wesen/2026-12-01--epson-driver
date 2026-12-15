import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, Menu, session, type MenuItemConstructorOptions } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Api, FileInfo, FoundPrinter, Pasted, InstalledProfile, LoadedWorkspace, MenuCommand, PrinterJob, PrintResult, ProfileFile, WorkspaceName } from '@shared/ipc';
import { BadRequest, bytes, int, list, name, oneOf, str } from './check';
import { Backend } from './backend';
import { isPng, readPhotos } from './clipboard';
import { isPrinterUri, readInk } from './ink';
import { epsonTool, findTools } from './print/epson';
import { PrintJobs } from './print/jobs';

const here = dirname(fileURLToPath(import.meta.url));
app.setName('Proofsheet');
if (process.env.PROOFSHEET_DATA) app.setPath('userData', resolve(process.env.PROOFSHEET_DATA));
const single = app.requestSingleInstanceLock();
if (!single) app.quit();

let win: BrowserWindow | null = null, quitting = false;
const data = app.getPath('userData');
/** The Go program: inside the packaged app, or built from this repository. */
const backend = new Backend(process.env.PROOFSHEET_BACKEND ?? (app.isPackaged ? join(process.resourcesPath, 'bin/proofsheet-backend') : resolve(here, '../../backend/bin/proofsheet-backend')), data);
const jobs = new PrintJobs(backend);
/** Only photos that the user chose, dropped, or saved in a workspace can be read. */
const photos = new Set<string>(), PHOTO_TYPES = ['jpg', 'jpeg', 'png', 'webp', 'avif', 'tif', 'tiff', 'bmp'];
const register = async (paths: string[]) => { const l = await backend.call<FileInfo[]>('POST', '/api/photos', { paths }); for (const f of l) photos.add(f.path); return l; };
const workspace = (n: unknown) => '?name=' + oneOf(n, ['main', 'demo'] as const);
const importProfile = async (path: string, listed: boolean): Promise<ProfileFile> => { const p = await backend.call<Omit<ProfileFile, 'bytes'> & { bytes: string }>('POST', '/api/profile/import' + (listed ? '?listed' : ''), { path }); return { ...p, bytes: new Uint8Array(Buffer.from(p.bytes, 'base64')) }; };
/** Folders where the printing tools may be when none is set: this repository, when running from it. */
const toolFolders = [resolve(here, '../../..'), resolve(app.getAppPath(), '..')];
const tools = (folder: unknown, python: unknown) => findTools(str(folder), str(python), toolFolders);

async function pick(title: string, extensions: string[], filterName: string, many = false): Promise<string[]> {
  const r = await dialog.showOpenDialog(win!, { title, properties: many ? ['openFile', 'multiSelections'] : ['openFile'], filters: [{ name: filterName, extensions }] });
  return r.canceled ? [] : r.filePaths;
}
async function pickSave(title: unknown, file: unknown, extension: string): Promise<string | null> {
  const r = await dialog.showSaveDialog(win!, { title: str(title, 200), defaultPath: str(file, 200).replace(/[/\\:]/g, '-'), filters: [{ name: extension.toUpperCase(), extensions: [extension] }] });
  return r.canceled || !r.filePath ? null : extname(r.filePath) ? r.filePath : `${r.filePath}.${extension}`;
}

const api: { [K in keyof Api]: (...a: never[]) => ReturnType<Api[K]> } = {
  workspaceLoad: async (n: WorkspaceName) => {
    const r = await backend.call<LoadedWorkspace>('GET', '/api/workspace' + workspace(n));
    if (r.json) { const p = (JSON.parse(r.json) as { photos?: { byId?: Record<string, { path?: unknown }> } }).photos?.byId ?? {}; for (const x of Object.values(p)) if (typeof x.path === 'string') photos.add(x.path); }
    return r;
  },
  workspaceSave: async (n: WorkspaceName, json: string) => { await backend.call('PUT', '/api/workspace' + workspace(n), str(json, 1 << 28)); },
  workspaceCurrent: async (n?: WorkspaceName) => {
    if (n !== undefined) await backend.call('PUT', '/api/workspace/current' + workspace(n));
    return (await backend.call<{ name: WorkspaceName }>('GET', '/api/workspace/current')).name;
  },

  photosChoose: async () => register(await pick('Import photos', PHOTO_TYPES, 'Photos', true)),
  photosRegister: (paths: string[]) => register(list(paths).map(p => str(p))),
  photosPaste: async (): Promise<Pasted> => {
    const c = await readPhotos(await clipboard.read());
    if (!c) return { kind: 'none', files: [] };
    if ('files' in c) return { kind: 'files', files: await register(c.files) };
    const f = await backend.call<FileInfo>('POST', '/api/photos/pasted', c.png); photos.add(f.path);
    return { kind: 'picture', files: [f] };
  },
  imageCopy: async (png: Uint8Array) => {
    const b = bytes(png, 1 << 30); if (!isPng(b)) throw new BadRequest('Expected a PNG.');
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([b as Uint8Array<ArrayBuffer>], { type: 'image/png' }) })]);
  },
  photoRead: async (p: string) => { if (!photos.has(str(p))) throw new BadRequest('This file is not one of your photos.'); const b = await backend.bytes('POST', '/api/photos/read', { path: p }); if (!b) throw new Error('The file is gone.'); return b; },
  photoExists: async (paths: string[]) => { const l = list(paths).map(p => str(p)), there = await backend.call<boolean[]>('POST', '/api/photos/exist', { paths: l }); return l.map((p, i) => photos.has(p) && there[i]); },
  thumbRead: (k: string) => backend.bytes('GET', '/api/thumb?key=' + name(k)),
  thumbWrite: async (k: string, b: Uint8Array) => { await backend.call('PUT', '/api/thumb?key=' + name(k), bytes(b, 1 << 22)); },

  profileChoose: async () => { const [p] = await pick('Import ICC profile', ['icc', 'icm'], 'ICC profiles'); return p ? importProfile(p, false) : null; },
  profilesInstalled: () => backend.call<InstalledProfile[]>('GET', '/api/profiles'),
  profileImportPath: (p: string) => importProfile(str(p), true),
  profileRead: (id: string) => backend.bytes('GET', '/api/profile?id=' + name(id)),
  profileStore: async (f: string, b: Uint8Array) => { str(f, 200); return (await backend.call<{ id: string }>('PUT', '/api/profile', bytes(b, 16 << 20))).id; },

  saveText: async (title: string, file: string, text: string) => {
    const ext = extname(str(file, 200)).slice(1) || 'txt', p = await pickSave(title, file, ext);
    if (p) await writeFile(p, str(text, 1 << 26));
    return p;
  },
  openText: async (title: string, extension: string) => {
    const [p] = await pick(str(title, 200), [name(extension)], extension.toUpperCase());
    return p ? { name: basename(p), text: await readFile(p, 'utf8') } : null;
  },
  copyText: async (t: string) => clipboard.writeText(str(t, 1 << 26)),
  savePath: async (title: string, file: string, extension: string) => { const p = await pickSave(title, file, name(extension)); if (p) jobs.savePaths.add(p); return p; },
  savePdf: async (title: string, file: string, html: string) => {
    const p = await pickSave(title, file, 'pdf'); if (!p) return null;
    // The page has no scripts and no network: only text and embedded pictures.
    const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false, partition: 'pdf' } });
    try {
      await w.loadURL('data:text/html;charset=utf-8;base64,' + Buffer.from(str(html, 1 << 24)).toString('base64'));
      await writeFile(p, await w.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true }));
    } finally { w.destroy(); }
    return p;
  },
  chooseFolder: async (title: string) => { const r = await dialog.showOpenDialog(win!, { title: str(title, 200), properties: ['openDirectory'] }); return r.canceled ? null : r.filePaths[0]; },

  queues: () => backend.call<string[]>('GET', '/api/queues'),
  ink: (r: Parameters<Api['ink']>[0]) => readInk(r, backend),
  toolsCheck: (f: string, py: string) => tools(f, py),
  printersFind: () => backend.call<FoundPrinter[]>('GET', '/api/printer/discover'),
  printerTool: async (t: 'nozzle-check' | 'clean', uri: string, usePython: boolean, f: string, py: string) => {
    oneOf(t, ['nozzle-check', 'clean'] as const); if (!isPrinterUri(str(uri))) throw new BadRequest('Set the printer’s address first.');
    if (!usePython) return backend.tool(t, uri);
    const info = await tools(f, py);
    return info.ok ? epsonTool(t, uri, info) : { state: 'failed' as const, message: info.message, details: '' };
  },
  printerJobs: (uri: string) => { if (!isPrinterUri(str(uri))) throw new BadRequest('Set the printer’s address first.'); return backend.call<PrinterJob[]>('POST', '/api/printer/jobs', { uri }); },
  printerJobCancel: (uri: string, job: number, name: string) => { if (!isPrinterUri(str(uri))) throw new BadRequest('Set the printer’s address first.'); return backend.call<PrintResult>('POST', '/api/printer/cancel-job', { uri, job: int(job, 0, 2 ** 31 - 1), name: str(name, 1000) }); },
  pageBegin: (s: Parameters<Api['pageBegin']>[0], f: string, py: string) => jobs.begin(s, () => tools(f, py)),
  pageBand: (id: string, b: Uint8Array) => jobs.band(id, b),
  pageFinish: (id: string) => jobs.finish(id, p => { if (win && !win.isDestroyed()) win.webContents.send('ps:progress', id, p); }),
  pageCancel: (id: string) => jobs.cancel(id)
};
for (const [n, f] of Object.entries(api)) ipcMain.handle('ps:' + n, async (e, ...args) => {
  if (e.senderFrame !== win?.webContents.mainFrame) throw new Error('Unknown sender');
  return (f as (...a: unknown[]) => unknown)(...args);
});

function menu() {
  const send = (c: MenuCommand) => () => win?.webContents.send('ps:menu', c), mac = process.platform === 'darwin';
  const t: MenuItemConstructorOptions[] = [
    ...(mac ? [{ role: 'appMenu' as const }] : []),
    { label: 'File', submenu: [
      { label: 'Import Photos…', accelerator: 'CmdOrCtrl+I', click: send('import') }, { type: 'separator' },
      { label: 'Print Sheet…', accelerator: 'CmdOrCtrl+P', click: send('print') }, { label: 'Print All Sheets…', accelerator: 'CmdOrCtrl+Shift+P', click: send('print-all') }, { type: 'separator' },
      { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: send('settings') }, { type: 'separator' }, { role: mac ? 'close' : 'quit' }
    ] },
    { role: 'editMenu' },
    { label: 'View', submenu: [
      { label: 'Print', accelerator: 'CmdOrCtrl+1', click: send('module:print') }, { label: 'Arrange', accelerator: 'CmdOrCtrl+2', click: send('module:arrange') },
      { label: 'Test Strip', accelerator: 'CmdOrCtrl+3', click: send('module:test-strip') }, { label: 'History', accelerator: 'CmdOrCtrl+4', click: send('module:history') },
      { type: 'separator' }, { label: 'Preview Page Only', accelerator: 'CmdOrCtrl+Y', click: send('preview') }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }
    ] },
    { role: 'windowMenu' }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 420, minHeight: 480, backgroundColor: '#121212', title: 'Proofsheet', show: false,
    webPreferences: { preload: join(here, '../preload/index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }
  });
  // For tests: stay in the background, and let the real mouse pass through.
  const quiet = process.env.PROOFSHEET_QUIET === '1';
  if (quiet) { app.setActivationPolicy?.('accessory'); win.setIgnoreMouseEvents(true); }
  win.once('ready-to-show', () => (quiet ? win?.showInactive() : win?.show()));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  let saved = false;
  win.on('close', e => {
    if (saved) return;
    e.preventDefault();
    // Waiting for the save cancels a quit, so it is started again.
    const done = () => { if (saved) return; saved = true; if (quitting) app.quit(); else win?.close(); };
    ipcMain.once('ps:closed', done); setTimeout(done, 2000);
    win?.webContents.send('ps:closing');
  });
  win.on('closed', () => { win = null; });
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(here, '../renderer/index.html'));
}

if (single) {
  app.on('before-quit', () => { quitting = true; });
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  void app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false));
    if (!process.env.ELECTRON_RENDERER_URL) {       // no network at all, except the dev server
      session.defaultSession.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(file|blob|data|devtools|chrome-extension):/.test(d.url) }));
    }
    // Without it there is no data, and nothing may be shown as if there were none.
    try { await backend.call('GET', '/api/health'); } catch (e) { if (process.env.PROOFSHEET_QUIET === '1') console.error((e as Error).message); else dialog.showErrorBox('Proofsheet can’t start', (e as Error).message); app.exit(1); return; }
    menu(); createWindow();
    app.on('activate', () => { if (!win) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
