// 命中冲击：叠在角色镜头外面的一层。听 shake 事件，视角猛地一张再弹回来，镜头被推开一点，外加一阵按真实时间算的急抖。
// 角色镜头自己的震屏按游戏时间走，命中那一下的慢镜头会把它一起拖慢，越大的招反而越软；这一层正放时按真实时间算，倒流时按游戏时间倒着放。
// 用法：所有 update 之后 before()，画完 after() 还原，所以角色、准星看到的始终是没被推过的镜头。
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';

/** 三档：[视角加几度, 往后退几米, 抖几度, 抖多久（秒，衰减到三分之一）, 平时的份量（慢放时升到 1）, 多远减半] */
const TIER = [[4, .15, .7, .12, .45, 34], [6.4, .26, 2.6, .22, .7, 60], [9, .4, 3.7, .42, .85, 120]] as const;
const SPAN = 1.6, MAXFOV = 9.5;
interface Hit { on: boolean; /** 游戏时刻 */ t: number; /** 真实时刻 */ r: number; k: number; tier: number; x: number; y: number; z: number; seed: number }
const ss = (a: number, b: number, x: number) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
/** 80 毫秒冲到顶，350 毫秒左右回来，中间越过原位一次 */
const punch = (u: number) => { if (u < .08) return ss(0, .08, u); const q = u - .08; return Math.exp(-7 * q) * Math.cos(11.2 * q) * (1 - ss(.34, .5, q)); };
/** 平滑噪声，-1 到 1 */
const h1 = (n: number, s: number) => { const x = Math.sin(n * 127.1 + s * 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
const noise = (x: number, s: number) => { const i = Math.floor(x), f = x - i, w = f * f * (3 - 2 * f); return h1(i, s) * (1 - w) + h1(i + 1, s) * w; };

export function createKick(ctx: Ctx) {
  const H: Hit[] = Array.from({ length: 10 }, () => ({ on: false, t: 0, r: 0, k: 0, tier: 0, x: 0, y: 0, z: 0, seed: 0 })); let live = 0, moved = false, fov0 = 60, n = 0;
  const p0 = new THREE.Vector3(), q0 = new THREE.Quaternion(), d = new THREE.Vector3(), back = new THREE.Vector3(), e = new THREE.Euler(0, 0, 0, 'YXZ'), q = new THREE.Quaternion(), out = { fov: 0, back: 0, deg: 0 };
  ctx.bus.on('shake', s => {
    const T = ctx.time, c = ctx.render.camera; if (T.rewinding || s.amount < .6) return; const tier = s.amount < 1.12 ? 0 : s.amount < 2.2 ? 1 : 2, R = TIER[tier][5];
    d.set(s.pos[0], s.pos[1], s.pos[2]).sub(c.position); const l = d.length() || 1; d.multiplyScalar(1 / l); const k = (.85 + .15 * Math.min(1, s.amount / [1, 2.1, 3.2][tier])) / (1 + (l / R) ** 2); if (k < .12) return;
    // 同一下炸出来的几个事件只算最大的，不叠成一团
    let w = H[0]; for (const h of H) { if (h.on && T.real - h.r < .09 && T.real >= h.r) { if (TIER[h.tier][0] * h.k >= TIER[tier][0] * k) return; w = h; break; } if (!h.on) w = h; else if (w.on && h.r < w.r) w = h; }
    if (!w.on) live++; w.on = true; w.t = T.now; w.r = T.real; w.k = k; w.tier = tier; w.seed = ++n % 97; d.y *= .5;
    // 背后有墙就少退一点
    let m: number = TIER[tier][1]; const hit = ctx.destruction.raycast(c.position, back.copy(d).negate().normalize(), m + .25); if (hit) m = Math.max(0, hit.distance - .25); const f = m / TIER[tier][1]; w.x = -d.x * f; w.y = -d.y * f; w.z = -d.z * f;
  });
  ctx.bus.on('reset', () => { for (const h of H) h.on = false; live = 0; });
  // 松开倒流：晚于现在的作废，早于现在的按现在的年龄接着走
  ctx.bus.on('rewind', x => { const T = ctx.time; for (const h of H) if (h.on) { if (x.active) continue; if (h.t > T.now) { h.on = false; live--; } else h.r = T.real - (T.now - h.t); } });
  return {
    /** 自检：这一帧加了多少度视角、退了几米、抖了几度 */ out,
    before() {
      out.fov = out.back = out.deg = 0; if (!live) return; const T = ctx.time, gain = ctx.tuning['镜头.震动']?.value ?? 1, slow = T.rewinding ? 0 : 1 - Math.min(1, T.scale); let fov = 0, rx = 0, ry = 0, rz = 0; back.set(0, 0, 0);
      for (const h of H) {
        if (!h.on) continue; const age = T.now - h.t, u = T.rewinding ? age : T.real - h.r; if (!T.rewinding && u > SPAN && age > 95) { h.on = false; live--; continue; } if (u < 0 || u > SPAN) continue;
        const [F, , D, tau, base] = TIER[h.tier], pf = punch(u) * h.k, pb = punch(u * .8) * h.k * TIER[h.tier][1]; fov += F * pf; back.x += h.x * pb; back.y += h.y * pb; back.z += h.z * pb;
        const a = D * h.k * Math.exp(-u / tau) * Math.min(1, u * 60) * (1 - ss(1.2, SPAN, u)) * (base + (1 - base) * slow), x = u * 24, s = h.seed; rx += a * (noise(x, s) + .4 * noise(x * 2.1, s + 1)); ry += a * .8 * (noise(x * .93, s + 2) + .4 * noise(x * 2.3, s + 3)); rz += a * .9 * noise(x * .8, s + 4);
      }
      fov = Math.max(-2.5, Math.min(MAXFOV, fov)) * gain; if (Math.abs(fov) + Math.abs(rx) + Math.abs(ry) + Math.abs(rz) + back.lengthSq() < 1e-4 || !gain) return;
      const c = ctx.render.camera, g = gain * Math.PI / 180; p0.copy(c.position); q0.copy(c.quaternion); fov0 = c.fov; moved = true; out.fov = fov; out.back = back.length() * gain; out.deg = Math.hypot(rx, ry) * gain;
      c.position.addScaledVector(back, gain); const low = ctx.destruction.groundHeight(c.position.x, c.position.z) + .18; if (c.position.y < low) c.position.y = Math.min(low, p0.y); c.quaternion.multiply(q.setFromEuler(e.set(rx * g, ry * g, rz * g))); c.fov = fov0 + fov; c.updateProjectionMatrix(); c.updateMatrixWorld();
    },
    after() { if (!moved) return; moved = false; const c = ctx.render.camera; c.position.copy(p0); c.quaternion.copy(q0); if (c.fov !== fov0) { c.fov = fov0; c.updateProjectionMatrix(); } c.updateMatrixWorld(); },
  };
}
