// 一次画完全城同材质构件的 BatchedMesh。three 自带的剔除每帧要遍历对象数组、逐个乘矩阵，几千块乘几个阴影级联就很慢；
// 这里用自己的扁平数组重写剔除，并把看不清的小块从阴影和远处剔掉。只依赖 0.188 的几个内部字段，升级 three 时要核对。
import * as THREE from 'three';

interface Inner { _matricesTexture: THREE.DataTexture; _colorsTexture: THREE.DataTexture; _initColorsTexture(): void; _indirectTexture: THREE.DataTexture; _multiDrawStarts: Int32Array; _multiDrawCounts: Int32Array; _multiDrawCount: number; _geometryInfo: { start: number; count: number; boundingSphere: THREE.Sphere | null }[]; _maxVertexCount: number; _maxIndexCount: number; _nextVertexStart: number; _nextIndexStart: number }
const F = new THREE.Frustum(), PV = new THREE.Matrix4(), S = new THREE.Sphere();

export class PartBatch extends THREE.BatchedMesh {
  private geo: Int32Array; private vis: Uint8Array; private sph: Float32Array; private free: number[] = []; private hw = 0; private rows: Uint8Array; private rowLen: number; private gs: number[] = [];
  /** 每实例四个纹素（见 skin.ts）：原位位置+断电时刻、原位朝向、挨过的四下、备用 */ inst: THREE.DataTexture; private instData: Float32Array; private instRow = new Set<number>(); private iw: number;
  /** 正在显示的实例数 */ shown = 0; shadowMin = 0.2; /** 上次 stats 以来提交的绘制条数 */ draws = 0;
  constructor(max: number, verts: number, idx: number, mat: THREE.Material) {
    super(max, verts, idx, mat); this.sortObjects = false; this.perObjectFrustumCulled = true; this.frustumCulled = false; this.matrixAutoUpdate = false;
    this.geo = new Int32Array(max); this.vis = new Uint8Array(max); this.sph = new Float32Array(max * 4); this.inner._initColorsTexture(); this.iw = 64; const ih = Math.ceil(max / this.iw); this.instData = new Float32Array(this.iw * 4 * ih * 4); this.inst = new THREE.DataTexture(this.instData, this.iw * 4, ih, THREE.RGBAFormat, THREE.FloatType); this.inst.needsUpdate = true; const w = this.inner._matricesTexture.image.width; this.rowLen = w / 4; this.rows = new Uint8Array(Math.ceil(max / this.rowLen) + 1);
  }
  get inner() { return this as unknown as Inner; }
  /** 需要时扩容，再加几何 */
  put(g: THREE.BufferGeometry) {
    const i = this.inner, nv = i._nextVertexStart + g.attributes.position.count, ni = i._nextIndexStart + g.index!.count;
    if (nv > i._maxVertexCount || ni > i._maxIndexCount) this.setGeometrySize(Math.max(nv, Math.ceil(i._maxVertexCount * 1.5)), Math.max(ni, Math.ceil(i._maxIndexCount * 1.5)));
    const id = this.addGeometry(g); this.getBoundingSphereAt(id, S); this.gs[id * 4] = S.center.x; this.gs[id * 4 + 1] = S.center.y; this.gs[id * 4 + 2] = S.center.z; this.gs[id * 4 + 3] = S.radius; return id;
  }
  /** 借一个槽位；没有了返回 -1 */
  take(geo: number) { const s = this.free.pop() ?? (this.hw < this.vis.length ? this.hw++ : -1); if (s >= 0) { this.geo[s] = geo; this.vis[s] = 1; this.shown++; } return s; }
  /** 原位位姿、断电时刻（没断电给 1e9）、挨过哪几下。只在换东西画、挨打、断电时写 */
  origin(s: number, p: ArrayLike<number>, i: number, off: number, hits: ArrayLike<number> | null, h: number) { const d = this.instData, o = s * 16; for (let k = 0; k < 3; k++) d[o + k] = p[i + k]; d[o + 3] = off; for (let k = 0; k < 4; k++) { d[o + 4 + k] = p[i + 3 + k]; d[o + 8 + k] = hits ? hits[h + k] : -1; } this.instRow.add((s / this.iw) | 0); }
  drop(s: number) { if (s < 0 || !this.vis[s]) return; this.vis[s] = 0; this.free.push(s); this.shown--; }
  /** 写矩阵：位置、四元数、统一缩放 */
  place(s: number, x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number, k: number) {
    const m = this.inner._matricesTexture.image.data as unknown as Float32Array, o = s * 16, x2 = qx + qx, y2 = qy + qy, z2 = qz + qz, xx = qx * x2, xy = qx * y2, xz = qx * z2, yy = qy * y2, yz = qy * z2, zz = qz * z2, wx = qw * x2, wy = qw * y2, wz = qw * z2;
    m[o] = (1 - yy - zz) * k; m[o + 1] = (xy + wz) * k; m[o + 2] = (xz - wy) * k; m[o + 3] = 0; m[o + 4] = (xy - wz) * k; m[o + 5] = (1 - xx - zz) * k; m[o + 6] = (yz + wx) * k; m[o + 7] = 0; m[o + 8] = (xz + wy) * k; m[o + 9] = (yz - wx) * k; m[o + 10] = (1 - xx - yy) * k; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const g = this.geo[s] * 4, G = this.gs, cx = G[g], cy = G[g + 1], cz = G[g + 2], p = s * 4; this.sph[p] = m[o] * cx + m[o + 4] * cy + m[o + 8] * cz + x; this.sph[p + 1] = m[o + 1] * cx + m[o + 5] * cy + m[o + 9] * cz + y; this.sph[p + 2] = m[o + 2] * cx + m[o + 6] * cy + m[o + 10] * cz + z; this.sph[p + 3] = G[g + 3] * k; this.rows[(s / this.rowLen) | 0] = 1;
  }
  /** 伤痕：焦黑、霜、积灰、余热，各 0..1。材质里约定存 1 减去它 */
  scar(s: number, burn: number, frost: number, dust: number, heat: number) { const c = this.inner._colorsTexture.image.data as unknown as Float32Array, i = s * 4; if (c[i] === 1 - burn && c[i + 1] === 1 - frost && c[i + 2] === 1 - dust && c[i + 3] === 1 - heat) return; c[i] = 1 - burn; c[i + 1] = 1 - frost; c[i + 2] = 1 - dust; c[i + 3] = 1 - heat; this.inner._colorsTexture.needsUpdate = true; }
  /** 每帧画之前调一次：只上传动过的行 */
  upload() {
    if (this.instRow.size) { const T = this.inst, w = this.iw * 16; if (this.instRow.size < T.image.height * 0.5) for (const r of this.instRow) T.addUpdateRange(r * w, w); this.instRow.clear(); T.needsUpdate = true; }
    const t = this.inner._matricesTexture, w = t.image.width * 4; let n = 0; const used = Math.ceil(this.hw / this.rowLen); for (let r = 0; r < used; r++) n += this.rows[r]; if (!n) return;
    if (n < used * 0.6 || used < this.rows.length * 0.5) for (let r = 0; r < used; r++) if (this.rows[r]) t.addUpdateRange(r * w, w); this.rows.fill(0); t.needsUpdate = true;
  }
  /** 覆盖 three 的内部方法：每个相机（主相机、各阴影级联）画之前调一次 */
  _updateDrawParameters(camera: THREE.Camera, geometry: THREE.BufferGeometry) {
    const i = this.inner, bytes = geometry.index!.array.BYTES_PER_ELEMENT, st = i._multiDrawStarts, ct = i._multiDrawCounts, ind = i._indirectTexture.image.data as unknown as Uint32Array, info = i._geometryInfo, S4 = this.sph, vis = this.vis, geo = this.geo;
    PV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); F.setFromProjectionMatrix(PV, camera.coordinateSystem, (camera as unknown as { reversedDepth?: boolean }).reversedDepth); const P = F.planes, ortho = (camera as THREE.OrthographicCamera).isOrthographicCamera, ce = camera.matrixWorld.elements, cx = ce[12], cy = ce[13], cz = ce[14];
    const o = camera as THREE.OrthographicCamera, min = ortho ? Math.max(this.shadowMin, (o.right - o.left) / o.zoom * 0.0028) : 0, persp = camera as THREE.PerspectiveCamera, k = ortho ? 0 : 0.0011 * Math.tan((persp.fov ?? 60) * 0.00873) / 0.577; let n = 0;
    const a0 = P[0].normal.x, b0 = P[0].normal.y, c0 = P[0].normal.z, d0 = P[0].constant, a1 = P[1].normal.x, b1 = P[1].normal.y, c1 = P[1].normal.z, d1 = P[1].constant, a2 = P[2].normal.x, b2 = P[2].normal.y, c2 = P[2].normal.z, d2 = P[2].constant, a3 = P[3].normal.x, b3 = P[3].normal.y, c3 = P[3].normal.z, d3 = P[3].constant, a4 = P[4].normal.x, b4 = P[4].normal.y, c4 = P[4].normal.z, d4 = P[4].constant, a5 = P[5].normal.x, b5 = P[5].normal.y, c5 = P[5].normal.z, d5 = P[5].constant;
    for (let s = 0; s < this.hw; s++) {
      if (!vis[s]) continue; const p = s * 4, x = S4[p], y = S4[p + 1], z = S4[p + 2], r = S4[p + 3];
      if (a0 * x + b0 * y + c0 * z + d0 < -r || a1 * x + b1 * y + c1 * z + d1 < -r || a2 * x + b2 * y + c2 * z + d2 < -r || a3 * x + b3 * y + c3 * z + d3 < -r || a4 * x + b4 * y + c4 * z + d4 < -r || a5 * x + b5 * y + c5 * z + d5 < -r) continue;
      if (ortho) { if (r < min) continue; } else if (r < 0.6) { const dx = x - cx, dy = y - cy, dz = z - cz; if (r * r < (dx * dx + dy * dy + dz * dz) * k * k) continue; }
      const g = info[geo[s]]; st[n] = g.start * bytes; ct[n] = g.count; ind[n] = s; n++;
    }
    this.draws += n; i._multiDrawCount = n; i._indirectTexture.needsUpdate = true;
  }
}
