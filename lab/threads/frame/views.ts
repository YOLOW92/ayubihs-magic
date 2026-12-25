// 主镜头和倒影两趟的剔除、面片排序：render() 一开头机位就定了，先发给线程，画到那一趟时来取。
// 取的时候拿当场的镜头参数和发出去的那份逐个数比，差一点都不用，当场重算，所以画面不会因为猜错机位而不同。
import * as THREE from 'three';
import { alloc, calc, type Job } from './calc';
import { cull, cullOne, K_, type CullOut, type CullShare, type CullView } from './cull';
import { sprites, I_, RN, DRAWN, STRIDE, type SprView } from './sprites';

const F = new THREE.Frustum(), PV = new THREE.Matrix4();
/** 镜头 → 剔除要的数：六个面、眼睛、小件门槛、换低面数的距离 */
export function fillEye(K: Float64Array, camera: THREE.Camera, lod: number, grouped: boolean, bytes: number) {
  PV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); F.setFromProjectionMatrix(PV, camera.coordinateSystem, (camera as unknown as { reversedDepth?: boolean }).reversedDepth); for (let p = 0; p < 6; p++) { const q = F.planes[p]; K[p * 4] = q.normal.x; K[p * 4 + 1] = q.normal.y; K[p * 4 + 2] = q.normal.z; K[p * 4 + 3] = q.constant; }
  const e = camera.matrixWorld.elements, ortho = (camera as THREE.OrthographicCamera).isOrthographicCamera === true, k = 0.0014 * Math.tan(((camera as THREE.PerspectiveCamera).fov ?? 60) * 0.00873) / 0.577; K[K_.EYE] = e[12]; K[K_.EYE + 1] = e[13]; K[K_.EYE + 2] = e[14]; K[K_.ORTHO] = ortho ? 1 : 0; K[K_.KK] = ortho ? 0 : 1 / (k * k); K[K_.LOD] = ortho ? 0 : lod; K[K_.GROUP] = grouped ? 1 : 0; K[K_.BYTES] = bytes;
}
export interface Lane { share: CullShare; rev: number; lodFar: number; lane: number; spare(): CullOut; fill(K: Float64Array, c: THREE.Camera): void; geometry: THREE.BufferGeometry }
type CullD = { S: [CullShare, CullShare]; V: CullView };
interface Look { name: string; job: Job<CullD> | null; V: CullView | null; K: Float64Array; /** 结果能用 */ good: boolean }
const looks: Look[] = ['cullMain', 'cullRefl'].map(name => ({ name, job: null, V: null, K: new Float64Array(K_.N), good: false })); let lanes: [Lane, Lane] | null = null, rev = -1;
/** 有现成的、当场算的（含阴影、俯视那几趟）各几次；面片同 */ export const hits = { cull: 0, cullOwn: 0, spr: 0, sprOwn: 0 }; if (typeof window !== 'undefined') (window as unknown as { __hits: unknown }).__hits = hits;
/** 破坏模块建好两个批次后登记 */ export function useLanes(a: Lane, b: Lane) { lanes = [a, b]; a.lane = 0; b.lane = 1; }
const collect = (l: Look) => { l.good = l.job!.take() !== 2; };
/** render() 开头：which 0 主镜头 1 倒影。lod 是换低面数的距离 */
export function askCull(which: 0 | 1, camera: THREE.Camera) {
  const c = calc(), l = looks[which]; if (!c.on || !lanes) return; const r = lanes[0].rev + lanes[1].rev; if (r !== rev) { rev = r; for (const q of looks) { if (q.job?.out) collect(q); q.good = false; q.V = null; } }
  if (l.job?.out) collect(l); if (l.job && !l.job.free) return;
  if (!l.V) { l.V = { K: alloc(Float64Array, K_.N), B: [lanes[0].spare(), lanes[1].spare()] }; const D: CullD = { S: [lanes[0].share, lanes[1].share], V: l.V }; if (l.job) l.job.bind(D); else l.job = c.add(l.name, cull, D); }
  fillEye(l.K, camera, which ? 8 : lanes[0].lodFar, true, lanes[0].geometry.index!.array.BYTES_PER_ELEMENT); lanes[0].fill(l.K, camera); lanes[1].fill(l.K, camera); if (l.good && same(l.V.K, l.K, 0, K_.N)) return; // 镜头没动、什么都没变，上回的还能用
  l.good = false; l.V.K.set(l.K); l.job!.send();
}
const same = (a: Float64Array, b: Float64Array, from: number, to: number) => { for (let i = from; i < to; i++) if (a[i] !== b[i]) return false; return true; };
/** 画某一趟、第 w 批时来问有没有现成的 */
export function ready(K: Float64Array, w: number): CullOut | null {
  for (const l of looks) { if (!l.V || !l.good && !l.job!.out || !same(l.K, K, 0, K_.SHOWN) || l.K[K_.SHOWN + w] !== K[K_.SHOWN + w] || l.K[K_.MIN + w] !== K[K_.MIN + w] || l.K[K_.VER + w] !== K[K_.VER + w]) continue; if (l.job!.out) collect(l); if (l.good) { hits.cull++; if (CHECK) check(l, w); return l.V.B[w]; } } hits.cullOwn++; return null;
}

