import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { API_NAMES, type Bridge, type MenuCommand } from '@shared/ipc';

const calls = Object.fromEntries(API_NAMES.map(n => [n, (...args: unknown[]) => ipcRenderer.invoke('ps:' + n, ...args)]));
const bridge = {
  ...calls,
  pathOf: (file: File) => webUtils.getPathForFile(file),
  platform: process.platform,
  onMenu: (f: (c: MenuCommand) => void) => { ipcRenderer.on('ps:menu', (_e, c: MenuCommand) => f(c)); },
  onClosing: (f: () => Promise<void>) => { ipcRenderer.on('ps:closing', () => { void f().finally(() => ipcRenderer.send('ps:closed')); }); }
} as unknown as Bridge;
contextBridge.exposeInMainWorld('proofsheet', bridge);
