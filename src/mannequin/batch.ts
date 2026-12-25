// 所有人偶一次画完：一份几何、一张矩阵表，每个相机一次多段绘制。槽号写死（人偶号 * SLOTS + 件号），运行中不借不还、不分配。
// 写法照 src/destruction/batch.ts，只依赖 three 0.188 BatchedMesh 的几个内部字段，升级时要核对。
import * as THREE from 'three';
import { PARTS, SLOTS, type Recipe } from './types';

interface Inner { _matricesTexture: THREE.DataTexture; _colorsTexture: THREE.DataTexture; _indirectTexture: THREE.DataTexture; _multiDrawStarts: Int32Array; _multiDrawCounts: Int32Array; _multiDrawCount: number; _geometryInitialized: boolean }
/** 把贴图里动过的几行直接传给显卡（three 自带的一行一次调用，太碎）。贴图头一次用之前没有句柄，退回整张 */
export class Rows {
  private lo = 1e9; private hi = -1; constructor(readonly t: THREE.DataTexture, private per: number, private r: THREE.WebGLRenderer) {}
  mark(i: number) { const y = (i / this.per) | 0; if (y < this.lo) this.lo = y; if (y > this.hi) this.hi = y; }
  flush() {
    if (this.hi < 0) return; const { t, r } = this, h = r.properties.get(t) as { __webglTexture?: WebGLTexture; __version?: number }, y = this.lo, n = this.hi - this.lo + 1; this.lo = 1e9; this.hi = -1; if (!h?.__webglTexture || h.__version !== t.version) { t.needsUpdate = true; return; }
    const g = r.getContext() as WebGL2RenderingContext, w = t.image.width, f = t.format === THREE.RGBAFormat, d = t.image.data as unknown as Float32Array; r.state.bindTexture(g.TEXTURE_2D, h.__webglTexture, g.TEXTURE0); r.state.activeTexture(g.TEXTURE0); g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); g.pixelStorei(g.UNPACK_ALIGNMENT, 4); g.pixelStorei(g.UNPACK_ROW_LENGTH, 0); g.pixelStorei(g.UNPACK_SKIP_ROWS, 0); g.pixelStorei(g.UNPACK_SKIP_PIXELS, 0);
    g.texSubImage2D(g.TEXTURE_2D, 0, 0, y, w, n, f ? g.RGBA : g.RED_INTEGER, f ? g.FLOAT : g.UNSIGNED_INT, d, y * w * (f ? 4 : 1));
  }
}
/** 两个批次（不透明、透明伞面）共用的表：每槽一个包围球、三级索引区间、画不画 */
export class Slots {
  readonly n: number; on: Uint8Array; sph: Float32Array; /** 每槽 [起点, 个数] x3 */ rng: Int32Array; /** 透明件的区间，没有就是 0 个 */ clr: Int32Array; split: Uint8Array; lod: Uint8Array; mat: THREE.DataTexture; private rows: Rows;
  constructor(readonly count: number, r: THREE.WebGLRenderer) {
    const n = this.n = count * SLOTS; this.on = new Uint8Array(n); this.sph = new Float32Array(n * 4); this.rng = new Int32Array(n * 6); this.clr = new Int32Array(n * 2); this.split = new Uint8Array(count); this.lod = new Uint8Array(count);
    const w = Math.max(4, Math.ceil(Math.sqrt(n * 4) / 4) * 4), h = Math.ceil(n * 4 / w); this.mat = new THREE.DataTexture(new Float32Array(w * w * 4), w, w, THREE.RGBAFormat, THREE.FloatType); void h; this.mat.needsUpdate = true; this.rows = new Rows(this.mat, w / 4, r);
  }
  /** 开局一次：这个人偶用哪个配方 */
  bind(d: number, R: Recipe) {
    const s = d * SLOTS, put = (k: number, L: readonly (readonly [number, number])[]) => { for (let l = 0; l < 3; l++) { const q = L[Math.min(l, L.length - 1)]; this.rng[(s + k) * 6 + l * 2] = q[0]; this.rng[(s + k) * 6 + l * 2 + 1] = q[1]; } }; put(0, R.whole);
    for (const p of R.parts) put(1 + p.i, p.lod); R.frags.forEach((f, j) => put(1 + PARTS + j, [f.range])); for (const c of R.clear ?? []) { const a = 1 + c.part; for (const q of [0, a]) { this.clr[(s + q) * 2] = c.range[0]; this.clr[(s + q) * 2 + 1] = c.range[1]; } } this.on[s] = 1;
  }
  /** 写矩阵：位置、四元数、统一缩放，再加包围球（心在局部坐标里） */
  place(s: number, x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number, k: number, bx: number, by: number, bz: number, r: number) {
    const m = this.mat.image.data as unknown as Float32Array, o = s * 16, x2 = qx + qx, y2 = qy + qy, z2 = qz + qz, xx = qx * x2, xy = qx * y2, xz = qx * z2, yy = qy * y2, yz = qy * z2, zz = qz * z2, wx = qw * x2, wy = qw * y2, wz = qw * z2;
    m[o] = (1 - yy - zz) * k; m[o + 1] = (xy + wz) * k; m[o + 2] = (xz - wy) * k; m[o + 3] = 0; m[o + 4] = (xy - wz) * k; m[o + 5] = (1 - xx - zz) * k; m[o + 6] = (yz + wx) * k; m[o + 7] = 0; m[o + 8] = (xz + wy) * k; m[o + 9] = (yz - wx) * k; m[o + 10] = (1 - xx - yy) * k; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const p = s * 4, S = this.sph; S[p] = m[o] * bx + m[o + 4] * by + m[o + 8] * bz + x; S[p + 1] = m[o + 1] * bx + m[o + 5] * by + m[o + 9] * bz + y; S[p + 2] = m[o + 2] * bx + m[o + 6] * by + m[o + 10] * bz + z; S[p + 3] = r * k; this.rows.mark(s);
  }
  upload() { this.rows.flush(); }
}
const PV = new THREE.Matrix4(), F = new THREE.Frustum(), PL = new Float64Array(24);
/** 换级距离（米）：近 / 中 / 远。倒影里早一级 */
export const LOD = { a: 9, b: 26, back: 0.08 };
export class DummyBatch extends THREE.BatchedMesh {
  /** 上次 stats 以来：几趟、几段、多少三角形 */ passes = 0; draws = 0; tris = 0; private ids: Uint32Array; private ir: Rows; private last = -1;
  constructor(private S: Slots, geo: THREE.BufferGeometry, mat: THREE.Material, private eye: THREE.Camera, r: THREE.WebGLRenderer, private glassy: boolean) {
    super(S.n, 3, 3, mat); const i = this as unknown as Inner; i._matricesTexture.dispose(); i._matricesTexture = S.mat; this.geometry.dispose(); this.geometry = geo; i._geometryInitialized = true; this.frustumCulled = false; this.matrixAutoUpdate = false;
    const w = 64, h = Math.ceil(S.n / w); this.ids = new Uint32Array(w * h); i._indirectTexture.dispose(); const t = i._indirectTexture = new THREE.DataTexture(this.ids, w, h, THREE.RedIntegerFormat, THREE.UnsignedIntType); t.needsUpdate = true; this.ir = new Rows(t, w, r);
    // 有颜色贴图时，阴影和别的批次（城市构件）用同一个深度程序，不多编译。本材质不读它
    const c = i._colorsTexture = new THREE.DataTexture(new Float32Array([1, 1, 1, 1]), 1, 1, THREE.RGBAFormat, THREE.FloatType); c.needsUpdate = true;
  }
  /** three 在每个相机（主画面、倒影、每张阴影）画之前调一次 */
  _updateDrawParameters(cam: THREE.Camera, geometry: THREE.BufferGeometry) {
    const I = this as unknown as Inner, B = geometry.index!, bytes = B.array.BYTES_PER_ELEMENT; PV.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); F.setFromProjectionMatrix(PV, cam.coordinateSystem, (cam as unknown as { reversedDepth?: boolean }).reversedDepth); for (let p = 0; p < 6; p++) { const q = F.planes[p]; PL[p * 4] = q.normal.x; PL[p * 4 + 1] = q.normal.y; PL[p * 4 + 2] = q.normal.z; PL[p * 4 + 3] = q.constant; }
    const e = cam.matrixWorld.elements, main = cam === this.eye || cam.uuid === this.eye.uuid, flat = (cam as THREE.OrthographicCamera).isOrthographicCamera === true, light = flat || (cam as THREE.PerspectiveCamera).fov === 90;
    const n = this.glassy ? pickClear(this.S, e[12], e[13], e[14], I._multiDrawStarts, I._multiDrawCounts, this.ids, bytes, OUT) : pick(this.S, e[12], e[13], e[14], main ? 0 : light ? 2 : 1, flat, I._multiDrawStarts, I._multiDrawCounts, this.ids, bytes, OUT);
    I._multiDrawCount = n; this.passes++; this.draws += n; this.tris += OUT[0] / 3; if (n && OUT[1] !== this.last) { this.last = OUT[1]; this.ir.mark(0); this.ir.mark(n - 1); this.ir.flush(); }
  }
}
/** 索引总数；这一趟选中哪些的指纹（和上一趟一样就不用再传） */
const OUT = new Float64Array(2);
const out = (x: number, y: number, z: number, r: number, six: boolean) => PL[0] * x + PL[1] * y + PL[2] * z + PL[3] < -r || PL[4] * x + PL[5] * y + PL[6] * z + PL[7] < -r || PL[8] * x + PL[9] * y + PL[10] * z + PL[11] < -r || PL[12] * x + PL[13] * y + PL[14] * z + PL[15] < -r || six && (PL[16] * x + PL[17] * y + PL[18] * z + PL[19] < -r || PL[20] * x + PL[21] * y + PL[22] * z + PL[23] < -r);
/** mode：0 主画面（记住每个人偶现在哪一级，留 8% 回滞） 1 倒影 2 阴影（一律最省的） */
function pick(S: Slots, cx: number, cy: number, cz: number, mode: number, flat: boolean, st: Int32Array, ct: Int32Array, ids: Uint32Array, bytes: number, O: Float64Array) {
  const { sph, on, rng, split, lod, count } = S; let n = 0, tri = 0, sig = 1;
  for (let d = 0; d < count; d++) {
    const s0 = d * SLOTS, whole = !split[d], a = whole ? s0 : s0 + 1, b = whole ? s0 + 1 : s0 + SLOTS;
    for (let s = a; s < b; s++) {
      if (!on[s]) continue; const p = s * 4, x = sph[p], y = sph[p + 1], z = sph[p + 2], r = sph[p + 3]; if (out(x, y, z, r, !flat)) continue; let l = 2;
      if (mode < 2) { const e = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2); if (r < e * 0.0016) continue; /* 不到一个多像素的碎件不画 */ if (mode === 1) l = e < LOD.a ? 1 : 2; else if (whole) { const was = lod[d], k = 1 + LOD.back; l = e < LOD.a * (was === 0 ? k : 1) ? 0 : e < LOD.b * (was <= 1 ? k : 1) ? 1 : 2; lod[d] = l; } else l = e < LOD.a ? 0 : e < LOD.b ? 1 : 2; } else if (r < 0.06) continue;
      const q = s * 6 + l * 2, c = rng[q + 1]; if (!c) continue; st[n] = rng[q] * bytes; ct[n] = c; ids[n++] = s; tri += c; sig = (sig * 31 + s + 1) % 9007199254;
    }
  } O[0] = tri; O[1] = sig + n / 1e4; return n;
}
function pickClear(S: Slots, cx: number, cy: number, cz: number, st: Int32Array, ct: Int32Array, ids: Uint32Array, bytes: number, O: Float64Array) {
  const { sph, on, clr, split, count } = S; let n = 0, tri = 0, sig = 1; for (let d = 0; d < count; d++) { const s0 = d * SLOTS, whole = !split[d]; for (let s = whole ? s0 : s0 + 1, b = whole ? s0 + 1 : s0 + 1 + PARTS; s < b; s++) { const c = clr[s * 2 + 1]; if (!c || !on[s]) continue; const p = s * 4, x = sph[p], y = sph[p + 1], z = sph[p + 2], r = sph[p + 3]; if (out(x, y, z, r, true) || r < 0.0016 * Math.sqrt((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2)) continue; st[n] = clr[s * 2] * bytes; ct[n] = c; ids[n++] = s; tri += c; sig = (sig * 31 + s + 1) % 9007199254; } } O[0] = tri; O[1] = sig + n / 1e4; return n;
}
