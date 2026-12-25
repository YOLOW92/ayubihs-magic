import { defineConfig } from 'vite';
// 开发服务器自己带这两个头，多线程直接能用，也就不会在 localhost 上装 sw.js
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
export default defineConfig({ base: './', server: { headers }, preview: { headers }, publicDir: process.env.NOPUBLIC ? false : 'public', build: { target: 'es2023', outDir: process.env.OUT ?? 'dist', emptyOutDir: true, chunkSizeWarningLimit: 6000, assetsInlineLimit: 0 }, worker: { format: 'es' } });