/** ?calccheck=1：线程给的再当场算一遍比，差一个数就报错 */
const CHECK = typeof location !== 'undefined' && location.search.includes('calccheck'); let said = 0;
function check(l: Look, w: number) { const o = lanes![w].spare(); cullOne(lanes![w].share, l.K, w, o); const v = l.V!.B[w], D = o.O[0]; if (said > 30) return; for (const k of ['O', 'st', 'ct', 'many', 'ind'] as const) { const n = k === 'O' ? 4 : k === 'ind' ? o.O[3] : D; for (let i = 0; i < n; i++) if (v[k][i] !== o[k][i]) { said++; console.warn(`剔除对不上 ${l.name} 批${w} ${k}[${i}/${n}] 线程 ${v[k][i]} 当场 ${o[k][i]} O=${[...v.O]} / ${[...o.O]}`); return; } } }

const newSpr = (): SprView => ({ I: alloc(Float64Array, I_.SIZE), R: alloc(Float64Array, RN), out: alloc(Float32Array, DRAWN * STRIDE) });
type SprD = { data: Float32Array; V: SprView };
/** 面片：两趟各一件活，对不上就当场算进 mine */
export class SpriteLink {
  private mine = newSpr(); private V = [newSpr(), newSpr()]; private jobs: (Job<SprD> | null)[] = [null, null]; private I = new Float64Array(I_.SIZE); private run: () => void;
  constructor(private data: Float32Array) { this.run = sprites({ data, V: this.mine }); }
  private fill(I: Float64Array, cam: THREE.Camera, n: number, budget: number, main: boolean, frame: number) { const e = cam.matrixWorldInverse.elements, p = cam.projectionMatrix.elements, w = cam.matrixWorld.elements; for (let k = 0; k < 16; k++) { I[k] = e[k]; I[16 + k] = p[k]; } I[32] = w[12]; I[33] = w[13]; I[34] = w[14]; I[I_.N] = n; I[I_.BUDGET] = budget; I[I_.MAIN] = main ? 1 : 0; I[I_.FRAME] = frame; }
  ask(cam: THREE.Camera, n: number, budget: number, main: boolean, frame: number) { const c = calc(), k = main ? 0 : 1; if (!c.on || !n) return; const j = this.jobs[k] ??= c.add(k ? 'sprRefl' : 'sprMain', sprites, { data: this.data, V: this.V[k] }); if (j.out) j.take(); if (!j.free) return; this.fill(this.V[k].I, cam, n, budget, main, frame); j.send(); }
  get(cam: THREE.Camera, n: number, budget: number, main: boolean, frame: number): SprView {
    this.fill(this.I, cam, n, budget, main, frame); const k = main ? 0 : 1, j = this.jobs[k], V = this.V[k]; if (j?.out && same(V.I, this.I, 0, I_.SIZE) && j.take() !== 2) { hits.spr++; if (CHECK) { this.mine.I.set(this.I); this.run(); const M = this.mine; for (let i = 0; i < M.R[0] * STRIDE; i++) if (M.out[i] !== V.out[i] && said++ < 30) { console.warn(`面片对不上 ${k} [${i}] 线程 ${V.out[i]} 当场 ${M.out[i]} 张数 ${V.R[0]} ${M.R[0]}`); break; } } return V; } hits.sprOwn++; this.mine.I.set(this.I); this.run(); return this.mine;
  }
}
