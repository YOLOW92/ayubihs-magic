// 电车：四节真动体。没被打扰时按时刻表走（drive），被打、被拉、轨道断了就当场变回普通动体，栽下去、翻过去都是真的。
// 破坏模块还没有 drive 接口时只停在站台边，开关门照旧。状态全是 now 的函数：时刻表换过几次记在 log 里，倒流时把晚于 now 的删掉。
import * as THREE from 'three';
import type { Ctx, Destruction, V3 } from '../core/contracts';
import { powerAt } from '../city';
import { door, farEnd, halt, hide, motion, plan as timetable, resume, stop, type Motion, type Plan as Times, type Table } from './timetable';

interface Place { a: string; p: number[]; yaw: number; g: string; car?: number }
export type Plan = Times & { place: Place[] };
/** 请破坏模块加的接口，见 docs/STATION.md 第 7 节 */
type Drive = Destruction & { drive?(id: number, o: { dir: V3; rows: Float64Array; period: number; hide: [number, number] } | null): void; driven?(id: number): boolean };
const REST = -1, SINGLE = 1 << 20;
interface View {
  insts: { id: number; name: string; base: number; nP: number; pose: Float64Array; L: { json: { pieces: { p: string; floor: number; t: V3 }[] } } }[];
  loc: Float64Array; rest: Float64Array; owner: Int32Array; dirtyBodies: Set<number>;
}
interface Leaf { p: number; x: number; z: number; sg: number }
interface Car { id: number; z: number; leaves: Leaf[]; hide: [number, number]; /** 现在门开了几成（画上去的） */ u: number; /** 哪一刻离了轨 */ off: number; pos: THREE.Vector3; quat: THREE.Quaternion; lz: number; seen: boolean; /** 物理线程已经回话：这一节按表走着 */ armed: boolean }
export interface Train {
  init(): Promise<void>; update(): void;
  /** 给灯、声音、发车标看的 */
  readonly state: { s: number; v: number; door: number; /** 停稳、旋律响、起步的时刻 */ arr: number; chime: number; dep: number; /** 开始关门的时刻 */ shut: number; why: Table['why']; /** 会动（接口到位了） */ live: boolean; wreck: boolean; dark: boolean };
  /** 第 k 节的物理编号 */ ids: number[];
  /** 第 k 节脱了轨、被掀走了 */ off(k: number): boolean;
  /** 第 k 节现在的位置朝向；藏在洞里或碎光了返回 false */
  pose(k: number, pos: THREE.Vector3, quat: THREE.Quaternion): boolean;
}
export function create(ctx: Ctx, plan: Plan): Train {
  const D = ctx.destruction as Drive, T = plan.timetable, R = plan.rail, dir: V3 = [0, 0, R.dir], cars: Car[] = [], ids: number[] = [], M: Motion = { s: 0, v: 0 }, log: Table[] = [timetable(plan)], P = new THREE.Vector3(), Q = new THREE.Quaternion();
  const st: Train['state'] = { s: 0, v: 0, door: 1, arr: 0, chime: 0, dep: 0, shut: 0, why: 'plan', live: false, wreck: false, dark: false };
  let view: View | null = null, tick = 0, /** 上次发时刻表是第几帧 */ sent = 0, darkAt = Infinity, was = false; /** 1 番线的轨道件，从北到南：[块号, 中心 z] */ let rails = new Float64Array(0);
  const top = () => log[log.length - 1];
  /** 从某一刻起换成新表，交给还在轨上的车 */
  function swap(q: Table) { log.push(q); issue(); }
  function issue() { if (!st.live) return; const q = top(); sent = tick; for (const c of cars) c.armed = false; for (const c of cars) if (c.off === Infinity) D.drive!(c.id, { dir, rows: q.rows, period: 0, hide: c.hide }); }
  function release(c: Car, now: number) { if (c.off !== Infinity) return; c.off = now; if (st.live) D.drive!(c.id, null); }
  /** 门扇滑到 u：先往夹层里让 3 厘米，再沿车身滑。物理里门仍在关着的位置 */
  function slide(c: Car, u: number) {
    if (c.u === u || !view) return; c.u = u; const V = view; let last = -1; for (const l of c.leaves) { const o = V.owner[l.p]; if (o === REST) { c.u = NaN; return; } /* 第一份快照还没到，下一帧再来 */ if (o < 0 || o & SINGLE) continue; const i = l.p * 7; V.loc[i] = l.x + 0.03 * Math.min(1, u * 9); V.loc[i + 2] = l.z + l.sg * 0.62 * u; if (o !== last) { V.dirtyBodies.add(o); last = o; } }
  }
  /** 车头前方 40 米，或任何一节的转向架底下，轨道还在不在。返回缺口的 z（最靠南的那个），没有就 -Infinity */
  function gap(z0: number, z1: number) { const V = view!; for (let i = rails.length - 2; i >= 0; i -= 2) { const z = rails[i + 1]; if (z > z1 || z < z0) continue; if (V.owner[rails[i]] !== REST) return z; } return -Infinity; }
  function watch(now: number) {
    const q = top(), moving = Math.abs(st.v) > 0.05, head = R.stop - st.s;
    if (!st.wreck) for (const c of cars) if (c.off === Infinity) {
      if (st.live) { if (D.driven) { /* 重置、倒流、换表以后，线程要过几帧才回话，这几帧里没在走不算脱轨 */ if (D.driven(c.id)) c.armed = true; else if (c.armed || tick - sent > 90) c.off = now; } } else if (!D.bodyPose!(c.id, P, Q) || Math.abs(P.z - c.z) + Math.abs(P.x - R.x) > 0.25 || Math.abs(P.y - R.y) > 0.12 || Math.abs(Q.dot(c.quat)) < 0.9995) c.off = now;
    }
    const hurt = cars.some(c => c.off !== Infinity); if (hurt && !st.wreck) { st.wreck = true; if (q.why !== 'halt') swap(halt(plan, q, now, 1.3)); return; }
    if (!st.live) return;
    // 每一节：前后转向架有一处悬空就脱轨，带着当时的速度往下栽
    if (moving) for (const c of cars) if (c.off === Infinity && !hid(c)) { const z = c.z - st.s; if (gap(z - 9.2, z - 4.6) > -1e9 || gap(z + 4.6, z + 9.2) > -1e9) { release(c, now); st.wreck = true; } }
    if (q.why === 'halt') return;
    const all = cars.every(hid), g = all ? gap(-1e9, 1e9) : moving ? gap(head - 40, head) : -Infinity; if (g > -1e9) swap(halt(plan, q, now, 1.3));
  }
  const hid = (c: Car) => st.s < c.hide[0] || st.s > c.hide[1];
  function power(now: number) {
    const p = powerAt(R.x, 40, now); if (darkAt === Infinity && p < 0.3) { darkAt = now; st.dark = true; if (top().why !== 'halt') swap(halt(plan, top(), now, 0.8)); }
    else if (darkAt !== Infinity && p > 0.9) { darkAt = Infinity; st.dark = false; if (!st.wreck && top().why === 'halt') swap(resume(plan, top(), now)); }
  }
  function back(now: number) {
    while (log.length > 1 && top().t > now) log.pop(); for (const c of cars) if (c.off > now) { c.off = Infinity; c.seen = false; } st.wreck = cars.some(c => c.off !== Infinity); st.dark = powerAt(R.x, 40, now) < 0.3; darkAt = st.dark ? now : Infinity;
  }
  /** 站在车里的人跟着车走 */
  function carry(c: Car) {
    const ok = D.bodyPose!(c.id, P, Q), p = ctx.player?.pos; if (!ok) { c.seen = false; return; } const dz = P.z - c.lz; c.lz = P.z; if (!c.seen) { c.seen = true; return; } if (!p || c.off !== Infinity || Math.abs(dz) < 1e-5 || Math.abs(dz) > 2) return;
    if (Math.abs(p.x - P.x) < 1.45 && Math.abs(p.z - P.z + dz) < 9.8 && p.y > P.y + 0.9 && p.y < P.y + 3) p.z += dz;
  }
  return {
    state: st, ids,
    async init() {
      for (const q of plan.place) if (q.g === 'train') { const id = await ctx.destruction.spawn('../station/' + q.a, q.p as V3, q.yaw); ids.push(id); cars.push({ id, z: q.p[2], leaves: [], hide: hide(plan, q.car ?? 0), u: 0, off: Infinity, pos: new THREE.Vector3(...q.p as V3), quat: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), q.yaw), lz: q.p[2], seen: false, armed: false }); }
      view = (window as unknown as { __destr?: { view: View } }).__destr?.view ?? null; if (!view) return; const V = view, L: number[] = [];
      for (const c of cars) { const n = V.insts[c.id]; n.L.json.pieces.forEach((q, i) => { if (q.floor < 10 || q.floor > 27) return; const p = n.base + i; c.leaves.push({ p, x: V.loc[p * 7], z: V.loc[p * 7 + 2], sg: q.floor % 2 ? 1 : -1 }); }); }
      for (const n of V.insts) if (n && /^(rail_segment|st_via|st_end)/.test(n.name)) n.L.json.pieces.forEach((q, i) => { const p = n.base + i; if (q.p === 'track' && Math.abs(V.rest[p * 7] - R.x) < 0.6) L.push(p, V.rest[p * 7 + 2]); });
      const k = Array.from({ length: L.length / 2 }, (_, i) => i).sort((a, b) => L[a * 2 + 1] - L[b * 2 + 1]); rails = new Float64Array(k.flatMap(i => [L[i * 2], L[i * 2 + 1]])); st.live = !!D.drive; issue();
      ctx.bus.on('reset', () => { const q = timetable(plan, ctx.time.now); log.length = 0; log.push(q); for (const c of cars) { c.off = Infinity; c.seen = false; c.u = -1; } st.wreck = st.dark = false; darkAt = Infinity; issue(); });
      ctx.bus.on('rewind', e => { if (!e.active) { back(ctx.time.now); issue(); } });
    },
    update() {
      if (!view) return; const now = ctx.time.now, rew = ctx.time.rewinding; if (rew) back(now); tick++; let q = top(); if (st.live) motion(q, now, M); else M.s = M.v = 0; st.s = M.s; st.v = M.v;
      if (!rew && !was) { if (tick % 6 === 0) watch(now); if (tick % 4 === 0) power(now); } was = rew; q = top(); st.why = q.why; st.door = door(q, now); const i = stop(q, now) * 3; st.arr = q.stops[i]; st.chime = q.stops[i + 1]; st.dep = q.stops[i + 2]; st.shut = st.dep - T.depart + T.doorsClose[0];
      for (const c of cars) { slide(c, c.off <= now ? door(q, c.off) : st.door); if (st.live && (st.v !== 0 || rew)) carry(c); else if (c.seen) c.seen = false; }
    },
    off(k) { return !cars[k] || cars[k].off !== Infinity; },
    pose(k, pos, quat) { const c = cars[k]; return !!c && !(c.off === Infinity && hid(c)) && D.bodyPose!(c.id, pos, quat); },
  };
}
export { farEnd };
