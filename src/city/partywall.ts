// 可拆楼塌掉以后，隔壁那面一直被挡着的侧墙：蹭出来的豁口、粘着的楼板牙子和钢筋从上往下一处处露出来，底下两层落灰。
// 什么时候塌的只记一个时刻，露多少按 now 求值，倒流就收回去。
import type { Ctx } from '../core/contracts';
import type { Near } from './near';
export function buildPartyWalls(ctx: Ctx, near: Near, /** 地块名 → 那栋楼的位置 */ at: Map<string, { x: number; z: number; h: number }>) {
  const now = () => ctx.time.now, list = [...near.scars].flatMap(([slot, mesh]) => { const b = at.get(slot), walls = near.walls.filter(w => w[0] === slot); if (!b) return []; const g = mesh.geometry, p = g.getAttribute('position'), n = g.index!.count / 6, y = new Float32Array(n); for (let i = 0; i < n; i++) y[i] = Math.max(p.getY(i * 4), p.getY(i * 4 + 1), p.getY(i * 4 + 2), p.getY(i * 4 + 3)); return [{ mesh, b, walls, y, t0: Infinity, dusted: 0, n: -1 }]; });
  ctx.bus.on('collapse', e => { if (ctx.time.rewinding || e.size[1] < 3.8 || e.mass < 90) return; for (const s of list) if (s.t0 === Infinity && Math.hypot(e.pos[0] - s.b.x, e.pos[2] - s.b.z) < 9) s.t0 = now(); });
  ctx.bus.on('reset', () => { for (const s of list) { s.t0 = Infinity; s.dusted = 0; } });
  ctx.bus.on('rewind', e => { if (!e.active) for (const s of list) { if (s.t0 > now()) s.t0 = Infinity; s.dusted = 0; } }); let was = 0;
  /** 高处先蹭到：楼从顶往下坐，落到 y 这么高要多久 */
  const fall = (y: number, h: number) => 0.35 + Math.sqrt(Math.max(0, h - y) * 2 / 4.2);
  return {
    update() {
      const t = now(); for (const s of list) {
        const a = t - s.t0; let n = 0; if (a > 0) { let i = 0, j = s.y.length; while (i < j) { const m = (i + j) >> 1; if (fall(s.y[m], s.b.h) <= a) i = m + 1; else j = m; } n = i; }
        if (n !== s.n) { s.n = n; s.mesh.visible = n > 0; s.mesh.geometry.setDrawRange(0, n * 6); }
        if (a > 0 && !ctx.time.rewinding) for (const w of s.walls) for (let k = 0; k < Math.ceil(w[5] / 5); k++) { const T = s.t0 + 3.1 + k * 0.17; if (T <= was || T > t) continue; const u = (k + 0.5) / Math.ceil(w[5] / 5) - 0.5; ctx.render.decal({ pos: [w[1] - w[4] * u * w[5], 1.6 + (k % 2) * 1.6, w[2] + w[3] * u * w[5]], normal: [w[3], 0, w[4]], radius: 4.6, kind: 'dust', birth: t, grow: 5, seed: k * 0.37 }); }
      } was = t;
    },
  };
}
