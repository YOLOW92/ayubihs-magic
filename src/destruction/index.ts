// 破坏模块的门面：主线程只发命令、收变换。物理全在 Worker（worker.ts → sim/）
import * as THREE from 'three';
import type { Ctx, DamageQuery, Destruction, ForceField, GameEvents, MatKind, V3 } from '../core/contracts';
import { loadAsset } from './asset';
import { HIDDEN, MATS, type Cmd, type FromWorker, type Snap, type ToWorker } from './defs';
import { createGrit } from './grit';
import { Query } from './query';
import { View } from './view';

const QT = new THREE.Quaternion(), QL = new THREE.Quaternion(), PL = new THREE.Vector3(), PP = new Float64Array(7);
export function create(ctx: Ctx): Destruction {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }); const send = (m: ToWorker, t?: Transferable[]) => worker.postMessage(m, t ?? []);
  let view!: View, grit!: ReturnType<typeof createGrit>, q!: Query, cmds: Cmd[] = [], nInst = 0, nField = 0, nShot = 1000000, det = false, delay = 1 / 60, oldest = 0, settled = true, err = '', syncId = 0, wasRew = false, lastStats: Record<string, number> = {}, underrun = 0, mainMax = 0, mainSum = 0, mainN = 0, workMax = 0, warmed = false, asked = false; const nAsset = new Map<unknown, number>(), queue: Snap[] = [], syncs = new Map<number, () => void>(), fields = new Map<number, ForceField>(), ext = new Map<number, number>();
  let ready!: () => void; const up = new Promise<void>(r => { ready = r; }); const mats = MATS as MatKind[];
  worker.onmessage = (e: MessageEvent<FromWorker>) => { const m = e.data; if (m.k === 'snap') queue.push(m); else if (m.k === 'ready') ready(); else if (m.k === 'sync') { syncs.get(m.id)?.(); syncs.delete(m.id); } else if (m.k === 'error') { if (!err) console.error('物理线程出错：' + m.msg); err = m.msg; } };
  worker.onerror = e => { err = e.message; console.error('物理线程起不来：' + e.message); ready(); for (const f of syncs.values()) f(); syncs.clear(); };
  send({ k: 'init', maxBodies: ctx.quality.maxBodies, seed: 7 });
  const eat = (s: Snap) => {
    view.consume(s); send({ k: 'buf', b: s.buf }, [s.buf]); oldest = s.oldest; settled = s.settled; lastStats = s.stats; for (const [k, b] of s.ext) if (b < 0) ext.delete(k); else ext.set(k, b);
    if (!s.rew && !ctx.time.rewinding) for (const v of s.ev) ctx.bus.emit(v.k, v.e as GameEvents[typeof v.k]);
  };
  const D: Destruction = {
    name: 'destruction',
    async init() { view = new View(ctx.render.scene, ctx.render.cityMaterial('opaque'), ctx.render.cityMaterial('glass')); q = new Query(view); grit = createGrit(ctx, view, q); await up; },
    async spawn(name, pos, yaw = 0, opts) {
      const L = await loadAsset(name), id = nInst++; let a = nAsset.get(L); if (a === undefined) { nAsset.set(L, a = nAsset.size); send({ k: 'frame', now: ctx.time.now, rewinding: false, det, eye: [0, 2, 0], cmds: [{ c: 'asset', id: a, def: L.def }] }); }
      const i = view.add(L, id, pos, yaw, !!opts?.static); q.index(i); send({ k: 'frame', now: ctx.time.now, rewinding: false, det, eye: [0, 2, 0], cmds: [{ c: 'spawn', asset: a, id, base: i.base, pos, yaw, fixed: !!opts?.static }] }); if (!warmed && i.nP > 200) { warmed = true; view.warm(i); grit.warm(); } return id;
    },
    damage(d: DamageQuery) { if (ctx.time.rewinding) return; view.hit(d, ctx.time.now); cmds.push({ c: 'damage', q: { ...d, pos: [...d.pos], to: d.to && [...d.to], dir: d.dir && [...d.dir] } }); },
    addField(f) { const id = ++nField; fields.set(id, { ...f, pos: [...f.pos] }); cmds.push({ c: 'field', id, f: fields.get(id)! }); return id; },
    updateField(id, p) { const f = fields.get(id); if (!f) return; Object.assign(f, p); if (p.pos) f.pos = [...p.pos]; cmds.push({ c: 'field', id, f: { ...f } }); },
    removeField(id) { if (fields.delete(id)) cmds.push({ c: 'field', id, f: null }); },
    launch(o) { const e = ++nShot; cmds.push({ c: 'launch', ext: e, pos: [...o.pos], vel: [...o.vel], radius: o.radius, density: o.density, hit: o.onHitDamage }); return e; },
    bodyPos(id, out) { return D.bodyPose!(id, out, QT); },
    bodyPose(id, pos, quat) {
      if (id >= 1000000) { const b = ext.get(id); if (b === undefined) return false; const j = b * 8, n = view.now; pos.set(n[j], n[j + 1], n[j + 2]); quat.set(n[j + 3], n[j + 4], n[j + 5], n[j + 6]); return true; }
      const i = view.insts[id]; if (!i) return false; let p = i.main; if (view.owner[p] === HIDDEN) { const c0 = view.chunk0[p]; for (p = c0; p < c0 + view.chunkN[i.main] && view.owner[p] === HIDDEN; p++); if (p >= c0 + view.chunkN[i.main]) return false; }
      view.partPose(p, PP); PL.fromArray(view.loc, p * 7); QL.fromArray(view.loc, p * 7 + 3); quat.set(PP[3], PP[4], PP[5], PP[6]).multiply(QL.invert()); pos.copy(PL).negate().applyQuaternion(quat); pos.x += PP[0]; pos.y += PP[1]; pos.z += PP[2]; return true;
    },
    raycast(o, d, max) { return q.cast(o, d, max); }, moveCapsule(p, d, r, h) { return q.move(p, d, r, h); }, groundHeight(x, z) { return q.height(x, z); },
    nearbyBodies(pos, radius, max) {
      const out: { pos: V3; vel: V3; size: number; mat: MatKind }[] = [], n = view.now, dt = Math.max(1e-3, view.tB - view.tA); for (const b of view.live) { if (out.length >= max) break; const j = b * 8, L = view.parts[b]!; if ((n[j] - pos[0]) ** 2 + (n[j + 1] - pos[1]) ** 2 + (n[j + 2] - pos[2]) ** 2 > radius * radius) continue; out.push({ pos: [n[j], n[j + 1], n[j + 2]], vel: [0, 1, 2].map(k => (view.b[j + k] - view.a[j + k]) / dt) as V3, size: view.rad[b], mat: mats[view.mat[L[0]]] }); } return out;
    },
    settled: () => settled && !cmds.length && !queue.length,
    reset() { cmds = [{ c: 'reset' }]; grit.clear(); fields.clear(); ext.clear(); },
    get rewindDepth() { return Math.max(0, ctx.time.now - oldest); },
    setGround(g) { q.ground = g; send({ k: 'frame', now: ctx.time.now, rewinding: false, det, eye: [0, 2, 0], cmds: [{ c: 'ground', ...g }] }); },
    addStatic(b) { q.addStatic(b); send({ k: 'frame', now: ctx.time.now, rewinding: false, det, eye: [0, 2, 0], cmds: [{ c: 'static', boxes: b }] }); },
    // 只有正在被 sync 推着走时才按固定步长；回到实时就恢复自适应
    sync() { asked = true; if (err && !queue.length) return Promise.resolve(); const id = ++syncId; return new Promise(r => { syncs.set(id, r); send({ k: 'sync', id }); }); },
    update(c) { const t0 = performance.now(); step(c); const ms = performance.now() - t0; if (ms > mainMax) mainMax = ms; mainSum += ms; mainN++; if (lastStats.last_ms > workMax) workMax = lastStats.last_ms; },
    stats() {
      const s = lastStats, o = { ...s, main_avg: +(mainSum / Math.max(1, mainN)).toFixed(2), main_max: +mainMax.toFixed(2), work_max: +workMax.toFixed(1), delay_ms: +(delay * 1000).toFixed(1), underrun, shown: view.batch.opaque.shown + view.batch.glass.shown, draws: Math.round((view.batch.opaque.draws + view.batch.glass.draws) / Math.max(1, mainN)), grit: grit.count(), depth_s: +D.rewindDepth.toFixed(1), settled: settled ? 1 : 0, parts: view.nParts, ...(err ? { error: err } : {}) }; mainMax = mainSum = mainN = workMax = underrun = 0; view.batch.opaque.draws = view.batch.glass.draws = 0; return o;
    },
  };
  function step(c: Ctx) {
      det = asked; asked = false; const t = c.time, e = c.render.camera.position; send({ k: 'frame', now: t.now, rewinding: t.rewinding, det, cmds, eye: [e.x, e.y, e.z] }); if (cmds.length) cmds = []; view.age(t.now); grit.at(t.now);
      if (t.rewinding !== wasRew) { wasRew = t.rewinding; if (wasRew) fields.clear(); }
      if (t.rewinding) { while (queue.length) eat(queue.shift()!); view.pose(1); return; }
      // 画面比物理晚一点点：晚多少按最近的到达情况自动定，保证前后两个快照都在手里
      const newest = queue.length ? queue[queue.length - 1].t : view.tB, lag = t.now - newest; if (det) delay = 1 / 60; else { const want = Math.min(0.12, Math.max(lag + 0.004, 0.018)); delay += (want - delay) * (want > delay ? 0.35 : 0.01); }
      const at = t.now - delay; while (queue.length && (view.tB < at - 1e-6 || queue[0].reset || queue[0].rew)) eat(queue.shift()!); if (view.tB < at - 0.001 && !settled) underrun++;
      const w = view.tB - view.tA; view.pose(w > 1e-6 ? Math.max(0, Math.min(1, (at - view.tA) / w)) : 1);
  }
  // 自动检查要看里面：每块离原位多远、归谁
  (window as unknown as Record<string, unknown>).__destr = { get view() { return view; }, THREE, get q() { return q; }, send };
  return D;
}
