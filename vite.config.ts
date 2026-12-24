import { defineConfig } from 'vite';
export default defineConfig({ base: './', publicDir: process.env.NOPUBLIC ? false : 'public', build: { target: 'es2023', outDir: process.env.OUT ?? 'dist', emptyOutDir: true, chunkSizeWarningLimit: 6000, assetsInlineLimit: 0 }, worker: { format: 'es' } });
