// 破坏模块的门面：主线程只发命令、收变换。物理全在 Worker（worker.ts → sim/）
import * as THREE from 'three';
import type { Ctx, DamageQuery, Destruction, ForceField, GameEvents, MatKind, V3 } from '../core/contracts';
import { loadAsset } from './asset';
import { HIDDEN, MATS, PHYS, REST, SINGLE, type Cmd, type FromWorker, type Snap, type ToWorker } from './defs';
import { createGrit } from './grit';
import { createIndoor } from './indoor';
import { createRubble, type Rubble } from './rubble';
import { Query } from './query';
import { detail } from './skin';
import { View } from './view';
import { createRuin, on as ruinOn, POOL, preload, type Ruin } from './ruin';

const QT = new THREE.Quaternion(), QL = new THREE.Quaternion(), PL = new THREE.Vector3(), PP = new Float64Array(7), LOOK = new THREE.Vector3();
/** 物理线程可以比别的都早起来：它要编译，还要空塌几遍，是最长的一条线 */
let lit: Worker | null = null; export const spark = () => (lit ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));
export function create(ctx: Ctx): Destruction {
  const worker = spark(); const send = (m: ToWorker, t?: Transferable[]) => worker.postMessage(m, t ?? []);
  let ruin: Ruin | null = null, rise: Query['rise'] = null, pooled = false, view!: View, grit!: ReturnType<typeof createGrit>, indoor!: ReturnType<typeof createIndoor>, heap!: Rubble, q!: Query, cmds: Cmd[] = [], nInst = 0, nField = 0, nShot = 1000000, det = false, delay = 1 / 60, oldest = 0, settled = true, err = '', phys = '', syncId = 0, wasRew = false, trace: number[][] | null = null, lastStats: Record<string, number> = {}, underrun = 0, guessed = 0, mainMax = 0, mainSum = 0, mainN = 0, evSum = 0, evFrame = 0, evMax = 0, lift = 0, workMax = 0, warmed = false, asked = false, hotInfo = { per: 0, ms: 0 }; const nAsset = new Map<unknown, number>(), queue: Snap[] = [], syncs = new Map<number, () => void>(), fields = new Map<number, ForceField>(), nearP = new Map<string, number>(), ext = new Map<number, number>();
  /** 快照隔多久来一个（秒，平滑过）：弱机器一步要一两百毫秒，画面得多等一会儿，不然没有新位置可用就一顿一顿的 */ let gap = 0, came = 0;
  /** 整个街区：几何总缓冲一次开够，内容由载入线程填 */ const sc = ctx.params.get('scene'), full = !sc || /^(game|city)$/.test(sc);
  let taped: ((s: string) => void) | null = null; let hot!: () => void; const hotP = new Promise<void>(r => { hot = r; }); const mats = MATS as MatKind[];
  worker.onmessage = (e: MessageEvent<FromWorker>) => { const m = e.data; if (m.k === 'snap') { queue.push(m); const n = performance.now(), d = m.settled ? 0 : Math.min(0.5, (n - came) / 1000); came = n; gap += (d - gap) * (d > gap ? 0.2 : 0.06); } else if (m.k === 'ready') phys = m.phys; else if (m.k === 'warm') { hotInfo = m; hot(); } else if (m.k === 'sync') { syncs.get(m.id)?.(); syncs.delete(m.id); } else if (m.k === 'tape') { taped?.(m.text); taped = null; } else if (m.k === 'error') { if (!err) console.error('物理线程出错：' + m.msg); err = m.msg; } };
  worker.onerror = e => { err = e.message; console.error('物理线程起不来：' + e.message); hot(); for (const f of syncs.values()) f(); syncs.clear(); };
  send({ k: 'init', maxBodies: ctx.quality.maxBodies, seed: 7, log: ctx.params.has('test'), ruin: ruinOn, fast: (ctx.params.get('phys') ?? PHYS) === 'new', threads: +(ctx.params.get('threads') ?? 0) });
  // 预热和别的模块的加载并行：先拿第一栋楼去物理线程里塌几遍，摆楼的时候等它跑完
  void loadAsset(ctx.params.get('b') === 'testbuilding' ? 'testbuilding' : 'zakkyo_a', full).then(L => send({ k: 'warm', def: L.def }), () => hot());
  /** 按了重来、线程那边还没回话：在这之前的快照都是上一局的，只还缓冲，不派事件 */ let waiting = false;
  const eat = (s: Snap) => {
    if (waiting) { if (!s.reset) { send({ k: 'buf', b: s.buf }, [s.buf]); return; } waiting = false; }
    view.consume(s); ruin?.eat(s); send({ k: 'buf', b: s.buf }, [s.buf]); oldest = s.oldest; settled = s.settled; lastStats = s.stats; if (trace) trace.push([+s.t.toFixed(2), s.stats.active, s.stats.last_ms, s.stats.hz, s.stats.walked]); for (const [k, b] of s.ext) if (b < 0) ext.delete(k); else ext.set(k, b);
    if (!s.rew && !ctx.time.rewinding) { if (s.dep.length) heap.add(s.dep, s.t); const t0 = performance.now(); for (const v of s.ev) { if (v.k === 'collapse') ashes(v.e as unknown as GameEvents['collapse'], s.t); else if (v.k === 'impact' && v.e.mat === 'car') view.dent(v.e.pos as V3, v.e.energy as number, s.t); ctx.bus.emit(v.k, v.e as GameEvents[typeof v.k]); } const ms = performance.now() - t0; evFrame += ms; }
  };
  /** 开始塌的时候：附近的车和街道物件慢慢落一层灰。地上的灰由特效的粉尘潮铺，这里不再叠贴花（每个 4 米格只有 8 个位子） */
  const ashes = (e: GameEvents['collapse'], t: number) => { if (e.size[1] >= 4 && e.mass >= 60) view.ash(e.pos[0], e.pos[2], t + 0.8, Math.min(34, 10 + Math.max(e.size[0], e.size[2]) * 0.6 + e.size[1] * 0.5)); };
  const D: Destruction = {
    name: 'destruction',
    async init() { view = new View(ctx.render.scene, ctx.render.cityMaterial('opaque'), ctx.render.cityMaterial('glass'), ctx.render.camera, ctx.render.renderer, full); ruin = createRuin(ctx, view); q = new Query(view); q.rise = rise; heap = createRubble(ctx, (x, z) => q.land(x, z)); q.pile = (x, z) => heap.heap.fine(x, z); grit = createGrit(ctx, view, q); indoor = createIndoor(ctx, view, q); }, // 不等物理线程起来：发给它的话会先排着队，排练前再等
    async spawn(name, pos, yaw = 0, opts) {
      const id = nInst++, L = await loadAsset(name, full); let a = nAsset.get(L); if (a === undefined) { nAsset.set(L, a = nAsset.size); send({ k: 'frame', now: ctx.time.now, rewinding: false, det, eye: [0, 2, 0], cmds: [{ c: 'asset', id: a, def: L.def }] }); }
      const i = view.add(L, id, pos, yaw, !!opts?.static); q.index(i); ruin?.add(i); if (ruin && name !== POOL && i.nP > 200 && !pooled) { pooled = true; await D.spawn(POOL, [0, 0, 0], 0, { static: true }); } send({ k: 'frame', now: ctx.time.now, rewinding: false, det, eye: [0, 2, 0], cmds: [{ c: 'spawn', asset: a, id, base: i.base, pos, yaw, fixed: !!opts?.static }] }); if (!warmed && i.nP > 200 && (!full || name === 'zakkyo_a')) { /* 街区里谁先载好不一定，拿大楼空拆太慢，固定用这栋小楼 */ warmed = true; if (log) console.log('@空拆 ' + name); view.warm(i); grit.warm(); heap.warm(pos[0], pos[2]); } if (i.nP > 200) heap.ready(pos[0], pos[2], Math.max(15, Math.hypot(L.json.size[0], L.json.size[2]) / 2 + 4)); return id;
    },
    /** 几何都填进总缓冲了，可以画 */ filled: () => view.filled(), /** 物理线程自己那几遍空塌跑完了，可以排练 */ hot: () => { send({ k: 'hurry' }); return hotP; },
    /** 排练开始、结束。画面跟物理的间隔也放回去，不然头几秒画面要晚将近两百毫秒 */ drill(on: boolean) { send({ k: 'drill', on }); if (!on) { delay = 1 / 60; gap = 0; } },
    damage(d: DamageQuery) { if (ctx.time.rewinding) return; view.hit(d, ctx.time.now); cmds.push({ c: 'damage', q: { ...d, pos: [...d.pos], to: d.to && [...d.to], dir: d.dir && [...d.dir] } }); },
    addField(f) { const id = ++nField; fields.set(id, { ...f, pos: [...f.pos] }); cmds.push({ c: 'field', id, f: fields.get(id)! }); return id; },
    updateField(id, p) { const f = fields.get(id); if (!f) return; Object.assign(f, p); if (p.pos) f.pos = [...p.pos]; cmds.push({ c: 'field', id, f: { ...f } }); },
    removeField(id) { if (fields.delete(id)) cmds.push({ c: 'field', id, f: null }); },
    launch(o) { const e = ++nShot; cmds.push({ c: 'launch', ext: e, pos: [...o.pos], vel: [...o.vel], radius: o.radius, density: o.density, hit: o.onHitDamage }); return e; },
    drive(id, o) { if (o) view.rides.set(id, o); cmds.push({ c: 'drive', id, o }); }, driven: id => view.riding.has(id),
    bodyPos(id, out) { return D.bodyPose!(id, out, QT); },
    bodyPose(id, pos, quat) {
      if (id >= 1000000) { const b = ext.get(id); if (b === undefined) return false; const j = b * 8, n = view.now; pos.set(n[j], n[j + 1], n[j + 2]); quat.set(n[j + 3], n[j + 4], n[j + 5], n[j + 6]); return true; }
      const i = view.insts[id]; if (!i) return false; let p = i.main; if (view.owner[p] === HIDDEN) { const c0 = view.chunk0[p]; for (p = c0; p < c0 + view.chunkN[i.main] && view.owner[p] === HIDDEN; p++); if (p >= c0 + view.chunkN[i.main]) return false; }
      view.partPose(p, PP); PL.fromArray(view.loc, p * 7); QL.fromArray(view.loc, p * 7 + 3); quat.set(PP[3], PP[4], PP[5], PP[6]).multiply(QL.invert()); pos.copy(PL).negate().applyQuaternion(quat); pos.x += PP[0]; pos.y += PP[1]; pos.z += PP[2]; return true;
    },
    partPose(id, k, o) { const i = view.insts[id]; if (!i || k >= i.nParts) return false; const p = i.base + k, w = view.owner[p]; if (w === HIDDEN) return false; view.partPose(p, PP); for (let j = 0; j < 7; j++) o[j] = PP[j]; o[7] = w < 0 ? 1 : view.now[(w & ~SINGLE) * 8 + 7]; return true; },
    resting: p => view.owner[p] === REST,
    standing(id, at) {
      const n = view.insts[id]; if (!n) return false; const k = `${id}:${at[0].toFixed(1)},${at[1].toFixed(1)},${at[2].toFixed(1)}`; let p = nearP.get(k); if (p === undefined) { let bd = 1e9; p = n.base; for (let i = n.base; i < n.base + n.nP; i++) { const j = i * 7, h = i * 3, d = Math.max(0, Math.abs(view.loc[j] - at[0]) - view.half[h]) + Math.max(0, Math.abs(view.loc[j + 1] - at[1]) - view.half[h + 1]) + Math.max(0, Math.abs(view.loc[j + 2] - at[2]) - view.half[h + 2]); if (d < bd) { bd = d; p = i; } } nearP.set(k, p); } return view.owner[p] === REST;
    },
    raycast(o, d, max) { return q.cast(o, d, max); }, moveCapsule(p, d, r, h) { return q.move(p, d, r, h); }, groundHeight(x, z) { return q.height(x, z); },
    nearbyBodies(pos, radius, max) {
      const out: { pos: V3; vel: V3; size: number; mat: MatKind }[] = [], n = view.cen, dt = Math.max(1e-3, view.tB - view.tA); const one = (b: number) => { if (out.length >= max) return; const j = b * 3, L = view.parts[b]!; if ((n[j] - pos[0]) ** 2 + (n[j + 1] - pos[1]) ** 2 + (n[j + 2] - pos[2]) ** 2 > radius * radius) return; out.push({ pos: [n[j], n[j + 1], n[j + 2]], vel: view.speed(b, dt), size: view.rad[b], mat: mats[view.mat[L[0]]] }); };
      const cl = (v: number) => Math.max(0, Math.min(63, Math.floor(v / 4) + 32)); view.wide.forEach(one); for (let z = cl(pos[2] - radius), z1 = cl(pos[2] + radius); z <= z1; z++) for (let x = cl(pos[0] - radius), x1 = cl(pos[0] + radius); x <= x1; x++) view.grid[z * 64 + x]?.forEach(one); return out;
    },
    settled: () => settled && !cmds.length && !queue.length, sinking: () => view.sinking,
    /** 画面当帧就回到原样，不等线程；线程那边写回原样以后，车、贩卖机这些才重新交给它管 */
    reset() { cmds = [{ c: 'reset' }]; grit.clear(); heap.clear(); fields.clear(); ext.clear(); view.reset(); ruin?.reset(); view.tA = view.tB = ctx.time.now; oldest = ctx.time.now; settled = true; waiting = true; },
    get rewindDepth() { return Math.max(0, ctx.time.now - oldest); },
    setGround(g) { q.ground = g; send({ k: 'frame', now: ctx.time.now, rewinding: false, det, eye: [0, 2, 0], cmds: [{ c: 'ground', ...g }] }); },
    setRise(o) { rise = o; if (q) q.rise = o; }, // 法术可能比这边先建好
    addStatic(b) { q.addStatic(b); send({ k: 'frame', now: ctx.time.now, rewinding: false, det, eye: [0, 2, 0], cmds: [{ c: 'static', boxes: b }] }); },
    // 只有正在被 sync 推着走时才按固定步长；回到实时就恢复自适应
    sync() { asked = true; if (err && !queue.length) return Promise.resolve(); const id = ++syncId; return new Promise(r => { syncs.set(id, r); send({ k: 'sync', id }); }); },
    update(c) { const t0 = performance.now(); evFrame = 0; step(c); const ms = performance.now() - t0 - evFrame; evSum += evFrame; if (evFrame > evMax) evMax = evFrame; if (ms > mainMax) mainMax = ms; mainSum += ms; mainN++; if (lastStats.last_ms > workMax) workMax = lastStats.last_ms; },
    stats() {
      const s = lastStats, o = { ...s, /** 槽位：实体、玻璃各 最多用到/一共/借不到几次 */ slots: view.slots().map(k => `${k.used}/${k.max}/${k.miss}`).join(' ') as never, main_avg: +(mainSum / Math.max(1, mainN)).toFixed(2), main_max: +mainMax.toFixed(2), /** 本模块每帧各段：伤痕 石堆 碎石 收快照 摆放 零碎 */ seg: Array.from(seg, v => (v / Math.max(1, mainN)).toFixed(2)).join(' ') as never, /** 事件派给特效、声音等别的模块花的，不算本模块 */ ev_avg: +(evSum / Math.max(1, mainN)).toFixed(2), ev_max: +evMax.toFixed(2), work_max: +workMax.toFixed(1), delay_ms: +(delay * 1000).toFixed(1), /** 物理还没算出来：停着等的帧、顺着往前推的帧 */ underrun, guessed, warm_ms: hotInfo.ms, per_body: +hotInfo.per.toFixed(4), shown: view.batch.opaque.shown + view.batch.glass.shown, draws: Math.round((view.batch.opaque.draws + view.batch.glass.draws) / Math.max(1, mainN)), ktris: Math.round((view.batch.opaque.tris + view.batch.glass.tris) / 1000 / Math.max(1, mainN)), mverts: [view.batch.opaque, view.batch.glass].map(b => (b.inner._nextVertexStart / 1e6).toFixed(2) + '/' + (b.inner._nextIndexStart / 1e6).toFixed(2)).join(' ') as never, grit: grit.count(), heaps: heap.count(), depth_s: +D.rewindDepth.toFixed(1), settled: settled ? 1 : 0, phys: phys as never, parts: view.nParts, ...(ruin?.stats() ?? {}), ...(err ? { error: err } : {}) }; seg.fill(0); mainMax = mainSum = mainN = workMax = underrun = guessed = evSum = evMax = 0; view.batch.opaque.draws = view.batch.glass.draws = view.batch.opaque.tris = view.batch.glass.tris = 0; return o;
    },
  };
  /** 物理晚到时，画面最多顺着速度往前推多少秒 */ const AHEAD = 0.07;
  /** 测试时打印特别慢的帧花在哪 */
  const log = ctx.params.has('test'), mk = new Float64Array(8); let said = 0; const seg = new Float64Array(6);
  function step(c: Ctx) {
    const t = c.time, e = c.render.camera.position; mk[0] = performance.now(); det = asked; asked = false; c.render.camera.getWorldDirection(LOOK); send({ k: 'frame', now: t.now, rewinding: t.rewinding, det, cmds, eye: [e.x, e.y, e.z], look: [LOOK.x, LOOK.y, LOOK.z] }); if (cmds.length) cmds = [];
    view.age(t.now); if (t.frame % 6 === 0) view.lit(e.x, e.z); indoor.look(); indoor.light(t.now); mk[1] = performance.now(); heap.at(t.now); mk[2] = performance.now();
    if (!t.rewinding) grit.feed(heap.fresh); grit.at(t.now); if (heap.busy) lift = 60; if (lift > 0) { lift--; grit.seat(); } mk[3] = performance.now();
    if (t.rewinding !== wasRew) { wasRew = t.rewinding; if (wasRew) { fields.clear(); grit.stop(); } }
    if (t.rewinding) { while (queue.length) eat(queue.shift()!); view.pose(1); grit.ride(t.now); grit.upload(); return; } grit.topping(t.now);
    // 画面比物理晚一点点：晚多少按最近的到达情况自动定，保证前后两个快照都在手里
    const newest = queue.length ? queue[queue.length - 1].t : view.tB, lag = t.now - newest; if (det) delay = 1 / 60; else { const want = Math.min(Math.max(0.15, Math.min(0.3, 1.6 * gap)), Math.max(lag + 0.004, 0.018)); delay += (want - delay) * (want > delay ? 0.35 : 0.01); }
    const at = t.now - delay; let n = 0; while (queue.length && (waiting || view.tB < at - 1e-6 || queue[0].reset || queue[0].rew)) { eat(queue.shift()!); n++; } const starve = settled ? 0 : at - view.tB; if (starve > AHEAD) underrun++; else if (starve > 0.001) guessed++; mk[4] = performance.now();
    const w = view.tB - view.tA, ahead = starve > 0 && w > 0.004 ? Math.min(AHEAD, starve) : 0; view.pose(w > 1e-6 ? Math.max(0, Math.min(1 + ahead / w, (at - view.tA) / w)) : 1); if (ahead) view.shownAt = view.tB + ahead; mk[5] = performance.now(); grit.ride(t.now); grit.upload(); mk[6] = performance.now(); for (let k = 0; k < 6; k++) seg[k] += mk[k + 1] - mk[k]; seg[3] -= evFrame;
    if (log && mk[5] - mk[0] - evFrame > 12 && t.frame > 60 && said++ < 20) console.log(`@慢帧 ${t.now.toFixed(2)} 伤痕 石堆 碎石 收快照(${n}，其中事件 ${evFrame.toFixed(0)}) 摆放 = ${[1, 2, 3, 4, 5].map(k => (mk[k] - mk[k - 1]).toFixed(0)).join(' ')}`);
  }
  // 自动检查要看里面：每块离原位多远、归谁
  (window as unknown as Record<string, unknown>).__destr = { rehearse, detail, get view() { return view; }, THREE, get q() { return q; }, get heap() { return heap; }, send, get last() { return lastStats; }, /** 网址带 test 时：这一局每一步的上限、步长和命令，拿去 node 里重放（tape.ts） */ tape: () => new Promise<string>(r => { taped = r; send({ k: 'tape' }); }), /** 照着带子另走一局，回来的 bad 是第几步开始不同，-1 是全同 */ replay: (text: string) => new Promise<string>(r => { taped = r; send({ k: 'replay', text }); }), set trace(v: number[][] | null) { trace = v; }, get trace() { return trace; } };
  return D;
}
/** 加载收尾时把第一栋楼真塌一遍再重来：脚本、特效、声音、画面一起跑热。不做这个，低核数的机器上第一次塌楼会一顿一顿的。
 *  main.ts 在置 ready 之前加一行：await rehearse(ctx, game.step)。没有大楼的场景直接跳过 */
export async function rehearse(ctx: Ctx, step: (n: number, dt: number) => Promise<void>, frames = 100) {
  const v = (window as unknown as { __destr: { view: View } }).__destr.view, ok = (i: View['insts'][number] | undefined) => !!i && i.nP > 200 && !i.fixed && i.L.json.pieces.some(p => i.L.json.protos[p.p].kind === 'column'), n = v.insts.find(i => ok(i) && i.name === 'zakkyo_a') ?? v.insts.find(ok); if (!n) return false; const J = n.L.json; if (ctx.params.has('test')) console.log('@排练 塌 ' + n.name);
  J.pieces.forEach((p, i) => { if (J.protos[p.p].kind === 'column' && p.floor === 0) ctx.destruction.damage({ shape: 'sphere', pos: [...v.rest.subarray((n.base + i) * 7, (n.base + i) * 7 + 3)] as V3, radius: 0.7, amount: 30, kind: 'blast', impulse: 4 }); });
  ctx.spells?.warm?.(); /* 塌楼的同时把爆炎、引力、地裂也真放一遍 */ for (let k = 0; k < frames; k++) await step(1, 1 / 30); ctx.destruction.reset(); ctx.bus.emit('reset', {}); await step(3, 1 / 60); return true;
}
