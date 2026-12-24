// 物理线程：收命令、按游戏时间补步、把活动体的位姿传回去。算不过来就降到 30Hz，再不行就让物理时间变慢，绝不堆积
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { K, type AssetDef, type FromWorker, type ToWorker } from './defs';
import { Sim } from './sim/sim';

let sim: Sim | null = null, target = 0, rew = false, det = false, h = 1 / 60, slow = 0, fast = 0, queued = false; const syncs: number[] = [];
const port = self as unknown as { postMessage(m: FromWorker, t?: Transferable[]): void; onmessage: ((e: MessageEvent<ToWorker>) => void) | null };
const chan = new MessageChannel(); chan.port1.onmessage = () => { queued = false; pump(); };
const later = () => { if (!queued) { queued = true; chan.port2.postMessage(0); } };
function send() { const s = sim!.snapshot(); port.postMessage(s, [s.buf, s.ops.buffer as ArrayBuffer]); }

function pump() {
  if (!sim) return; const s = sim;
  try {
    if (rew) { s.rewindTo(target); send(); }
    else if (det) { let n = 0; while (s.s.t < target - 1e-4 && n++ < 600) { s.advance(1 / 60); send(); } }
    else if (s.s.t < target - h * 0.5) {
      if (s.s.t < target - 0.12) s.s.t = target - 0.12; // 跟不上：跳过欠的时间，看着像慢动作，但不卡
      const ms = s.advance(h); send(); if (s.s.act.length > 60) { const want = s.s.act.length * (h < 0.02 ? 12 : 22) / Math.max(1, s.cost), B = s.s; B.budget += (Math.max(220, Math.min(B.maxBodies * 0.6, want)) - B.budget) * 0.02; }
      if (h < 0.02) { slow = ms > 14.5 ? slow + 1 : Math.max(0, slow - 0.5); if (slow > 8) { h = 1 / 30; slow = fast = 0; } } else { fast = ms < 8 ? fast + 1 : 0; if (fast > 45) { h = 1 / 60; fast = slow = 0; } }
      if (s.s.t < target - h * 0.5) later();
    }
  } catch (e) { port.postMessage({ k: 'error', msg: String((e as Error)?.stack ?? e) }); }
  for (const id of syncs.splice(0)) port.postMessage({ k: 'sync', id });
}
/** 第一次倒楼会撞上脚本和 wasm 的即时编译，单步要几百毫秒。加载时拿第一栋楼在另一个世界里先塌一遍再倒回去，把代码跑热 */
let warmed = false;
function warm(def: AssetDef) {
  if (warmed || !def.protos.some(p => p.kind === K.column)) return; warmed = true; const w = new Sim(RAPIER, 900, 3), t0 = performance.now(); w.push({ c: 'asset', id: 0, def }); w.push({ c: 'spawn', asset: 0, id: 0, base: 0, pos: [0, 0, 0], yaw: 0, fixed: false }); w.start(0);
  const b = w.s.blds[0], y = b.storeys[0].y * 0.6, hit = (z: number) => w.push({ c: 'damage', q: { shape: 'capsule', pos: [b.min[0], y, z], to: [b.max[0], y, z], radius: 1.6, amount: 12, kind: 'blast', impulse: 6 } });
  const go = (n: number) => { for (let i = 0; i < n && performance.now() - t0 < 4000; i++) { w.advance(1 / 60); w.give(w.snapshot().buf); } };
  hit(b.max[2]); go(4); hit((b.min[2] + b.max[2]) / 2); hit(b.min[2]); go(130); w.push({ c: 'field', id: 1, f: { type: 'attract', pos: [0, 8, b.max[2] + 6], radius: 16, strength: 30 } }); go(20); for (let t = w.s.t; t > 0.05; t -= 0.1) { w.rewindTo(t); w.give(w.snapshot().buf); } go(3); w.free();
}
const wait: ToWorker[] = [];
function on(m: ToWorker) {
  if (!sim) { if (m.k !== 'init') wait.push(m); return; }
  if (m.k === 'buf') sim.give(m.b);
  else if (m.k === 'frame') { sim.start(m.now); sim.s.eye[0] = m.eye[0]; sim.s.eye[1] = m.eye[1]; sim.s.eye[2] = m.eye[2]; target = m.now; rew = m.rewinding; det = m.det; try { for (const c of m.cmds) { if (c.c === 'asset') warm(c.def); sim.push(c); } } catch (e) { port.postMessage({ k: 'error', msg: String((e as Error)?.stack ?? e) }); } if (det) pump(); else later(); }
  else if (m.k === 'sync') { syncs.push(m.id); pump(); }
}
port.onmessage = async e => {
  if (e.data.k === 'init') { const m = e.data; await RAPIER.init(); sim = new Sim(RAPIER, m.maxBodies, m.seed); port.postMessage({ k: 'ready' }); for (const w of wait.splice(0)) on(w); } else on(e.data);
};
