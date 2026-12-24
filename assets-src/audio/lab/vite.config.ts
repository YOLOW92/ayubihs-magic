import { defineConfig } from 'vite';
// 单独的检验页：npx vite build --config assets-src/audio/lab/vite.config.ts assets-src/audio/lab
export default defineConfig({ base: './', publicDir: false, build: { target: 'es2023', outDir: process.env.OUT, emptyOutDir: true } });
