// 一次画完全城同材质构件的 BatchedMesh。three 自带的剔除每帧要遍历对象数组、逐个乘矩阵，几千块乘几个阴影级联就很慢；
// 这里用自己的扁平数组重写剔除，并把看不清的小块从阴影和远处剔掉。只依赖 0.188 的几个内部字段，升级 three 时要核对。
import * as THREE from 'three';
import { Rows, sendRows } from './texup';

export interface Inner { _matricesTexture: THREE.DataTexture; _colorsTexture: THREE.DataTexture; _initColorsTexture(): void; _indirectTexture: THREE.DataTexture; _multiDrawStarts: Int32Array; _multiDrawCounts: Int32Array; _multiDrawCount: number; _geometryInfo: { start: number; count: number; boundingSphere: THREE.Sphere | null }[]; _maxVertexCount: number; _maxIndexCount: number; _nextVertexStart: number; _nextIndexStart: number }
/** 同一形状的几件合成一次实例绘制：几千件一趟要几千条绘制命令，显卡进程光转发就要好几毫秒，合完只剩几百条。
 *  间接表前 D 格放每条命令的起点（最高位置 1），后面按形状排好实例号；着色器里先查起点再加 gl_InstanceID。别处直接用 three 的 BatchedMesh 时最高位是 0，走原来的取法。 */
THREE.ShaderChunk.batching_pars_vertex = THREE.ShaderChunk.batching_pars_vertex.replace(/float getIndirectIndex\([\s\S]*?\n\t\}/, `float getIndirectIndex( const in int i ) {
		int size = textureSize( batchingIdTexture, 0 ).x; uint v = texelFetch( batchingIdTexture, ivec2( i % size, i / size ), 0 ).r;
		if ( ( v & 0x80000000u ) != 0u ) { int b = int( v & 0x7fffffffu ) + gl_InstanceID; v = texelFetch( batchingIdTexture, ivec2( b % size, b / size ), 0 ).r; }
		return float( v );
	}`);
interface MultiDraw { multiDrawElementsWEBGL(m: number, c: Int32Array, co: number, t: number, s: Int32Array, so: number, n: number): void; multiDrawElementsInstancedWEBGL(m: number, c: Int32Array, co: number, t: number, s: Int32Array, so: number, i: Int32Array, io: number, n: number): void; grouped?: Map<Int32Array, Int32Array> }
/** three 只会调不带实例数的那个；认出是我们的数组就换成带实例数的 */
export function hook(r: THREE.WebGLRenderer, counts: Int32Array, inst: Int32Array) {
  const x = r.getContext().getExtension('WEBGL_multi_draw') as MultiDraw | null; if (!x) return false; if (!x.grouped) { const G = x.grouped = new Map(), raw = x.multiDrawElementsWEBGL.bind(x); x.multiDrawElementsWEBGL = (m, c, co, t, s, so, n) => { const i = G.get(c); if (!i) { raw(m, c, co, t, s, so, n); return; } x.multiDrawElementsInstancedWEBGL(m, c, co, t, s, so, i, 0, n); let more = 0; for (let k = 0; k < n; k++) more += c[k] * (i[k] - 1); r.info.render.triangles += more / 3; }; } x.grouped!.set(counts, inst); return true;
}
const F = new THREE.Frustum(), PV = new THREE.Matrix4(), S = new THREE.Sphere();

