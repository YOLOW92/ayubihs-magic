// 主线程射线和角色移动的耗时，以及和暴力法结果一致
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { toDef, normalize, type Loaded } from '../asset';
import { Query } from '../query';
import { mulberry } from '../sim/math';
import { View } from '../view';
import { SINGLE, STRIDE } from '../defs';
import { real } from './harness';
import { testBuilding, testCar } from '../testAsset';
const load = (a: ReturnType<typeof testBuilding>['asset']) => { const geo = new Map<string, THREE.BufferGeometry>(); for (const p of Object.values(a.protos)) { geo.set(p.mesh, normalize(new THREE.BoxGeometry(...(p.half.map(h => 2 * h) as [number, number, number])))); for (const c of p.chunks) geo.set(c.mesh, normalize(new THREE.BoxGeometry(...(c.half.map(h => 2 * h) as [number, number, number])))); } return { json: a, def: toDef(a), geo } as Loaded; };
const B = load(real() ?? testBuilding().asset), C = load(testCar().asset), v = new View(new THREE.Scene(), new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial(), new THREE.PerspectiveCamera()), q = new Query(v), r = mulberry(4); let id = 0; for (const [x, z, y] of [[0, 0, 0], [30, 0, 1], [-30, 10, 2.2], [0, 40, 3]]) q.index(v.add(B, id++, [x, 0, z], y, false)); for (let i = 0; i < 120; i++) q.index(v.add(C, id++, [r() * 140 - 70, 0, r() * 140 - 70], r() * 6, false));
const o = new THREE.Vector3(), d = new THREE.Vector3(); const time = (name: string, n: number, f: () => void) => { for (let i = 0; i < 3000; i++) f(); const t = performance.now(); for (let i = 0; i < n; i++) f(); console.log(name, ((performance.now() - t) / n * 1000).toFixed(1), '微秒'); };
time('远射线 200 米', 5000, () => { o.set(r() * 80 - 40, 1.7, r() * 80 - 40); d.set(r() - 0.5, (r() - 0.4) * 0.3, r() - 0.5).normalize(); q.cast(o, d, 200); }); time('镜头短射线 4 米', 5000, () => { o.set(r() * 80 - 40, 1.7, r() * 80 - 40); d.set(r() - 0.5, r() * 0.3, r() - 0.5).normalize(); q.cast(o, d, 4); }); const p = new THREE.Vector3(0, 0, 12), m = new THREE.Vector3(); time('角色移动', 5000, () => { m.set((r() - 0.5) * 0.2, -0.03, (r() - 0.5) * 0.2); q.move(p, m, 0.3, 1.7); });
// 走进楼的墙应该被挡住；走上 0.2 米高的台阶应该上得去
const w = new THREE.Vector3(3, 0, B.def.size[2] / 2 + 2.5); for (let i = 0; i < 200; i++) q.move(w, m.set(0, -0.05, -0.05), 0.3, 1.7); console.log('撞墙后 z', w.z.toFixed(2), '楼正面', (B.def.size[2] / 2).toFixed(2)); q.addStatic([{ pos: [100, 0.1, 0], half: [2, 0.1, 2] }, { pos: [106, 0.4, 0], half: [2, 0.4, 2] }]); const s = new THREE.Vector3(96, 0, 0); let top = 0; for (let i = 0; i < 120; i++) { q.move(s, m.set(0.05, -0.05, 0), 0.3, 1.7); top = Math.max(top, s.y); } console.log('上台阶', top.toFixed(2), '停在 0.8 米高台前 x', s.x.toFixed(2));

