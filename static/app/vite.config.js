import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// "preview" mode swaps the Forge bridge for a local mock so the screens can be
// checked in a normal browser against the real backend code.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'build',
    emptyOutDir: true,
    sourcemap: false,
    commonjsOptions: { include: [/node_modules/, /src[\\/]/, /dev[\\/]/], transformMixedEsModules: true },
  },
  resolve: {
    alias:
      mode === 'preview'
        ? { '@forge/bridge': path.resolve(__dirname, '../../dev/mock-bridge.js') }
        : mode === 'standalone'
        ? { '@forge/bridge': path.resolve(__dirname, '../../dev/standalone-bridge.js') }
        : {},
  },
}));
