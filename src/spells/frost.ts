// 寒潮：掌心推出一股白气，霜贴着地一路铺到准星处，再一圈圈往外爬、爬上墙。伤害跟着霜的前沿走：构件变脆，一直脆着。
// 冻过的地方再被打碎时，多迸一把冰碴和白霜气。
import * as THREE from 'three';
import type { V3 } from '../core/contracts';
import { v3, type Act, type Make } from './core';

const SPEED = 17, MIST: V3 = [.62, .67, .72], GROW = 5;
export const frost: Make = (ctx, core) => {
  ctx.tuning['寒潮范围'] = { value: 10, min: 4, max: 16, label: '寒潮范围（米）' }; ctx.tuning['寒潮脆化'] = { value: .8, min: .2, max: 1, label: '寒潮脆化' };
  const zones: { t: number; p: V3; r: number }[] = [], D = ctx.destruction; let round = 0, used = 0;
  ctx.bus.on('reset', () => { zones.length = 0; }); ctx.bus.on('rewind', e => { if (!e.active) for (let i = zones.length - 1; i >= 0; i--) if (zones[i].t > ctx.time.now) zones.splice(i, 1); });
  const frozen = (p: V3) => { const now = ctx.time.now; for (const z of zones) if (now > z.t + .3 && now < z.t + 90 && (p[0] - z.p[0]) ** 2 + (p[1] - z.p[1]) ** 2 + (p[2] - z.p[2]) ** 2 < z.r * z.r) return true; return false; };
  ctx.bus.on('fracture', e => {
    if (ctx.time.rewinding || !zones.length || !frozen(e.pos)) return; const now = ctx.time.now; if (now - round > .25 || now < round) { round = now; used = 0; } if (used++ > 5) return;
    ctx.fx.spawn('glassBurst', { pos: [...e.pos], radius: Math.min(1.6, .5 + e.size * .6), intensity: .75, vel: [e.vel[0] * .5, Math.max(1, e.vel[1] * .5), e.vel[2] * .5] }); ctx.fx.spawn('dustPuff', { pos: [...e.pos], radius: Math.min(2, .7 + e.size * .5), intensity: .55, color: MIST, vel: [e.vel[0] * .25, .4, e.vel[2] * .25] });
  });
  return {
    id: 'frost', name: '寒潮', cooldown: 1.3,
    press() {
      ctx.player.pose('cast'); const { point, normal } = core.aim(60), R = core.tune('寒潮范围'), amt = core.tune('寒潮脆化'), P = ctx.player.pos, n = v3(normal), wall = normal.y < .5, p = v3(point), gy = (x: number, z: number) => D.groundHeight(x, z) || 0;
      const dx = p[0] - P.x, dz = p[2] - P.z, L = Math.max(.5, Math.hypot(dx, dz)), ux = dx / L, uz = dz / L, T0 = .13, T1 = T0 + L / SPEED, cues: Act['cues'] = [];
      const hurt = (q: V3, r: number, a: number) => D.damage({ shape: 'sphere', pos: q, radius: r, amount: a, kind: 'frost', impulse: 0 });
      const mark = (q: V3, r: number) => { zones.push({ t: ctx.time.now, p: q, r }); if (zones.length > 40) zones.shift(); };
      cues.push([.02, () => ctx.bus.emit('spell', { id: 'frost', phase: 'charge', pos: v3(core.hand()) })], [.1, () => { const h = v3(core.hand()); ctx.bus.emit('spell', { id: 'frost', phase: 'release', pos: h }); ctx.lights.flash({ pos: [h[0] + ux, h[1], h[2] + uz], color: [.6, .8, 1], intensity: 40, range: 14, duration: .6, curve: a => Math.exp(-a * 5) }); }]);
      // 掌心的白气：前几口快，后几口慢，往准星方向扑、往下沉
      const H = core.hand(), aim = point.clone().sub(H).normalize(); for (let i = 0; i < 6; i++) cues.push([.09 + i * .045, () => { const h = v3(core.hand()), v = 15 - i * 1.6, j = () => (ctx.rand() - .5) * .5; ctx.fx.spawn('dustPuff', { pos: [h[0] + aim.x * .7, h[1] + aim.y * .7, h[2] + aim.z * .7], dir: v3(aim), radius: .55 + .1 * i, intensity: .5, color: MIST, vel: [aim.x * v + j(), aim.y * v - .7, aim.z * v + j()] }); }]);
      // 一路铺过去：三四块大小不一的霜斑首尾相接
      const m = Math.min(5, Math.floor(L / 2.9)); for (let i = 0; i < m; i++) { const d = Math.min(3.6, L * .5) + (L - 3.6) * i / Math.max(1, m), s = (i % 2 ? 1 : -1) * (.3 + 1.1 * ctx.rand()), x = P.x + ux * d - uz * s, z = P.z + uz * d + ux * s, r = 1.5 + 2.1 * d / L + .9 * ctx.rand(), q: V3 = [x, gy(x, z), z]; cues.push([T0 + d / SPEED, () => { ctx.fx.spawn('frostSpread', { pos: q, radius: r, duration: 8 }); hurt([q[0], q[1] + .6, q[2]], r * 1.2, amt); mark(q, r * 1.2); ctx.fx.spawn('groundDust', { pos: q, radius: r * 1.1, intensity: .4, color: MIST }); }]); }
      // 主霜面
      const foot: V3 = wall ? [p[0] + n[0] * .8, gy(p[0] + n[0] * .8, p[2] + n[2] * .8), p[2] + n[2] * .8] : p, low = p[1] - foot[1] < R * .8;
      cues.push([T1, () => { if (wall) ctx.fx.spawn('frostSpread', { pos: p, dir: n, radius: R * .8, duration: 8, intensity: .5 }); if (!wall || low) ctx.fx.spawn('frostSpread', { pos: foot, radius: wall ? R * .75 : R, duration: 8, intensity: .5 }); ctx.bus.emit('freeze', { pos: wall && !low ? p : foot, radius: R }); mark(p, R); ctx.lights.flash({ pos: [p[0] + n[0], p[1] + n[1] + .6, p[2] + n[2]], color: [.62, .8, 1], intensity: 160, range: 22, duration: 1.6, curve: a => Math.min(1, a * 8) * Math.exp(-a * 3) }); }], [T1 + .25, () => ctx.fx.spawn('coldFog', { pos: foot, radius: R * 1.2, duration: 5, intensity: .45 })]);
      const mark0: [V3, number][] = [], N = 7, tg = R / GROW; for (let i = 1; i <= N; i++) { const f = i / N; cues.push([T1 + tg * (1 - Math.sqrt(1 - f)), () => hurt([p[0], p[1] + (wall ? 0 : .5), p[2]], R * f + .9, amt)]); }
      // 霜爬到墙根就往墙上爬
      if (!wall) { const o = new THREE.Vector3(p[0], p[1] + 1.1, p[2]), d = new THREE.Vector3(), got: V3[] = []; for (let i = 0; i < 16 && got.length < 6; i++) { const a = i * .3927 + .2; d.set(Math.cos(a), 0, Math.sin(a)); const h = D.raycast(o, d, R); if (!h || Math.abs(h.normal.y) > .3 || (h.kind !== 'piece' && h.kind !== 'static') || got.some(g => Math.hypot(g[0] - h.point.x, g[2] - h.point.z) < 3)) continue; const q = v3(h.point), w = v3(h.normal), r = Math.min(6.2, (R - h.distance) * .9 + 2.2); got.push(q); q[1] = p[1] + r * .42; const f = Math.min(1, h.distance / R); cues.push([T1 + tg * (1 - Math.sqrt(1 - f)) + .1, () => { ctx.fx.spawn('frostSpread', { pos: q, dir: w, radius: r, duration: 8, intensity: .6 }); hurt(q, r * .7, amt * .8); }], [T1 + tg + .6, () => hurt(q, r * 1.15, amt * .8)]); mark0.push([q, r]); } }
      cues.push([T1 + tg * .5, () => { for (const [q, r] of mark0) mark(q, r); }], [T1 + tg, () => ctx.bus.emit('spell', { id: 'frost', phase: 'end', pos: p })]); cues.sort((a, b) => a[0] - b[0]); core.play({ id: 'frost', dur: T1 + tg + 1, cues });
    },
  };
};
