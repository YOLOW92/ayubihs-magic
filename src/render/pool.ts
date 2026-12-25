// 自动画质换分辨率时不重建缓冲：每个尺寸用过一次就留着，换回来直接接上。
// 不这么做的话，three 会把六块缓冲删了重开，显卡进程现场分配，换一次档就顿五十到七十毫秒，正好顿在场面最乱的时候。
// 对外还是同一批 WebGLRenderTarget 和贴图对象（别的模块初始化时就绑好了），换的是它们背后的 GL 对象。依赖 three 0.188 的 renderer.properties，升级时核对。
import * as THREE from 'three';
type Bag = Record<string, unknown>; interface Keep { bags: Bag[]; src: THREE.TextureSource<unknown> | null }
const pool = new Map<THREE.WebGLRenderTarget, Map<string, Keep>>();
const parts = (t: THREE.WebGLRenderTarget) => [t, t.texture, ...(t.depthTexture ? [t.depthTexture] : [])];
type Props = { get(o: object): Bag; remove(o: object): void };
/** 代替 t.setSize(w, h) */
export function fitTarget(r: THREE.WebGLRenderer, t: THREE.WebGLRenderTarget, w: number, h: number) {
  if (t.width === w && t.height === h) return; const P = r.properties as unknown as Props, m = pool.get(t) ?? pool.set(t, new Map()).get(t)!, dt = t.depthTexture as (THREE.DepthTexture & { source: THREE.TextureSource<unknown> }) | null;
  if (P.get(t).__webglFramebuffer) m.set(`${t.width}x${t.height}`, { bags: parts(t).map(x => ({ ...P.get(x) })), src: dt ? dt.source : null });
  const old = m.get(`${w}x${h}`), kill = t.dispose; t.dispose = () => { }; t.setSize(w, h); t.dispose = kill;
  if (dt) (dt as { source: unknown }).source = old?.src ?? new THREE.TextureSource({ width: w, height: h, depth: 1 });
  parts(t).forEach((x, i) => { P.remove(x); if (old) Object.assign(P.get(x), old.bags[i], (x as THREE.Texture).isTexture ? { __version: (x as THREE.Texture).version } : null); });
  if (old && dt) P.get(dt.source).__version = (dt.source as unknown as { version: number }).version;
}
/** 窗口大小变了：留着的旧尺寸全都用不上了，删掉 */
export function dropTargets(r: THREE.WebGLRenderer) {
  for (const [t, m] of pool) { const w = t.width, h = t.height, now = `${w}x${h}`; for (const k of [...m.keys()]) if (k !== now) { const [a, b] = k.split('x').map(Number); fitTarget(r, t, a, b); t.dispose(); (r.properties as unknown as Props).remove(t); m.delete(k); } fitTarget(r, t, w, h); }
}
