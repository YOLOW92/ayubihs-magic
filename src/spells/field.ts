// 场上状态：哪儿有风柱、哪儿冻着、哪儿是湿路面。只听总线，别的法术不用知道它。法术之间的互动都在这里：
//   火打进风里 → 风卷着火，四秒的火龙卷      雷劈在湿路面上 → 电沿积水窜出十几米，车跳起来，灯和屏一处接一处炸
//   冻过的地方挨炸、挨裂 → 爆的是冰            雷劈进风里 → 柱子里连着闪，带电的碎片往外打
// 每次互动是一段普通的演出（core.play），所以倒流、重置跟着成立。
import type { FxHandle, GameEvents, V3 } from '../core/contracts';
import type { Ctx } from '../core/contracts';
import { placedList } from '../city';
import * as THREE from 'three';
import type { Core } from './core';
import { arcs, jag } from './lightning';
import { relics } from './relics';

interface Wind { pos: V3; r: number; t0: number; t1: number; hot: number; shock: number; fire: boolean }
const ICE: V3 = [.60, .67, .76], B = new THREE.Vector3(), BURN = 4;
export class Field {
  winds: Wind[] = []; ice: { t: number; p: V3; r: number }[] = []; private cold = -9;
  constructor(private ctx: Ctx, private core: Core) {
    const b = ctx.bus, live = <T>(f: (e: T) => void) => (e: T) => { if (!ctx.time.rewinding) f(e); }; (ctx.fx as { icy?: (p: V3) => boolean }).icy = p => this.icy(p);
    b.on('spell', e => { if (e.id !== 'wind' && e.id !== 'firestorm') return; const now = ctx.time.now; let w = this.winds.find(w => w.pos === e.pos); if (e.phase === 'end') { if (w) w.t1 = Math.min(w.t1, now); return; } if (ctx.time.rewinding) return; if (!w) { this.winds.push(w = { pos: e.pos, r: e.id === 'wind' ? core.tune('狂风粗细') : 5, t0: now, t1: Infinity, hot: -99, shock: -99, fire: e.id === 'firestorm' }); if (this.winds.length > 24) this.winds.shift(); } w.t1 = Infinity; });
    b.on('freeze', live(e => this.freeze(e.pos, e.radius)));
    b.on('explosion', live(e => this.explosion(e))); b.on('lightning', live(e => this.bolt(e))); b.on('quake', live(e => this.quake(e)));
    b.on('rewind', e => { if (e.active) return; const n = ctx.time.now; this.winds = this.winds.filter(w => w.t0 <= n); for (const w of this.winds) { if (w.t1 > n) w.t1 = Infinity; if (w.hot > n) w.hot = -99; if (w.shock > n) w.shock = -99; } this.ice = this.ice.filter(z => z.t <= n); this.cold = -9; });
    b.on('reset', () => { this.winds.length = this.ice.length = 0; this.cold = -9; });
  }
  freeze(p: V3, r: number) { this.ice.push({ t: this.ctx.time.now, p: [...p], r }); if (this.ice.length > 40) this.ice.shift(); }
  icy(p: V3) { const n = this.ctx.time.now; for (const z of this.ice) if (n >= z.t + .25 && n < z.t + 60 && (p[0] - z.p[0]) ** 2 + (p[2] - z.p[2]) ** 2 < z.r * z.r && p[1] - z.p[1] < z.r * 1.3) return true; return false; }
  /** 从 a 到 b 的路上碰没碰到风柱（只看横向离中轴多远） */
  private through(a: V3, b: V3, k: number) { const n = this.ctx.time.now; for (const w of this.winds) { if (w.fire || n < w.t0 + .7 || n > w.t1 + .4) continue; const dx = b[0] - a[0], dz = b[2] - a[2], l = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((w.pos[0] - a[0]) * dx + (w.pos[2] - a[2]) * dz) / l)), y = a[1] + (b[1] - a[1]) * t - w.pos[1]; if (Math.hypot(a[0] + dx * t - w.pos[0], a[2] + dz * t - w.pos[2]) < w.r * k && y > -2 && y < w.r * 8) return w; } return null; }

  private explosion(e: GameEvents['explosion']) {
    const P = this.ctx.player.pos, w = this.through([P.x, P.y + 1.4, P.z], e.pos, 1.7) ?? this.through(e.pos, e.pos, 2.6); if (w && this.ctx.time.now > w.hot + BURN) this.kindle(w);
    if (this.icy(e.pos)) this.crush(e.pos, Math.min(9, e.radius * 1.25), Math.min(2, .7 + .4 * e.strength));
  }
  private quake(e: GameEvents['quake']) { for (let q = 3, n = 0; q < e.length && n < 5; q += 5.5) { const p: V3 = [e.pos[0] + e.dir[0] * q, e.pos[1], e.pos[2] + e.dir[2] * q]; if (!this.icy(p)) continue; const t = q / Math.max(18, e.length / 1.1); n++; this.core.play({ id: 'quake', dur: t + .2, cues: [[t, () => this.crush(p, 4, .75)]] }); } }

  /** 火打进风里 */
  private kindle(w: Wind) {
    const { ctx, core } = this, D = ctx.destruction; w.hot = ctx.time.now; let fire: FxHandle | null = null, beat = -1; const R = w.r * .95, pos = w.pos;
    core.play({ id: 'firestorm', dur: BURN + 1, cues: [
      [.03, () => { fire = ctx.fx.spawn('fireTornado', { pos, radius: R, intensity: 1.15, duration: 60, vel: [.45, 0, 0] }); ctx.audio.play('fire_ignite', { pos, gain: 2.6, rate: .7 }); ctx.audio.play('explosion_mid', { pos, gain: .9, rate: 1.25 }); ctx.bus.emit('shake', { pos, amount: .8, duration: .8 }); ctx.fx.spawn('embers', { pos: [pos[0], pos[1] + 5, pos[2]], radius: 5, intensity: 2.5, duration: 2 }); }],
      [.05, () => ctx.bus.emit('ignite', { pos: [...pos], radius: 1.4, duration: 9 })],
      [BURN - .8, () => fire?.stop(1.1)],
      [BURN - .4, () => ctx.fx.spawn('embers', { pos: [pos[0], pos[1] + 12, pos[2]], radius: 7, intensity: 3, duration: 3, vel: [0, -1, 0] })],
    ], tick: t => { fire?.set({ pos }); const b = Math.floor(t / .4); if (b === beat || t > BURN - .6) return; beat = b; const p = pos; D.damage({ shape: 'capsule', pos: [p[0], p[1] + 1, p[2]], to: [p[0], p[1] + 18, p[2]], radius: R * 2.2, amount: .9, kind: 'heat', impulse: 0 }); if (b % 2 === 0) ctx.bus.emit('shake', { pos, amount: .34, duration: .9 }); if (b % 3 === 1) ctx.render.decal({ pos: [p[0], p[1], p[2]], normal: [0, 1, 0], radius: R * 1.1, kind: 'scorch', birth: ctx.time.now, grow: 1 }); } });
  }

  /** 冻区挨了一下：冰块和白雾往外崩，压过火和灰 */
  private crush(p: V3, r: number, k: number) {
    const { ctx } = this, now = ctx.time.now, fx = ctx.fx, R = relics(ctx), g = ctx.destruction.groundHeight(p[0], p[2]) || 0, rnd = ctx.rand; if (now - this.cold < .12 && now >= this.cold) return; this.cold = now;
    this.core.play({ id: 'frost', dur: .5, cues: [
      [0, () => { ctx.audio.play('ice_shatter', { pos: [...p], gain: 2.4 * k, rate: .62 }); ctx.audio.play('glass_facade', { pos: [...p], gain: 1.3 * k, rate: .8 }); for (let i = 0; i < Math.round(40 * k); i++) { const a = rnd() * 6.283, v = 4 + 11 * rnd(), q: V3 = [p[0] + Math.cos(a) * r * .3 * rnd(), Math.max(g + .2, p[1] + (rnd() - .3) * r * .5), p[2] + Math.sin(a) * r * .3 * rnd()]; R.chunk(q, .14 + .5 * rnd() ** 2.2, [Math.cos(a) * v, 3 + 9 * rnd(), Math.sin(a) * v], g, rnd(), now + .01, now); }
        ctx.lights.flash({ pos: [p[0], p[1] + 2, p[2]], color: [.62, .82, 1], intensity: 3200 * k, range: 30, duration: .7, curve: t => Math.exp(-t * 7) }); }],
      [.02, () => fx.spawn('glassBurst', { pos: [p[0], p[1] + .6, p[2]], dir: [0, 1, 0], radius: 2.6, intensity: 1.6 * k, vel: [0, 3, 0] })],
      [.03, () => { for (let i = 0; i < 6; i++) { const a = i * 1.05 + rnd(), u = i % 2; fx.spawn('dustPuff', { pos: [p[0] + Math.cos(a) * r * .4, Math.max(p[1], g + .4) + u * r * .3, p[2] + Math.sin(a) * r * .4], radius: r * (.44 + .14 * u), intensity: 1, color: ICE, vel: [Math.cos(a) * 6, 3 + 3 * u, Math.sin(a) * 6] }); } }],
      [.09, () => { fx.spawn('groundDust', { pos: [p[0], g, p[2]], radius: r * 1.7, intensity: 1.2 * k, color: ICE }); fx.spawn('coldFog', { pos: [p[0], g, p[2]], radius: r * 1.4, duration: 4, intensity: .8, color: ICE }); }],
    ] });
  }

  private bolt(e: GameEvents['lightning']) {
    const { ctx, core } = this, p: V3 = [...e.to], now = ctx.time.now, D = ctx.destruction, w = this.through(e.to, e.to, 2.8); if (w && now > w.shock + 1.5) this.charge(w, e.strength);
    const g = D.groundHeight(p[0], p[2]) || 0; if (p[1] - g > .5 || this.icy(p) || !arcs.on) return;
    // 电沿着积水窜：几路主干，绕着弯往外，越远越细；路过的东西按走到的时刻挨一下
    const seed = ctx.rand(), SPEED = 62, n = 7, rnd = ctx.rand, cues: [number, () => void][] = [], a0 = rnd() * 6.283, done = new Set<number>();
    for (let k = 0; k < n; k++) cues.push([.01 + k * .008, () => { let a = a0 + (k + rnd() * .6) / n * 6.283, x = p[0], z = p[2]; const L = 10 + 6 * rnd(), l: V3[] = [[x, g + .04, z]], st = .38; for (let q = 0; q < L; q += st) { a += (rnd() - .5) * .6; const b = a + (rnd() - .5) * 1.7; x += Math.cos(b) * st; z += Math.sin(b) * st; const y = D.groundHeight(x, z) || 0; if (Math.abs(y - l[l.length - 1][1]) > .5) break; l.push([x, y + .03 + (rnd() < .12 ? .25 * rnd() : 0), z]); if (l.length > 4 && rnd() < .13) { const c = b + (rnd() < .5 ? -1 : 1) * .9, m = 1.5 + 2.5 * rnd(); arcs.on!.line(jag(rnd, l[l.length - 1], [x + Math.cos(c) * m, y + .03, z + Math.sin(c) * m], 3, .5).map(v => [v[0], y + .03, v[2]] as V3), .02, .006, 40, u => (q + u * m) / SPEED, q / SPEED + .22 + .2 * rnd(), seed + k + q, .05, 1, ctx.time.now); } }
      const T = l.length * st; for (const [w0, br, life, t0] of [[.026, 80, .20, 0], [.014, 60, .42, .08]] as const) arcs.on!.line(l.map((v, i) => [v[0] + (t0 ? (rnd() - .5) * .3 : 0), v[1], v[2] + (t0 && i ? (rnd() - .5) * .3 : 0)] as V3), w0, w0 * .4, br, u => t0 + u * T / SPEED, life + T / SPEED, seed + k + t0, .07, 1, ctx.time.now); }]);
    cues.push([.05, () => ctx.lights.flash({ pos: [p[0], g + .7, p[2]], color: [.42, .60, 1], intensity: 900, range: 26, duration: .9, curve: t => Math.exp(-t * 3.2) * (.45 + .55 * Math.abs(Math.sin(t * 61) * Math.sin(t * 23 + 1))) })]);
    for (let k = 0; k < 6; k++) { const a = a0 + k * 1.047, d = 5 + 7 * rnd(), q: V3 = [p[0] + Math.cos(a) * d, 0, p[2] + Math.sin(a) * d]; cues.push([.03 + d / SPEED, () => { q[1] = D.groundHeight(q[0], q[2]) || 0; ctx.bus.emit('spark', { pos: [q[0], q[1] + .1, q[2]], dir: [0, 1, 0], count: 30 }); if (k % 2) ctx.fx.spawn('steam', { pos: q, radius: .8, duration: 3, intensity: .6 }); }]); }
    cues.push([.02, () => { let m = 0; for (const c of placedList()) { const car = /^(car_|bus$|scooter)/.test(c.item.a), lamp = /^(lamp|signal|vending|stand_sign|phone_booth|dist_box|bus_stop)/.test(c.item.a); if (!car && !lamp || Math.hypot(c.item.p[0] - p[0], c.item.p[2] - p[2]) > 60 || !D.bodyPos(c.id, B)) continue; const dx = B.x - p[0], dz = B.z - p[2], d = Math.hypot(dx, dz); if (d > 15 || done.has(c.id) || m >= 12) continue; done.add(c.id); m++; const q: V3 = [B.x, B.y, B.z], at = d / SPEED, j = rnd();
      core.play({ id: 'lightning', dur: at + 1.2, cues: car ? [
        [at, () => { D.damage({ shape: 'sphere', pos: [q[0] - dx / (d || 1) * .8, q[1] - 1.2, q[2] - dz / (d || 1) * .8], radius: 3.6, amount: .28, kind: 'crush', impulse: 9.5, upBias: 3 }); ctx.bus.emit('spark', { pos: [q[0], q[1] + .2, q[2]], dir: [0, 1, 0], count: 110 }); ctx.lights.flash({ pos: [q[0], q[1] + .8, q[2]], color: [.55, .72, 1], intensity: 420, range: 14, duration: .35 }); }],
        [at + .25 + .4 * j, () => ctx.bus.emit('spark', { pos: [q[0], q[1] + .5, q[2]], dir: [0, 1, 0], count: 40 })]] : [
        [at + .06 + .25 * j, () => { const h: V3 = [q[0], q[1] + Math.min(3.4, c.asset.size[1] * .55), q[2]]; ctx.bus.emit('spark', { pos: h, dir: [0, -1, 0], count: 90 }); ctx.lights.flash({ pos: h, color: [1, .82, .6], intensity: 260, range: 13, duration: .3 }); ctx.audio.play('spark', { pos: h, gain: 1.6 }); D.damage({ shape: 'sphere', pos: h, radius: 1.6, amount: .22, kind: 'crush', impulse: 1.5 }); }]] }); } }]);
    core.play({ id: 'lightning', dur: 1.6, cues: cues.sort((a, b) => a[0] - b[0]) });
  }

  /** 雷劈进风里：柱子从里面一下一下亮起来，带电的碎片往外打 */
  private charge(w: Wind, k: number) {
    const { ctx, core } = this, D = ctx.destruction, rnd = ctx.rand, H = w.r * 6; w.shock = ctx.time.now;
    core.play({ id: 'lightning', dur: 2.6, cues: [.05, .19, .33, .55, .82, 1.15, 1.55, 2.05].map((t, i): [number, () => void] => [t, () => {
      const p = w.pos, y0 = p[1] + H * (.05 + .3 * rnd()), y1 = Math.min(p[1] + H, y0 + H * (.35 + .4 * rnd())), a = rnd() * 6.283, b = a + 2 + rnd() * 2, r = w.r * .8, s = rnd(), at = [p[0] + Math.cos(a) * r, y0, p[2] + Math.sin(a) * r] as V3, to = [p[0] + Math.cos(b) * r * 1.3, y1, p[2] + Math.sin(b) * r * 1.3] as V3, amp = 1 / (1 + t);
      if (arcs.on) { const l = jag(rnd, at, to, 5, .42); arcs.on.line(l, .05, .03, 70, u => u * .03, .26, s, .06, 1, ctx.time.now); for (let q = 0; q < 3; q++) { const m = l[6 + Math.floor(rnd() * 20)], c = rnd() * 6.283, d = w.r * (1 + 1.4 * rnd()); arcs.on.line(jag(rnd, m, [p[0] + Math.cos(c) * d, m[1] + (rnd() - .6) * 4, p[2] + Math.sin(c) * d], 4, .45), .025, .008, 45, u => .02 + u * .03, .2, s + q, .05, 1, ctx.time.now); } }
      ctx.lights.flash({ pos: [p[0], (y0 + y1) / 2, p[2]], color: [.58, .74, 1], intensity: 5200 * amp * k, range: 48, duration: .24, curve: q => Math.exp(-q * 16) + .6 * Math.exp(-(((q - .1) / .02) ** 2)) });
      if (i % 2 === 0) { ctx.audio.play('spark', { pos: at, gain: 2.2, rate: .8 }); ctx.fx.spawn('sparks', { pos: to, radius: 2.4, intensity: 2.4 }); ctx.bus.emit('shake', { pos: p, amount: .4 * amp, duration: .35 }); }
      if (i === 1 || i === 4) { D.damage({ shape: 'sphere', pos: [p[0], p[1] + w.r * 1.5, p[2]], radius: w.r * 3.4, amount: .22, kind: 'crush', impulse: 16, upBias: .2 }); for (let q = 0; q < 6; q++) { const c = q * 1.047 + rnd(), v = 14 + 8 * rnd(); ctx.fx.spawn('sparks', { pos: [p[0] + Math.cos(c) * w.r, p[1] + 2 + 5 * rnd(), p[2] + Math.sin(c) * w.r], dir: [Math.cos(c), .25, Math.sin(c)], radius: v / 6, intensity: .9 }); } }
    }]) });
  }
}
let one: Field | null = null;
export const field = (ctx: Ctx, core: Core) => one ??= new Field(ctx, core);
