// 冰封碎城：寒潮从落点贴着地面和墙往外冲，整个街角发白；全场静一拍；一掌拍地，裂缝辐射出去，冻住的一切同时碎裂垮塌。
import type { Act, Make } from './core';
import { v3 } from './core';
import type { V3 } from '../core/contracts';
import { groundAt, slabFog, walls } from './ult';
import { relics } from './relics';
import * as THREE from 'three';

const REACH = 32, SLAM = 1.50, PALM = 1.88, ICE: V3 = [.60, .66, .74], FOG: V3 = [.50, .60, .74];
export const shatter: Make = (ctx, core) => { const R = relics(ctx), o = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0); return {
  id: 'shatter', name: '冰封碎城', cooldown: 10,
  press() {
    const { point, normal } = core.aim(120), C = groundAt(ctx, point, normal, 5, 34, 17), D = ctx.destruction, fx = ctx.fx, gy = (x: number, z: number) => D.groundHeight(x, z) || 0, P = ctx.player.pos;
    const W = [...walls(ctx, C, 3.2, 12, REACH + 6), ...walls(ctx, C, 10, 12, REACH + 6, .5), ...walls(ctx, C, 18, 8, REACH + 6, .25)], when = (d: number) => .12 + d / 27, dist = Math.hypot(C[0] - P.x, C[2] - P.z) || 1, ux = (C[0] - P.x) / dist, uz = (C[2] - P.z) / dist;
    const cues: Act['cues'] = [], at = (t: number, f: () => void) => cues.push([t, f]), spot = (n: number, r: number, a0: number) => Array.from({ length: n }, (_, i): V3 => { const a = a0 + i / n * 6.283 + .3 * Math.sin(i * 5.7 + a0), d = r * (.85 + .3 * Math.abs(Math.sin(i * 3.3))), x = C[0] + Math.cos(a) * d, z = C[2] + Math.sin(a) * d; return [x, gy(x, z), z]; });
    // 一、寒潮
    at(0, () => { ctx.player.pose('hold', 0); ctx.bus.emit('spell', { id: 'shatter', phase: 'charge', pos: C }); });
    at(.08, () => { ctx.bus.emit('freeze', { pos: C, radius: 9 }); D.damage({ shape: 'sphere', pos: [C[0], C[1] + 3, C[2]], radius: REACH, amount: 1.45, kind: 'frost', impulse: 0 }); });
    // 地上的霜：好几片叠着往外铺，不是一个大圆
    [C, ...spot(5, 11, 1.1), ...spot(9, 21, .5)].forEach((p, i) => at(when(Math.hypot(p[0] - C[0], p[2] - C[2]) * .8), () => ctx.render.decal({ pos: p, normal: [0, 1, 0], radius: i ? 11.5 : 13, kind: 'frost', birth: ctx.time.now, grow: 1.1 })));
    at(.2, () => fx.spawn('coldFog', { pos: C, radius: 15, duration: 6, intensity: .8, color: FOG })); at(.75, () => D.damage({ shape: 'sphere', pos: [C[0], C[1] + 8, C[2]], radius: REACH, amount: 1.2, kind: 'frost', impulse: 0 }));
    [...spot(4, 13, .3), ...spot(6, 23, .9)].forEach((p, i) => at(when(Math.hypot(p[0] - C[0], p[2] - C[2])) + i * .013, () => { fx.spawn('frostSpread', { pos: p, radius: i < 4 ? 5 : 4, duration: 8 }); if (i % 3 === 0) fx.spawn('coldFog', { pos: p, radius: 9, duration: 5, intensity: .6, color: FOG }); }));
    W.forEach((w, i) => at(when(w.d) + i * .004, () => { if (w.kind !== 'static' && i % 3 === 0) fx.spawn('frostSpread', { pos: [w.p[0] + w.n[0] * .05, w.p[1], w.p[2] + w.n[2] * .05], dir: w.n, radius: 2.6, duration: 6 }); }));
    // 二、静一拍：手举着，时间几乎停住
    at(SLAM, () => ctx.player.pose('slam')); at(SLAM + .16, () => ctx.slowmo('shatter', .1, .8));
    // 三、拍地
    at(PALM, () => { ctx.bus.emit('spell', { id: 'shatter', phase: 'release', pos: C }); ctx.bus.emit('shake', { pos: v3(P), amount: 1.7, duration: 1.1 }); fx.spawn('shockwave', { pos: [P.x + ux * .8, P.y + .05, P.z + uz * .8], radius: 9, intensity: .7, color: ICE }); });
    // 裂缝从手掌下面开始：人这一秒多里可能走开了，所以拍下去那一刻再取位置
    [0, -.34, .30, -.72, .66, -1.15, 1.08].forEach((a, i) => at(PALM + i * .034, () => { const vx = C[0] - P.x, vz = C[2] - P.z, l = Math.hypot(vx, vz) || 1, c = Math.cos(a), s = Math.sin(a), L = (l + 17) * (1 - Math.abs(a) * .38), x0 = P.x + vx / l * .7, z0 = P.z + vz / l * .7, x = x0 + (vx * c - vz * s) / l * L, z = z0 + (vz * c + vx * s) / l * L; fx.spawn('groundCrack', { pos: [x0, P.y, z0], to: [x, gy(x, z), z], radius: i ? 1.9 : 3, intensity: 1, color: ICE }); }));
    const hitAt = PALM + .16 + Math.min(.45, dist / 60);
    at(hitAt, () => { ctx.bus.emit('shake', { pos: C, amount: 2.4, duration: 1.4 }); D.damage({ shape: 'sphere', pos: [C[0], C[1] + 2, C[2]], radius: 19, amount: 2.6, kind: 'quake', impulse: 9, upBias: .9 }); fx.spawn('groundDust', { pos: C, radius: 21, intensity: 1.3, color: ICE }); });
    at(hitAt + .09, () => { D.damage({ shape: 'sphere', pos: [C[0], C[1] + 3, C[2]], radius: 31, amount: 1.5, kind: 'quake', impulse: 5, upBias: .8 }); ctx.bus.emit('impact', { pos: C, normal: [0, 1, 0], energy: 4e5, mat: 'concrete' }); });
    // 最近那栋楼的底柱：裂缝到了就断
    const near = W.filter(w => w.kind === 'piece').sort((a, b) => a.d - b.d)[0]; if (near) at(hitAt + .13, () => { const [x, , z] = near.p, tx = -near.n[2], tz = near.n[0], ix = near.n[0] * 1.5, iz = near.n[2] * 1.5; D.damage({ shape: 'capsule', pos: [x - ix - tx * 7, C[1] + 2, z - iz - tz * 7], to: [x - ix + tx * 7, C[1] + 2, z - iz + tz * 7], radius: 5, amount: 4.5, kind: 'quake', impulse: 6, dir: [near.n[0], .2, near.n[2]] }); });
    // 碎冰从地上、墙上一起炸开
    [...spot(3, 5, 1.7), ...spot(5, 13, .2), ...spot(5, 22, 2.2)].forEach((p, i) => at(hitAt + .02 + Math.hypot(p[0] - C[0], p[2] - C[2]) / 90 + i * .006, () => { fx.spawn('glassBurst', { pos: [p[0], p[1] + .5, p[2]], dir: [0, 1, 0], radius: 2.2, intensity: 2 }); slabFog(ctx, p, i); }));
    W.forEach((w, i) => at(hitAt + .04 + w.d / 80, () => { fx.spawn('glassBurst', { pos: [w.p[0] + w.n[0] * .25, w.p[1], w.p[2] + w.n[2] * .25], dir: w.n, radius: 2.4, intensity: 1.5 }); if (i % 5 === 0) ctx.bus.emit('glass', { pos: w.p, normal: w.n, area: 7, vel: [w.n[0] * 3, 0, w.n[2] * 3] }); }));
    at(hitAt + .5, () => fx.spawn('coldFog', { pos: C, radius: 24, duration: 6, intensity: .8, color: FOG }));
    // 冰柱：一丛一丛从地上、车顶、墙上顶出来，拍地那一波到了就炸碎。位置和时刻在出手时头几帧里算好，写进去就不用管
    const born = ctx.time.now, rnd = ctx.rand, burst = (d: number) => born + hitAt + .02 + d / 85;
    const clump = (p: V3, n: V3, d: number, big: number, count: number, t0: number) => { const g = gy(p[0], p[2]), away = Math.atan2(p[2] - C[2], p[0] - C[0]); for (let k = 0; k < count; k++) { const a = rnd() * 6.283, w = k ? .15 + .7 * rnd() : .16 * rnd(), q = big * (k ? .10 + .34 * rnd() : 0), sx = Math.cos(a), sz = Math.sin(a), up = n[1] > .6; // 主晶直着，旁边的往外歪
      const dir: V3 = up ? [sx * w + n[0], 1, sz * w + n[2]] : [n[0] + sx * w, .15 + (rnd() - .35) * .7, n[2] + sz * w], L = big * (k ? .16 + .62 * rnd() ** 2 : 1), at0: V3 = up ? [p[0] + sx * q, p[1] - .05, p[2] + sz * q] : [p[0] - n[2] * sx * q, p[1] + sz * q, p[2] + n[0] * sx * q], v = 3 + 6 * rnd(), va = away + (rnd() - .5) * 1.4;
      R.spike(at0, dir, L, L * (.09 + .15 * rnd()) * (L > 1 ? .75 : 1.1), born + t0 + k * .022, burst(d) + rnd() * .06, up ? [Math.cos(va) * v, 3.5 + 6 * rnd(), Math.sin(va) * v] : [n[0] * v + sx * 2, 1 + 3 * rnd(), n[2] * v + sz * 2], g, rnd(), ctx.time.now); } };
    // 几道冰脊从落点往外冲，晶体挤着、朝外倒，越往外越高再收住；其余零散长在车、杆子、花箱上
    const a0 = rnd() * 6.283; for (let q = 0; q < 6; q++) at(.01 + q * .017, () => { const base = a0 + q * 1.047 + (rnd() - .5) * .5, L = 11 + 11 * rnd(), n = 12; for (let k = 0; k < n; k++) { const u = (k + .3 + .5 * rnd()) / n, d = 1.5 + L * u, a = base + .16 * Math.sin(u * 5 + q * 2) + (rnd() - .5) * .10, x = C[0] + Math.cos(a) * d, z = C[2] + Math.sin(a) * d; if (Math.hypot(x - P.x, z - P.z) < 3.6) continue; const h = D.raycast(o.set(x, C[1] + 5, z), down, 7); if (!h || h.normal.y < .5 || h.point.y > C[1] + 2.2) continue; clump([x, h.point.y, z], [Math.cos(a) * .45, 1, Math.sin(a) * .45], d, (.45 + 1.75 * Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 1.5) * (.7 + .5 * rnd()) * (h.point.y > gy(x, z) + .3 ? .28 : 1), 7, when(d)); } }); // 一帧一道，不挤在出手那一帧
    at(.115, () => { for (const b of D.nearbyBodies(C, 24, 24)) { const d = Math.hypot(b.pos[0] - C[0], b.pos[2] - C[2]), h = D.raycast(o.set(b.pos[0], b.pos[1] + 4, b.pos[2]), down, 6); if (h && h.normal.y > .5) clump([h.point.x, h.point.y, h.point.z], [0, 1, 0], d, .14 + .3 * rnd(), 5, when(d) + .1); } });
    at(.13, () => W.forEach((w, i) => { if (i < 12) clump([w.p[0] + w.n[0] * .5, gy(w.p[0] + w.n[0] * .5, w.p[2] + w.n[2] * .5), w.p[2] + w.n[2] * .5], [w.n[0] * .35, 1, w.n[2] * .35], w.d, .4 + 1.1 * rnd(), 6, when(w.d) + .1); })); // 墙脚也堆一丛
    core.play({ id: 'shatter', dur: 5, cues: cues.sort((a, b) => a[0] - b[0]) });
  },
}; };