export class PartBatch extends THREE.BatchedMesh {
  private geo: Int32Array; private vis: Uint8Array; private sph: Float32Array; private free: number[] = []; private hw = 0; private mr: Rows; private cr: Rows; private ir: Rows; private gs: number[] = []; /** 每个几何的起点、个数，和它的低面数替身（没有就是自己） */ private g0 = new Int32Array(1024); private gn = new Int32Array(1024); private far = new Int32Array(1024);
  /** 主镜头：它按距离换低面数，倒影更早换，阴影一律用低面数 */ eye: THREE.Camera | null = null; /** 替身从多远开始用（离包围球表面，米） */ lodFar = 22; /** 上次 stats 以来提交的三角形 */ tris = 0;
  /** 每实例四个纹素（见 skin.ts）：原位位置+断电时刻、原位朝向、挨过的四下、半边长（车是被砸瘪的那一点和深度） */ inst: THREE.DataTexture; private instData: Float32Array; /** 直接往显卡传贴图用；没给就走 three 的老路 */ gpu: THREE.WebGLRenderer | null = null; private many: Int32Array; private grouped = false;
  /** 合并绘制用的临时表：这一趟看得见的槽位和形状、每种形状几件、起点、最近的一件多远 */ private vs: Int32Array; private vg: Int32Array; private num = new Int32Array(1024); private pos = new Int32Array(1024); private dist = new Float32Array(1024); private list: number[] = []; /** 在用的槽位挨着排，和每个槽位排在第几 */ private on: Int32Array; private at: Int32Array;
  /** 正在显示的实例数 */ shown = 0; shadowMin = 0.2; /** 上次 stats 以来提交的绘制条数 */ draws = 0;
  constructor(max: number, verts: number, idx: number, mat: THREE.Material) {
    super(max, verts, idx, mat); this.sortObjects = false; this.perObjectFrustumCulled = true; this.frustumCulled = false; this.matrixAutoUpdate = false;
    this.geo = new Int32Array(max); this.vis = new Uint8Array(max); this.sph = new Float32Array(max * 4); this.inner._initColorsTexture(); this.on = new Int32Array(max); this.at = new Int32Array(max); this.vs = new Int32Array(max); this.vg = new Int32Array(max); this.many = new Int32Array(max); { const w = Math.ceil(Math.sqrt(max * 2)), t = new THREE.DataTexture(new Uint32Array(w * w), w, w, THREE.RedIntegerFormat, THREE.UnsignedIntType); t.needsUpdate = true; this.inner._indirectTexture.dispose(); this.inner._indirectTexture = t; } this.inner._colorsTexture.needsUpdate = true; const iw = 64, ih = Math.ceil(max / iw); this.instData = new Float32Array(iw * 4 * ih * 4); this.inst = new THREE.DataTexture(this.instData, iw * 4, ih, THREE.RGBAFormat, THREE.FloatType); this.inst.needsUpdate = true; this.mr = new Rows(this.inner._matricesTexture, this.inner._matricesTexture.image.width / 4); this.cr = new Rows(this.inner._colorsTexture, this.inner._colorsTexture.image.width); this.ir = new Rows(this.inst, iw);
  }
  /** 画布建好后调一次：之后贴图直传，支持的话把同形状的合成实例绘制 */
  useGpu(r: THREE.WebGLRenderer | null) { this.gpu = r; this.grouped = !!r && hook(r, this.inner._multiDrawCounts, this.many); }
  get inner() { return this as unknown as Inner; }
  /** 需要时扩容，再加几何 */
  put(g: THREE.BufferGeometry, lod?: THREE.BufferGeometry | null) {
    const i = this.inner, nv = i._nextVertexStart + g.attributes.position.count, ni = i._nextIndexStart + g.index!.count;
    if (nv > i._maxVertexCount || ni > i._maxIndexCount) this.setGeometrySize(Math.max(nv, Math.ceil(i._maxVertexCount * 1.5)), Math.max(ni, Math.ceil(i._maxIndexCount * 1.5)));
    const id = this.addGeometry(g); this.getBoundingSphereAt(id, S); this.gs[id * 4] = S.center.x; this.gs[id * 4 + 1] = S.center.y; this.gs[id * 4 + 2] = S.center.z; this.gs[id * 4 + 3] = S.radius;
    if (id >= this.g0.length) { for (const k of ['g0', 'gn', 'far', 'num', 'pos'] as const) { const a = new Int32Array(id * 2); a.set(this[k]); this[k] = a; } this.dist = new Float32Array(id * 2); } this.g0[id] = i._geometryInfo[id].start; this.gn[id] = g.index!.count; this.far[id] = lod ? this.put(lod) : id; return id;
  }
  /** 借一个槽位；没有了返回 -1 */
  take(geo: number) { const s = this.free.pop() ?? (this.hw < this.vis.length ? this.hw++ : -1); if (s >= 0) { this.geo[s] = geo; this.vis[s] = 1; this.at[s] = this.shown; this.on[this.shown++] = s; } return s; }
  /** 原位位姿、断电时刻（没断电给 1e9）、挨过哪几下。只在换东西画、挨打、断电时写 */
  origin(s: number, p: ArrayLike<number>, i: number, off: number, hits: ArrayLike<number> | null, h: number, half?: ArrayLike<number>, hi = 0, w = 0) { const d = this.instData, o = s * 16; for (let k = 0; k < 3; k++) d[o + k] = p[i + k]; d[o + 3] = off; for (let k = 0; k < 4; k++) { d[o + 4 + k] = p[i + 3 + k]; d[o + 8 + k] = hits ? hits[h + k] : -1; } for (let k = 0; k < 3; k++) d[o + 12 + k] = half ? half[hi + k] : 0; d[o + 15] = w; this.ir.mark(s); }
  drop(s: number) { if (s < 0 || !this.vis[s]) return; this.vis[s] = 0; this.free.push(s); const l = this.on[--this.shown], a = this.at[s]; this.on[a] = l; this.at[l] = a; }
  /** 写矩阵：位置、四元数、统一缩放 */
  place(s: number, x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number, k: number) {
    const m = this.inner._matricesTexture.image.data as unknown as Float32Array, o = s * 16, x2 = qx + qx, y2 = qy + qy, z2 = qz + qz, xx = qx * x2, xy = qx * y2, xz = qx * z2, yy = qy * y2, yz = qy * z2, zz = qz * z2, wx = qw * x2, wy = qw * y2, wz = qw * z2;
    m[o] = (1 - yy - zz) * k; m[o + 1] = (xy + wz) * k; m[o + 2] = (xz - wy) * k; m[o + 3] = 0; m[o + 4] = (xy - wz) * k; m[o + 5] = (1 - xx - zz) * k; m[o + 6] = (yz + wx) * k; m[o + 7] = 0; m[o + 8] = (xz + wy) * k; m[o + 9] = (yz - wx) * k; m[o + 10] = (1 - xx - yy) * k; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const g = this.geo[s] * 4, G = this.gs, cx = G[g], cy = G[g + 1], cz = G[g + 2], p = s * 4; this.sph[p] = m[o] * cx + m[o + 4] * cy + m[o + 8] * cz + x; this.sph[p + 1] = m[o + 1] * cx + m[o + 5] * cy + m[o + 9] * cz + y; this.sph[p + 2] = m[o + 2] * cx + m[o + 6] * cy + m[o + 10] * cz + z; this.sph[p + 3] = G[g + 3] * k; this.mr.mark(s);
  }
  /** 伤痕：焦黑、霜、积灰、余热，各 0..1。材质里约定存 1 减去它 */
  scar(s: number, burn: number, frost: number, dust: number, heat: number) { const c = this.inner._colorsTexture.image.data as unknown as Float32Array, i = s * 4; if (c[i] === 1 - burn && c[i + 1] === 1 - frost && c[i + 2] === 1 - dust && c[i + 3] === 1 - heat) return; c[i] = 1 - burn; c[i + 1] = 1 - frost; c[i + 2] = 1 - dust; c[i + 3] = 1 - heat; this.cr.mark(s); }
  /** 每帧画之前调一次：只上传动过的行 */
  upload() { this.ir.flush(this.gpu); this.cr.flush(this.gpu); this.mr.flush(this.gpu); }
  /** 覆盖 three 的内部方法：每个相机（主相机、各阴影级联）画之前调一次 */
  _updateDrawParameters(camera: THREE.Camera, geometry: THREE.BufferGeometry) {
    const i = this.inner, bytes = geometry.index!.array.BYTES_PER_ELEMENT, st = i._multiDrawStarts, ct = i._multiDrawCounts, ind = i._indirectTexture.image.data as unknown as Uint32Array, S4 = this.sph, g0 = this.g0, gn = this.gn, far = this.far, main = !this.eye || camera === this.eye || camera.uuid === this.eye.uuid, lf = main ? this.lodFar : 8, on = this.on, all = this.shown, geo = this.geo;
    PV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); F.setFromProjectionMatrix(PV, camera.coordinateSystem, (camera as unknown as { reversedDepth?: boolean }).reversedDepth); const P = F.planes, ortho = (camera as THREE.OrthographicCamera).isOrthographicCamera, ce = camera.matrixWorld.elements, cx = ce[12], cy = ce[13], cz = ce[14];
    const o = camera as THREE.OrthographicCamera, min = ortho ? Math.max(this.shadowMin, (o.right - o.left) / o.zoom * 0.0028) : 0, persp = camera as THREE.PerspectiveCamera, k = ortho ? 0 : 0.0014 * Math.tan((persp.fov ?? 60) * 0.00873) / 0.577; let n = 0, tri = 0; const { vs, vg, num, pos, dist: near, list, many } = this;
    const a0 = P[0].normal.x, b0 = P[0].normal.y, c0 = P[0].normal.z, d0 = P[0].constant, a1 = P[1].normal.x, b1 = P[1].normal.y, c1 = P[1].normal.z, d1 = P[1].constant, a2 = P[2].normal.x, b2 = P[2].normal.y, c2 = P[2].normal.z, d2 = P[2].constant, a3 = P[3].normal.x, b3 = P[3].normal.y, c3 = P[3].normal.z, d3 = P[3].constant, a4 = P[4].normal.x, b4 = P[4].normal.y, c4 = P[4].normal.z, d4 = P[4].constant, a5 = P[5].normal.x, b5 = P[5].normal.y, c5 = P[5].normal.z, d5 = P[5].constant;
    // 每帧要按八九个镜头各筛一遍，几千件乘下来是大头：两种镜头分开写，先做最便宜的判断
    if (ortho) for (let q = 0; q < all; q++) {
      const s = on[q], p = s * 4, r = S4[p + 3]; if (r < min) continue; const x = S4[p], y = S4[p + 1], z = S4[p + 2];
      if (a0 * x + b0 * y + c0 * z + d0 < -r || a1 * x + b1 * y + c1 * z + d1 < -r || a2 * x + b2 * y + c2 * z + d2 < -r || a3 * x + b3 * y + c3 * z + d3 < -r) continue; const g = far[geo[s]]; tri += gn[g]; vs[n] = s; vg[n++] = g; if (!num[g]++) list.push(g);
    } else { const kk = 1 / (k * k); for (let q = 0; q < all; q++) {
      const s = on[q], p = s * 4, x = S4[p], y = S4[p + 1], z = S4[p + 2], r = S4[p + 3]; if (a4 * x + b4 * y + c4 * z + d4 < -r || a5 * x + b5 * y + c5 * z + d5 < -r || a0 * x + b0 * y + c0 * z + d0 < -r || a1 * x + b1 * y + c1 * z + d1 < -r || a2 * x + b2 * y + c2 * z + d2 < -r || a3 * x + b3 * y + c3 * z + d3 < -r) continue;
      const dx = x - cx, dy = y - cy, dz = z - cz, e2 = dx * dx + dy * dy + dz * dz; if (r < 0.6 && r * r * kk < e2) continue; let g = geo[s]; if (e2 > (lf + r) * (lf + r)) g = far[g]; tri += gn[g]; vs[n] = s; vg[n++] = g; if (num[g]++) { if (e2 < near[g]) near[g] = e2; } else { near[g] = e2; list.push(g); }
    } }
    let D = 0, top = n; if (this.grouped) { // 近的形状先画，后面被挡住的像素就不用算了
      if (!ortho) list.sort((a, b) => near[a] - near[b]); D = list.length; let b = D; for (let d = 0; d < D; d++) { const g = list[d], c = num[g]; st[d] = g0[g] * bytes; ct[d] = gn[g]; many[d] = c; ind[d] = (b | 0x80000000) >>> 0; pos[g] = b; b += c; num[g] = 0; } for (let k = 0; k < n; k++) ind[pos[vg[k]]++] = vs[k]; top = b;
    } else { for (let k = 0; k < n; k++) { const g = vg[k]; st[k] = g0[g] * bytes; ct[k] = gn[g]; ind[k] = vs[k]; num[g] = 0; } D = n; } list.length = 0;
    this.draws += D; this.tris += tri / 3; i._multiDrawCount = D; if (n) sendRows(this.gpu, i._indirectTexture, 0, Math.ceil(top / i._indirectTexture.image.width));
  }
}
