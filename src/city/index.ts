// 街区总装：地面、近圈楼、天际线、可破坏物件摆放、供电、路灯、信号灯、环境动态
import * as THREE from 'three';
import type { Ctx, System, V3 } from '../core/contracts';
import { BASE, json } from './load';
import { hint } from '../load/tex';
import { buildGround } from './ground';
import { buildNear, hintNear, type Near } from './near';
import { buildFar, hintFar } from './far';
import { buildTrees } from './trees';
import { buildIslands } from './ambient';
import { buildPartyWalls } from './partywall';
import { buildWires, hook, type Hook, type Span } from './wires';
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
  hintNear(); hintFar(); hint(BASE + 'farline.png', true); const st1 = _.params.get('station') === '1'; for (const f of [...(st1 ? [] : ['mark.png', 'field.png', 'glow.png']), 'cover.png', 'farmask.png', 'leaf_c.webp', 'leaf_n.webp', 'bark.webp']) hint(BASE + f);
  let near: Near | null = null, tris = 0, placed: Placed[] = [], signals: ReturnType<typeof createSignals> | null = null, tick = 0, /** 物理全停了几帧：停够四十帧就不再去问位姿 */ quiet = 0, bad = 0, life: Awaited<ReturnType<typeof buildTrees>>['life'] | null = null, wires: ReturnType<typeof buildWires> = null, walls: ReturnType<typeof buildPartyWalls> | null = null, litter: ReturnType<typeof buildLitter> | null = null; const st = { trees: 0, near: 0, far: 0, ground: 0 }, P = new THREE.Vector3(), Q = new THREE.Quaternion(), D = new THREE.Vector3();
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
      initPower(ctx); const B = ctx.bus, C = ctx.params.get('station') === '1' ? await import('../station/clear') : null; C?.prune(layout); // 车站：没验收，网址带 station=1 才让位
      B.on('reset', () => { quiet = 0; for (const w of watch) w.deadAt = Infinity; for (const l of lamps) if (l.on) l.on.dead = Infinity; });
      const [g, n, f, place, boxes] = await Promise.all([buildGround(ctx, C), buildNear(ctx, C), buildFar(ctx), placeAll(ctx), json<{ boxes: number[][]; slots: Record<string, number[][]>; rest: Record<string, number[][]> }>(BASE + 'colliders.json')]);
      near = n; placed = all = place.placed; st.ground = g.tris; st.near = n.tris; st.far = f.tris;
      // 有正式资产的地块，把顶替的实楼藏掉
      const on = (s: string) => place.filled.has(s), full: Record<string, boolean> = { N: on('N'), SW: on('SW'), NE: on('NE'), NW: on('NW1') || on('NW2') }; for (const [k, ms] of n.slots) for (const m of ms) m.visible = m.name.startsWith('rest') ? !!full[k] : !full[k];
      // 静态楼的盒子；顶替楼露面的地块，它的盒子也要加上
      const solid = [...(C ? boxes.boxes.filter(b => !C.skip(b[0], b[2])) : boxes.boxes), ...Object.entries(boxes.slots).filter(([k]) => !full[k]).flatMap(([, b]) => b), ...Object.entries(boxes.rest).filter(([k]) => full[k]).flatMap(([, b]) => b)];
      ctx.destruction.addStatic?.(solid.map(b => ({ pos: [b[0], b[1], b[2]] as V3, half: [b[3], b[4], b[5]] as V3, yaw: b[6], mat: 'concrete' as const })));
      const T = layout.trees, shrubs = [...buildIslands(ctx, g.meta.islands, T), ...(C ? C.shrubs() : [])], tr = await buildTrees(ctx, T, shrubs); st.trees = tr.tris; life = tr.life; litter = buildLitter(ctx, T, layout.items.filter(q => !/^(car_|bus$|lamp|signal|cone)/.test(q.a)).map(q => ({ a: q.a, x: q.p[0], z: q.p[2] })), C?.indoor); st.ground += litter.tris;
      // 路灯：有资产就用资产标的光源，没有就按 7.4 米高、伸出 1.4 米估
      const at = (p: V3, yaw: number, l: V3): V3 => { const c = Math.cos(yaw), s = Math.sin(yaw); return [p[0] + l[0] * c + l[2] * s, p[1] + l[1], p[2] - l[0] * s + l[2] * c]; }; let i = 0;
      for (const it of layout.items) if (it.a === 'lamp') { const p = placed.find(q => q.item === it), L = p?.asset.lights?.[0]; lamp(ctx, at(it.p, it.yaw, L?.pos ?? [0, 7.4, 1.4]), L?.color ?? (i++ % 5 === 3 ? [0.93, 0.97, 1] : [1, 0.8, 0.56]), 190, 26, p ? watching(p) : null, { dir: [0, -1, 0], angle: 1.32 }); }
      // 资产自带的光源：楼上的招牌、贩卖机、落地灯箱
      for (const p of placed) if (!/^(lamp|signal|car_|bus|train)/.test(p.item.a)) { if (!p.asset.lights?.length || p.item.a === 'stand_sign' && Math.hypot(p.item.p[0] + 10, p.item.p[2] + 10) > 42) continue; const big = /^(zakkyo|tower|rail)/.test(p.item.a), w = big ? null : watching(p); for (const l of p.asset.lights ?? []) lamp(ctx, at(p.item.p, p.item.yaw, l.pos), l.color, l.intensity, l.range, w, { on: big && ctx.destruction.standing ? { id: p.id, at: l.pos, dead: Infinity } : null }); }
      // 近圈静态楼的竖招牌
      for (const q of g.meta.signs) if (!C?.skip(q[0], q[2])) if (!q[7] || !full[q[7]]) lamp(ctx, [q[0], q[1], q[2]], [q[3], q[4], q[5]], q[6], Math.min(16, 6 + Math.sqrt(q[6]) * 1.6), null);
      // 车：点着火的车大灯是朝前的一束，尾灯一小团红；公交和电车的车厢灯常亮
      for (const p of placed) if (/^(car_|bus$|train)/.test(p.item.a)) {
        const w = watching(p), y = p.item.yaw, car = !p.item.a.startsWith('train'); if (car && !p.item.lights) continue;
        // 左右一对并成一盏，格子灯总数要给法术留余地（渲染最多同时 192 盏）
        const L = p.asset.lights ?? [], pick = car ? [L.filter(l => l.intensity > 100), L.filter(l => l.intensity <= 10), L.filter(l => l.intensity > 10 && l.intensity <= 100)] : [L];
        for (const g of pick) { if (!g.length) continue; const head = g[0].intensity > 100, tail = car && !head && g[0].intensity <= 10, c: V3 = [0, 1, 2].map(k => g.reduce((s, l) => s + l.pos[k], 0) / g.length) as V3; if (tail) c[2] -= 0.3; /* 尾灯挪到车外、朝后照，不然整个车厢都是红的 */ lamp(ctx, at(p.item.p, y, c), g[0].color, head ? 170 : g[0].intensity * Math.min(g.length, 2), g[0].range, w, { car, ...(head ? { dir: [Math.sin(y), -0.07, Math.cos(y)] as V3, angle: 0.46 } : tail ? { dir: [-Math.sin(y), -0.35, -Math.cos(y)] as V3, angle: 1.1 } : {}) }); }
      }
      // 电线：电杆之间三根一组，挂线点由资产给（同号相连）；再从电杆往两旁的楼各拉几根进户线，街边那栋能拆的楼也拉
      const poles = placed.filter(p => p.item.wire).sort((a, b) => layout.items.indexOf(a.item) - layout.items.indexOf(b.item)), spans: Span[] = [], hk = (p: Placed, l: V3) => hook(p.id, p.asset, l, at(p.item.p, p.item.yaw, l)), wall = (p: V3) => hook(-1, null, p, p);
      if (poles.length) {
        const W = (poles[0].asset as { wires?: V3[] }).wires ?? [-0.6, 0, 0.6].map(z => [0, poles[0].asset.size[1] - 0.6, z] as V3), len = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        for (let k = 1; k < poles.length; k++) { const a = poles[k - 1], b = poles[k], d = Math.hypot(a.item.p[0] - b.item.p[0], a.item.p[2] - b.item.p[2]); if (d > 34) continue; const flip = Math.cos(a.item.yaw - b.item.yaw) < 0; W.forEach((w, j) => spans.push({ a: hk(a, w), b: hk(b, flip ? [w[0], w[1], -w[2]] : w), sag: d * (0.02 + (j % 3) * 0.003 + (w[1] < 8 ? 0.018 : 0)), r: w[1] < 8 ? 0.022 : 0.009, hot: w[1] >= 8 })); }
        const drop = (p: Placed, to: Hook, k: number) => { for (const [l, r, hot] of [[[0.13, 10.55, 0.3], 0.008, true], [[0, 6.71, -0.25], 0.013, false]] as [V3, number, boolean][]) { const a = hk(p, l), q = { ...to, home: [to.home[0], to.home[1] - (hot ? 0 : 0.35), to.home[2]] as V3, l: to.l.clone(), p: to.p.clone() }; if (!hot) { q.p.y -= 0.35; q.l.y -= 0.35; } spans.push({ a, b: q, sag: len(a.home, q.home) * (0.05 + 0.02 * k), r, hot }); } };
        const O = new THREE.Vector3(), V = new THREE.Vector3(); for (const p of poles) {
          const own = placed.filter(q => /^zakkyo/.test(q.item.a)).flatMap(q => [-1, 1].map(s => { const l: V3 = [s * (q.asset.size[0] / 2 - 0.5), 7.3, q.asset.size[2] / 2]; return { q, l, w: at(q.item.p, q.item.yaw, l) }; })).filter(c => len(c.w, [p.item.p[0], 7.3, p.item.p[2]]) < 17).sort((a, b) => len(a.w, p.item.p) - len(b.w, p.item.p))[0]; if (own) drop(p, hk(own.q, own.l), 0);
          let last = 99; const hits: { d: number; t: number; at: V3 }[] = []; for (let k = 0; k < 24; k++) { const t = k / 24 * Math.PI * 2; V.set(Math.cos(t), 0, Math.sin(t)); const h = ctx.destruction.raycast(O.set(p.item.p[0], 7.4, p.item.p[2]).addScaledVector(V, 0.8), V, 13); if (h?.kind === 'static' && h.distance > 2.5 && -h.normal.dot(V) > 0.5) hits.push({ d: h.distance, t, at: [h.point.x, 7.1 + (k % 3) * 0.3, h.point.z] }); }
          hits.sort((a, b) => a.d - b.d); for (const h of hits) { if (last !== 99 && Math.cos(h.t - last) > 0.2) continue; drop(p, wall(h.at), 1); if (last !== 99) break; last = h.t; }
        }
      }
      wires = buildWires(ctx, spans, poles.flatMap(p => { const k = p.asset.pieces.findIndex(q => q.p === 'trafo'); return k < 0 ? [] : [hk(p, p.asset.pieces[k].t)]; }));
      walls = buildPartyWalls(ctx, n, new Map(layout.buildings.flatMap(b => { const p = placed.find(q => q.item.a === b.a && q.item.yaw === b.yaw && q.asset.pieces.length > 200); return p ? [[b.slot, { x: p.item.p[0], z: p.item.p[2], h: p.asset.size[1] }] as [string, { x: number; z: number; h: number }]] : []; })));
      const sg = layout.items.filter(q => q.a === 'signal'), sw = new Map(placed.filter(p => p.item.a === 'signal').map(p => [p, watching(p)])); signals = createSignals(ctx, sg, placed, p => { const w = sw.get(p); return w ? { ok: alive(ctx, w) > 0.5, moved: w.moved, pos: w.pos, quat: w.quat } : null; });
      for (const w of watch) check(ctx, w); lights(ctx);
      queueMicrotask(() => { const game = (window as unknown as { __game?: { views?: Record<string, View> } }).__game; if (game) game.views = layout.views; });
    },
    update(ctx) {
      updatePower(ctx); tick++; if (ctx.destruction.settled() && !ctx.time.rewinding) { bad = 0; quiet++; } else if (++bad > 3 || ctx.time.rewinding) quiet = 0; /* 快照在路上时 settled 会闪一下假，连着几帧才算真动了 */ if (quiet < 40) for (let i = 0; i < watch.length; i++) { const w = watch[i]; if (w.moved || (tick + i) % 4 === 0) check(ctx, w); } if (quiet < 40) for (let i = tick % 12; i < lamps.length; i += 12) if (lamps[i].on) hung(ctx, lamps[i]); lights(ctx);
      signals?.update();
    },
    late() { life?.update(); wires?.update(quiet < 40); walls?.update(); litter?.update();
    },
    stats() { tris = st.near + st.far + st.trees + st.ground; return { tris, near: st.near, far: Math.round(st.far), trees: Math.round(st.trees), ground: st.ground, placed: placed.length, lamps: lamps.length, outages: outages(), ...life?.stats(), ...wires?.stats() }; },
  };
}
