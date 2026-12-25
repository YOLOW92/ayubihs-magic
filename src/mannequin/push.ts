// 走路撞人偶，以及风兜住伞。都只是给破坏模块发一次小冲量，怎么倒、掉不掉件由真物理算
import type { Ctx, V3 } from '../core/contracts';
import type { LinkX } from './link';
import type { LookX } from './look';
import { PART } from './types';

const P = new Float64Array(8);
export function createPush(ctx: Ctx, link: LinkX, look: LookX) {
  const last = new Float64Array(link.count).fill(-9), reach = new Float32Array(link.count), umb: number[] = [], /** 伞是哪一件 */ stick = new Uint8Array(link.count), storms: { pos: V3; until: number; r: number }[] = []; let px = 0, pz = 0, vx = 0, vz = 0, first = true, gustAt = 0;
  for (let d = 0; d < link.count; d++) { let r = 0.28; for (const p of link.recipe(d).parts) if (p.i !== PART.propL && p.i !== PART.propR && p.i !== PART.base) r = Math.max(r, Math.min(0.42, Math.hypot(p.c[0], p.c[2]) + 0.12)); reach[d] = r; const u = link.recipe(d).parts.find(p => p.i >= PART.propL && p.c[1] > 1.2); if (u) { umb.push(d); stick[d] = u.i; } }
  // 龙卷的位置数组是活的，法术每帧改它，这里拿着引用读
  ctx.bus.on('spell', e => { if (e.id !== 'wind' && e.id !== 'firestorm') return; const s = storms.find(s => s.pos === e.pos); if (e.phase === 'end') { if (s) s.until = ctx.time.now + 1.5; } else if (e.phase === 'release' && !s) storms.push({ pos: e.pos, until: Infinity, r: e.id === 'wind' ? 19 : 16 }); });
  const wipe = () => { storms.length = 0; last.fill(-9); first = true; }; ctx.bus.on('reset', wipe); ctx.bus.on('rewind', e => { if (e.active) wipe(); });
  /** 伞面兜风：到了八九级风就从手里拽走 */
  function gust() {
    const now = ctx.time.now; if (now < gustAt) return; gustAt = now + 0.12;
    for (let i = storms.length - 1; i >= 0; i--) { const s = storms[i]; if (now > s.until) { storms.splice(i, 1); continue; } for (const d of umb) { const w = link.at[d].at, d0 = Math.hypot(w[0] - s.pos[0], w[2] - s.pos[2]); if (d0 > s.r + 6 || now - last[d] < 0.35) continue; if (!link.centre(d, stick[d], P)) continue; const x = P[0] - s.pos[0], z = P[2] - s.pos[2], h = Math.hypot(x, z) || 1; if (h > s.r) continue; last[d] = now; const v = 9 * Math.min(1, 1.6 - h / s.r); ctx.destruction.damage({ shape: 'sphere', pos: [P[0], P[1] + 0.35, P[2]], radius: 0.75, amount: 0.42, kind: 'wind', impulse: v, dir: [z / h - x / h * 0.3, 0.85, -x / h - z / h * 0.3] }); } }
  }
  return (dt: number) => {
    if (ctx.time.rewinding || dt <= 0) { first = true; return; } if (storms.length) gust(); const p = ctx.player.pos; if (first) { px = p.x; pz = p.z; first = false; return; }
    const ux = (p.x - px) / dt, uz = (p.z - pz) / dt; px = p.x; pz = p.z; if (ux * ux + uz * uz > 200) { vx = vz = 0; return; } /* 瞬移 */ const sp = Math.hypot(ux, uz), was = Math.hypot(vx, vz), k = sp > was ? 1 : 1 - Math.exp(-dt * 7); vx += (ux - vx) * k; vz += (uz - vz) * k; const v = Math.hypot(vx, vz); if (v < 0.5) return; // 顶住了就慢慢忘掉刚才的速度
    for (let d = 0; d < link.count; d++) {
      const st = link.state[d]; if (st === 2) continue; const w = link.at[d].at; if (st === 0 && (Math.abs(w[0] - p.x) > 1.2 || Math.abs(w[2] - p.z) > 1.2)) continue; link.whole(d, P); const x = P[0] - p.x, z = P[2] - p.z, h = Math.hypot(x, z); if (h > 0.3 + reach[d] + 0.12 || Math.abs(P[1] - p.y) > 0.8 || link.upright(d) < 0.8 || (x * vx + z * vz) < 0.35 * h * v || ctx.time.now - last[d] < 0.5) continue; last[d] = ctx.time.now;
      const i = 1 / (h || 1), dir: V3 = [vx / v * 0.7 + x * i * 0.3, 0, vz / v * 0.7 + z * i * 0.3]; ctx.destruction.damage({ shape: 'sphere', pos: [P[0] - x * i * 0.35, P[1] + 0.95, P[2] - z * i * 0.35], radius: 0.8, amount: look.frost(d) > 0.35 ? 0.42 : 0, kind: 'wind', impulse: 2.7 * v, dir });
    }
  };
}
