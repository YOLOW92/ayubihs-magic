// 受力和闲置层：气浪、碎块、风、地震推到身上怎么反应，站久了做什么。规格见 docs/HERO.md §4.3。
// 分工：feel_rig.ts 小骨架，feel_fall.ts 掀翻到爬起，feel_step.ts 踉跄，feel_idle.ts 小动作和挡灰护头。
import * as THREE from 'three';
import type { GameEvents } from '../core/contracts';
import { ARML, ARMR, BI, HEAD, LEGS, TORSO, blendParts, take, type Body, type Feel, type Kit, type Out, type Sense, type Take } from './act';
import { Mini } from './feel_rig';
import { Fall } from './feel_fall';
import { Stagger } from './feel_step';
import { ACTS, BLOCK, COLD, DUCK, Idle } from './feel_idle';
import { side } from './react';
import { newPose } from './rig';
import { clamp, damp, noise1, qrot, smooth, wrap, type F32 } from './qmath';
/** 值得看一眼的动静。at 光到了（眼睛先看见），s 多大 */
interface Look { x: number; y: number; z: number; at: number; s: number; dur: number }
interface Quake { x: number; z: number; at: number; s: number; dur: number }
/** 楼塌的灰什么时候扑到 */
interface Dust { x: number; z: number; at: number; s: number; done: boolean }
export function createFeel(kit: Kit): Feel | null {
  const { ctx, rig } = kit; if (!rig.clips.f_airB) return null; const m = new Mini(rig), fall = new Fall(kit, m, THREE.Vector3), stag = new Stagger(kit, m, THREE.Vector3), idle = new Idle(kit, m), P = newPose(), w = new Float32Array(5), t3 = new Float32Array(12);
  const looks: Look[] = [], quakes: Quake[] = [], dusts: Dust[] = []; let re: Sense['react'] | null = null, frost = -1e9, frostS = 0, watch = -1, probe = 0, hurt = -9;
  /** 呼吸相位、喘的程度、平滑过的风、看过去的权重 */
  let ph = 0, ex = 0, wx = 0, wz = 0, lk = 0, lookY = 0, lookP = 0, tw = 0, q0 = 0, hx = 0, hz = 0, hk = 0, ht = 9, puff = 0;
  const mist = ctx.params?.get('fx2') === '1' ? 1 : 0, at: [number, number, number] = [0, 0, 0], T = ctx.time, b = ctx.bus, live = () => !T.rewinding, tune = (k: string, d: number) => ctx.tuning[k]?.value ?? d;
  const push = <X>(a: X[], x: X, n: number) => { if (a.length >= n) a.shift(); a.push(x); }, look = (p: readonly number[], s: number, dur = 2.5, dy = 0) => { if (live()) push(looks, { x: p[0], y: p[1] + dy, z: p[2], at: T.now, s, dur }, 10); }, dist = (x: number, z: number) => Math.hypot(x - ctx.player.pos.x, z - ctx.player.pos.z);
  b.on('explosion', e => look(e.pos, 1.6 + Math.min(4, e.strength * .8), 2.5));
  b.on('collapse', e => { look(e.pos, Math.min(7, 2 + e.mass / 250), 4.5, e.size[1] * .3); if (!live()) return; const d = Math.max(0, dist(e.pos[0], e.pos[2]) - Math.max(e.size[0], e.size[2]) * .5), s = clamp(e.mass / 700, .25, 1.4); if (d < 42 * Math.sqrt(s)) push(dusts, { x: e.pos[0], z: e.pos[2], at: T.now + .35 + d / 13, s: s * (1 - d / 60), done: false }, 6); push(quakes, { x: e.pos[0], z: e.pos[2], at: T.now + d / 200, s: s * .55, dur: 1.6 }, 8); });
  b.on('lightning', e => look(e.to, 3.2, 1.8, 2)); b.on('quake', e => { look(e.pos, 2, 2); if (live()) push(quakes, { x: e.pos[0], z: e.pos[2], at: T.now, s: clamp(e.strength, .3, 1.5), dur: 1.5 }, 8); });
  b.on('shake', e => { if (live() && e.amount > .3) push(quakes, { x: e.pos[0], z: e.pos[2], at: T.now, s: Math.min(1.4, e.amount * .55), dur: e.duration }, 8); });
  b.on('fracture', e => { if (e.size > 1.4) look(e.pos, .5 + Math.min(1.2, e.size * .3), 1.5); near(e.pos, e.size > .5); }); b.on('impact', e => { if (e.energy > 2e5) look(e.pos, clamp(Math.log10(e.energy) - 4.6, .4, 2.2), 1.6); near(e.pos, e.energy > 4e3); });
  b.on('freeze', e => { const d = dist(e.pos[0], e.pos[2]); if (live() && d < e.radius + 14) { frost = T.now; frostS = clamp(1.3 - Math.max(0, d - e.radius) / 14, .3, 1); } });
  const near = (p: readonly number[], big: boolean) => { if (live() && big && watch < T.now + 1 && dist(p[0], p[2]) < 9) watch = T.now + 2; };
  const trim = () => { const n = T.now, cut = <X extends { at: number }>(a: X[], f: number) => { for (let i = a.length - 1; i >= 0; i--) if (a[i].at > n + f) a.splice(i, 1); }; cut(looks, 0); cut(quakes, .6); cut(dusts, 4); if (frost > n) frost = -1e9; watch = -1; probe = 0; hurt = owe.at = -9; ht = 9; for (const d of dusts) if (d.at > n) d.done = false; };
  b.on('rewind', (e: GameEvents['rewind']) => { if (!e.active) trim(); }); b.on('reset', () => { looks.length = quakes.length = dusts.length = 0; frost = -1e9; watch = -1; probe = 0; owe.at = hurt = -9; });
  /** 被推了一把：dv 速度变化（米/秒），(x,z) 方向，d 离多远 */
  const owe = { dv: 0, x: 0, z: 0, at: -9 }; // 拍地的时候挨的那一下
  function shove(s: Sense, B: Body, x: number, z: number, dv: number, d: number) {
    const top = tune('受力.掀翻', 5.5); if (dv < .35) return; hx = x; hz = z; hk = clamp(dv / 3, .2, 1); ht = 0; if (fall.on) { if (fall.on === 1) { B.vel.x += x * dv * .5; B.vel.z += z * dv * .5; fall.vH += Math.min(2, dv * .25); } return; }
    if (s.plant) { if (dv >= tune('受力.踉跄', 1.7)) { owe.dv = Math.min(dv, top - .1); owe.x = x; owe.z = z; owe.at = T.now; } return; } // 手正撑着地：只晃一下，拍完了再踉跄
    if (dv >= top && d < 3.4) { stag.on = 0; idle.stop(.05); fall.start(B, x, z, dv); fall.drive(0, s, B); return; }
    dv = Math.min(dv, top - .1); if (!B.grounded) { B.vel.x += x * dv * .6; B.vel.z += z * dv * .6; return; }
    if (dv >= tune('受力.踉跄', 1.7)) { idle.stop(.06); stag.start(B, x, z, dv, side(-x, -z, B.heading)); } }
  /** 有碎块飞着的时候才查身边：一秒十次 */
  function debris(s: Sense, B: Body) { if (T.rewinding || T.now > watch || (T.now < probe && probe - T.now < .2)) return; probe = T.now + .1; if (T.now - hurt < .9 || fall.on) return; at[0] = B.pos.x; at[1] = B.pos.y + 1.0; at[2] = B.pos.z; let best = 0, x = 0, z = 0; for (const q of ctx.destruction.nearbyBodies(at, 1.25, 8)) { const v = Math.hypot(q.vel[0], q.vel[1], q.vel[2]); if (v < 2.5 || q.size < .1 || q.size > 2.5) continue; const dx = at[0] - q.pos[0], dz = at[2] - q.pos[2]; if (q.vel[0] * dx + q.vel[2] * dz + (at[1] - q.pos[1]) * q.vel[1] < 0) continue; const j = clamp(q.size, .1, .8) ** 1.5 * v * 1.5; if (j > best) { best = j; const h = Math.hypot(q.vel[0], q.vel[2]); if (h > 1) { x = q.vel[0] / h; z = q.vel[2] / h; } else { const l = Math.hypot(dx, dz) || 1; x = dx / l; z = dz / l; } } } if (best > .3) { hurt = T.now; shove(s, B, x, z, Math.min(best, 3.6), 9); } }
  const still = (s: Sense, B: Body) => B.grounded && !fall.on && !stag.on && s.wx === 0 && s.wz === 0 && !s.crouch && s.busy < .05 && s.gest.name === 'idle' && Math.hypot(B.vel.x, B.vel.z) < .12 && lk < .25 && ht > 1.2 && q0 < .12 && wx * wx + wz * wz < 9;
  const api: Feel = { shove, get down() { return fall.on > 1; },
    owns(dt, s, B) {
      if (!re) re = s.react; const r = re.take(); if (r) shove(s, B, r.x, r.z, 9 * r.s / (1 + (r.d / 2.2) ** 2), r.d); debris(s, B); if (owe.at > 0 && !s.plant) { if (T.now - owe.at < .3 && !fall.on) shove(s, B, owe.x, owe.z, owe.dv, 9); owe.at = -9; }
      ht += dt; { let k = 0; for (const e of quakes) { const a = T.now - e.at; if (a >= 0 && a < e.dur + .6) k = Math.max(k, e.s * smooth(0, .08, a) * (1 - smooth(e.dur * .5, e.dur + .6, a)) * (1 - smooth(8, 60, dist(e.x, e.z)))); } q0 = damp(q0, Math.min(1, k), k > q0 ? 16 : 4, dt); }
      { re.gust(B.pos.x, B.pos.y + 1.2, B.pos.z, t3); const k = Math.hypot(t3[0], t3[2]), c = k > 14 ? 14 / k : 1; wx = damp(wx, t3[0] * c, 3.2, dt); wz = damp(wz, t3[2] * c, 3.2, dt); }
      { const v = Math.hypot(B.vel.x, B.vel.z), up = fall.on ? 1 : stag.on ? .7 : v > 4 ? .85 : v > 2.6 ? .4 : 0; ex = damp(ex, up, up > ex ? .22 : .13, dt); ph += dt * (.25 + .30 * ex) * 6.2832; if (ph > 628.32) ph -= 628.32; }
      for (const d of dusts) if (!d.done && T.now >= d.at) { d.done = true; if (!fall.on && !s.plant && s.busy < .3) { const D = dist(d.x, d.z), rel = side(d.x - B.pos.x, d.z - B.pos.z, B.heading); idle.guard(D < 11 || d.s > .95 ? DUCK : BLOCK, rel < 0 ? 1 : 0, 1.0 + 1.1 * d.s); } }
      const own = fall.on ? fall.drive(dt, s, B) : stag.drive(dt, s, B); if (own) { if (idle.id && idle.id < BLOCK) idle.stop(.06); return true; }
      if (idle.id >= BLOCK && s.busy > .3) idle.stop(.08); idle.tick(dt, still(s, B), cold()); return false;
    },
    under(dt, s, B, o) {
      const p = o.p; if (fall.on) { fall.pose(dt, s, B, o); breathe(p, .5); return; } if (stag.on) { p.set(s.idle); stag.under(o, B); }
      const sh = Math.sin(B.heading), ch = Math.cos(B.heading), free = 1 - clamp(s.busy * 1.3, 0, 1), v = Math.hypot(B.vel.x, B.vel.z);
      // 顶风：整个人往风来的方向压，风越大压得越低，阵风里一顶一顶的；一臂抬起来挡脸
      const W = Math.hypot(wx, wz), wk = smooth(2.5, 10, W) * (B.grounded ? 1 : 0); if (wk > .01) { const g = .75 + .25 * noise1(s.clock * 1.6, 71) + .12 * noise1(s.clock * 4.3, 74), a = wk * .20 * g, f = (wx * sh + wz * ch) / W, r = (-wx * ch + wz * sh) / W; o.tf -= f * a; o.ts -= r * a * .8; o.lean -= f * (wk * .13 * g + W * .0078); o.side -= r * (wk * .10 + W * .006); o.drop += .045 * wk; if (!idle.id && f < .35 && free > .05) { const k = wk * free * smooth(.35, -.2, f) * .92; m.turn(p, BI.neck, 1, 0, 0, k * .10); m.turn(p, BI.head, 1, 0, 0, k * .16); m.turn(p, BI.head, 0, 1, 0, (r > 0 ? 1 : -1) * k * .22); shield(s, B, p, r > 0, k); if (!idle.id) { const i = r > 0 ? 0 : 4; o.fing[i] = .2; o.fing[i + 1] = .18; o.fing[i + 2] = .3; o.fing[i + 3] = k; } } }
      // 地在抖：蹲低、两臂张开找平衡，胯往反方向补
      if (q0 > .02 && B.grounded) { const k = q0 * (stag.on ? .4 : 1), n1 = noise1(s.clock * 4.2, 81), n2 = noise1(s.clock * 3.6, 82), n3 = noise1(s.clock * 6.1, 83); o.drop += k * .125 * (1 + .22 * n3); o.lean += k * (.13 + .05 * n1); o.side += k * .08 * n2; p[0] -= k * .035 * n2 * (v < .3 ? 1 : 0); p[2] -= k * (.03 * n1 + .03) * (v < .3 ? 1 : 0); if (free > .05) { // 两臂端开，像走钢丝：一边高另一边就低，肘一直弯着，手在腰和胸之间找平衡
          const a = k * free, u = .30 * n1 + .12 * n3; m.turn(p, BI.uparmL, 0, 0, 1, a * (.60 + u)); m.turn(p, BI.uparmR, 0, 0, 1, -a * (.56 - u)); m.turn(p, BI.uparmL, 0, 1, 0, -a * (.38 + .22 * n2)); m.turn(p, BI.uparmR, 0, 1, 0, a * (.46 - .22 * n2)); m.turn(p, BI.loarmL, 0, 1, 0, -a * (.78 + .25 * n3)); m.turn(p, BI.loarmR, 0, 1, 0, a * (.70 - .25 * n2)); m.turn(p, BI.neck, 1, 0, 0, -a * .08); m.turn(p, BI.handL, 0, 0, 1, a * .34); m.turn(p, BI.handR, 0, 0, 1, -a * .30); if (!idle.id) for (let i = 0; i < 8; i += 4) { o.fing[i] = .08; o.fing[i + 1] = .10 + .06 * n2; o.fing[i + 2] = .75; o.fing[i + 3] = a; } } }
      attend(dt, s, B, o, free); if (idle.id) idle.pose(s, B, o, idle.id >= BLOCK ? free : 1); breathe(p, 1); fog(s, B, p);
    },
    over(dt, s, B, o) {
      if (fall.on) { if (s.busy > .02) fall.hands(B, o); return; } const free = 1 - clamp(s.busy * 1.25, 0, 1), sh = Math.sin(B.heading), ch = Math.cos(B.heading);
      if (stag.on) { const k = stag, e = k.env() * free, back = k.on === 4; take(rig, rig.clips[k.on === 1 ? 'f_guard' : back ? 'f_trip' : 'f_guardS'] as Take, back ? k.t * .9 : k.on === 1 ? .22 + k.t * 1.05 : .10 + k.t * .75, P); if (k.on === 3 || (k.on === 1 && k.hd * 7 % 1 > .5)) m.mirror(P); w[LEGS] = 0; w[TORSO] = e * (back ? .5 : .7); w[ARML] = w[ARMR] = e * Math.min(1, .35 + k.k); w[HEAD] = e * .8; blendParts(o.p, P, w); o.lookW *= 1 - e * .6; }
      // 推了一下的余波：肩膀让开、缩脖子、眯眼低头
      if (ht < 1.6) { const a = hk * Math.min(1, ht * 16) * Math.exp(-ht * 3.4) * (1 + .5 * Math.cos(ht * 9)) * (s.plant ? .45 : 1), f = hx * sh + hz * ch, r = -hx * ch + hz * sh; o.lean += f * .20 * a + .10 * a; o.side += r * .18 * a; o.twist += r * (f > 0 ? -1 : 1) * .22 * a; if (!s.plant) o.drop += .045 * a; /* 膝盖已经跪在地上，再往下沉就穿了 */ const u = a * (1 - .5 * s.busy); m.turn(o.p, BI.clavL, 0, 0, 1, u * .22); m.turn(o.p, BI.clavR, 0, 0, 1, -u * .22); m.turn(o.p, BI.neck, 1, 0, 0, u * .20); m.turn(o.p, BI.head, 1, 0, 0, u * .24); }
    },
    save(o, i) { const k = fall.on ? 1 : stag.on ? 2 : 0; o[i] = k + ph / 640 * .9; o[i + 1] = ex; if (k === 1) fall.save(o, i + 2); else if (k === 2) stag.save(o, i + 2); else { idle.save(o, i + 2); o[i + 10] = lk; o[i + 11] = lookY; o[i + 12] = lookP; o[i + 13] = tw; } o[i + 14] = idle.n; o[i + 15] = fall.seed; },
    load(o, i) { const k = Math.floor(o[i]); ph = (o[i] - k) / .9 * 640; ex = o[i + 1]; fall.on = stag.on = 0; idle.id = 0; idle.wait = 0; if (k === 1) fall.load(o, i + 2); else if (k === 2) stag.load(o, i + 2); else { idle.load(o, i + 2); lk = o[i + 10]; lookY = o[i + 11]; lookP = o[i + 12]; tw = o[i + 13]; } idle.n = o[i + 14]; fall.seed = o[i + 15]; puff = Math.floor(ph / 6.2832 + .75); trim(); },
    reset() { fall.reset(); stag.reset(); idle.reset(); ex = wx = wz = lk = tw = q0 = 0; ht = 9; },
    stats: () => fall.on ? ['', '飞', '着地', '滚', '起身'][fall.on] : stag.on ? '踉跄' : idle.id ? ACTS[idle.id].hand ?? ACTS[idle.id].clip : '',
  };
  /** 顶着大风抬一只胳膊挡脸：手背迎风，小臂横在眉前，肘架在外侧，阵风一来就往脸上压一压 */
  function shield(s: Sense, B: Body, p: F32, right: boolean, k: number) {
    if (k < .02) return; m.fk(p, B.heading); const g = right ? -1 : 1, a = right ? BI.uparmR : BI.uparmL, h = BI.head * 3, sh = Math.sin(B.heading), ch = Math.cos(B.heading), n1 = noise1(s.clock * 2.3, 72), n2 = noise1(s.clock * 5.1, 73), X = g * .015 + .02 * n1, Y = .115 + .03 * n1 + .012 * n2, Z = .25 - .03 * n1 + .014 * n2;
    m.reach(p, a, m.P[h] + X * ch + Z * sh, m.P[h + 1] + Y, m.P[h + 2] - X * sh + Z * ch, g * ch + .25 * sh, .10, -g * sh + .25 * ch, .7, k); const fx = -g * .86, fz = -.12, nx = g * .10, nz = -1; m.palm(p, a + 2, g, fx * ch + fz * sh, .42 + .06 * n2, -fx * sh + fz * ch, nx * ch + nz * sh, -.12, -nx * sh + nz * ch, k * .85);
  }
  /** 冷 0..1 */
  function cold() { const a = T.now - frost; return a < 0 || a > 22 ? 0 : frostS * (1 - smooth(9, 22, a)); }
  /** 呼吸：胸往上挺、肩往上提，跑完喘得又深又快 */
  function breathe(p: F32, k: number) { const s = Math.sin(ph), a = k * (.011 + .034 * ex); m.turn(p, BI.spine2, 1, 0, 0, -s * a * .7); m.turn(p, BI.chest, 1, 0, 0, -s * a); m.turn(p, BI.neck, 1, 0, 0, s * a * 1.1); m.turn(p, BI.clavL, 0, 0, 1, (s * .5 + .5) * a * 1.6); m.turn(p, BI.clavR, 0, 0, 1, -(s * .5 + .5) * a * 1.6); p[1] += s * .0022 * k * (1 + 2 * ex); }
  /** 冷的时候呵白气：每次呼气一小口，从嘴前出来 */
  function fog(s: Sense, B: Body, p: F32) { const c = cold(), n = Math.floor(ph / 6.2832 + .75); if (n === puff) return; puff = n; const amt = tune('受力.呵气', mist); /* 老特效的蒸汽缩到这么小是一片硬边白块，只有新特效（fx2=1）的软雾能用 */ if (amt <= 0 || c < .15 || T.rewinding || fall.on) return; m.fk(p, B.heading); qrot(t3, 4, m.G, BI.head * 4, 0, .02, .16); ctx.fx?.spawn('steam', { pos: [B.pos.x + m.P[BI.head * 3] + t3[4], B.pos.y + m.P[BI.head * 3 + 1] + t3[5], B.pos.z + m.P[BI.head * 3 + 2] + t3[6]], radius: .10, intensity: .35 * c * amt, duration: .4, vel: [Math.sin(B.heading) * .5 + B.vel.x, .12, Math.cos(B.heading) * .5 + B.vel.z], seed: (n * 37) % 997 }); void s; }
  /** 眼睛往最近的大动静看：头先转，转不过去就带上肩 */
  function attend(dt: number, s: Sense, B: Body, o: Out, free: number) {
    const n = T.now; let best = .35, x = 0, y = 0, z = 0; for (const e of looks) { const a = n - e.at; if (a < .09 || a > e.dur) continue; const d = Math.hypot(e.x - B.pos.x, e.y - B.pos.y - 1.6, e.z - B.pos.z), k = e.s / (1 + d / 15) * (1 - smooth(e.dur * .55, e.dur, a)) * (d < 4 && a > 1 ? .4 : 1); /* 脚边的东西看一眼就够，不老低着头 */ if (k > best) { best = k; x = e.x; y = e.y; z = e.z; } }
    let to = 0; if (best > .35) { const dx = x - B.pos.x, dz = z - B.pos.z, d = Math.hypot(dx, dz), yw = Math.atan2(dx, dz), off = wrap(yw - B.heading); if (d > .8) { to = Math.min(1, best * 1.3) * (.25 + .75 * free); lookY = lk < .05 ? yw : lookY + wrap(yw - lookY) * (1 - Math.exp(-9 * dt)); lookP = damp(lookP, clamp(Math.atan2(y - B.pos.y - 1.6, d), -.24, .75), lk < .05 ? 60 : 8, dt); const over = Math.abs(off) - .95; tw = damp(tw, over > 0 ? Math.sign(off) * Math.min(.75, over * .8) * free * to : 0, 3.6, dt); } } else tw = damp(tw, 0, 3, dt);
    lk = damp(lk, to, to > lk ? 9 : 2.6, dt); if (lk > .005) { o.lookYaw = lookY; o.lookPitch = lookP; o.lookW = Math.max(o.lookW, lk); } o.twist += tw; }
  (globalThis as unknown as Record<string, unknown>).__feel = idle; (globalThis as unknown as Record<string, unknown>).__stag = stag; void COLD; return api;
}
