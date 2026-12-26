// 一次画完全城同材质构件的 BatchedMesh。three 自带的剔除每帧要遍历对象数组、逐个乘矩阵，几千块乘几个阴影级联就很慢；
// 这里用自己的扁平数组重写剔除，并把看不清的小块从阴影和远处剔掉。只依赖 0.188 的几个内部字段，升级 three 时要核对。
import * as THREE from 'three';
import { Rows, sendRows } from './texup';
import type { Dst, Shared } from '../load/geo';

/** 包围盒、包围球：直接扫数组。three 自己按索引逐点取，全城要三四秒 */
function bounds(g: THREE.BufferGeometry) {
  const p = g.attributes.position.array as Float32Array, b = g.boundingBox = new THREE.Box3(), s = g.boundingSphere = new THREE.Sphere(); let ax = 1e9, ay = 1e9, az = 1e9, bx = -1e9, by = -1e9, bz = -1e9, r = 0;
  for (let i = 0; i < p.length; i += 3) { const x = p[i], y = p[i + 1], z = p[i + 2]; if (x < ax) ax = x; if (x > bx) bx = x; if (y < ay) ay = y; if (y > by) by = y; if (z < az) az = z; if (z > bz) bz = z; } b.min.set(ax, ay, az); b.max.set(bx, by, bz); b.getCenter(s.center); const { x: cx, y: cy, z: cz } = s.center;
  for (let i = 0; i < p.length; i += 3) { const d = (p[i] - cx) ** 2 + (p[i + 1] - cy) ** 2 + (p[i + 2] - cz) ** 2; if (d > r) r = d; } s.radius = Math.sqrt(r);
}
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
  /** 合并绘制用的临时表：这一趟看得见的槽位和形状、每种形状几件、起点、最近的一件多远 */ private vs: Int32Array; private vg: Int32Array; private num = new Int32Array(1024); private pos = new Int32Array(1024); private dist = new Float32Array(1024); private list = new Int32Array(1024); /** 在用的槽位挨着排，和每个槽位排在第几 */ private on: Int32Array; private at: Int32Array;
  /** 正在显示的实例数 */ shown = 0; shadowMin = 0.2; /** 上次 stats 以来提交的绘制条数 */ draws = 0;
  constructor(max: number, verts: number, idx: number, mat: THREE.Material) {
    super(max, verts, idx, mat); this.sortObjects = false; this.perObjectFrustumCulled = true; this.frustumCulled = false; this.matrixAutoUpdate = false;
    this.geo = new Int32Array(max); this.vis = new Uint8Array(max); this.sph = new Float32Array(max * 4); this.inner._initColorsTexture(); this.on = new Int32Array(max); this.at = new Int32Array(max); this.vs = new Int32Array(max); this.vg = new Int32Array(max); this.many = new Int32Array(max); { const w = Math.ceil(Math.sqrt(max * 2)), t = new THREE.DataTexture(new Uint32Array(w * w), w, w, THREE.RedIntegerFormat, THREE.UnsignedIntType); t.needsUpdate = true; this.inner._indirectTexture.dispose(); this.inner._indirectTexture = t; } this.inner._colorsTexture.needsUpdate = true; const iw = 64, ih = Math.ceil(max / iw); this.instData = new Float32Array(iw * 4 * ih * 4); this.inst = new THREE.DataTexture(this.instData, iw * 4, ih, THREE.RGBAFormat, THREE.FloatType); this.inst.needsUpdate = true; this.mr = new Rows(this.inner._matricesTexture, this.inner._matricesTexture.image.width / 4); this.cr = new Rows(this.inner._colorsTexture, this.inner._colorsTexture.image.width); this.ir = new Rows(this.inst, iw);
  }
  /** 画布建好后调一次：之后贴图直传，支持的话把同形状的合成实例绘制 */
  useGpu(r: THREE.WebGLRenderer | null) { this.gpu = r; this.grouped = !!r && hook(r, this.inner._multiDrawCounts, this.many); }
  get inner() { return this as unknown as Inner; }
  /** 需要时扩容，再加几何 */
  /** 形状在打好的包里、主线程手上只有名字时，怎么给它分位置（view.ts 摆楼那一刻给） */ named: ((n: string, lod?: string) => number) | null = null;
  put(g: THREE.BufferGeometry, lod?: THREE.BufferGeometry | null) {
    const N = g as unknown as { packed?: string; at?: number }; if (N.packed) { if (N.at === undefined && !this.named) throw new Error('这个形状只有名字，过了分位置的时候：' + N.packed); return (N.at ??= this.named!(N.packed, (lod as unknown as { packed?: string } | null)?.packed)); }
    const i = this.inner, nv = i._nextVertexStart + g.attributes.position.count, ni = i._nextIndexStart + g.index!.count;
    if (nv > i._maxVertexCount || ni > i._maxIndexCount) this.setGeometrySize(Math.max(nv, Math.ceil(i._maxVertexCount * 1.5)), Math.max(ni, Math.ceil(i._maxIndexCount * 1.5)));
    if (!g.boundingSphere) bounds(g); const id = this.addGeometry(g); this.getBoundingSphereAt(id, S); this.gs[id * 4] = S.center.x; this.gs[id * 4 + 1] = S.center.y; this.gs[id * 4 + 2] = S.center.z; this.gs[id * 4 + 3] = S.radius;
    this.known(id, i._geometryInfo[id].start, g.index!.count); const l = lod ? this.put(lod) : id; this.far[id] = l; /* 先放完再写：放的时候可能换了更大的表，写到旧表上就丢了 */ return id;
  }
  /** 几何归载入线程填（src/load）：先把总缓冲按上限开好，有共享内存就开在共享内存上，线程直接往里写 */
  adopt(shared: boolean): Shared {
    const i = this.inner as unknown as Inner & { _geometryInitialized: boolean }, V = i._maxVertexCount, I = i._maxIndexCount, B = (n: number) => (shared ? new SharedArrayBuffer(n) : new ArrayBuffer(n)) as ArrayBuffer, g = this.geometry, A = <T extends THREE.TypedArray>(n: string, a: T, w: number, norm = false) => { g.setAttribute(n, new THREE.BufferAttribute(a, w, norm)); return a; };
    if (i._geometryInitialized) throw new Error('总缓冲已经开过了'); const o = { pos: A('position', new Float32Array(B(V * 12)), 3), nor: A('normal', new Int16Array(B(V * 8)), 4, true), uv: A('uv', new Float32Array(B(V * 8)), 2), uv1: A('uv1', new Float32Array(B(V * 8)), 2), col: A('color', new Uint8Array(B(V * 4)), 4, true), idx: new Uint32Array(B(I * 4)) }; g.setIndex(new THREE.BufferAttribute(o.idx, 1)); i._geometryInitialized = true; this.lent = shared; return o;
  }
  /** 载入线程正往总缓冲里写。这时候换一块更大的，线程写的就全丢在旧的那块里，楼会看不见：宁可当场报错 */ private lent = false;
  setGeometrySize(v: number, i: number) { if (this.lent) throw new Error('总缓冲开小了，载入到一半不能换'); return super.setGeometrySize(v, i); }
  /** 只占位置不填内容：给一个形状留 nv 个顶点、ni 个索引。包围球是打包时算好的 */
  room(nv: number, ni: number, s: ArrayLike<number>, at = 0) {
    const i = this.inner as unknown as Inner & { _geometryCount: number; _visibilityChanged: boolean }, id = i._geometryCount++, v = i._nextVertexStart, x = i._nextIndexStart; if (v + nv > i._maxVertexCount || x + ni > i._maxIndexCount) throw new Error('总缓冲不够放');
    (i._geometryInfo as unknown[]).push({ vertexStart: v, vertexCount: nv, reservedVertexCount: nv, indexStart: x, indexCount: ni, reservedIndexCount: ni, start: x, count: ni, boundingBox: null, boundingSphere: new THREE.Sphere(new THREE.Vector3(s[at], s[at + 1], s[at + 2]), s[at + 3]), active: true }); i._nextVertexStart = v + nv; i._nextIndexStart = x + ni; i._visibilityChanged = true;
    for (let k = 0; k < 4; k++) this.gs[id * 4 + k] = s[at + k]; this.known(id, x, ni); this.far[id] = id; return id;
  }
  /** 远处用哪个形状顶替 */ stand(id: number, lod: number) { this.far[id] = lod; }
  /** 够不够再放这么多 */ fits(nv: number, ni: number) { const i = this.inner; return i._nextVertexStart + nv <= i._maxVertexCount && i._nextIndexStart + ni <= i._maxIndexCount; }
  /** 没有共享内存：线程算好一整段，搬进来 */
  fill(d: Dst) { const g = this.geometry, S = (n: string, a: THREE.TypedArray, w: number) => (g.attributes[n].array as Float32Array).set(a as Float32Array, d.v0 * w); S('position', d.pos, 3); S('normal', d.nor, 4); S('uv', d.uv, 2); S('uv1', d.uv1, 2); S('color', d.col, 4); (g.index!.array as Uint32Array).set(d.idx, d.i0); }
  /** 都填完了、还没上传：没用到的尾巴不传显卡 */
  trim() { this.lent = false; const i = this.inner, g = this.geometry, V = i._maxVertexCount = i._nextVertexStart, I = i._maxIndexCount = i._nextIndexStart; if (!V) return; for (const [n, a] of Object.entries(g.attributes)) g.setAttribute(n, new THREE.BufferAttribute((a.array as Float32Array).subarray(0, V * a.itemSize), a.itemSize, a.normalized)); g.setIndex(new THREE.BufferAttribute((g.index!.array as Uint32Array).subarray(0, I), 1)); }
  private known(id: number, start: number, n: number) { if (id >= this.g0.length) { for (const k of ['g0', 'gn', 'far', 'num', 'pos', 'list'] as const) { const a = new Int32Array(id * 2); a.set(this[k]); this[k] = a; } this.dist = new Float32Array(id * 2); } this.g0[id] = start; this.gn[id] = n; }
  /** 借不到槽位的次数（那一块就不画了） */ miss = 0; private told = false; /** 一共多少槽位、最多同时用到多少 */ get slots() { return this.vis.length; } get peak() { return this.hw; }
  /** 借一个槽位；没有了返回 -1 */
  take(geo: number) { const s = this.free.pop() ?? (this.hw < this.vis.length ? this.hw++ : -1); if (s < 0) this.miss++; if (!this.told && this.hw > this.vis.length * 0.9) { this.told = true; console.warn(`${this.name} 的槽位用掉九成了（${this.hw} / ${this.vis.length}），满了以后新的块画不出来`); } if (s >= 0) { this.geo[s] = geo; this.vis[s] = 1; this.at[s] = this.shown; this.on[this.shown++] = s; } return s; }
  /** 原位位姿、断电时刻（没断电给 1e9）、挨过哪几下。只在换东西画、挨打、断电时写 */
  origin(s: number, p: ArrayLike<number>, i: number, off: number, hits: ArrayLike<number> | null, h: number, half?: ArrayLike<number>, hi = 0, w = 0, /** 跟着整栋往下坐：记在四元数的正负号上（转法不变） */ ride = false) { const d = this.instData, o = s * 16, g = p[i + 6] < 0 !== ride ? -1 : 1; for (let k = 0; k < 3; k++) d[o + k] = p[i + k]; d[o + 3] = off; for (let k = 0; k < 4; k++) { d[o + 4 + k] = p[i + 3 + k] * g; d[o + 8 + k] = hits ? hits[h + k] : -1; } for (let k = 0; k < 3; k++) d[o + 12 + k] = half ? half[hi + k] : 0; d[o + 15] = w; if (d[o + 7] === 0) d[o + 7] = ride ? -1e-9 : 1e-9; this.ir.mark(s); }
  drop(s: number) { if (s < 0 || !this.vis[s]) return; this.vis[s] = 0; this.free.push(s); const l = this.on[--this.shown], a = this.at[s]; this.on[a] = l; this.at[l] = a; }
  /** 写矩阵：位置、四元数、统一缩放 */
  place(s: number, x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number, k: number) { P8[0] = x; P8[1] = y; P8[2] = z; P8[3] = qx; P8[4] = qy; P8[5] = qz; P8[6] = qw; this.placeAt(s, P8, 0, k); }
  /** 同上，位姿从数组的第 i 格起读。每帧几百上千件时用这个：小数当参数传，脚本引擎每个都要在堆上装箱，一帧几十 KB 垃圾 */
  placeAt(s: number, p7: Float64Array, i: number, k: number) {
    const x = p7[i], y = p7[i + 1], z = p7[i + 2], qx = p7[i + 3], qy = p7[i + 4], qz = p7[i + 5], qw = p7[i + 6], m = this.inner._matricesTexture.image.data as unknown as Float32Array, o = s * 16, x2 = qx + qx, y2 = qy + qy, z2 = qz + qz, xx = qx * x2, xy = qx * y2, xz = qx * z2, yy = qy * y2, yz = qy * z2, zz = qz * z2, wx = qw * x2, wy = qw * y2, wz = qw * z2;
    m[o] = (1 - yy - zz) * k; m[o + 1] = (xy + wz) * k; m[o + 2] = (xz - wy) * k; m[o + 3] = 0; m[o + 4] = (xy - wz) * k; m[o + 5] = (1 - xx - zz) * k; m[o + 6] = (yz + wx) * k; m[o + 7] = 0; m[o + 8] = (xz + wy) * k; m[o + 9] = (yz - wx) * k; m[o + 10] = (1 - xx - yy) * k; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const g = this.geo[s] * 4, G = this.gs, cx = G[g], cy = G[g + 1], cz = G[g + 2], p = s * 4; this.sph[p] = m[o] * cx + m[o + 4] * cy + m[o + 8] * cz + x; this.sph[p + 1] = m[o + 1] * cx + m[o + 5] * cy + m[o + 9] * cz + y; this.sph[p + 2] = m[o + 2] * cx + m[o + 6] * cy + m[o + 10] * cz + z; this.sph[p + 3] = G[g + 3] * k; this.mr.mark(s);
  }
  /** 伤痕：焦黑、霜、积灰、余热，各 0..1。材质里约定存 1 减去它 */
  scar(s: number, burn: number, frost: number, dust: number, heat: number) { const c = this.inner._colorsTexture.image.data as unknown as Float32Array, i = s * 4; if (c[i] === 1 - burn && c[i + 1] === 1 - frost && c[i + 2] === 1 - dust && c[i + 3] === 1 - heat) return; c[i] = 1 - burn; c[i + 1] = 1 - frost; c[i + 2] = 1 - dust; c[i + 3] = 1 - heat; this.cr.mark(s); }
  /** 每帧画之前调一次：只上传动过的行 */
  upload() { this.ir.flush(this.gpu); this.cr.flush(this.gpu); this.mr.flush(this.gpu); }
  /** 覆盖 three 的内部方法：每个相机（主相机、各阴影级联）画之前调一次 */
  _updateDrawParameters(camera: THREE.Camera, geometry: THREE.BufferGeometry) {
    const i = this.inner, bytes = geometry.index!.array.BYTES_PER_ELEMENT, st = i._multiDrawStarts, ct = i._multiDrawCounts, ind = i._indirectTexture.image.data as unknown as Uint32Array, main = !this.eye || camera === this.eye || camera.uuid === this.eye.uuid;
    PV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); F.setFromProjectionMatrix(PV, camera.coordinateSystem, (camera as unknown as { reversedDepth?: boolean }).reversedDepth); for (let p = 0; p < 6; p++) { const q = F.planes[p]; PL[p * 4] = q.normal.x; PL[p * 4 + 1] = q.normal.y; PL[p * 4 + 2] = q.normal.z; PL[p * 4 + 3] = q.constant; }
    const ce = camera.matrixWorld.elements, ortho = (camera as THREE.OrthographicCamera).isOrthographicCamera === true; let n = 0;
    if (ortho) { const o = camera as THREE.OrthographicCamera; n = cullFlat(this.on, this.shown, this.sph, this.geo, this.far, this.num, this.vs, this.vg, this.list, Math.max(this.shadowMin, (o.right - o.left) / o.zoom * 0.0028), camera.userData.still ? this.instData : null); }
    else { const k = 0.0014 * Math.tan(((camera as THREE.PerspectiveCamera).fov ?? 60) * 0.00873) / 0.577; n = cullEye(this.on, this.shown, this.sph, this.geo, this.far, this.num, this.vs, this.vg, this.list, this.dist, ce[12], ce[13], ce[14], 1 / (k * k), main ? this.lodFar : 8); }
    const D = pack(this.grouped, ortho, n, OUT[0], this.list, this.dist, this.num, this.pos, this.g0, this.gn, this.vs, this.vg, st, ct, this.many, ind, bytes);
    this.draws += D; this.tris += OUT[1] / 3; i._multiDrawCount = D; if (n) sendRows(this.gpu, i._indirectTexture, 0, Math.ceil(OUT[2] / i._indirectTexture.image.width));
  }
}
// 下面三个只吃类型数组和数字：每帧跑八九遍、每遍几千件，写成独立的小函数，脚本引擎优化一次就一直快；
// 混在上面那个函数里时，换一种镜头就可能退回解释执行，见过一次卡 80 毫秒
const P8 = new Float64Array(8), PL = new Float64Array(24), /** 几种形状、几个索引、间接表用到哪 */ OUT = new Float64Array(3), KEY = new Float64Array(8192);
type I32 = Int32Array; type F32 = Float32Array;
/** 平行投影（太阳阴影、俯视高度图）：小件先剔，一律低面数 */
function cullFlat(on: I32, all: number, S: F32, geo: I32, far: I32, num: I32, vs: I32, vg: I32, list: I32, min: number, /** 给了就跳过正跟着整栋往下坐的（origin 里记的正负号） */ ride: F32 | null) {
  const a0 = PL[0], b0 = PL[1], c0 = PL[2], d0 = PL[3], a1 = PL[4], b1 = PL[5], c1 = PL[6], d1 = PL[7], a2 = PL[8], b2 = PL[9], c2 = PL[10], d2 = PL[11], a3 = PL[12], b3 = PL[13], c3 = PL[14], d3 = PL[15]; let n = 0, m = 0;
  for (let q = 0; q < all; q++) {
    const s = on[q], p = s * 4, r = S[p + 3]; if (r < min || ride && ride[s * 16 + 7] < 0) continue; const x = S[p], y = S[p + 1], z = S[p + 2];
    if (a0 * x + b0 * y + c0 * z + d0 < -r || a1 * x + b1 * y + c1 * z + d1 < -r || a2 * x + b2 * y + c2 * z + d2 < -r || a3 * x + b3 * y + c3 * z + d3 < -r) continue; const g = far[geo[s]]; vs[n] = s; vg[n++] = g; if (num[g]++ === 0) list[m++] = g;
  } OUT[0] = m; return n;
}
/** 透视：看不清的小件不画，远的换低面数，顺便记每种形状最近的一件多远 */
function cullEye(on: I32, all: number, S: F32, geo: I32, far: I32, num: I32, vs: I32, vg: I32, list: I32, near: F32, cx: number, cy: number, cz: number, kk: number, lf: number) {
  const a0 = PL[0], b0 = PL[1], c0 = PL[2], d0 = PL[3], a1 = PL[4], b1 = PL[5], c1 = PL[6], d1 = PL[7], a2 = PL[8], b2 = PL[9], c2 = PL[10], d2 = PL[11], a3 = PL[12], b3 = PL[13], c3 = PL[14], d3 = PL[15], a4 = PL[16], b4 = PL[17], c4 = PL[18], d4 = PL[19], a5 = PL[20], b5 = PL[21], c5 = PL[22], d5 = PL[23]; let n = 0, m = 0;
  for (let q = 0; q < all; q++) {
    const s = on[q], p = s * 4, x = S[p], y = S[p + 1], z = S[p + 2], r = S[p + 3]; if (a0 * x + b0 * y + c0 * z + d0 < -r || a1 * x + b1 * y + c1 * z + d1 < -r || a2 * x + b2 * y + c2 * z + d2 < -r || a3 * x + b3 * y + c3 * z + d3 < -r || a4 * x + b4 * y + c4 * z + d4 < -r || a5 * x + b5 * y + c5 * z + d5 < -r) continue;
    const dx = x - cx, dy = y - cy, dz = z - cz, e2 = dx * dx + dy * dy + dz * dz; if (r < 0.6 && r * r * kk < e2) continue; let g = geo[s]; if (e2 > (lf + r) * (lf + r)) g = far[g]; vs[n] = s; vg[n++] = g; if (num[g]++ === 0) { list[m++] = g; near[g] = e2; } else if (e2 < near[g]) near[g] = e2;
  } OUT[0] = m; return n;
}
/** 排成绘制命令。合并时近的形状先画，后面被挡住的像素就不用算了 */
function pack(grouped: boolean, ortho: boolean, n: number, m: number, list: I32, near: F32, num: I32, pos: I32, g0: I32, gn: I32, vs: I32, vg: I32, st: I32, ct: I32, many: I32, ind: Uint32Array, bytes: number) {
  let tri = 0, top = n; if (!grouped) { for (let k = 0; k < n; k++) { const g = vg[k]; st[k] = g0[g] * bytes; ct[k] = gn[g]; tri += gn[g]; ind[k] = vs[k]; num[g] = 0; } OUT[1] = tri; OUT[2] = top; return n; }
  if (!ortho && m <= KEY.length) { for (let d = 0; d < m; d++) KEY[d] = Math.floor(Math.min(near[list[d]], 1e6) * 16) * 65536 + list[d]; KEY.subarray(0, m).sort(); for (let d = 0; d < m; d++) list[d] = KEY[d] % 65536; }
  let b = m; for (let d = 0; d < m; d++) { const g = list[d], c = num[g]; st[d] = g0[g] * bytes; ct[d] = gn[g]; tri += gn[g] * c; many[d] = c; ind[d] = (b | 0x80000000) >>> 0; pos[g] = b; b += c; num[g] = 0; } for (let k = 0; k < n; k++) { const g = vg[k]; ind[pos[g]++] = vs[k]; } top = b; OUT[1] = tri; OUT[2] = top; return m;
}
