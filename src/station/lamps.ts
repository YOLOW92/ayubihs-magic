// 车站的灯：plan.json 的 lamps（两盏跟着电车走）加上沿用的贩卖机自带的灯。常亮，交给格子灯。
// 每盏管着附近的几根灯管、筒灯：掉了几根就暗几成，掉的那一刻先闪几下；停电按位置跟着 powerAt 走，和灯管自己的发光同一刻灭、同一刻亮。
// 亮度只由现在时刻和构件在不在原位决定，倒流时自己亮回来。
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { powerAt } from '../city/power';
import { asset } from '../city/props';
import type { Train } from './train';
interface Spec { n: string; pos: number[]; color: number[]; intensity: number; range: number; dir?: number[]; angle?: number; train?: number }
interface Place { a: string; p: number[]; yaw: number; g: string; car?: number }
export interface Plan { lamps: Spec[]; place: Place[] }
interface View { insts: { name: string; base: number; pose: Float64Array; L: { json: { pieces: { p: string }[] } } }[]; rest: Float64Array; owner: Int32Array }
interface Lamp { h: { pos: V3; intensity: number; dir?: V3 | null }; k: number; /** 管着的灯具构件号 */ parts: number[]; /** 亮着几成；变的时刻、变之前几成 */ on: number; at: number; was: number; last: number; /** 跟第几节车走，-1 不跟；车里的位置和朝向 */ car: number; lp: THREE.Vector3; ld: THREE.Vector3 | null }
const REST = -1, FIX = /^(bar|lamp|tubelight|head|tube|tube_w|cpan)$/, hash = (n: number) => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };
export function create(ctx: Ctx, plan: Plan, train: Train): { init(): Promise<void>; update(): void; readonly count: number } {
  const L: Lamp[] = [], P = new THREE.Vector3(), Q = new THREE.Quaternion(), D = new THREE.Vector3(); let view: View | null = null, tick = 0;
  function add(pos: V3, color: V3, k: number, range: number, parts: number[], car = -1, dir?: V3, angle?: number) { const h = ctx.lights.flash({ pos, color, intensity: k, range, duration: Infinity, dir, angle }) as Lamp['h']; L.push({ h, k, parts, on: 1, at: -Infinity, was: 1, last: k, car, lp: new THREE.Vector3(...pos), ld: dir ? new THREE.Vector3(...dir).normalize() : null }); }
  /** 离开原地的灯具不亮。倒流时照构件现在在哪儿直接算，不闪 */
  function look(l: Lamp, now: number, rew: boolean) { if (!l.parts.length) return; let n = 0; for (const p of l.parts) if (view!.owner[p] === REST) n++; const v = n / l.parts.length; if (rew) { l.on = l.was = v; l.at = -Infinity; } else if (v !== l.on) { l.was = l.on; l.on = v; l.at = now; } }
  return {
    get count() { return L.length; },
    async init() {
      view = (window as unknown as { __destr?: { view: View } }).__destr?.view ?? null; const V = view, own: number[][] = plan.lamps.map(() => []);
      if (V) for (const n of V.insts) if (n?.name.startsWith('st_')) n.L.json.pieces.forEach((q, i) => {
        if (!FIX.test(q.p)) return; const p = n.base + i, x = V.rest[p * 7], y = V.rest[p * 7 + 1], z = V.rest[p * 7 + 2]; let best = -1, bd = 1e9; plan.lamps.forEach((l, k) => { if (l.train) return; const d = Math.hypot(l.pos[0] - x, (l.pos[1] - y) * 2.5, l.pos[2] - z); if (d < bd && d < l.range) { bd = d; best = k; } }); if (best >= 0) own[best].push(p);
      });
      const cars = plan.place.filter(q => q.g === 'train'), pick = (z: number) => cars.reduce((b, q) => Math.abs(q.p[2] - z) < Math.abs(b.p[2] - z) ? q : b);
      plan.lamps.forEach((l, k) => { const c = l.train ? pick(l.pos[2]) : null; add([...l.pos] as V3, l.color as V3, l.intensity, l.range, own[k], c ? c.car ?? 0 : -1, l.dir as V3 | undefined, l.angle); if (c) { const s = L[L.length - 1]; Q.setFromAxisAngle(D.set(0, 1, 0), -c.yaw); s.lp.sub(P.set(c.p[0], c.p[1], c.p[2])).applyQuaternion(Q); s.ld?.applyQuaternion(Q); } });
      // 贩卖机：离了原地就断电
      for (const q of plan.place) if (!/^(st_|train_st)/.test(q.a)) for (const l of (await asset(q.a))?.lights ?? []) {
        const c = Math.cos(q.yaw), s = Math.sin(q.yaw), n = V?.insts.find(i => i && i.name === q.a && Math.hypot(i.pose[0] - q.p[0], i.pose[2] - q.p[2]) < 0.05); add([q.p[0] + l.pos[0] * c + l.pos[2] * s, q.p[1] + l.pos[1], q.p[2] - l.pos[0] * s + l.pos[2] * c], l.color, l.intensity, l.range, n ? [n.base] : []);
      }
    },
    update() {
      const now = ctx.time.now, rew = ctx.time.rewinding; tick++;
      for (let i = 0; i < L.length; i++) {
        const l = L[i]; if (view && (rew || (tick + i) % 6 === 0)) look(l, now, rew);
        if (l.car >= 0) { if (!train.pose(l.car, P, Q)) { if (l.last !== 0) l.h.intensity = l.last = 0; continue; } D.copy(l.lp).applyQuaternion(Q).add(P); l.h.pos[0] = D.x; l.h.pos[1] = D.y; l.h.pos[2] = D.z; if (l.ld && l.h.dir) { D.copy(l.ld).applyQuaternion(Q); l.h.dir[0] = D.x; l.h.dir[1] = D.y; l.h.dir[2] = D.z; } }
        const a = now - l.at, f = a < 0.4 ? (hash(Math.floor(now * 22) + i * 91) > 0.4 + a ? l.was : l.on * 0.3) : l.on, v = l.k * f * powerAt(l.h.pos[0], l.h.pos[2], now); if (v !== l.last) l.h.intensity = l.last = v;
      }
    },
  };
}