// 动体进网格以后，射线结果要和把所有体都逐个查一遍的一样
{ const nB = 1500, buf = new Float32Array(nB * STRIDE), ops: number[] = []; for (let i = 0; i < nB; i++) { const o = i * STRIDE, a = r() * 6; buf[o] = i; buf[o + 1] = r() * 60 - 30; buf[o + 2] = r() * 6; buf[o + 3] = r() * 60 - 30; buf[o + 4] = Math.sin(a); buf[o + 7] = Math.cos(a); buf[o + 8] = 1; ops.push(i, i | SINGLE); }
  v.consume({ k: 'snap', t: 1, h: 1 / 60, n: nB, buf: buf.buffer as ArrayBuffer, ops: Int32Array.from(ops), ev: [], dep: [], ext: [], oldest: 0, rew: false, settled: false, reset: false, trem: [], stats: {} }); v.pose(1); const R: { o: THREE.Vector3; d: THREE.Vector3; t: number }[] = [];
  for (let i = 0; i < 4000; i++) { const O = new THREE.Vector3(r() * 80 - 40, r() * 5 + 0.3, r() * 80 - 40), d = new THREE.Vector3(r() - 0.5, (r() - 0.5) * 0.4, r() - 0.5).normalize(); R.push({ o: O, d, t: q.cast(O, d, i % 3 ? 120 : 5)?.distance ?? -1 }); } let k = 0; time('一千五百块废墟时的远射线', 3000, () => { const a = R[k++ % 4000]; q.cast(a.o, a.d, 120); }); time('一千五百块废墟时的角色移动', 3000, () => { q.move(p, m.set((r() - 0.5) * 0.1, -0.05, (r() - 0.5) * 0.1), 0.3, 1.7); });
  for (const G of v.grid) if (G) { v.wide.push(...G); G.length = 0; } let bad = 0; R.forEach((a, i) => { const t = q.cast(a.o, a.d, i % 3 ? 120 : 5)?.distance ?? -1; if (Math.abs(t - a.t) > 1e-6) bad++; }); time('不用网格时', 3000, () => { const a = R[k++ % 4000]; q.cast(a.o, a.d, 120); }); console.log(bad ? '不过：和逐个查的不一样 ' + bad : '通过：和逐个查的完全一样'); }
{ // 静态盒子进网格：和不进网格（全放到"另列"里）逐条比
  const S = Array.from({ length: 700 }, () => ({ pos: [r() * 220 - 110, r() * 10, r() * 220 - 110] as [number, number, number], half: [0.5 + r() * 6, 1 + r() * 10, 0.5 + r() * 6] as [number, number, number], yaw: r() * 3 })); q.addStatic(S); const R: { o: THREE.Vector3; d: THREE.Vector3; t: number }[] = []; for (let i = 0; i < 4000; i++) { const O = new THREE.Vector3(r() * 120 - 60, r() * 8 + 0.3, r() * 120 - 60), d = new THREE.Vector3(r() - 0.5, (r() - 0.5) * 0.4, r() - 0.5).normalize(); R.push({ o: O, d, t: q.cast(O, d, 150)?.distance ?? -1 }); }
  let k = 0; time('加七百个静态盒子的远射线', 3000, () => { const a = R[k++ % 4000]; q.cast(a.o, a.d, 150); }); const Q = q as unknown as { boxAt: unknown[]; boxFar: number[]; boxes: unknown[] }; Q.boxAt.fill(undefined); Q.boxFar = Q.boxes.map((_, i) => i); let bad = 0; for (const a of R) if (Math.abs((q.cast(a.o, a.d, 150)?.distance ?? -1) - a.t) > 1e-6) bad++; time('不用网格时', 3000, () => { const a = R[k++ % 4000]; q.cast(a.o, a.d, 150); }); console.log(bad ? '不过：盒子网格漏了 ' + bad : '通过：盒子网格和逐个查的一样'); }

{ // 架空电线不挡东西：从高处落到它底下的车顶，不会停在半空
  const read = readFileSync as unknown as (p: string, e: string) => string, dir = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.CITY;
  if (dir) { const J = JSON.parse(read(dir + '/rail_segment.json', 'utf8')), T = JSON.parse(read(dir + '/train_car.json', 'utf8')), V = new View(new THREE.Scene(), new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial(), new THREE.PerspectiveCamera()), Q = new Query(V), x = J.pieces.find((q: { p: string }) => q.p === 'wires').t[0]; Q.index(V.add(load(J), 0, [0, 0, 0], 0, false)); Q.index(V.add(load(T), 1, [x, 7.11, 0], 0, false));
    const f = new THREE.Vector3(x, 14, 0.4); for (let i = 0; i < 400; i++) Q.move(f, m.set(0, -0.05, 0), 0.3, 1.7); const roof = 7.11 + T.size[1]; console.log(Math.abs(f.y - roof) < 0.4 ? '通过' : '不过', '落到车顶，不停在电线上', f.y.toFixed(2), '车顶', roof.toFixed(2)); }
}
