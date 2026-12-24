// 地裂：右掌拍地那一刻起，裂缝沿准星方向约 40 米每秒跑出去。伤害跟着裂口走；经过楼底时楼先抖、掉渣，半秒后柱子一排排断，再往下坐。
import type { V3 } from '../core/contracts';
import { placedList } from '../city';
import type { Act, Make } from './core';
import { v3 } from './core';

/** 裂缝沿线碰到的一栋：进、出的里程（米） */
interface Cross { a: number; b: number; soft: boolean; at: V3; size: V3; yaw: number }
export const quake: Make = (ctx, core) => {
  core.knob('地裂长度', 1, .4, 2); core.knob('地裂强度', 1, .3, 3);
  const G = (x: number, z: number) => ctx.destruction.groundHeight(x, z);
  function crossing(ox: number, oz: number, dx: number, dz: number, L: number) {
    const out: Cross[] = []; for (const p of placedList()) {
      if (!/^(zakkyo|tower|rail_seg)/.test(p.item.a)) continue; const [sx, sy, sz] = p.asset.size, hx = sx / 2 + 2, hz = sz / 2 + 2, c = Math.cos(p.item.yaw), s = Math.sin(p.item.yaw), rx = ox - p.item.p[0], rz = oz - p.item.p[2]; // 转进楼自己的坐标。擦着墙边 2 米内过去也算，那一侧的柱子照断
      const lx = rx * c - rz * s, lz = rx * s + rz * c, ex = dx * c - dz * s, ez = dx * s + dz * c; let t0 = 0, t1 = L; for (const [o, d, h] of [[lx, ex, hx], [lz, ez, hz]]) { if (Math.abs(d) < 1e-6) { if (Math.abs(o) > h) t1 = -1; continue; } const u = (-h - o) / d, v = (h - o) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); }
      if (t1 > t0 + .5) out.push({ a: t0, b: t1, soft: !/^tower/.test(p.item.a), at: p.item.p, size: [sx, sy, sz], yaw: p.item.yaw });
    } return out;
  }
  function go() {
    const k = core.tune('地裂强度'), L = 44 * core.tune('地裂长度'), h = core.hand(), t = core.aim(); let dx = t.point.x - h.x, dz = t.point.z - h.z, l = Math.hypot(dx, dz); if (l < 2) { dx = -Math.sin(ctx.player.yaw); dz = -Math.cos(ctx.player.yaw); l = 1; } dx /= l; dz /= l;
    const O: V3 = [h.x + dx * .3, G(h.x, h.z), h.z + dz * .3], v = Math.max(18, L / 1.1), D = ctx.destruction, cues: Act['cues'] = [], bus = ctx.bus, at = (q: number, y = .1): V3 => { const x = O[0] + dx * q, z = O[2] + dz * q; return [x, G(x, z) + y, z]; }; // 速度公式和特效 groundCrack 一致，裂口走到哪伤害到哪
    cues.push([0, () => {
      bus.emit('spell', { id: 'quake', phase: 'release', pos: O }); bus.emit('quake', { pos: O, dir: [dx, 0, dz], length: L, strength: Math.min(1.6, .8 + .4 * k) }); bus.emit('shake', { pos: O, amount: .75, duration: .5 });
      ctx.fx.spawn('shockwave', { pos: [O[0], O[1] + .1, O[2]], radius: 4.2, intensity: .55 }); ctx.fx.spawn('waterSplash', { pos: O, radius: 1.1, intensity: 1 }); ctx.render.decal({ pos: O, normal: [0, 1, 0], radius: 1.5, kind: 'crack', birth: ctx.time.now, grow: .12, seed: ctx.rand() * 100 });
    }]);
    for (let q = 1.4; q < L; q += 2.4) cues.push([q / v, () => D.damage({ shape: 'capsule', pos: at(q - 1.2), to: at(q + 1.2), radius: 2.6, amount: .55 * k, kind: 'quake', impulse: 5.2 * Math.sqrt(k), upBias: 2 })]);
    for (let q = 9; q < L; q += 9) cues.push([q / v, () => bus.emit('shake', { pos: at(q), amount: .5, duration: .45 })]);
    for (const c of crossing(O[0], O[2], dx, dz, L)) {
      const t0 = c.a / v, R = ctx.rand, cs = Math.cos(c.yaw), sn = Math.sin(c.yaw), face = (y0: number, y1: number): [V3, V3] => { // 外墙上随便一点和它的朝外方向
        const side = Math.floor(R() * 4), u = (R() - .5) * .94, lx = side < 2 ? (side ? -.5 : .5) : u, lz = side < 2 ? u : side === 2 ? .5 : -.5, x = lx * c.size[0], z = lz * c.size[2], nx = side < 2 ? Math.sign(lx) : 0, nz = side < 2 ? 0 : Math.sign(lz); return [[c.at[0] + x * cs + z * sn, y0 + (y1 - y0) * R(), c.at[2] - x * sn + z * cs], [nx * cs + nz * sn, 0, -nx * sn + nz * cs]]; };
      // 先抖：灰从墙缝里簌簌往下掉，招牌、空调、玻璃零星脱落
      cues.push([t0, () => bus.emit('shake', { pos: at((c.a + c.b) / 2), amount: .8, duration: 1.5 })]);
      for (let i = 0; i < 16; i++) cues.push([t0 + .06 + i * .07, () => { const [p, n] = face(3, c.size[1] * .95); bus.emit('dust', { pos: [p[0] + n[0] * .3, p[1], p[2] + n[2] * .3], radius: .5 + .6 * R(), density: .5, vel: [n[0] * 1.2, -3, n[2] * 1.2] }); if (i % 2 === 0) bus.emit('fracture', { pos: p, size: .35, mat: 'concrete', vel: [n[0] * 1.5, -1, n[2] * 1.5], count: 3 }); }]);
      for (let i = 0; i < 7; i++) cues.push([t0 + .1 + i * .13, () => { const [p, n] = face(3.5, c.size[1]); D.damage({ shape: 'sphere', pos: p, radius: 2.2, amount: .55 * k, kind: 'quake', impulse: 1.6, dir: [n[0], -.3, n[2]] }); }]);
      if (!c.soft) continue;
      // 再断：炸心压在地面以下，只够着一层柱脚，不把二层也掀了
      let i = 0; for (let q = c.a + .5; q < c.b + 1; q += 2.6, i++) cues.push([t0 + .62 + i * .11, () => { const p = at(q, -3); D.damage({ shape: 'sphere', pos: p, radius: 7, amount: 8 * k, kind: 'quake', impulse: 3.2 }); bus.emit('shake', { pos: at(q), amount: .5, duration: .4 }); }]);
    }
    core.play({ id: 'quake', dur: 4, cues: cues.sort((a, b) => a[0] - b[0]) });
  }
  return {
    id: 'quake', name: '地裂', cooldown: 1.45,
    press() {
      ctx.player.pose('slam'); ctx.bus.emit('spell', { id: 'quake', phase: 'charge', pos: v3(core.hand()) }); const gait = (ctx.player as unknown as { gait?: { slam: number } }).gait;
      // 等掌心真的贴地；人在空中就等落地。5 秒还没拍到就算了
      const wait: Act = core.play({ id: 'quake', dur: 5, held: true, cues: [], tick(age) { if (age < .12 || (gait ? gait.slam < 0 : age < .3)) return; core.finish(wait); go(); } });
    },
  };
};
