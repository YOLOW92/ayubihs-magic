// 高频伤害：同一处一圈圈往外推、沿街推胶囊、整街区一下。报每次调用、每步的毫秒。要 A=zakkyo_a，另要 tower_a.json、zakkyo_b.json 在 /content/destr
declare const process: { env: Record<string, string | undefined> };
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { toDef, normalize } from '../asset';
import { Sim } from '../sim/sim';
import { applyDamage } from '../sim/damage';
import { View } from '../view';
import type { BuildingAsset, DamageQuery, V3 } from '../../core/contracts';
await RAPIER.init(); void process; const load = (n: string) => JSON.parse(readFileSync(n + '.json', 'utf8')) as BuildingAsset, names: [string, V3, number][] = [['zakkyo_a', [0, 0, -9], 0], ['zakkyo_b', [14, 0, -9], 0], ['zakkyo_a', [-16, 0, -9], 0], ['tower_a', [40, 0, -14], 0], ['tower_a', [0, 0, 30], 3.14]], assets = names.map(n => load(n[0]));
const count = (a: BuildingAsset) => a.pieces.reduce((s, p) => s + 1 + a.protos[p.p].chunks.length, 0), box = normalize(new THREE.BoxGeometry(1, 1, 1)), mat = new THREE.MeshBasicMaterial();
const world = () => { const sim = new Sim(RAPIER, 1400, 7), v = new View(new THREE.Scene(), mat, mat, new THREE.PerspectiveCamera()); let base = 0; names.forEach(([, p, y], i) => { const def = toDef(assets[i]); sim.push({ c: 'asset', id: i, def }); sim.push({ c: 'spawn', asset: i, id: i, base, pos: p, yaw: y, fixed: false }); const geo = new Map<string, THREE.BufferGeometry>(); for (const q of Object.values(assets[i].protos)) { geo.set(q.mesh, box); for (const c of q.chunks) geo.set(c.mesh, box); } v.add({ json: assets[i], def, geo }, i, p, y, false); base += count(assets[i]); }); sim.start(0); for (let i = 0; i < 30; i++) { sim.advance(1 / 60); sim.give(sim.snapshot().buf); } return { sim, v }; };
const go = (name: string, sec: number, at: (t: number, k: number) => DamageQuery | null) => {
  const { sim, v } = world(), A: number[] = [], S: number[] = [], H: number[] = [], C: number[] = []; for (let k = 0; k < sec * 60; k++) { const q = at(k / 60, k); if (q) { let t = performance.now(); v.hit(q, sim.s.t); H.push(performance.now() - t); t = performance.now(); sim.s.eps = 1e-6; if (q.radius > 7) sim.push({ c: 'damage', q }); else applyDamage(sim.s, q); sim.s.eps = 0; A.push(performance.now() - t); } S.push(sim.advance(1 / 60)); const n = sim.snapshot(); const t = performance.now(); v.age(sim.s.t); v.consume(n); v.pose(1); C.push(performance.now() - t); }
  const f = (L: number[]) => { const s = [...L].sort((a, b) => a - b); return `均 ${(L.reduce((a, b) => a + b, 0) / L.length).toFixed(2)} 最大 ${s[s.length - 1].toFixed(2)}`; }; let br = 0; for (let p = 0; p < sim.s.nParts; p++) if (sim.s.parent[p] < 0 && sim.s.owner[p] !== -1) br++; console.log(name.padEnd(16), `调用${A.length} | 物理线程每次 ${f(A)} | 主线程记伤痕每次 ${f(H)} | 主线程每帧收放 ${f(C)} | 物理每步 ${f(S)} | 离位 ${br} 动 ${sim.s.act.length} 日志 ${sim.s.jr.size}`);
};
const c: V3 = [0, 4, 0]; for (let r = 0; r < 2; r++) {
  go('每帧一圈 60 次', 3, t => (t < 1 ? { shape: 'sphere', pos: c, radius: 2 + 14 * t, amount: 0.3, kind: 'blast', impulse: 1 } : null));
  go('每帧一圈 重', 3, t => (t < 1 ? { shape: 'sphere', pos: c, radius: 2 + 8 * t, amount: 1.5, kind: 'blast', impulse: 3 } : null));
  go('寒潮每帧', 3, t => (t < 1.5 ? { shape: 'sphere', pos: c, radius: 2 + 10 * t, amount: 0.9, kind: 'frost', impulse: 0 } : null));
  go('沿街胶囊每帧', 3, t => (t < 1.5 ? { shape: 'capsule', pos: [-20 + 30 * t, 0.2, -3], to: [-18 + 30 * t, 0.2, -3], radius: 2.6, amount: 0.55, kind: 'quake', impulse: 5 } : null));
  go('火龙卷每帧', 3, t => (t < 3 ? { shape: 'capsule', pos: [-20 + 12 * t, 1, 1], to: [-20 + 12 * t, 20, 1], radius: 5, amount: 0.95, kind: 'heat', impulse: 0 } : null));
  go('一下 105 米', 1.5, (_t, k) => (k === 2 ? { shape: 'sphere', pos: c, radius: 105, amount: 0.5, kind: 'wind', impulse: 0 } : null));
  go('一下 36 米', 1.5, (_t, k) => (k === 2 ? { shape: 'sphere', pos: c, radius: 36, amount: 1.25, kind: 'quake', impulse: 9 } : null));
}
