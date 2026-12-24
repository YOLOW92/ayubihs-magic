// 街区总装：地面、近圈楼、天际线、可破坏物件摆放、供电、路灯、信号灯、环境动态
import * as THREE from 'three';
import type { Ctx, System, V3 } from '../core/contracts';
import { BASE, json } from './load';
import { buildGround } from './ground';
import { buildNear, type Near } from './near';
import { buildFar } from './far';
import { buildTrees } from './trees';
import { buildIslands, buildLitter, buildWires } from './ambient';
import { initPower, outages, powerAt, updatePower } from './power';
import { layout, placeAll, type Placed, type View } from './props';
import { createSignals } from './signals';
export { groundY } from './ground';
export { powerAt } from './power';
export { layout } from './props';
let all: Placed[] = [];
/** 摆好的物件清单：资产名、位置、物理编号 */
export const placedList = () => all;
interface Watch { id: number; at: V3; home: V3 | null; moved: boolean; deadAt: number; alive: boolean }
export function create(_: Ctx): System {
  let near: Near | null = null, tris = 0, placed: Placed[] = [], signals: ReturnType<typeof createSignals> | null = null, tick = 0; const tmp = new THREE.Vector3(), st = { trees: 0, near: 0, far: 0, ground: 0 };
  /** 常亮灯：交给灯光模块的格子灯，这里只按供电和"还在不在原地"改亮度 */
  const lamps: { h: { intensity: number }; k: number; x: number; z: number; w: Watch | null; last: number; car: boolean }[] = [], watch: Watch[] = [];
  const watching = (p: Placed): Watch => { const w: Watch = { id: p.id, at: p.item.p, home: null, moved: false, deadAt: Infinity, alive: true }; watch.push(w); return w; };
  /** 物件被掀走以后，跟着它的光就灭。位置读得到就按位移判断；读不到时按爆炸、地裂、坍塌波及到的时刻，倒流回那之前又亮 */
  function check(ctx: Ctx, w: Watch) {
    if (ctx.destruction.bodyPos(w.id, tmp) && (w.home || Math.hypot(tmp.x - w.at[0], tmp.z - w.at[2]) < 1.5)) { w.home ??= [tmp.x, tmp.y, tmp.z]; w.moved = Math.hypot(tmp.x - w.home[0], tmp.y - w.home[1], tmp.z - w.home[2]) > 0.4; }
    if (!ctx.time.rewinding && w.deadAt > ctx.time.now + 1e-3) w.deadAt = Infinity; w.alive = !w.moved && ctx.time.now < w.deadAt;
  }
  function hit(ctx: Ctx, near: (x: number, z: number) => boolean) { if (!ctx.time.rewinding) for (const w of watch) if (w.deadAt === Infinity && near(w.at[0], w.at[2])) w.deadAt = ctx.time.now + 0.05; }
  function lights(ctx: Ctx) { const now = ctx.time.now, dark = outages() > 0; for (const l of lamps) { const v = l.w && !l.w.alive ? 0 : l.k * (l.car || !dark ? 1 : powerAt(l.x, l.z, now)); if (v !== l.last) { l.last = v; l.h.intensity = v; } } }
  function lamp(ctx: Ctx, pos: V3, color: V3, k: number, range: number, w: Watch | null, o: { dir?: V3; angle?: number; car?: boolean } = {}) { lamps.push({ h: ctx.lights.flash({ pos, color, intensity: k, range, duration: Infinity, dir: o.dir, angle: o.angle }), k, x: pos[0], z: pos[2], w, last: k, car: !!o.car }); }
  return {
    name: 'city',
    async init(ctx) {
      initPower(ctx); const B = ctx.bus;
      B.on('explosion', e => hit(ctx, (x, z) => Math.hypot(x - e.pos[0], z - e.pos[2]) < e.radius * 0.6));
      B.on('quake', e => { const l = Math.hypot(e.dir[0], e.dir[2]) || 1, dx = e.dir[0] / l, dz = e.dir[2] / l; hit(ctx, (x, z) => { const a = x - e.pos[0], b = z - e.pos[2], t = a * dx + b * dz; return t > 0 && t < e.length && Math.abs(a * dz - b * dx) < 2.2; }); });
      B.on('collapse', e => hit(ctx, (x, z) => Math.abs(x - e.pos[0]) < e.size[0] / 2 + 2 && Math.abs(z - e.pos[2]) < e.size[2] / 2 + 2));
      B.on('reset', () => { for (const w of watch) { w.deadAt = Infinity; w.home = null; w.moved = false; } });
      const [g, n, f, place, boxes] = await Promise.all([buildGround(ctx), buildNear(ctx), buildFar(ctx), placeAll(ctx), json<{ boxes: number[][] }>(BASE + 'colliders.json')]);
      near = n; placed = all = place.placed; st.ground = g.tris; st.near = n.tris; st.far = f.tris;
      // 有正式资产的地块，把顶替的实楼藏掉
      const on = (s: string) => place.filled.has(s), full: Record<string, boolean> = { N: on('N'), SW: on('SW'), NE: on('NE') || on('NE2'), NW: on('NW1') || on('NW2') }; for (const [k, ms] of n.slots) for (const m of ms) m.visible = !full[k];
      ctx.destruction.addStatic?.(boxes.boxes.map(b => ({ pos: [b[0], b[1], b[2]] as V3, half: [b[3], b[4], b[5]] as V3, yaw: b[6], mat: 'concrete' as const })));
      const T = layout.trees, shrubs = buildIslands(ctx, g.meta.islands, T), tr = await buildTrees(ctx, T, shrubs); st.trees = tr.tris; buildLitter(ctx, tr.leafMap, T);
      // 路灯：有资产就用资产标的光源，没有就按 7.4 米高、伸出 1.4 米估
      const at = (p: V3, yaw: number, l: V3): V3 => { const c = Math.cos(yaw), s = Math.sin(yaw); return [p[0] + l[0] * c + l[2] * s, p[1] + l[1], p[2] - l[0] * s + l[2] * c]; }; let i = 0;
      for (const it of layout.items) if (it.a === 'lamp') { const p = placed.find(q => q.item === it), L = p?.asset.lights?.[0]; lamp(ctx, at(it.p, it.yaw, L?.pos ?? [0, 7.4, 1.4]), L?.color ?? (i++ % 5 === 3 ? [0.93, 0.97, 1] : [1, 0.8, 0.56]), 190, 26, p ? watching(p) : null, { dir: [0, -1, 0], angle: 1.32 }); }
      // 资产自带的光源：楼上的招牌、贩卖机、落地灯箱
      for (const p of placed) if (!/^(lamp|signal|car_|bus|train)/.test(p.item.a)) { if (p.item.a === 'stand_sign' && Math.hypot(p.item.p[0] + 10, p.item.p[2] + 10) > 42) continue; const w = /^(zakkyo|tower|rail)/.test(p.item.a) ? null : watching(p); for (const l of p.asset.lights ?? []) lamp(ctx, at(p.item.p, p.item.yaw, l.pos), l.color, l.intensity, l.range, w); }
      // 近圈静态楼的竖招牌
      for (const q of g.meta.signs) lamp(ctx, [q[0], q[1], q[2]], [q[3], q[4], q[5]], q[6], Math.min(16, 6 + Math.sqrt(q[6]) * 1.6), null);
      // 车：点着火的车大灯是朝前的一束，尾灯一小团红；公交和电车的车厢灯常亮
      for (const p of placed) if (/^(car_|bus$|train)/.test(p.item.a)) {
        const w = watching(p), y = p.item.yaw, car = !p.item.a.startsWith('train'); if (car && !p.item.lights) continue;
        // 左右一对并成一盏，格子灯总数要给法术留余地（渲染最多同时 192 盏）
        const L = p.asset.lights ?? [], pick = car ? [L.filter(l => l.intensity > 100), L.filter(l => l.intensity <= 10), L.filter(l => l.intensity > 10 && l.intensity <= 100)] : [L];
        for (const g of pick) { if (!g.length) continue; const head = g[0].intensity > 100, c: V3 = [0, 1, 2].map(k => g.reduce((s, l) => s + l.pos[k], 0) / g.length) as V3; lamp(ctx, at(p.item.p, y, c), g[0].color, head ? 170 : g[0].intensity * Math.min(g.length, 2), g[0].range, w, { car, ...(head ? { dir: [Math.sin(y), -0.07, Math.cos(y)] as V3, angle: 0.46 } : {}) }); }
      }
      // 电线：电杆之间，三根一组
      const poles = layout.items.filter(q => q.wire), hasPole = placed.find(p => p.item.a === 'utility_pole'), spans: { a: V3; b: V3; sag: number; r: number }[] = [];
      if (hasPole) { // 挂线点由资产给（同号相连），没有就按杆高估
        const W = (hasPole.asset as { wires?: V3[] }).wires ?? [-0.6, 0, 0.6].map(z => [0, hasPole.asset.size[1] - 0.6, z] as V3);
        for (let k = 1; k < poles.length; k++) { const a = poles[k - 1], b = poles[k], d = Math.hypot(a.p[0] - b.p[0], a.p[2] - b.p[2]); if (d > 34) continue; const flip = Math.cos(a.yaw - b.yaw) < 0; W.forEach((w, j) => spans.push({ a: at(a.p, a.yaw, w), b: at(b.p, b.yaw, flip ? [w[0], w[1], -w[2]] : w), sag: d * (0.02 + (j % 3) * 0.003 + (w[1] < 8 ? 0.018 : 0)), r: w[1] < 8 ? 0.022 : 0.009 })); }
      }
      buildWires(ctx, spans);
      const sg = layout.items.filter(q => q.a === 'signal'), sw = new Map(placed.filter(p => p.item.a === 'signal').map(p => [p, watching(p)])); signals = createSignals(ctx, sg, placed, p => sw.get(p)?.alive ?? true);
      for (const w of watch) check(ctx, w); lights(ctx);
      queueMicrotask(() => { const game = (window as unknown as { __game?: { views?: Record<string, View> } }).__game; if (game) game.views = layout.views; });
    },
    update(ctx) {
      updatePower(ctx); if (++tick % 6 === 0) for (const w of watch) check(ctx, w); lights(ctx);
      signals?.update();
    },
    stats() { tris = st.near + st.far + st.trees + st.ground; return { tris, near: st.near, far: Math.round(st.far), trees: Math.round(st.trees), ground: st.ground, placed: placed.length, lamps: lamps.length, outages: outages() }; },
  };
}
