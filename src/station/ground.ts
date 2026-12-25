// 车站动街区地面的三处：三张图打补丁、地铁口高度表往下挖、地面网格开洞。都是纯函数，只在 station=1 时由街区的 ground.ts 调
// 数据：public/assets/station/{patch.json,mark,field,glow}.png 由 assets-src/station/patch.py 生成；洞口和坡面在 plan.json 的 clear.ground、clear.dig
import * as THREE from 'three';
import type { Pixels } from '../load/jobs';
import plan from './plan.json';
const BASE = import.meta.env.BASE_URL + 'assets/station/';
export type GroundMap = 'mark' | 'field' | 'glow';
let meta: Promise<Record<GroundMap, [number, number, number, number]>> | null = null;
/** 把补丁贴到原图上，返回像素数组（原图随即释放）。像素原样搬，不做色彩转换，避开 Windows 离屏画布跨上下文转 ImageBitmap 的兼容问题 */
export async function patchMap(name: GroundMap, img: ImageBitmap): Promise<Pixels> {
  meta ??= fetch(BASE + 'patch.json').then(r => { if (!r.ok) throw new Error('patch.json ' + r.status); return r.json(); });
  const [m, r] = await Promise.all([meta, fetch(BASE + name + '.png')]); if (!r.ok) throw new Error(`${name}.png ${r.status}`);
  const w = img.width, h = img.height, p = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
  g.globalCompositeOperation = 'copy'; g.drawImage(img, 0, 0); g.globalCompositeOperation = 'source-over'; g.drawImage(p, m[name][0], m[name][1]);
  const data = new Uint8Array(g.getImageData(0, 0, w, h).data.buffer); img.close(); p.close(); return { w, h, data };
}
const [X0, Z0, X1, Z1] = plan.clear.ground, DIG = plan.clear.dig;
/** 洞里某处的地面高度（米），比踏面低一掌，人踩的是楼梯构件 */
const depth = (z: number) => { let i = 1; while (i < DIG.length - 1 && z > DIG[i][0]) i++; const [a, ya] = DIG[i - 1], [b, yb] = DIG[i]; return ya + (yb - ya) * Math.min(1, Math.max(0, (z - a) / (b - a))); };
/** 高度表就地改。H 是毫米，n x n 格，覆盖 ±R 米 */
export function dig(H: Int16Array, n = 960, R = 120): void {
  const k = n / (2 * R); for (let j = Math.floor((Z0 + R) * k); j < (Z1 + R) * k; j++) for (let i = Math.floor((X0 + R) * k); i < (X1 + R) * k; i++) { const x = (i + 0.5) / k - R, z = (j + 0.5) / k - R; if (x > X0 && x < X1 && z > Z0 && z < Z1) H[j * n + i] = Math.round(depth(z) * 1000); }
}
/** 从地面网格里裁掉洞口那块矩形：碰到它的三角形真裁切，外面的部分重新三角化，顶点属性按边插值 */
export function hole(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const P = g.getAttribute('position') as THREE.BufferAttribute, ix = g.index!.array, at = Object.entries(g.attributes) as [string, THREE.BufferAttribute | THREE.InterleavedBufferAttribute][], keep: number[] = [], add: number[][] = [], nv = P.count, S = at.map(([, a]) => a.itemSize), W = S.reduce((a, b) => a + b, 0);
  const row = (i: number) => { if (i >= nv) return add[i - nv]; const r: number[] = []; for (const [, a] of at) for (let k = 0; k < a.itemSize; k++) r.push(a.getComponent(i, k)); return r; };
  let px = 0; for (const [n, a] of at) { if (n === 'position') break; px += a.itemSize; }
  const sides: [number, number, number][] = [[0, -1, -X0], [0, 1, X1], [2, -1, -Z0], [2, 1, Z1]]; // s*坐标 > o 在洞外
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t], b = ix[t + 1], c = ix[t + 2], xs = [P.getX(a), P.getX(b), P.getX(c)], zs = [P.getZ(a), P.getZ(b), P.getZ(c)];
    if (Math.max(...xs) <= X0 || Math.min(...xs) >= X1 || Math.max(...zs) <= Z0 || Math.min(...zs) >= Z1) { keep.push(a, b, c); continue; }
    let poly = [a, b, c]; for (const [ax, s, o] of sides) { // 一条边一条边地切：外面的留下，里面的接着切
      const D = poly.map(i => s * row(i)[px + ax] - o), cut = (sign: number) => { const out: number[] = []; for (let i = 0; i < poly.length; i++) { const j = (i + 1) % poly.length, di = D[i] * sign, dj = D[j] * sign; if (di >= 0) out.push(poly[i]); if ((di > 1e-9 && dj < -1e-9) || (di < -1e-9 && dj > 1e-9)) { const u = di / (di - dj), p = row(poly[i]), q = row(poly[j]), r = new Array<number>(W); for (let k = 0; k < W; k++) r[k] = p[k] + (q[k] - p[k]) * u; add.push(r); out.push(nv + add.length - 1); } } return out; };
      const out = cut(1); for (let i = 1; i < out.length - 1; i++) keep.push(out[0], out[i], out[i + 1]); poly = cut(-1); if (poly.length < 3) break;
    }
  }
  const o = new THREE.BufferGeometry(); let off = 0;
  for (const [name, a] of at) {
    const s = a.itemSize, il = (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).data : null, src = (il ? il.array : a.array) as Float32Array, st = il ? il.stride : s, shift = il ? (a as THREE.InterleavedBufferAttribute).offset : 0, dst = new (src.constructor as Float32ArrayConstructor)(src.length + add.length * st); dst.set(src);
    const na = il ? new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(dst, st), s, shift, a.normalized) : new THREE.BufferAttribute(dst, s, a.normalized); for (let i = 0; i < add.length; i++) for (let k = 0; k < s; k++) na.setComponent(nv + i, k, add[i][off + k]); o.setAttribute(name, na); off += s;
  }
  o.setIndex(new THREE.BufferAttribute(new Uint32Array(keep), 1)); o.computeBoundingSphere(); return o;
}
