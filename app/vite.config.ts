import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
    target: 'chrome130',
    sourcemap: false,
    // Keep the CSP strict: no inline module preload polyfill script.
    modulePreload: { polyfill: false },
    // The CSP allows fonts only from the app itself, so never inline them as data: URLs.
    assetsInlineLimit: 0,
  },
});
