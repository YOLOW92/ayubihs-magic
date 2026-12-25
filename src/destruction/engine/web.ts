// 浏览器里怎么取 wasm、怎么起帮手线程。文件名写成 new URL(…) 的样子，vite 打包时才认得出来
import type { Host } from './pool';
const got = new Map<string, Promise<WebAssembly.Module>>();
const load = (u: URL) => { let p = got.get(u.href); if (!p) got.set(u.href, p = fetch(u).then(async r => { if (!r.ok) throw new Error(`${u.pathname} ${r.status}`); return WebAssembly.compile(await r.arrayBuffer()); })); return p; };
export const web: Host = {
  wasm: mt => load(mt ? new URL('./mt.wasm', import.meta.url) : new URL('./st.wasm', import.meta.url)),
  helper: q => new Promise((ok, no) => {
    const w = new Worker(new URL('./helper.ts', import.meta.url), { type: 'module' }), t = setTimeout(() => { w.terminate(); no(new Error('八秒没报到')); }, 8000);
    w.onmessage = () => { clearTimeout(t); ok(() => w.terminate()); }; w.onerror = e => { clearTimeout(t); w.terminate(); no(new Error(e.message || '脚本没装上')); }; w.postMessage(q);
  }),
};
