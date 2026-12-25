import { defineConfig } from 'vite';
// 单独的检验页，不进游戏：OUT=<目录> npx vite build --config assets-src/mannequin/audio/lab/vite.config.ts assets-src/mannequin/audio/lab
export default defineConfig({ base: './', publicDir: false, build: { target: 'es2023', outDir: process.env.OUT, emptyOutDir: true } });
