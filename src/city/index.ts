// 街区总装：地面、近圈楼、天际线、可破坏物件摆放、供电、路灯、信号灯、环境动态
import * as THREE from 'three';
import type { Ctx, System, V3 } from '../core/contracts';
import { BASE, json } from './load';
import { buildGround } from './ground';
import { buildNear, type Near } from './near';
import { buildFar } from './far';
import { buildTrees } from './trees';
import { buildIslands, buildWires } from './ambient';
import { buildLitter } from './litter';
import { initPower, outages, powerAt, updatePower } from './power';
import { layout, placeAll, type Placed, type View } from './props';
import { createSignals } from './signals';
export { groundY } from './ground';
export { powerAt } from './power';
export { layout } from './props';
let all: Placed[] = [];
/** 摆好的物件清单：资产名、位置、物理编号 */
export const placedList = () => all;
interface Lamp { h: { pos: V3; intensity: number; dir?: V3 | null }; k: number; x: number; z: number; w: Watch | null; last: number; car: boolean; /** 物件局部坐标里的位置和朝向 */ lp: THREE.Vector3; ld: THREE.Vector3 | null; /** 楼上的灯：楼的编号、灯的资产坐标、哪一刻离了原位 */ on: { id: number; at: V3; dead: number } | null }
/** 盯着一件会被掀翻的东西。deadAt 是它没了的时刻，倒流回那之前又亮 */
interface Watch { id: number; home: THREE.Vector3; hq: THREE.Quaternion; pos: THREE.Vector3; quat: THREE.Quaternion; moved: boolean; wired: boolean; deadAt: number; seed: number; lamps: Lamp[] }
export function create(_: Ctx): System {
  let near: Near | null = null, tris = 0, placed: Placed[] = [], signals: ReturnType<typeof createSignals> | null = null, tick = 0, life: Awaited<ReturnType<typeof buildTrees>>['life'] | null = null; const st = { trees: 0, near: 0, far: 0, ground: 0 }, P = new THREE.Vector3(), Q = new THREE.Quaternion(), D = new THREE.Vector3();
  /** 常亮灯：交给灯光模块的格子灯。这里管供电、跟着物件走、断线前闪几下 */
  const lamps: Lamp[] = [], watch: Watch[] = [], hash = (n: number) => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };
  const watching = (p: Placed): Watch => { const y = p.item.yaw, w: Watch = { id: p.id, home: new THREE.Vector3(...p.item.p), hq: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), y), pos: new THREE.Vector3(...p.item.p), quat: new THREE.Quaternion(), moved: false, wired: !/^(car_|bus$|train)/.test(p.item.a), deadAt: Infinity, seed: hash(p.id + 0.37), lamps: [] }; w.quat.copy(w.hq); watch.push(w); return w; };
  /** 读一次位姿。动过的每帧跟，没动的几帧看一次。整件碎光了才算没了 */
  function check(ctx: Ctx, w: Watch) {
    const now = ctx.time.now, ok = ctx.destruction.bodyPose ? ctx.destruction.bodyPose(w.id, P, Q) : ctx.destruction.bodyPos(w.id, P) && !!Q.copy(w.hq);
    // 插电的东西被拖远、放倒，线就断了；车不管翻成什么样都亮着，直到整件碎光
    const off = !ok || w.wired && (P.distanceToSquared(w.home) > 0.64 || Math.abs(Q.dot(w.hq)) < 0.97);
    if (!ctx.time.rewinding) w.deadAt = off ? Math.min(w.deadAt, now) : Infinity; if (!ok) return;
    if (P.distanceToSquared(w.pos) < 1e-6 && Math.abs(Q.dot(w.quat)) > 0.999999) return;
    w.pos.copy(P); w.quat.copy(Q); w.moved = P.distanceToSquared(w.home) > 4e-4 || Math.abs(Q.dot(w.hq)) < 0.9999;
    for (const l of w.lamps) { D.copy(l.lp).applyQuaternion(Q).add(P); l.h.pos[0] = D.x; l.h.pos[1] = D.y; l.h.pos[2] = D.z; l.x = D.x; l.z = D.z; if (l.ld && l.h.dir) { D.copy(l.ld).applyQuaternion(Q); l.h.dir[0] = D.x; l.h.dir[1] = D.y; l.h.dir[2] = D.z; } }
  }
  /** 接线扯断后的亮度：路灯、灯箱离了原地就闪 0.3 到 0.6 秒再灭；车自带电瓶，翻过去灯还亮，扫着街面 */
  const alive = (ctx: Ctx, w: Watch) => flick(ctx.time.now - w.deadAt, ctx.time.now, w.seed);
  function flick(a: number, now: number, seed: number): number { if (a < 0) return 1; const len = 0.3 + 0.3 * seed; return a > len ? 0 : hash(Math.floor(now * 22) + seed * 91) > 0.4 + a / len * 0.35 ? 0.9 : 0.06; }
  /** 楼塌了，挂在上面的招牌灯、射灯跟着灭。一帧看十二分之一 */
  function hung(ctx: Ctx, l: Lamp) { const o = l.on!; if (ctx.time.rewinding) { if (o.dead > ctx.time.now) o.dead = Infinity; return; } if (ctx.destruction.standing!(o.id, o.at)) o.dead = Infinity; else if (o.dead === Infinity) o.dead = ctx.time.now; }
  function lights(ctx: Ctx) { const now = ctx.time.now, dark = outages() > 0; for (const l of lamps) { let v = l.k * (l.car || !dark ? 1 : powerAt(l.x, l.z, now)); if (l.w && l.w.deadAt !== Infinity) v *= flick(now - l.w.deadAt, now, l.w.seed); if (l.on && l.on.dead !== Infinity) v *= flick(now - l.on.dead, now, hash(l.x)); if (v !== l.last) { l.last = v; l.h.intensity = v; } } }
  function lamp(ctx: Ctx, pos: V3, color: V3, k: number, range: number, w: Watch | null, o: { dir?: V3; angle?: number; car?: boolean; on?: Lamp['on'] } = {}) {
    const h = ctx.lights.flash({ pos, color, intensity: k, range, duration: Infinity, dir: o.dir, angle: o.angle }) as Lamp['h'], q = w ? w.hq.clone().invert() : Q.identity().clone(), l: Lamp = { h, k, x: pos[0], z: pos[2], w, last: k, car: !!o.car, on: o.on ?? null, lp: new THREE.Vector3(...pos), ld: o.dir ? new THREE.Vector3(...o.dir).normalize().applyQuaternion(q) : null };
    if (w) { l.lp.sub(w.home).applyQuaternion(q); w.lamps.push(l); } lamps.push(l);
  }
  return {
    name: 'city',
    async init(ctx) {
      initPower(ctx); const B = ctx.bus;
      B.on('reset', () => { for (const w of watch) w.deadAt = Infinity; for (const l of lamps) if (l.on) l.on.dead = Infinity; });
      const [g, n, f, place, boxes] = await Promise.all([buildGround(ctx), buildNear(ctx), buildFar(ctx), placeAll(ctx), json<{ boxes: number[][]; slots: Record<string, number[][]>; rest: Record<string, number[][]> }>(BASE + 'colliders.json')]);
      near = n; placed = all = place.placed; st.ground = g.tris; st.near = n.tris; st.far = f.tris;
      // 有正式资产的地块，把顶替的实楼藏掉
      const on = (s: string) => place.filled.has(s), full: Record<string, boolean> = { N: on('N'), SW: on('SW'), NE: on('NE'), NW: on('NW1') || on('NW2') }; for (const [k, ms] of n.slots) for (const m of ms) m.visible = m.name.startsWith('rest') ? !!full[k] : !full[k];
      // 静态楼的盒子；顶替楼露面的地块，它的盒子也要加上
      const solid = [...boxes.boxes, ...Object.entries(boxes.slots).filter(([k]) => !full[k]).flatMap(([, b]) => b), ...Object.entries(boxes.rest).filter(([k]) => full[k]).flatMap(([, b]) => b)];
      ctx.destruction.addStatic?.(solid.map(b => ({ pos: [b[0], b[1], b[2]] as V3, half: [b[3], b[4], b[5]] as V3, yaw: b[6], mat: 'concrete' as const })));
      const T = layout.trees, shrubs = buildIslands(ctx, g.meta.islands, T), tr = await buildTrees(ctx, T, shrubs); st.trees = tr.tris; life = tr.life; st.ground += buildLitter(ctx, T, layout.items.filter(q => !/^(car_|bus$|lamp|signal|cone)/.test(q.a)).map(q => ({ a: q.a, x: q.p[0], z: q.p[2] }))).tris;
      // 路灯：有资产就用资产标的光源，没有就按 7.4 米高、伸出 1.4 米估
      const at = (p: V3, yaw: number, l: V3): V3 => { const c = Math.cos(yaw), s = Math.sin(yaw); return [p[0] + l[0] * c + l[2] * s, p[1] + l[1], p[2] - l[0] * s + l[2] * c]; }; let i = 0;
      for (const it of layout.items) if (it.a === 'lamp') { const p = placed.find(q => q.item === it), L = p?.asset.lights?.[0]; lamp(ctx, at(it.p, it.yaw, L?.pos ?? [0, 7.4, 1.4]), L?.color ?? (i++ % 5 === 3 ? [0.93, 0.97, 1] : [1, 0.8, 0.56]), 190, 26, p ? watching(p) : null, { dir: [0, -1, 0], angle: 1.32 }); }
      // 资产自带的光源：楼上的招牌、贩卖机、落地灯箱
      for (const p of placed) if (!/^(lamp|signal|car_|bus|train)/.test(p.item.a)) { if (p.item.a === 'stand_sign' && Math.hypot(p.item.p[0] + 10, p.item.p[2] + 10) > 42) continue; const big = /^(zakkyo|tower|rail)/.test(p.item.a), w = big ? null : watching(p); for (const l of p.asset.lights ?? []) lamp(ctx, at(p.item.p, p.item.yaw, l.pos), l.color, l.intensity, l.range, w, { on: big && ctx.destruction.standing ? { id: p.id, at: l.pos, dead: Infinity } : null }); }
      // 近圈静态楼的竖招牌
      for (const q of g.meta.signs) if (!q[7] || !full[q[7]]) lamp(ctx, [q[0], q[1], q[2]], [q[3], q[4], q[5]], q[6], Math.min(16, 6 + Math.sqrt(q[6]) * 1.6), null);
      // 车：点着火的车大灯是朝前的一束，尾灯一小团红；公交和电车的车厢灯常亮
      for (const p of placed) if (/^(car_|bus$|train)/.test(p.item.a)) {
        const w = watching(p), y = p.item.yaw, car = !p.item.a.startsWith('train'); if (car && !p.item.lights) continue;
        // 左右一对并成一盏，格子灯总数要给法术留余地（渲染最多同时 192 盏）
        const L = p.asset.lights ?? [], pick = car ? [L.filter(l => l.intensity > 100), L.filter(l => l.intensity <= 10), L.filter(l => l.intensity > 10 && l.intensity <= 100)] : [L];
        for (const g of pick) { if (!g.length) continue; const head = g[0].intensity > 100, tail = car && !head && g[0].intensity <= 10, c: V3 = [0, 1, 2].map(k => g.reduce((s, l) => s + l.pos[k], 0) / g.length) as V3; if (tail) c[2] -= 0.3; /* 尾灯挪到车外、朝后照，不然整个车厢都是红的 */ lamp(ctx, at(p.item.p, y, c), g[0].color, head ? 170 : g[0].intensity * Math.min(g.length, 2), g[0].range, w, { car, ...(head ? { dir: [Math.sin(y), -0.07, Math.cos(y)] as V3, angle: 0.46 } : tail ? { dir: [-Math.sin(y), -0.35, -Math.cos(y)] as V3, angle: 1.1 } : {}) }); }
      }
      // 电线：电杆之间，三根一组
      const poles = layout.items.filter(q => q.wire), hasPole = placed.find(p => p.item.a === 'utility_pole'), spans: { a: V3; b: V3; sag: number; r: number }[] = [];
      if (hasPole) { // 挂线点由资产给（同号相连），没有就按杆高估
        const W = (hasPole.asset as { wires?: V3[] }).wires ?? [-0.6, 0, 0.6].map(z => [0, hasPole.asset.size[1] - 0.6, z] as V3);
        for (let k = 1; k < poles.length; k++) { const a = poles[k - 1], b = poles[k], d = Math.hypot(a.p[0] - b.p[0], a.p[2] - b.p[2]); if (d > 34) continue; const flip = Math.cos(a.yaw - b.yaw) < 0; W.forEach((w, j) => spans.push({ a: at(a.p, a.yaw, w), b: at(b.p, b.yaw, flip ? [w[0], w[1], -w[2]] : w), sag: d * (0.02 + (j % 3) * 0.003 + (w[1] < 8 ? 0.018 : 0)), r: w[1] < 8 ? 0.022 : 0.009 })); }
      }
      buildWires(ctx, spans);
      const sg = layout.items.filter(q => q.a === 'signal'), sw = new Map(placed.filter(p => p.item.a === 'signal').map(p => [p, watching(p)])); signals = createSignals(ctx, sg, placed, p => { const w = sw.get(p); return w ? { ok: alive(ctx, w) > 0.5, moved: w.moved, pos: w.pos, quat: w.quat } : null; });
      for (const w of watch) check(ctx, w); lights(ctx);
      queueMicrotask(() => { const game = (window as unknown as { __game?: { views?: Record<string, View> } }).__game; if (game) game.views = layout.views; });
    },
    update(ctx) {
      updatePower(ctx); tick++; for (let i = 0; i < watch.length; i++) { const w = watch[i]; if (w.moved || (tick + i) % 4 === 0) check(ctx, w); } for (let i = tick % 12; i < lamps.length; i += 12) if (lamps[i].on) hung(ctx, lamps[i]); lights(ctx);
      signals?.update();
    },
    late() { life?.update();
    },
    stats() { tris = st.near + st.far + st.trees + st.ground; return { tris, near: st.near, far: Math.round(st.far), trees: Math.round(st.trees), ground: st.ground, placed: placed.length, lamps: lamps.length, outages: outages(), ...life?.stats() }; },
  };
}
