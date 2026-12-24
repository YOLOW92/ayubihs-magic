// 冰封碎城：寒潮从落点贴着地面和墙往外冲，整个街角发白；全场静一拍；一掌拍地，裂缝辐射出去，冻住的一切同时碎裂垮塌。
import { slabFog } from './ult';
import type { Act, Make } from './core';
import { v3 } from './core';
import type { V3 } from '../core/contracts';
import { groundAt, walls } from './ult';

const REACH = 32, SLAM = 1.42, PALM = 1.80, ICE: V3 = [.66, .72, .80];
export const shatter: Make = (ctx, core) => ({
  id: 'shatter', name: '冰封碎城', cooldown: 10,
  press() {
    const { point, normal } = core.aim(120), C = groundAt(ctx, point, normal, 2, 48), D = ctx.destruction, fx = ctx.fx, gy = (x: number, z: number) => D.groundHeight(x, z) || 0, P = ctx.player.pos;
    const W = [...walls(ctx, C, 3.2, 12, REACH + 6), ...walls(ctx, C, 10, 12, REACH + 6, .5), ...walls(ctx, C, 18, 8, REACH + 6, .25)], when = (d: number) => .12 + d / 27, dist = Math.hypot(C[0] - P.x, C[2] - P.z) || 1, ux = (C[0] - P.x) / dist, uz = (C[2] - P.z) / dist;
    const cues: Act['cues'] = [], at = (t: number, f: () => void) => cues.push([t, f]), spot = (n: number, r: number, a0: number) => Array.from({ length: n }, (_, i): V3 => { const a = a0 + i / n * 6.283 + .3 * Math.sin(i * 5.7 + a0), d = r * (.85 + .3 * Math.abs(Math.sin(i * 3.3))), x = C[0] + Math.cos(a) * d, z = C[2] + Math.sin(a) * d; return [x, gy(x, z), z]; });
    // 一、寒潮
    at(0, () => { ctx.player.pose('hold', 0); ctx.bus.emit('spell', { id: 'shatter', phase: 'charge', pos: C }); });
    at(.08, () => { ctx.bus.emit('freeze', { pos: C, radius: 9 }); ctx.render.decal({ pos: C, normal: [0, 1, 0], radius: REACH, kind: 'frost', birth: ctx.time.now, grow: 1.15 }); D.damage({ shape: 'sphere', pos: [C[0], C[1] + 3, C[2]], radius: REACH, amount: 1.45, kind: 'frost', impulse: 0 }); });
    at(.2, () => fx.spawn('coldFog', { pos: C, radius: 15, duration: 7, intensity: 1 })); at(.75, () => D.damage({ shape: 'sphere', pos: [C[0], C[1] + 8, C[2]], radius: REACH, amount: 1.2, kind: 'frost', impulse: 0 }));
    [...spot(4, 13, .3), ...spot(6, 23, .9)].forEach((p, i) => at(when(Math.hypot(p[0] - C[0], p[2] - C[2])) + i * .013, () => { fx.spawn('frostSpread', { pos: p, radius: i < 4 ? 5 : 4, duration: 8 }); if (i % 3 === 0) fx.spawn('coldFog', { pos: p, radius: 9, duration: 6, intensity: .8 }); }));
    W.forEach((w, i) => at(when(w.d) + i * .004, () => { if (w.kind === 'static') ctx.render.decal({ pos: w.p, normal: w.n, radius: 6.5, kind: 'frost', birth: ctx.time.now, grow: .7 }); else if (i % 3 === 0) fx.spawn('frostSpread', { pos: [w.p[0] + w.n[0] * .05, w.p[1], w.p[2] + w.n[2] * .05], dir: w.n, radius: 2.6, duration: 6 }); }));
    // 二、静一拍：手举着，时间几乎停住
    at(SLAM, () => ctx.player.pose('slam')); at(SLAM + .16, () => ctx.slowmo('shatter', .1, .8));
    // 三、拍地
    at(PALM, () => { ctx.bus.emit('spell', { id: 'shatter', phase: 'release', pos: C }); ctx.bus.emit('shake', { pos: v3(P), amount: 1.7, duration: 1.1 }); fx.spawn('shockwave', { pos: [P.x + ux * .8, P.y + .05, P.z + uz * .8], radius: 9, intensity: .7, color: ICE }); });
    const len = dist + 17, x0 = P.x + ux * .7, z0 = P.z + uz * .7; [0, -.34, .30, -.72, .66, -1.15, 1.08].forEach((a, i) => { const c = Math.cos(a), s = Math.sin(a), L = len * (1 - Math.abs(a) * .38), x = x0 + (ux * c - uz * s) * L, z = z0 + (uz * c + ux * s) * L; at(PALM + i * .034, () => fx.spawn('groundCrack', { pos: [x0, P.y, z0], to: [x, gy(x, z), z], radius: i ? 1.9 : 3, intensity: 1 })); });
    const hitAt = PALM + .16 + Math.min(.45, dist / 60);
    at(hitAt, () => { ctx.bus.emit('shake', { pos: C, amount: 2.4, duration: 1.4 }); D.damage({ shape: 'sphere', pos: [C[0], C[1] + 2, C[2]], radius: 19, amount: 2.6, kind: 'quake', impulse: 9, upBias: .9 }); fx.spawn('dustSurge', { pos: C, radius: 13, intensity: .85, color: ICE }); });
    at(hitAt + .09, () => { D.damage({ shape: 'sphere', pos: [C[0], C[1] + 3, C[2]], radius: 31, amount: 1.5, kind: 'quake', impulse: 5, upBias: .8 }); ctx.bus.emit('impact', { pos: C, normal: [0, 1, 0], energy: 4e5, mat: 'concrete' }); });
    // 最近那栋楼的底柱：裂缝到了就断
    const near = W.filter(w => w.kind === 'piece').sort((a, b) => a.d - b.d)[0]; if (near) at(hitAt + .13, () => { const [x, , z] = near.p, tx = -near.n[2], tz = near.n[0], ix = near.n[0] * 1.5, iz = near.n[2] * 1.5; D.damage({ shape: 'capsule', pos: [x - ix - tx * 7, C[1] + 2, z - iz - tz * 7], to: [x - ix + tx * 7, C[1] + 2, z - iz + tz * 7], radius: 5, amount: 4.5, kind: 'quake', impulse: 6, dir: [near.n[0], .2, near.n[2]] }); });
    // 碎冰从地上、墙上一起炸开
    [...spot(3, 5, 1.7), ...spot(5, 13, .2), ...spot(5, 22, 2.2)].forEach((p, i) => at(hitAt + .02 + Math.hypot(p[0] - C[0], p[2] - C[2]) / 90 + i * .006, () => { fx.spawn('glassBurst', { pos: [p[0], p[1] + .5, p[2]], dir: [0, 1, 0], radius: 2.2, intensity: 2 }); slabFog(ctx, p, i); }));
    W.forEach((w, i) => at(hitAt + .04 + w.d / 80, () => { fx.spawn('glassBurst', { pos: [w.p[0] + w.n[0] * .25, w.p[1], w.p[2] + w.n[2] * .25], dir: w.n, radius: 2.4, intensity: 1.5 }); if (w.kind === 'static') ctx.render.decal({ pos: w.p, normal: w.n, radius: 3.4 + i % 3, kind: 'crack', birth: ctx.time.now, grow: .08 }); if (i % 5 === 0) ctx.bus.emit('glass', { pos: w.p, normal: w.n, area: 7, vel: [w.n[0] * 3, 0, w.n[2] * 3] }); }));
    at(hitAt + .5, () => fx.spawn('coldFog', { pos: C, radius: 27, duration: 9, intensity: 1.2 }));
    core.play({ id: 'shatter', dur: 5, cues: cues.sort((a, b) => a[0] - b[0]) });
  },
});
