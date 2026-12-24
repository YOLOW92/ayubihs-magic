// 街区总装：地面、近圈楼、天际线、可破坏物件摆放、供电、路灯、信号灯、环境动态
import * as THREE from 'three';
import type { Ctx, System, V3 } from '../core/contracts';
import { BASE, json } from './load';
import { buildGround, groundUniforms, groundY, LAMPS } from './ground';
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
interface Watch { id: number; home: V3; alive: boolean }
export function create(_: Ctx): System {
  let near: Near | null = null, tris = 0, placed: Placed[] = [], signals: ReturnType<typeof createSignals> | null = null, tick = 0; const tmp = new THREE.Vector3(), st = { trees: 0, near: 0, far: 0, ground: 0 };
  const lamps: { pos: V3; c: THREE.Color; k: number; w: Watch | null; d: number }[] = [], cars: { x: number; z: number; yaw: number; k: number; w: Watch }[] = [], watch: Watch[] = [];
  const watching = (p: Placed): Watch => { const w: Watch = { id: p.id, home: [0, -1e9, 0], alive: true }; watch.push(w); return w; };
  /** 物件被掀走以后，跟着它的光就灭 */
  function check(ctx: Ctx, w: Watch) { if (!ctx.destruction.bodyPos(w.id, tmp)) { w.alive = true; return; } if (w.home[1] < -1e8) { w.home[0] = tmp.x; w.home[1] = tmp.y; w.home[2] = tmp.z; } w.alive = Math.hypot(tmp.x - w.home[0], tmp.y - w.home[1], tmp.z - w.home[2]) < 0.35; }
  function lights(ctx: Ctx) {
    const c = ctx.render.camera.position; for (const l of lamps) l.d = l.w && !l.w.alive ? 1e9 : Math.hypot(l.pos[0] - c.x, l.pos[2] - c.z) / Math.sqrt(l.k); lamps.sort((a, b) => a.d - b.d);
    for (let i = 0; i < LAMPS; i++) { const l = lamps[i], u = groundUniforms.uLamp.value[i]; if (!l || l.d > 1e8) { u.w = 0; continue; } u.set(l.pos[0], l.pos[1], l.pos[2], l.k * Math.min(1, Math.max(0, (150 - l.d) / 30))); groundUniforms.uLampC.value[i].copy(l.c); }
    const near = cars.map(k => ({ k, d: k.w.alive ? Math.hypot(k.x - c.x, k.z - c.z) : 1e9 })).sort((a, b) => a.d - b.d); for (let i = 0; i < 6; i++) { const u = groundUniforms.uCar.value[i], q = near[i]; if (!q || q.d > 1e8) u.w = 0; else u.set(q.k.x, q.k.z, q.k.yaw, q.k.k); }
  }
  return {
    name: 'city',
    async init(ctx) {
      initPower(ctx);
      const [g, n, f, place, boxes] = await Promise.all([buildGround(ctx), buildNear(ctx), buildFar(ctx), placeAll(ctx), json<{ boxes: number[][] }>(BASE + 'colliders.json')]);
      near = n; placed = place.placed; st.ground = g.tris; st.near = n.tris; st.far = f.tris;
      // 有正式资产的地块，把顶替的实楼藏掉
      const on = (s: string) => place.filled.has(s), full: Record<string, boolean> = { N: on('N'), SW: on('SW'), NE: on('NE') || on('NE2'), NW: on('NW1') || on('NW2') }; for (const [k, ms] of n.slots) for (const m of ms) m.visible = !full[k];
      ctx.destruction.addStatic?.(boxes.boxes.map(b => ({ pos: [b[0], b[1], b[2]] as V3, half: [b[3], b[4], b[5]] as V3, yaw: b[6], mat: 'concrete' as const })));
      const T = layout.trees, shrubs = buildIslands(ctx, g.meta.islands, T), tr = await buildTrees(ctx, T, shrubs); st.trees = tr.tris; buildLitter(ctx, tr.leafMap, T);
      // 路灯：有资产就用资产标的光源，没有就按 7.4 米高、伸出 1.4 米估
      const warm = new THREE.Color(1, 0.8, 0.56), white = new THREE.Color(0.93, 0.97, 1); let i = 0;
      const at = (p: V3, yaw: number, l: V3): V3 => { const c = Math.cos(yaw), s = Math.sin(yaw); return [p[0] + l[0] * c + l[2] * s, p[1] + l[1], p[2] - l[0] * s + l[2] * c]; };
      for (const it of layout.items) { if (it.a !== 'lamp') continue; const p = placed.find(q => q.item === it), L = p?.asset.lights?.[0]; lamps.push({ pos: at(it.p, it.yaw, L?.pos ?? [0, 7.4, 1.4]), c: L ? new THREE.Color(...L.color) : i++ % 5 === 3 ? white : warm, k: 34, w: p ? watching(p) : null, d: 0 }); }
      // 楼上的灯箱、贩卖机的光也落到地上，用资产自带的光源表
      for (const p of placed) if (/^(zakkyo|tower|vending|stand_sign)/.test(p.item.a)) for (const l of (p.asset.lights ?? []).slice(0, 4)) { const q = at(p.item.p, p.item.yaw, l.pos); if (q[1] < 9) lamps.push({ pos: q, c: new THREE.Color(...l.color), k: Math.min(l.intensity / 9, 10), w: p.item.a === 'vending' ? watching(p) : null, d: 0 }); }
      for (const p of placed) if (p.item.lights) { const s = p.asset.size[2] / 2; cars.push({ x: p.item.p[0] + Math.sin(p.item.yaw) * s, z: p.item.p[2] + Math.cos(p.item.yaw) * s, yaw: p.item.yaw, k: 1, w: watching(p) }); }
      // 电线：电杆之间，三根一组
      const poles = layout.items.filter(q => q.wire), hasPole = placed.find(p => p.item.a === 'utility_pole'), spans: { a: V3; b: V3; sag: number; r: number }[] = [];
      if (hasPole) { const top = Math.min(hasPole.asset.size[1], 10) - 0.5; for (let k = 1; k < poles.length; k++) { const a = poles[k - 1], b = poles[k], d = Math.hypot(a.p[0] - b.p[0], a.p[2] - b.p[2]); if (d > 32) continue; const nx = (b.p[2] - a.p[2]) / d, nz = -(b.p[0] - a.p[0]) / d; [-0.55, 0, 0.55].forEach((o, j) => spans.push({ a: [a.p[0] + nx * o, top, a.p[2] + nz * o], b: [b.p[0] + nx * o, top, b.p[2] + nz * o], sag: d * (0.022 + j * 0.003), r: 0.011 })); spans.push({ a: [a.p[0], top - 1.9, a.p[2]], b: [b.p[0], top - 1.9, b.p[2]], sag: d * 0.035, r: 0.024 }, { a: [a.p[0], top - 2.5, a.p[2]], b: [b.p[0], top - 2.6, b.p[2]], sag: d * 0.042, r: 0.018 }); } }
      buildWires(ctx, spans);
      const sg = layout.items.filter(q => q.a === 'signal'), sw = new Map(placed.filter(p => p.item.a === 'signal').map(p => [p, watching(p)])); signals = createSignals(ctx, sg, placed, p => sw.get(p)?.alive ?? true);
      for (const w of watch) check(ctx, w); lights(ctx); void groundY;
      queueMicrotask(() => { const game = (window as unknown as { __game?: { views?: Record<string, View> } }).__game; if (game) game.views = layout.views; });
    },
    update(ctx) {
      updatePower(ctx); if (++tick % 6 === 0) { for (const w of watch) check(ctx, w); lights(ctx); }
      signals?.update();
    },
    stats() { tris = st.near + st.far + st.trees + st.ground; return { tris, near: st.near, far: Math.round(st.far), trees: Math.round(st.trees), ground: st.ground, placed: placed.length, outages: outages() }; },
  };
}
