// 别让楼把人关在里面：重置、倒流时，人要是站在正要立回来的楼的占地里，就挪到旁边的空地上。
// 空地在开局时量好（楼都还完整）：沿每栋能打坏的楼外墙走一圈，头顶到脚下什么都没有的点才算。
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { layout } from '../city';

interface Lot { x: number; z: number; s: number; c: number; w: number; h: number; d: number; spots: V3[]; fell: number[] }
const DOWN = new THREE.Vector3(0, -1, 0), SPEED = 6;
export function createClear(ctx: Ctx) {
  const lots: Lot[] = layout.buildings.map(b => ({ x: b.front[0], z: b.front[1], s: Math.sin(b.yaw), c: Math.cos(b.yaw), w: b.want[0] / 2, h: b.want[1], d: b.want[2], spots: [], fell: [] })), o = new THREE.Vector3(); let goal: V3 | null = null, from: Lot | null = null; /** 推到哪了。自己记着：角色的碰撞每帧都想把人从飞回来的楼板里挤开，照它的位置接着推会原地打转 */ let ax = 0, az = 0, off = 0, sp = 0;
  /** 占地里的坐标：u 沿正面，v 朝外（正面是 0，屋里是负的） */
  const inside = (l: Lot, x: number, z: number, m: number) => { const dx = x - l.x, dz = z - l.z, u = dx * l.c - dz * l.s, v = dx * l.s + dz * l.c; return Math.abs(u) < l.w + m && v < m && v > -l.d - m; };
  const at = (l: Lot, u: number, v: number): [number, number] => [l.x + u * l.c + v * l.s, l.z - u * l.s + v * l.c];
  const open = (x: number, z: number) => { const h = ctx.destruction.raycast(o.set(x, 70, z), DOWN, 80); return !!h && h.kind === 'ground'; };
  const where = (p: THREE.Vector3, m = .35) => { for (const l of lots) if (p.y < l.h - .5 && inside(l, p.x, p.z, m)) return l; return null; };
  const nearest = (l: Lot, x: number, z: number) => { let b: V3 | null = null, bd = 1e9; for (const s of l.spots) { const d = (s[0] - x) ** 2 + (s[2] - z) ** 2; if (d < bd) { bd = d; b = s; } } return b; };
  // 哪栋塌过、什么时候塌的：倒到那之前就得让开
  ctx.bus.on('collapse', e => { if (ctx.time.rewinding) return; for (const l of lots) if (inside(l, e.pos[0], e.pos[2], 3)) { if (l.fell.length < 64) l.fell.push(ctx.time.now); break; } });
  ctx.bus.on('reset', () => { for (const l of lots) l.fell.length = 0; });
  // 松手时楼已经立回去、人还没推出来：直接放到外面，不然就关在里头了
  ctx.bus.on('rewind', e => { goal = from = null; off = 0; if (e.active) return; const p = ctx.player.pos; for (const l of lots) { const n = l.fell.length; l.fell = l.fell.filter(t => t <= ctx.time.now); if (n && !l.fell.length && p.y < l.h - .5 && inside(l, p.x, p.z, .3)) { const s = nearest(l, p.x, p.z); if (s) warp(s); } } });
  const warp = (s: V3) => (ctx.player as typeof ctx.player & { warp?(p: V3): void }).warp?.([...s]);
  /** 还剩的工夫够不够跑出去（need 秒）。倒流越按越快：每秒加 1.2 倍，最快 5 倍，和 main.ts 一致。塌完头一秒半的灰和板还在半空，也算进去 */
  const due = (l: Lot, need: number) => {
    const t = ctx.time; let q = -1e9; for (const f of l.fell) { if (f > t.now) return true; q = Math.max(q, f); } if (t.now - ctx.destruction.rewindDepth > q + 6) return false; // 倒不到那么早
    const r = Math.min(5, t.realDt > 0 ? -t.dt / t.realDt : 1), G = t.now - q - 1.5, T1 = (5 - r) / 1.2, G1 = r * T1 + .6 * T1 * T1; return G <= 0 || (G > G1 ? T1 + (G - G1) / 5 : (Math.sqrt(r * r + 2.4 * G) - r) / 1.2) <= need;
  };
  return {
    /** 城摆好以后调一次 */
    survey() { for (const l of lots) { const M = 1.6; for (let k = 0; k < 4; k++) { const side = k & 1, len = side ? l.d : l.w * 2; for (let i = .5; i < len; i += 1.2) { const [u, v] = side ? [(k === 1 ? 1 : -1) * (l.w + M), -i] : [i - l.w, k === 0 ? M : -l.d - M], [x, z] = at(l, u, v), out: [number, number] = side ? at(l, u + Math.sign(u) * 2.2, v) : at(l, u, v + (k === 0 ? 2.2 : -2.2)); if (!lots.some(q => inside(q, x, z, 1)) && open(x, z) && open((x + out[0]) / 2, (z + out[1]) / 2) && open(...out)) l.spots.push([x, ctx.destruction.groundHeight(x, z), z]); } } } return lots.map(l => l.spots.length); },
    /** 重置之后：人在楼里就直接放到街边 */
    home() { goal = from = null; const p = ctx.player.pos, l = where(p), s = l && nearest(l, p.x, p.z); if (s) warp(s); return !!s; },
    /** 倒流中每帧：楼要立回来了，把人平滑推出占地 */
    update() {
      const t = ctx.time, p = ctx.player.pos; if (!t.rewinding) return;
      // 主角自己按录带倒着走的时候（docs/HERO.md 第 6 节），位置每帧被它写回去，这一层就让开；录带到了断口、人停住了再接手
      if (off > 2) { off = Math.hypot(p.x - ax, p.z - az) < .003 ? off + 1 : 3; ax = p.x; az = p.z; if (off < 12) return; off = 0; }
      if (goal) off = Math.hypot(p.x - ax, p.z - az) > .8 ? off + 1 : 0; if (off > 2) { goal = from = null; ax = p.x; az = p.z; return; }
      if (!from) { const l = where(p, .6); if (!l || !l.fell.length) return; const g = nearest(l, p.x, p.z); if (!g || !due(l, Math.hypot(g[0] - p.x, g[2] - p.z) / SPEED + .6)) return; from = l; goal = g; ax = p.x; az = p.z; sp = 1.5; }
      if (!goal) return; const dx = goal[0] - ax, dz = goal[2] - az, L = Math.hypot(dx, dz); if (L < .08 || !inside(from, ax, az, 1)) { goal = from = null; return; }
      sp = Math.min(SPEED, sp + 9 * t.realDt); const s = Math.min(1, sp * t.realDt / L); ax += dx * s; az += dz * s; (ctx.player as typeof ctx.player & { carry?(x: number, z: number, dx: number, dz: number): void }).carry?.(ax, az, dx / L, dz / L);
    },
  };
}
