// 爆炎：掌心一亮、空气一缩，压成一团火推出去，命中处爆开。单击一发；按住蓄力，半径最大约 2.2 倍，雨水和小石子被吸到掌心。
// 破坏分层：中心炸穿 → 近处掀翻 → 玻璃按冲击波走到的时刻一圈圈碎。车身被打烂的车零点几秒后殉爆、起火（不管是谁打烂的）。
import * as THREE from 'three';
import type { FxHandle, V3 } from '../core/contracts';
import { placedList } from '../city';
import type { Act, Make } from './core';
import { Track, clamp, ss, v3 } from './core';

const WIND = 0.07, SPEED = 115, WAVE = 62, FULL = 1.5, CLICK = 0.16;
const grow = (age: number) => { const c = clamp((age - CLICK) / FULL, 0, 1); return c * (2 - c); };
export const blast: Make = (ctx, core) => {
  core.knob('爆炸力度', 1, 0.3, 3); core.knob('蓄力倍数', 2.2, 1, 3);
  const hv = new THREE.Vector3(), P: V3 = [0, 0, 0]; let cur: (Act & { hum?: V3 }) | null = null, lastT = -99; const lastP: V3 = [0, 0, 0];

  /** 按住时掌心那团火 */
  function hold() {
    const track = new Track(), hum: V3 = v3(core.hand()); let light: { stop(): void } | null = null, told = false;
    const a: Act & { hum?: V3 } = core.play({ id: 'blast', dur: 30, held: true, cues: [],
      start() { light?.stop(); light = ctx.lights.flash({ pos: P0, color: [1, .5, .18], intensity: 1, range: 13, duration: 30, curve: g => (14 + 150 * grow(g)) * ss(0, .07, g) * (1 + .12 * Math.sin(g * 47) + .08 * Math.sin(g * 83 + 1)) }); },
      stop() { light?.stop(); if (told) ctx.bus.emit('spell', { id: 'blast', phase: 'end', pos: hum }); told = false; },
      tick(age) { const c = grow(age); if (age > CLICK) { if (!told) { told = true; ctx.bus.emit('spell', { id: 'blast', phase: 'charge', pos: hum }); } ctx.player.pose('hold', c * .55); } },
      draw(age) {
        const now = ctx.time.now; if (!ctx.time.rewinding && age <= a.dur) { core.ctx.player.hand(hv); track.put(now, hv.x, hv.y + .03, hv.z); } track.at(now, P0); hum[0] = P0[0]; hum[1] = P0[1]; hum[2] = P0[2];
        const c = grow(age), r = (.045 + .15 * c) * ss(0, .06, age) * (1 + .06 * Math.sin(age * 39)); core.kit.fire(P0[0], P0[1] + r * .5, P0[2], r, .55 + .6 * c, 0, 1, 0, .5 + c * .5, .37);
        if (c > .01) { const g = ctx.destruction.groundHeight(P0[0], P0[2]); core.kit.motes(0, { pos: P0, radius: 1.5 + 2.4 * c, amount: ss(0, .35, c), ground: g, size: 1, warm: 1, since: a.birth + CLICK, period: .75, stop: r * 1.4 }); ctx.render.distort({ pos: P0, radius: .5 + 1.0 * c, strength: 1.1 * ss(0, .4, c), kind: 'haze' }); ctx.render.distort({ pos: P0, radius: .35 + .55 * c, strength: -.45 * c, kind: 'lens' }); }
      } }); const P0: V3 = [...hum]; a.hum = hum; return a;
  }

  /** 出手：缩一下 → 飞出去 → 炸。s 是半径倍数 */
  function fire(s: number) {
    const from: V3 = [0, 0, 0], to: V3 = [0, 0, 0], n: V3 = [0, 1, 0], lamp: V3 = [0, 0, 0], palm = new Track(), dir: V3 = [0, 0, 0], r = .16 + .14 * (s - 1); let wall = false, solid = false, fly = -1;
    ctx.player.pose('cast');
    const a: Act = core.play({ id: 'blast', dur: 3, cues: [[WIND, () => {
      if (fly < 0) { // 目标只定一次：倒流回来再放，还是这一发
        const h = core.hand(); let t = core.aim(90); if (!t.hit) t = core.aim(48); /* 朝天打：近一点炸，看得清 */ v3to(from, h); v3to(to, t.point); v3to(n, t.normal); solid = !!t.hit; wall = solid && Math.abs(n[1]) < .5; const d = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) || 1; for (let k = 0; k < 3; k++) dir[k] = (to[k] - from[k]) / d; fly = d / SPEED; const T = WIND + fly;
         // 玻璃分四圈碎。刚在同一处炸过的，近圈早碎光了，只补最外一圈，省得物理线程白扫几遍
        const again = ctx.time.now - lastT < 1.5 && Math.hypot(to[0] - lastP[0], to[1] - lastP[1], to[2] - lastP[2]) < 7; lastT = ctx.time.now; v3to2(lastP, to); a.cues.push([T, () => burst(s, to, n, wall, solid, again)]); for (const q of again ? [24] : [8, 13.5, 20.5, 30]) { const R = q * Math.pow(s, .55); a.cues.push([T + (R - 4) / WAVE, () => ctx.destruction.damage({ shape: 'sphere', pos: [to[0] + n[0], to[1] + n[1], to[2] + n[2]], radius: R * 2, amount: .2, kind: 'crush', impulse: 0 })]); }
      }
      v3to2(lamp, from); ctx.lights.flash({ pos: lamp, color: [1, .56, .22], intensity: 700 * s * s, range: 18 + 6 * s, duration: fly + .02 });
      ctx.bus.emit('spell', { id: 'blast', phase: 'release', pos: [...from] }); ctx.bus.emit('shake', { pos: [...from], amount: .16 * s, duration: .18 });
      ctx.fx.spawn('embers', { pos: [...from], radius: .2, intensity: .25 * s, duration: .1 });
    }]],
      draw(age) {
        if (age < WIND) { if (!ctx.time.rewinding) { ctx.player.hand(hv); palm.put(ctx.time.now, hv.x, hv.y, hv.z); } palm.at(ctx.time.now, P); const u = age / WIND; core.kit.fire(P[0], P[1], P[2], r * (1.25 - .75 * u), .9 + 2.4 * u * u, 0, 1, 0, .3, .37); ctx.render.distort({ pos: P, radius: 1.1 * s * (1.15 - u), strength: .55 * u, kind: 'ring' }); return; }
        const u = age - WIND; if (u < .16 && fly >= 0) { const q = u / .16; ctx.render.distort({ pos: from, radius: .3 + 2.2 * s * q, strength: .8 * (1 - q) * (1 - q), kind: 'ring' }); core.kit.fire(from[0], from[1], from[2], r * (1 + 2 * q), 1.7 * (1 - q) ** 3, dir[0], dir[1], dir[2], .2, .7); }
        if (u > fly || fly < 0) return; const d = u * SPEED; for (let k = 0; k < 3; k++) P[k] = lamp[k] = from[k] + dir[k] * d; const g = r * (1.2 + 1.5 * ss(0, .22, u) + .1 * Math.sin(age * 90)); core.kit.fire(P[0], P[1], P[2], g, 2, dir[0], dir[1], dir[2], Math.min(8, d / g), .37); ctx.render.distort({ pos: P, radius: 1.1 * s, strength: .9, kind: 'haze' });
      } });
  }

  function burst(s: number, to: V3, n: V3, wall: boolean, solid: boolean, again: boolean) {
    const k = core.tune('爆炸力度'), c = Math.cbrt(k), D = ctx.destruction, off = wall ? .8 : solid ? .35 : 0, p: V3 = [to[0] + n[0] * off, to[1] + n[1] * off, to[2] + n[2] * off];
    ctx.bus.emit('explosion', { pos: p, radius: 5.5 * s * c, strength: s * s * s * k }); ctx.bus.emit('shake', { pos: p, amount: .95 * s * c, duration: .45 + .25 * s }); if (s > 1.7) ctx.slowmo('blast', .22, .07);
    // 打墙时炸心放在墙皮里面一点，碎块朝外崩，不是全推进屋里
    const q: V3 = wall ? [to[0] - n[0] * .7, to[1] - n[1] * .7, to[2] - n[2] * .7] : [to[0], to[1] - (solid ? .5 : 0), to[2]];
    D.damage({ shape: 'sphere', pos: q, radius: 4.8 * s * c, amount: 3.3 * k * Math.pow(s, .25), kind: 'blast', impulse: 15 * c * Math.sqrt(s), upBias: wall ? .2 : .5 });
    // 气浪掀东西。连着炸同一处时缩小一圈：一大片停稳的碎块每次都叫醒，物理线程扛不住
    D.damage({ shape: 'sphere', pos: p, radius: (again ? 7.5 : 11) * s * c, amount: .32, kind: 'crush', impulse: 7 * c * Math.sqrt(s), upBias: .3 });
    if (wall) ctx.render.decal({ pos: [...to], normal: [...n], radius: 3.4 * s * c, kind: 'scorch', birth: ctx.time.now + .03, grow: .2, seed: ctx.rand() * 100 });
    // 屋里东西着起来：找洞里面最近的楼板
    if (wall && s > 1.05) { hv.set(to[0] - n[0] * 1.8, to[1] + .4, to[2] - n[2] * 1.8); const h = D.raycast(hv, DOWN, 4); if (h) { const f = v3(h.point); core.play({ id: 'blast', dur: 1, cues: [[.35, () => ctx.bus.emit('ignite', { pos: f, radius: .7 * s, duration: 9 + 5 * s })]] }); } }
  }

  // ---------------- 殉爆 ----------------
  let cars: number[] | null = null; const cooked = new Map<number, number>(), wrecks: { p: V3; t: number }[] = [];
  ctx.bus.on('fracture', e => {
    if (e.mat === 'car' && e.size > 1.3 && !ctx.time.rewinding) wrecks.push({ p: [...e.pos], t: ctx.time.now });
  });
  /** 事件到的那一刻碎块的位置还没插值出来，下一帧再认是哪辆 */
  function claim() {
    const now = ctx.time.now; if (!cars?.length) cars = placedList().filter(p => /^(car_|bus$)/.test(p.item.a)).map(p => p.id);
    for (const w of wrecks.splice(0)) { if (w.t > now) continue; let id = -1, bd = 5; for (const c of cars) if (ctx.destruction.bodyPos(c, hv)) { const d = Math.hypot(hv.x - w.p[0], hv.y - w.p[1], hv.z - w.p[2]); if (d < bd) { bd = d; id = c; } } if (id < 0 || (cooked.get(id) ?? 1e9) <= now) continue; cooked.set(id, now); cook(w.p); }
  }
  ctx.bus.on('reset', () => { cooked.clear(); wrecks.length = 0; cur = null; lastT = -99; }); ctx.bus.on('rewind', e => { lastT = -99; if (!e.active) for (const [k, t] of cooked) if (t > ctx.time.now) cooked.delete(k); });
  function cook(at: V3) {
    const T = .6 + .5 * ctx.rand(), G = (p: V3) => ctx.destruction.groundHeight(p[0], p[2]), last: V3 = [...at], vel: V3 = [0, 0, 0]; let fire: FxHandle | null = null, smoke: FxHandle | null = null, seen = 0;
    /** 残骸现在在哪：认最大的那块车身。每帧找一遍太费，隔一阵找一次，中间按速度推 */
    const look = () => { let best = -1; seen = ctx.time.now; vel.fill(0); for (const b of ctx.destruction.nearbyBodies([...last], 4.5, 60)) if (b.mat === 'car' && b.size > best) { best = b.size; v3to2(last, b.pos); v3to2(vel, b.vel); } };
    const put = (o: V3, up: number) => { const d = Math.max(0, ctx.time.now - seen); o[0] = last[0] + vel[0] * d; o[2] = last[2] + vel[2] * d; o[1] = Math.max(G(o) + .15, last[1] + vel[1] * d) + up; return o; }, q: V3 = [0, 0, 0];
    core.play({ id: 'blast', dur: 20, cues: [[.12, () => { look(); ctx.bus.emit('spark', { pos: put([0, 0, 0], .3), dir: [0, 1, 0], count: 45 }); }], [T, () => {
      look(); const p = put([0, 0, 0], .5), k = core.tune('爆炸力度'); ctx.bus.emit('explosion', { pos: p, radius: 4.6, strength: .7 }); ctx.bus.emit('shake', { pos: p, amount: .75, duration: .5 });
      ctx.destruction.damage({ shape: 'sphere', pos: [p[0], p[1] - 1, p[2]], radius: 4.4, amount: 2.5 * k, kind: 'blast', impulse: 10, upBias: 1.1 }); ctx.destruction.damage({ shape: 'sphere', pos: p, radius: 20, amount: .2, kind: 'crush', impulse: 0 });
    }], [T + .12, () => { look(); const p = put([0, 0, 0], .1); fire = ctx.fx.spawn('fire', { pos: p, radius: 1.15, duration: 15 }); smoke = ctx.fx.spawn('smokeColumn', { pos: [p[0], p[1] + 1.1, p[2]], radius: .6, duration: 17, intensity: .85 }); ctx.bus.emit('ignite', { pos: p, radius: 1.15, duration: 15 }); }]],
      tick(age) { if (age < T + .15 || age > 12 || !fire) return; const now = ctx.time.now; if (now - seen > (age < 4 ? .1 : .5) || now < seen) look(); fire.set({ pos: put(q, .1) }); q[1] += 1.1; smoke?.set({ pos: q }); } });
  }

  return {
    id: 'blast', name: '爆炎', cooldown: .42,
    press() { cur = hold(); ctx.player.pose('hold', 0); },
    release(_t, cancel) { const a = cur; cur = null; if (!a) return; const s = 1 + (core.tune('蓄力倍数') - 1) * grow(ctx.time.now - a.birth); core.finish(a); if (cancel) { ctx.player.pose('idle'); return; } fire(s); },
    update() { if (wrecks.length && !ctx.time.rewinding) claim(); },
    charge: () => cur ? grow(ctx.time.now - cur.birth) : 0,
  };
};
const DOWN = new THREE.Vector3(0, -1, 0);
const v3to = (o: V3, p: THREE.Vector3) => { o[0] = p.x; o[1] = p.y; o[2] = p.z; }, v3to2 = (o: V3, p: V3) => { o[0] = p[0]; o[1] = p[1]; o[2] = p[2]; };
