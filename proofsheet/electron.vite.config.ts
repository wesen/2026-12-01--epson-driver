import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

const alias = { '@shared': resolve(import.meta.dirname, 'src/shared') };

export default defineConfig({
  main: { resolve: { alias }, build: { rollupOptions: { input: 'src/main/index.ts' } } },
  // A sandboxed window can only load a CommonJS preload script.
  preload: { resolve: { alias }, build: { rollupOptions: { input: 'src/preload/index.ts', output: { format: 'cjs', entryFileNames: 'index.cjs' } } } },
  renderer: { root: 'src/renderer', resolve: { alias }, plugins: [react()], worker: { format: 'es' }, build: { rollupOptions: { input: 'src/renderer/index.html' } } }
});
