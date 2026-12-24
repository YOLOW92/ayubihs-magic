// 24 种特效：每种由（种类、出生时刻、参数、种子）决定。sprites 按年龄求值；burst 在出生时撒一把解析弹道的小东西。
import type { Ctx, FxKind, FxParams, V3 } from '../core/contracts';
import type { Sprites } from './sprites';
import { STRIDE, MAX_SPRITES } from './sprites';
import { Bit, type Bits } from './bits';
import type { Bolts, Cracks, Crystals } from './ribbon';
import type { Rock } from './rock';

/** 图集每层的说明，和 assets-src/fx/pack.py 对应 */
export interface LayerMeta { name: string; frames: number; loop: boolean; aspect: number; times: number[]; mv: [number, number]; rects: [number, number, number, number][] }
export interface Inst {
  kind: FxKind; born: number; created: number; seed: number; pos: V3; dir: V3 | null; to: V3 | null; r: number; k: number; dur: number; col: V3 | null; vel: V3; stop: number; fade: number; gy: number;
  track: number[]; slot: number; light: { pos: V3; intensity: number; stop(): void } | null; life: number; alive: boolean; prio: number;
}
export interface Env { ctx: Ctx; sp: Sprites; bits: Bits; bolts: Bolts; cracks: Cracks; ice: Crystals; rock: Rock; layers: LayerMeta[]; id: Record<string, number>; wind: V3; now: number; spawn(k: FxKind, p: FxParams, delay?: number): Inst; hot: number; torAlive: boolean }

const PI2 = Math.PI * 2, clamp = (x: number, a = 0, b = 1) => x < a ? a : x > b ? b : x, ss = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** 确定性随机：同一个特效的第 n 个数永远一样 */
export const hs = (seed: number, n: number) => { let t = (seed * 4294967296 + n * 2654435761) >>> 0; t = Math.imul(t ^ (t >>> 15), 1 | t); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const N3 = (seed: number, n: number): V3 => { const a = hs(seed, n) * PI2, z = hs(seed, n + 1) * 2 - 1, r = Math.sqrt(1 - z * z); return [Math.cos(a) * r, z, Math.sin(a) * r]; };

// 每帧写面片用的草稿，不分配对象
const O = { em: 0, flip: 1, up: 1, th: 1, lean: 0, amb: 1, sun: 1, bias: 0, kt: 1, roll: 0, bot: 0, r: .3, g: .3, b: .3 };
export const DUST: V3 = [.285, .275, .255], SMOKE: V3 = [.056, .055, .055], MIST: V3 = [.62, .66, .70];
function reset() { O.em = 0; O.flip = 1; O.up = 1; O.th = 1; O.lean = 0; O.amb = 1; O.sun = 1; O.bias = 0; O.kt = 1; O.roll = 0; O.bot = 0; }
const tint = (c: V3, k = 1) => { O.r = c[0] * k; O.g = c[1] * k; O.b = c[2] * k; };
/** 放一张面片。贴地的 y 是格子底边高度；悬空的（O.bot=1）y 是烟团中心，绕中心转。t 是模拟时间，循环层自动取模 */
function put(E: Env, layer: number, x: number, y: number, z: number, h: number, t: number, op: number, wide = 1) {
  const s = E.sp; if (op <= .004 || s.n >= MAX_SPRITES || t < 0) return; const o = s.n * STRIDE, d = s.data; let f0 = 0, f1 = 0, m = 0, w = h, pv = 0;
  if (layer >= 0) { const L = E.layers[layer]; if (!L) return; w = h * L.aspect; const T = L.times, n = L.frames;
    if (L.loop) { const dt = T[1] - T[0], f = (t / dt) % n; f0 = Math.floor(f); m = f - f0; f1 = (f0 + 1) % n; }
    else { if (t >= T[n - 1]) { f0 = f1 = n - 1; } else { let a = 0, b = n - 1; while (b - a > 1) { const c = (a + b) >> 1; if (T[c] <= t) a = c; else b = c; } f0 = a; f1 = b; m = (t - T[a]) / (T[b] - T[a]); } }
    const a = L.rects[f0], b = L.rects[f1]; d[o + 12] = Math.min(a[0], b[0]); d[o + 13] = Math.min(a[1], b[1]); d[o + 14] = Math.max(a[2], b[2]); d[o + 15] = Math.max(a[3], b[3]); if (O.bot < 0) pv = -1; else if (O.bot) pv = 1 + mix(a[1] + a[3], b[1] + b[3], m) * .5; else if (O.up === 1 && d[o + 13] < .01) d[o + 13] = -.14;
  } else { d[o + 12] = d[o + 13] = 0; d[o + 14] = d[o + 15] = 1; }
  d[o] = x; d[o + 1] = pv > 0 ? y : y + h * .5; d[o + 2] = z; d[o + 3] = O.roll; d[o + 4] = w * wide; d[o + 5] = h; d[o + 6] = O.th; d[o + 7] = O.up; d[o + 8] = layer; d[o + 9] = f0; d[o + 10] = f1; d[o + 11] = m;
  d[o + 16] = O.r; d[o + 17] = O.g; d[o + 18] = O.b; d[o + 19] = op; d[o + 20] = O.em; d[o + 21] = O.flip; d[o + 22] = O.kt; d[o + 23] = pv; d[o + 24] = O.amb; d[o + 25] = O.sun; d[o + 26] = O.lean; d[o + 27] = O.bias; s.n++;
}
const halo = (E: Env, x: number, y: number, z: number, size: number, e: number, c: V3) => { const r = O.r, g = O.g, b = O.b, em = O.em, up = O.up; tint(c); O.em = e; O.up = 0; O.th = size * .3; put(E, -1, x, y - size * .5, z, size, 0, 1); O.r = r; O.g = g; O.b = b; O.em = em; O.up = up; };
const sd = (i: Inst, n: number) => hs(i.seed, n);
function bit(E: Env, i: Inst, streak: boolean, type: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, drag: number, grav: number, bounce: number, tintv: number, delay = 0, windk = 0) {
  B.x = x; B.y = Math.max(y, i.gy + .03); B.z = z; B.vx = vx; B.vy = vy; B.vz = vz; B.life = life; B.type = type; B.size = size; B.drag = drag; B.grav = grav; B.bounce = bounce; B.tint = tintv; B.ground = i.gy; B.birth = i.born + delay; B.wx = E.wind[0] * windk; B.wz = E.wind[2] * windk; B.orbit = 0; E.bits.add(streak, B, i.created);
}
const B = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, type: 0, size: .1, drag: .1, grav: 9.8, bounce: .3, tint: 0, ground: 0, birth: 0, wx: 0, wz: 0, orbit: 0 };
const grounded = (i: Inst, k = 1.1) => i.pos[1] - i.gy < i.r * k;
const FIRE: V3 = [1, .42, .12], HOT: V3 = [1, .78, .5], ICE: V3 = [.5, .62, .75], EL: V3 = [.55, .68, 1];
/** 朝 dir 的锥形撒点；没有 dir 就朝上半球 */
function cone(i: Inst, n: number, spread: number, out: V3) { const q = N3(i.seed, n * 7 + 300), d = i.dir; if (d) { out[0] = d[0] + q[0] * spread; out[1] = d[1] + q[1] * spread; out[2] = d[2] + q[2] * spread; } else { out[0] = q[0]; out[1] = Math.abs(q[1]) * 1.1 + .15; out[2] = q[2]; } const l = Math.hypot(out[0], out[1], out[2]) || 1; out[0] /= l; out[1] /= l; out[2] /= l; return out; }
const T3: V3 = [0, 0, 0];
const sparks = (E: Env, i: Inst, n: number, v: number, spread: number, heat = 2250, r = 0) => { for (let k = 0; k < n; k++) { const d = cone(i, k, spread, T3), s = v * (.25 + .95 * sd(i, k * 5 + 1) ** 1.4); bit(E, i, true, Bit.Spark, i.pos[0] + d[0] * r, i.pos[1] + d[1] * r, i.pos[2] + d[2] * r, d[0] * s, d[1] * s, d[2] * s, .35 + 1.3 * sd(i, k * 5 + 2) ** 1.5, .005 + .007 * sd(i, k * 5 + 3) ** 2, .9, 9.8, .38, heat * (.85 + .25 * sd(i, k * 5 + 4))); } };
const chunks = (E: Env, i: Inst, n: number, v: number, spread: number, size: number, burnt = 0, r = 0) => { for (let k = 0; k < n; k++) { const d = cone(i, k + 91, spread, T3), s = v * (.3 + .9 * sd(i, k * 5 + 501)), a = sd(i, k * 5 + 502); bit(E, i, false, Bit.Chunk, i.pos[0] + d[0] * r, i.pos[1] + d[1] * r, i.pos[2] + d[2] * r, d[0] * s, d[1] * s, d[2] * s, 7 + 9 * sd(i, k * 5 + 503), size * (.25 + a * a * a * 1.3), .12, 9.8, .24, burnt); } };
const embers = (E: Env, i: Inst, n: number, r: number, v: number, dur: number) => { for (let k = 0; k < n; k++) { const q = N3(i.seed, k * 3 + 900), u = sd(i, k * 4 + 700); bit(E, i, true, Bit.Ember, i.pos[0] + q[0] * r, i.pos[1] + Math.abs(q[1]) * r * .6, i.pos[2] + q[2] * r, q[0] * v * .8, v * (.4 + u), q[2] * v * .8, 1.6 + 3.2 * sd(i, k * 4 + 701), .010 + .018 * sd(i, k * 4 + 702) ** 2, .9, -.35, 0, 1500 + 420 * sd(i, k * 4 + 703), dur * sd(i, k * 4 + 704), 1.3); } };
const drops = (E: Env, i: Inst, n: number, v: number, r: number, up = 1) => { for (let k = 0; k < n; k++) { const a = sd(i, k * 6 + 40) * PI2, q = Math.sqrt(sd(i, k * 6 + 41)) * r, s = v * (.3 + .9 * sd(i, k * 6 + 42)), c = Math.cos(a), z = Math.sin(a), o = .25 + .5 * sd(i, k * 6 + 43); bit(E, i, true, Bit.Drop, i.pos[0] + c * q, i.gy + .04, i.pos[2] + z * q, c * s * o, s * up * (1.05 - o * .5), z * s * o, 1.6, .010 + .022 * sd(i, k * 6 + 44) ** 3, .25, 9.8, 0, 0); } };

/** 火焰亮度随年龄：先极亮，半秒内掉下来，再随翻滚闪动着熄 */
export const fireCurve = (t: number) => t < 0 ? 0 : (Math.exp(-t * 9) * 1.0 + .42 * Math.exp(-t * 1.9) * (1 + .18 * Math.sin(t * 31) + .12 * Math.sin(t * 53 + 1))) * ss(2.6, 1.6, t);
export interface Def { life(i: Inst): number; prio: number; sprites?(E: Env, i: Inst, t: number, vis: number): void; burst?(E: Env, i: Inst): void; tick?(E: Env, i: Inst, t: number, vis: number): void }

/** 塌楼粉尘潮、地面扬尘共用：一圈面片贴地往外涌，前快后慢 */
function ringDust(E: Env, i: Inst, t: number, vis: number, n: number, reach: number, h0: number, tau: number, life: number, op: number, c: V3, wide = 1) {
  const L = E.id.surge, sp = clamp(Math.sqrt(9 / Math.max(h0 * 2, 1)), .55, 2); reset(); tint(c); O.th = h0 * 1.2;
  for (let k = 0; k < n; k++) {
    const a = (k + (sd(i, k * 9 + 1) - .5) * .8) / n * PI2, dl = sd(i, k * 9 + 2) * tau * .35, q = t - dl; if (q <= 0) continue;
    const u = 1 - Math.exp(-q / tau), far = reach * (.72 + .5 * sd(i, k * 9 + 3)), d = far * u + .12 * reach, h = h0 * (.55 + .75 * sd(i, k * 9 + 4)) * (.55 + .75 * u) * (1 + q * .05); let ax = Math.cos(a), az = Math.sin(a);
    if (i.dir) { const s = .55; ax += i.dir[0] * s; az += i.dir[2] * s; }
    O.flip = sd(i, k * 9 + 5) < .5 ? -1 : 1; O.bias = sd(i, k * 9 + 6) * .5;
    put(E, L, i.pos[0] + ax * d + E.wind[0] * q * .35, i.gy - h * .03, i.pos[2] + az * d + E.wind[2] * q * .35, h, q * sp + sd(i, k * 9 + 7) * .35, op * vis * ss(0, .12, q) * ss(life, life * .4, q), wide * (1 + .25 * sd(i, k * 9 + 8)));
  }
}
/** 一团往上翻的尘或雾，播完即散 */
function puff(E: Env, i: Inst, t: number, layer: number, x: number, y: number, z: number, h: number, speed: number, op: number, n: number, life: number) {
  const dr = Math.max(0, t - .5); O.flip = sd(i, n) < .5 ? -1 : 1; O.th = h * .3; put(E, layer, x + E.wind[0] * dr * .6, y, z + E.wind[2] * dr * .6, h * (1 + .05 * dr), t * speed, op * ss(life, life * .4, t), .9 + .25 * sd(i, n + 1));
}
const at = (i: Inst, now: number, o: V3) => { const q = i.track; if (q.length < 8) { o[0] = i.pos[0]; o[1] = i.pos[1]; o[2] = i.pos[2]; if (q.length) { o[0] = q[1]; o[1] = q[2]; o[2] = q[3]; } return o; } let a = 0, b = q.length / 4 - 1; if (now >= q[b * 4]) a = b; else { while (b - a > 1) { const c = (a + b) >> 1; if (q[c * 4] <= now) a = c; else b = c; } } const p = a * 4, n = Math.min(b, q.length / 4 - 1) * 4, u = n > p ? clamp((now - q[p]) / (q[n] - q[p] || 1)) : 0; o[0] = mix(q[p + 1], q[n + 1], u); o[1] = mix(q[p + 2], q[n + 2], u); o[2] = mix(q[p + 3], q[n + 3], u); return o; };
const P: V3 = [0, 0, 0], Q: V3 = [0, 0, 0];
const lightFor = (E: Env, i: Inst, c: V3, intensity: number, range: number, dur: number, curve: (t: number) => number, y = 0, shadow = false) => { i.light = E.ctx.lights.flash({ pos: [i.pos[0], i.pos[1] + y, i.pos[2]], color: c, intensity, range, duration: dur, curve, shadow: shadow && !E.ctx.params?.has('noshadow') }); };

function twister(E: Env, i: Inst, t: number, vis: number, hot: boolean) {
  at(i, E.now, P); const R = i.r, H = R * (hot ? 7.6 : 7.2), grow = ss(0, 1.6, t), L = hot ? E.id.firenado : E.id.tornado, gy = P[1], u = E.bits.u, s = Math.max(i.slot - 1, 0); reset();
  u.uTor.value[s].set(P[0], gy, P[2], vis * grow); u.uTorP.value[s].set(H * .95, R * .5, R * 1.6, hot ? 5.5 : 6.5); if (vis > 0) E.torAlive = true;
  tint(hot ? [.05, .046, .042] : [.12, .117, .113]); const sp = 1.25;
  // 主体三层：错开相位、镜像，盖住循环的重复；再加底部扬尘和绕着转的团块，前后穿插出体积
  for (let k = hot ? 1 : 2; k >= 0; k--) { const h = H * [1, .82, 1.12][k] * (.35 + .65 * grow), a = t * 2.1 + k * 2.1, o = R * (k ? .22 : .06); O.flip = 1; O.bot = -1; O.sun = hot ? .1 : 1; O.em = hot ? (k ? 8 : 25) * vis : 0; O.kt = hot ? 1.05 : 1; O.th = R * .7; O.lean = .10 * Math.sin(t * .7 + k); O.bias = k ? -R : R * .6;
    put(E, k ? L : E.id.firenado, P[0] + Math.cos(a) * o, gy - h * .02, P[2] + Math.sin(a) * o, h, t * sp + k * .61, vis * grow * (hot ? (k ? .5 : 1) : [1.5, 1, .8][k]), hot ? [1.15, 1.4][k] : [1.3, 1.6, 1][k]); }
  O.em = 0; O.lean = 0; O.kt = 1; O.sun = hot ? .3 : 1; const N = hot ? 6 : 12; O.bias = 0;
  for (let k = 0; k < N; k++) { const T = 2.6 + sd(i, k) * 1.2, q = (t + sd(i, k + 20) * T) % T, g = Math.floor((t + sd(i, k + 20) * T) / T), y = (q / T) ** .9, a = sd(i, k + g * 31 + 40) * PI2 + t * (hot ? 3.1 : 3.6) * (1.2 - y * .6), r = R * (.55 + 1.0 * y * y + .25 * sd(i, k + 60)), h = R * (1.1 + 1.3 * y), f = Math.sin(y * Math.PI) * vis * grow; O.th = h * .3; O.up = .4; O.bot = 1; O.roll = a * .5; tint(hot ? [.055, .05, .046] : [.135, .13, .125]);
    put(E, k % 2 ? E.id.dustUpA : E.id.dustUpB, P[0] + Math.cos(a) * r, gy + y * H * .78 + h * .1, P[2] + Math.sin(a) * r, h, 1.1 + q * .5, f * (hot ? .34 * ss(.25, .8, y) : .6)); }
  O.roll = 0; O.up = 1; O.bot = 0; tint(DUST, .85);
  for (let k = 0; k < 6; k++) { const T = 2.4, q = (t + k * T / 6) % T, a = k * 2.4 + t * 1.6 + sd(i, k + 80) * 2, r = R * (.6 + 1.1 * q / T), h = R * (.8 + .5 * q / T); O.th = h * .5; O.flip = k & 1 ? -1 : 1; put(E, E.id.surge, P[0] + Math.cos(a) * r, gy - h * .04, P[2] + Math.sin(a) * r, h, .5 + q * 1.3, vis * grow * .55 * Math.sin(q / T * Math.PI)); }
  if (hot) { const f = 1 + .22 * Math.sin(t * 17) + .15 * Math.sin(t * 29); for (let k = 0; k < 3; k++) { const y = gy + H * (.12 + .25 * k); } halo(E, P[0], gy + H * .3, P[2], H * 1.1, .22 * f * vis * grow, FIRE); }
}
function twisterBits(E: Env, i: Inst, hot: boolean) {
  i.slot = 1; for (let s = 1; s <= 4; s++) if (!used.has(s)) { i.slot = s; break; } used.add(i.slot); const N = hot ? 300 : 420;
  for (let k = 0; k < N; k++) { const st = hot ? k < 240 : k < 130; B.x = B.y = B.z = B.vx = B.vy = B.vz = 0; B.life = 1.7 + 2.6 * sd(i, k + 2000); B.birth = i.born; B.drag = .1; B.grav = 0; B.bounce = 0; B.ground = 0; B.wx = B.wz = 0; B.orbit = i.slot;
    if (st) { B.type = hot ? Bit.Ember : Bit.Drop; B.size = hot ? .014 + .02 * sd(i, k + 3000) : .012 + .012 * sd(i, k + 3000); B.tint = 1500 + 600 * sd(i, k + 4000); } else { const q = sd(i, k + 5000); B.type = q < .3 ? Bit.Paper : q < .5 ? Bit.Glass : Bit.Chunk; B.size = (B.type === Bit.Paper ? .13 : .05) + .1 * sd(i, k + 3000) ** 3; B.tint = 0; }
    E.bits.add(st, B, i.created); }
}
export const used = new Set<number>();

export const DEFS: Record<FxKind, Def> = {
  fireball: { prio: 9, life: i => 9 / clamp(Math.sqrt(4.5 / i.r), .5, 1.7),
    burst(E, i) { const k = i.k, g = grounded(i); sparks(E, i, Math.round(70 * k), 17 * Math.sqrt(i.r / 4), .9, 2300, i.r * .25); embers(E, i, Math.round(60 * k), i.r * .8, 3.2, .7); chunks(E, i, Math.round((g ? 60 : 24) * k), 15 * Math.sqrt(i.r / 4), .9, .11, .85, i.r * .2);
      lightFor(E, i, [1, .52, .2], 9000 * k * (i.r / 4.2) ** 2, 12 + i.r * 9, 2.7, fireCurve, i.r * .55, true);
      if (g) { E.ctx.render.decal({ pos: [i.pos[0], i.gy, i.pos[2]], normal: [0, 1, 0], radius: i.r * .85, kind: 'scorch', birth: i.born + .05, grow: .25, seed: i.seed }); drops(E, i, Math.round(60 * k), 7, i.r * .9); }
    },
    sprites(E, i, t, vis) {
      const r = i.r, s0 = .85 * clamp(Math.sqrt(4.5 / r), .55, 1.9), g = grounded(i), f = i.k; reset(); tint(SMOKE);
      const N = 4; for (let k = 0; k < N; k++) {
        const q = t - (k ? .02 + .1 * sd(i, k) : 0); if (q <= 0) continue; const a = sd(i, k + 10) * PI2, d = k ? r * (.34 + .3 * sd(i, k + 20)) : 0, H = r * (k ? 2.4 + 1.1 * sd(i, k + 30) : 4.4), st = q * s0, sim = st < 1.7 ? st * 1.0 : 1.7 + (st - 1.7) * .42, w = Math.max(0, q - .8), L = (k + (i.seed < .5 ? 1 : 0)) & 1 ? E.id.fireB : E.id.fireA;
        O.flip = sd(i, k + 40) < .5 ? -1 : 1; O.th = H * .22; O.em = 16 * f * vis * (1 + 4.5 * Math.exp(-q * 8)); O.sun = mix(.12, .7, ss(.4, 1.6, q)); O.kt = 1.06 + .28 * Math.exp(-q * 6); O.lean = .025 * w * E.wind[0]; O.bias = k === 3 ? r * .5 : 0; O.up = g ? 1 : .6; O.bot = g ? 0 : 1;
        const life = DEFS.fireball.life(i), op = ss(life, life * .32, q) * vis * (k ? .8 : 1.1) * mix(.22, 1, ss(.02, .34, q)); // 头几帧几乎全是光，别让冷下来的外壳描出一圈黑边
        put(E, L, i.pos[0] + Math.cos(a) * d + E.wind[0] * w * .8, (g ? i.gy - H * .02 : i.pos[1] + H * .05 + Math.min(w, 5) * r * .16) + (k && !g ? (sd(i, k + 50) - .5) * r * .7 : 0) + w * .22, i.pos[2] + Math.sin(a) * d + E.wind[2] * w * .8, H * (1 + .035 * w), sim, op);
      }
      if (g) { const q = t * s0; reset(); tint(DUST, .7); O.th = r * .4; for (let k = 0; k < 10; k++) { const a = (k + sd(i, k + 60)) / 10 * PI2, d = r * (.5 + (.9 + .5 * sd(i, k + 80)) * (1 - Math.exp(-q * 2.4))), h = r * (.34 + .55 * sd(i, k + 70) ** 1.5); O.flip = k & 1 ? 1 : -1; put(E, k % 3 ? E.id.surge : E.id.dustUpB, i.pos[0] + Math.cos(a) * d + E.wind[0] * q * .4, i.gy - h * .06, i.pos[2] + Math.sin(a) * d + E.wind[2] * q * .4, h, .15 + q * 1.1, .5 * vis * ss(5.5, 1, q) * ss(.03, .2, q), 1.5 + 1.1 * sd(i, k + 90)); } }
      const c = fireCurve(t) * f * vis, y = i.pos[1] + r * (g ? .55 : .1) + t * .5; if (c > .002) { }
      if (t < .35) { reset(); O.bias = r; halo(E, i.pos[0], y, i.pos[2], r * 7.5, 30 * f * Math.exp(-t * 15), HOT); halo(E, i.pos[0], y, i.pos[2], r * 3.2, 90 * f * Math.exp(-t * 26), HOT); O.bias = 0; } halo(E, i.pos[0], y, i.pos[2], r * 6, 1.1 * c, FIRE);
    },
    tick(E, i, t) { const r = i.r; if (t < .4) { const q = t / .4; E.ctx.render.distort({ pos: i.pos, radius: r * (.5 + 4.5 * (1 - (1 - q) * (1 - q))), strength: (1 - q) * (1 - q) * .9 * i.k, kind: 'ring' }); } if (t > .1 && t < 4) { P[0] = i.pos[0]; P[1] = i.pos[1] + r * (.9 + t * .3); P[2] = i.pos[2]; E.ctx.render.distort({ pos: P, radius: r * 1.5, strength: .5 * ss(4, .8, t) * i.k, kind: 'haze' }); } },
  },
  smokeColumn: { prio: 6, life: i => i.dur + 5,
    sprites(E, i, t, vis) { const r = i.r, H = r * 13, g = ss(0, 3.5, t), end = ss(i.dur + 5, i.dur, t) * vis, L = E.id.column; at(i, E.now, P); reset(); tint(i.col ?? SMOKE); const sl = .34 * Math.sqrt(12 / H);
      for (let k = 0; k < 2; k++) { const h = H * (k ? .78 : 1) * (.45 + .55 * g); O.flip = k ? -1 : 1; O.bot = -1; O.th = r * 1.4; O.lean = .22 * g * (E.wind[0] >= 0 ? 1 : -1); O.lean *= 1; O.bias = k * r; O.em = .0; put(E, L, P[0] + (sd(i, k) - .5) * r * .5, P[1] - H * .015, P[2] + (sd(i, k + 5) - .5) * r * .5, h, t * sl * 2.6 + k * 1.13 + sd(i, 9) * 2, end * i.k * (k ? .75 : 1) * ss(0, .8, t)); }
      // 柱顶散开、被风带走的团：一个接一个，编号由年龄算出，倒流自然对得上
      const T = 2.3; O.lean = 0; for (let n = Math.max(0, Math.floor(t / T) - 4); n <= Math.floor(t / T); n++) { const q = t - n * T; if (n * T > i.dur || q > T * 5) continue; const u = q / (T * 5), h = r * (6 + 8 * u), y = P[1] + H * (.46 + .85 * u ** .8); O.flip = n & 1 ? 1 : -1; O.th = h * .3; O.up = .5; O.bot = 1; O.roll = (hs(i.seed, n) - .5) * .8;
        put(E, n & 1 ? E.id.fireA : E.id.fireB, P[0] + E.wind[0] * (1.5 + q) * 1.1 + (hs(i.seed, n + 77) - .5) * r * 2, y, P[2] + E.wind[2] * (1.5 + q) * 1.1, h, 1.9 + q * .22, end * i.k * .5 * Math.sin(Math.PI * clamp(u)) ** .8); } O.roll = 0; } },
  dustPuff: { prio: 3, life: i => 5.5 / clamp(Math.sqrt(3 / i.r), .7, 2.2),
    sprites(E, i, t, vis) { const s = clamp(Math.sqrt(3 / i.r), .7, 2.2), life = DEFS.dustPuff.life(i), g = grounded(i, .8); reset(); tint(i.col ?? DUST); const n = i.r > 1.6 ? 2 : 1; O.up = g ? 1 : .3; O.bot = g ? 0 : 1;
      for (let k = 0; k < n; k++) { const h = i.r * (k ? 2.1 : 2.8), a = sd(i, k) * PI2, d = k ? i.r * .55 : 0; if (!g) O.roll = i.dir ? Math.atan2(-i.dir[0], Math.max(i.dir[1], .25)) * .6 : (sd(i, 3) - .5) * 2; const v = (1 - Math.exp(-t * 1.6)) / 1.6;
        puff(E, i, t, (k + (i.seed > .5 ? 1 : 0)) & 1 ? E.id.dustUpB : E.id.dustUpA, i.pos[0] + Math.cos(a) * d + i.vel[0] * v, (g ? i.gy - h * .03 : i.pos[1] + t * .12) + i.vel[1] * v, i.pos[2] + Math.sin(a) * d + i.vel[2] * v, h, s, i.k * vis * (k ? .7 : .95), k * 2 + 11, life); } } },
  dustSurge: { prio: 8, life: () => 15,
    burst(E, i) { chunks(E, i, 50, 9, .9, .16, 0, i.r * .5); },
    sprites(E, i, t, vis) { const r = i.r, c = i.col ?? DUST; ringDust(E, i, t, vis, 12, r * 1.75, r * .6, 1.5, 15, 1.05 * i.k, c); if (t > .4) ringDust(E, i, t - .4, vis, 7, r * .85, r * .85, 1.3, 13, .95 * i.k, c);
      reset(); tint(c); for (let k = 0; k < 7; k++) { const a = k * 1.7 + sd(i, k + 200), d = k ? r * (.3 + .5 * sd(i, k + 230)) : 0, h = r * (k ? .9 + .9 * sd(i, k + 220) : 1.9); puff(E, i, t - k * .18, k & 1 ? E.id.dustUpB : E.id.dustUpA, i.pos[0] + Math.cos(a) * d, i.gy - h * .03, i.pos[2] + Math.sin(a) * d, h, clamp(Math.sqrt(5 / r), .4, 1), 1.05 * i.k * vis, k * 2 + 210, 13); } } },
  shockwave: { prio: 7, life: () => 3,
    sprites(E, i, t, vis) { if (i.pos[1] - i.gy < i.r * .5) ringDust(E, i, t, vis * .42 * i.k, 18, i.r * .95, Math.min(i.r * .15, 2), .22, 3.2, 1, i.col ?? DUST, 1.9); },
    tick(E, i, t) { const T = .55; if (t < T) { const u = t / T; E.ctx.render.distort({ pos: i.pos, radius: i.r * (.08 + 1.1 * (1 - (1 - u) ** 2)), strength: (1 - u) ** 1.6 * i.k, kind: 'ring' }); } } },
  heatHaze: { prio: 1, life: i => i.dur + 1, tick(E, i, t, vis) { at(i, E.now, P); E.ctx.render.distort({ pos: P, radius: i.r, strength: .6 * i.k * vis * ss(0, .5, t) * ss(i.dur + 1, i.dur, t), kind: 'haze' }); } },
  embers: { prio: 2, life: i => i.dur + 5, burst(E, i) { embers(E, i, Math.round(clamp(70 * i.k, 8, 300)), i.r, 1.8, i.dur); } },
  sparks: { prio: 2, life: () => 2.2, burst(E, i) { sparks(E, i, Math.round(clamp(45 * i.k, 6, 220)), 7 + 3 * i.r, i.dir ? .55 : 1); if (i.k > .7) lightFor(E, i, [1, .72, .42], 130 * i.k, 8, .22, t => Math.exp(-t * 14)); }, sprites(E, i, t) { if (t < .16) { reset(); halo(E, i.pos[0], i.pos[1], i.pos[2], .8 + .5 * i.k, 5 * i.k * Math.exp(-t * 22), HOT); } } },
  glassBurst: { prio: 4, life: () => 3,
    burst(E, i) { const n = Math.round(clamp(110 * i.k, 10, 280)), d = i.dir ?? [0, 0, 1], ax = Math.abs(d[1]) > .8 ? 1 : -d[2], az = Math.abs(d[1]) > .8 ? 0 : d[0]; for (let k = 0; k < n; k++) { const u = (sd(i, k * 7) - .5) * 2 * i.r, v = (sd(i, k * 7 + 1) - .5) * 2 * i.r, q = N3(i.seed, k * 3 + 5000), s = (1 + 4.5 * sd(i, k * 7 + 2) ** 2) * (.6 + .5 * i.k), a = sd(i, k * 7 + 3);
        bit(E, i, false, Bit.Glass, i.pos[0] + ax * u, i.pos[1] + v, i.pos[2] + az * u, d[0] * s + q[0] * 1.3 + i.vel[0], d[1] * s + q[1] * 1.3 + i.vel[1] + .6, d[2] * s + q[2] * 1.3 + i.vel[2], 8 + 8 * sd(i, k * 7 + 4), .018 + .15 * a ** 5, .22, 9.8, .3, 0); } },
    sprites(E, i, t, vis) { if (i.r < .5) return; reset(); tint([.5, .55, .55]); O.up = .2; O.bot = 1; O.th = i.r * .5; puff(E, i, t, E.id.dustUpB, i.pos[0] + (i.dir?.[0] ?? 0) * t, i.pos[1] - t * .8, i.pos[2] + (i.dir?.[2] ?? 0) * t, i.r * 1.7, 1.8, .16 * vis, 3, 1.4); } },
  debrisSpray: { prio: 4, life: () => 4, burst(E, i) { chunks(E, i, Math.round(clamp(55 * i.k, 6, 220)), 4 + 5 * Math.sqrt(i.r) * Math.min(i.k, 1.6), i.dir ? .6 : 1, .09 + .03 * i.r, 0, i.r * .25); }, sprites(E, i, t, vis) { DEFS.dustPuff.sprites!(E, i, t, vis * .7); } },
  groundCrack: { prio: 8, life: i => 7 + i.dur,
    burst(E, i) { const to: V3 = i.to ?? [i.pos[0] + (i.dir?.[0] ?? 1) * i.r * 6, 0, i.pos[2] + (i.dir?.[2] ?? 0) * i.r * 6], L = Math.hypot(to[0] - i.pos[0], to[2] - i.pos[2]), sp = Math.max(18, L / 1.1), D = E.ctx.destruction; i.dur = L / sp; const pt = E.cracks.open(i.pos, to, clamp(.21 * i.r * i.k, .1, .95), sp, i.seed, i.born, i.created, (x, z) => D.groundHeight(x, z)); i.track = []; for (let k = 0; k < pt.length; k++) i.track.push(i.born + i.dur * k / (pt.length - 1), pt[k][0], D.groundHeight(pt[k][0], pt[k][1]), pt[k][1]);
      for (let q = 1; q < L; q += 4.6) { at(i, i.born + q / L * i.dur, Q); E.ctx.render.decal({ pos: [Q[0], Q[1], Q[2]], normal: [0, 1, 0], radius: 1.7, kind: 'crack', birth: i.born + q / L * i.dur, grow: .25, seed: hs(i.seed, q * 10 | 0) }); }
      const n = Math.round(clamp(L * 6, 20, 260)); for (let k = 0; k < n; k++) { const u = (k + sd(i, k)) / n, q = at(i, i.born + u * i.dur, Q), a = sd(i, k + 1000) * PI2, s = 1 + 2.2 * sd(i, k + 2000); bit(E, i, false, Bit.Chunk, q[0], q[1] + .05, q[2], Math.cos(a) * s, 2.2 + 5.5 * sd(i, k + 3000) ** 2, Math.sin(a) * s, 10 + 6 * sd(i, k + 4000), .03 + .12 * sd(i, k + 5000) ** 3, .15, 9.8, .2, 0, u * i.dur); } },
    sprites(E, i, t, vis) { const L = i.dur * 18, n = clamp(Math.round(L / 1.15), 5, 22), h0 = 1.6 + 1.2 * i.r * i.k; reset(); tint([.17, .152, .135]); for (let k = 0; k < n; k++) { const u = (k + sd(i, k + 7) * .9) / n, q = t - u * i.dur - .03; if (q <= 0) continue; at(i, i.born + u * i.dur, Q); const h = h0 * (.55 + 1.0 * sd(i, k + 17) ** 2), m = k % 3, w = (sd(i, k + 57) - .5) * .8; O.th = h * .4; O.bias = sd(i, k + 77);
        puff(E, i, q, m === 0 ? E.id.dustUpA : m === 1 ? E.id.surge : E.id.dustUpB, Q[0] + w, Q[1] - h * .05, Q[2] + w, h * (m === 1 ? .8 : 1), 1.7, (.42 + .3 * sd(i, k + 97)) * vis * ss(3.6, .3, q), k * 2 + 27, 4.5); } } },
  groundDust: { prio: 2, life: () => 6, sprites(E, i, t, vis) { ringDust(E, i, t, vis * .55 * i.k, clamp(Math.round(3 + i.r * .8), 3, 8), i.r, Math.min(.5 + i.r * .28, 2.6), .7, 6, 1, i.col ?? DUST); } },
  lens: { prio: 1, life: i => i.dur + .6, tick(E, i, t, vis) { at(i, E.now, P); E.ctx.render.distort({ pos: P, radius: i.r, strength: i.k * vis * ss(0, .6, t) * ss(i.dur + .6, i.dur, t) * (1 + .04 * Math.sin(t * 7)), kind: 'lens' }); } },
  lightningBolt: { prio: 10, life: () => 1.6,
    burst(E, i) { const to = i.to ?? i.pos, from: V3 = i.to ? i.pos : [i.pos[0] + 6, i.pos[1] + 70, i.pos[2] - 8]; E.bolts.strike(from, to, i.seed, i.k, i.born, i.created); i.pos = [...to]; i.dir = [0, 1, 0]; sparks(E, i, 90, 13, .8, 2700); chunks(E, i, 16, 8, .7, .06, .5); lightFor(E, i, [.72, .82, 1], 42000 * i.k, 95, .6, t => boltCurve(t, i.seed), 3, true); },
    sprites(E, i, t, vis) { const c = boltCurve(t, i.seed) * i.k * vis; reset(); if (c > .01) { halo(E, i.pos[0], i.pos[1] + .5, i.pos[2], 9, 30 * c, EL); halo(E, i.pos[0], i.pos[1], i.pos[2], 2.2, 160 * c, [1, .97, 1]); } reset(); tint(MIST, .7); puff(E, i, t, E.id.dustUpB, i.pos[0], i.pos[1] - .1, i.pos[2], 3.2, 2.2, .5 * vis, 5, 1.6); } },
  frostSpread: { prio: 5, life: i => i.dur + 40,
    burst(E, i) { const r = i.r, D = E.ctx.destruction, n = Math.round(clamp(r * r * 16, 120, 1100)), v = new Float32Array(12); E.ctx.render.decal({ pos: [i.pos[0], i.pos[1], i.pos[2]], normal: i.dir ?? [0, 1, 0], radius: r, kind: 'frost', birth: i.born, grow: r / 5, seed: i.seed }); const N = i.dir ?? [0, 1, 0] as V3, flat = N[1] > .7, ux = flat ? 1 : -N[2], uz = flat ? 0 : N[0];
      let cx = 0, cz = 0; for (let k = 0; k < n; k++) { if (k % 9 === 0) { const a = sd(i, k) * PI2, q = Math.sqrt(sd(i, k + 1)) * r * .97; cx = Math.cos(a) * q; cz = Math.sin(a) * q; } const a = sd(i, k * 5 + 7000) * PI2, q = .28 * sd(i, k * 5 + 7001), x = cx + Math.cos(a) * q, z = cz + Math.sin(a) * q, d = Math.hypot(x, z), big = sd(i, k * 5 + 7002) ** 3, X = i.pos[0] + ux * x, Z = i.pos[2] + uz * x + (flat ? z : 0), Y = flat ? D.groundHeight(X, Z) - .01 : i.pos[1] + z, t = N3(i.seed, k * 3 + 8000), w = .75;
        v.set([X, Y, Z, 0, N[0] + t[0] * w, N[1] + t[1] * w * .5, N[2] + t[2] * w, .007 + .026 * big, .035 + .30 * big, sd(i, k * 5 + 7003) * 6, sd(i, k * 5 + 7004), i.dur + 34 + 6 * sd(i, k * 5 + 7005)]); if (flat && Y < i.pos[1] - 1.5) continue; E.ice.ring.push(v, i.born + d / 5 + .15 * sd(i, k * 5 + 7006), i.born + d / 5 + i.dur + 41, i.created); } },
    sprites(E, i, t, vis) { if (t < 12) fogRing(E, i, t, vis * .7 * ss(12, 5, t), i.r * ss(0, i.r / 5, t), 6); } },
  coldFog: { prio: 4, life: i => i.dur + 6, sprites(E, i, t, vis) { fogRing(E, i, t, vis * i.k * ss(0, 1, t) * ss(i.dur + 6, i.dur, t), i.r * (.45 + .55 * ss(0, 4, t)), 9); } },
  tornado: { prio: 10, life: i => i.dur + 2, burst(E, i) { twisterBits(E, i, false); }, sprites(E, i, t, vis) { twister(E, i, t, vis * ss(i.dur + 2, i.dur, t), false); }, tick(E, i, t, vis) { at(i, E.now, P); P[1] += i.r * 2; E.ctx.render.distort({ pos: P, radius: i.r * 1.6, strength: .35 * vis * ss(0, 1.5, t) * ss(i.dur + 2, i.dur, t), kind: 'haze' }); } },
  fireTornado: { prio: 10, life: i => i.dur + 2, burst(E, i) { twisterBits(E, i, true); lightFor(E, i, [1, .47, .17], 5200 * (i.r / 2.6) ** 2, i.r * 18, i.dur + 2, t => ss(0, 1.2, t) * ss(i.dur + 2, i.dur, t) * (.8 + .14 * Math.sin(t * 17) + .1 * Math.sin(t * 29)), i.r * 1.6, true); }, sprites(E, i, t, vis) { twister(E, i, t, vis * ss(i.dur + 2, i.dur, t), true); if (i.light) { at(i, E.now, P); i.light.pos[0] = P[0]; i.light.pos[1] = P[1] + i.r * 1.6; i.light.pos[2] = P[2]; } }, tick(E, i, t, vis) { at(i, E.now, P); P[1] += i.r * 2.6; E.ctx.render.distort({ pos: P, radius: i.r * 2.2, strength: .7 * vis * ss(0, 1.5, t), kind: 'haze' }); } },
  steam: { prio: 2, life: i => i.dur + 5, sprites(E, i, t, vis) { const T = 1.5, h = i.r * 2.6; at(i, E.now, P); reset(); tint(i.col ?? MIST); O.up = .7; for (let n = Math.max(0, Math.ceil((t - 4.6) / T)); n <= t / T; n++) { if (n * T > i.dur) continue; const q = t - n * T, a = hs(i.seed, n) * PI2, d = i.r * .5 * hs(i.seed, n + 50); O.flip = n & 1 ? 1 : -1; O.th = h * .3; put(E, E.id.steam, P[0] + Math.cos(a) * d + E.wind[0] * q * .5, P[1] - h * .03, P[2] + Math.sin(a) * d + E.wind[2] * q * .5, h * (1 + .08 * q), q, .5 * i.k * vis * ss(4.5, 1.8, q)); } } },
  fire: { prio: 6, life: i => i.dur + 1.5,
    burst(E, i) { embers(E, i, Math.round(clamp(i.dur * 7 * i.r, 10, 160)), i.r * .7, 1.7, i.dur); lightFor(E, i, [1, .45, .16], 330 * i.r * i.r * i.k, 6 + i.r * 9, i.dur + 1.5, t => ss(0, .8, t) * ss(i.dur + 1.5, i.dur, t) * (.8 + .12 * Math.sin(t * 13 + i.seed * 9) + .1 * Math.sin(t * 23 + i.seed * 5)), i.r * .8); },
    sprites(E, i, t, vis) { const g = ss(0, .8, t) * ss(i.dur + 1.5, i.dur, t) * vis, r = i.r; at(i, E.now, P); reset(); tint(SMOKE); const n = r > 2 ? 3 : 2; O.kt = 1.04;
      for (let k = 0; k < n; k++) { const h = r * (k ? 3 : 4.2) * (.55 + .45 * g), a = sd(i, k) * PI2, d = k ? r * .5 : 0; O.flip = k & 1 ? -1 : 1; O.th = r * .5; O.em = (k ? 8 : 14) * g; O.sun = .07; O.lean = .05; O.bias = k ? -r * .4 : 0; put(E, E.id.fire, P[0] + Math.cos(a) * d, P[1] - h * .02, P[2] + Math.sin(a) * d, h, t * clamp(Math.sqrt(2 / r), .7, 1.8) + k * .77 + sd(i, 5), .9 * g, 1.1); }
      const f = g * (1 + .16 * Math.sin(t * 13 + i.seed * 9) + .12 * Math.sin(t * 23)); halo(E, P[0], P[1] + r * .7, P[2], r * 4, .16 * f, FIRE); if (i.light) { i.light.pos[0] = P[0]; i.light.pos[1] = P[1] + r * .8; i.light.pos[2] = P[2]; } },
    tick(E, i, t, vis) { at(i, E.now, P); P[1] += i.r * 1.8; E.ctx.render.distort({ pos: P, radius: i.r * 1.4, strength: .35 * vis * ss(0, 1, t) * ss(i.dur + 1.5, i.dur, t), kind: 'haze' }); } },
  meteorTrail: { prio: 10, life: i => i.dur + 6,
    burst(E, i) { lightFor(E, i, [1, .52, .2], 9000 * i.k * i.r, 75, i.dur + .2, t => ss(0, .3, t) * (.9 + .1 * Math.sin(t * 40))); },
    sprites(E, i, t, vis) { const r = i.r, T = .075, end = Math.min(i.dur, i.stop - i.born), hd = Math.min(t, end); reset(); tint(SMOKE); O.up = .15; O.bot = 1;
      for (let n = Math.max(0, Math.ceil((t - 5.5) / T)); n <= hd / T; n++) { const q = t - n * T, tt = i.born + n * T; if (q > .9 && n % 3 || q > 2.2 && n % 6) continue; at(i, tt, Q); const h = r * (6.2 + 3.4 * (1 - Math.exp(-q * 1.3))), big = q > .9 ? 1.25 : 1; O.em = 13; O.sun = .3; O.kt = 1.08; O.roll = hs(i.seed, n) * 6.28; O.flip = n & 1 ? 1 : -1; O.th = h * .25;
        put(E, n & 1 ? E.id.fireA : E.id.fireB, Q[0] + (hs(i.seed, n + 9) - .5) * r * .6 + E.wind[0] * q * .6, Q[1] + q * .5, Q[2] + (hs(i.seed, n + 19) - .5) * r * .6 + E.wind[2] * q * .6, h * big, .30 + q * 1.15, .85 * ss(5.5, 1.5, q)); }
      if (t < end) { at(i, E.now, P); const c = i.k, m = E.rock.mesh, q = E.rock.u.uDir.value; m.visible = true; m.position.set(P[0], P[1], P[2]); m.scale.setScalar(r * .95); m.rotation.set(t * 1.7 + i.seed * 6, t * 1.1, t * .6); at(i, E.now - .05, Q); q.set(P[0] - Q[0], P[1] - Q[1], P[2] - Q[2]); if (q.lengthSq() > 1e-6) q.normalize(); else q.set(0, -1, 0); O.roll = 0; halo(E, P[0], P[1], P[2], r * 11, 2.6 * c, FIRE); O.bias = r; halo(E, P[0], P[1], P[2], r * 4.4, 7 * c, HOT); if (i.light) { i.light.pos[0] = P[0]; i.light.pos[1] = P[1]; i.light.pos[2] = P[2]; } } } },
  scorch: { prio: 2, life: i => 9 + i.dur, burst(E, i) { E.ctx.render.decal({ pos: i.pos, normal: i.dir ?? [0, 1, 0], radius: i.r, kind: 'scorch', birth: i.born, grow: .3, seed: i.seed }); embers(E, i, 14, i.r * .7, .6, 5); }, sprites(E, i, t, vis) { reset(); tint(SMOKE, 3); const n = 2; for (let k = 0; k < n; k++) { const h = i.r * 3.2 * (.8 + .5 * sd(i, k)), a = sd(i, k + 3) * PI2; O.th = h * .12; O.lean = .3; put(E, E.id.steam, i.pos[0] + Math.cos(a) * i.r * .4, i.pos[1] - h * .02, i.pos[2] + Math.sin(a) * i.r * .4, h, (t * .6 + k * 1.7) % 3.6 + .5, .3 * vis * ss(0, 1, t) * ss(9 + i.dur, 4, t) * Math.sin((t * .6 + k * 1.7) % 3.6 / 3.6 * Math.PI)); } } },
  waterSplash: { prio: 3, life: () => 2.2, burst(E, i) { drops(E, i, Math.round(clamp(110 * i.k * Math.max(i.r, .5), 12, 260)), 3 + 2.2 * Math.sqrt(i.r) * i.k, i.r * .5); }, sprites(E, i, t, vis) { reset(); tint([.5, .56, .62]); const h = i.r * 1.9; O.th = h * .3; O.sun = 1.6; put(E, E.id.dustUpB, i.pos[0], i.gy - h * .05, i.pos[2], h, .12 + t * 3.4, .34 * vis * ss(.75, .1, t)); } },
  paper: { prio: 1, life: () => 12, burst(E, i) { for (let k = 0; k < clamp(34 * i.k, 4, 120); k++) { const d = cone(i, k, .9, T3), s = 1.5 + 4.5 * sd(i, k + 1), q = N3(i.seed, k * 3 + 50); bit(E, i, false, Bit.Paper, i.pos[0] + q[0] * i.r * .5, i.pos[1] + Math.abs(q[1]) * i.r * .5, i.pos[2] + q[2] * i.r * .5, d[0] * s + i.vel[0], d[1] * s + 1 + i.vel[1], d[2] * s + i.vel[2], 11, .1 + .07 * sd(i, k + 2), 1.5, 2.1, 0, 0, sd(i, k + 3) * .3, 1.6); } } },
};
/** 落雷亮度：和 ribbon.ts 里的回闪同一套时刻，光、面片、电弧一起闪 */
export function boltCurve(t: number, seed: number) { if (t < 0) return 0; const f = (x: number) => x - Math.floor(x); let k = 0; for (let i = 0; i < 4; i++) { const s = i * (.062 + .05 * f(seed * (i + 3) * 7.13)), a = i === 0 ? 1 : .3 + .7 * f(seed * (i + 1) * 3.7); if (t >= s) k += a * Math.exp(-(t - s) / (.022 + .014 * i)); } return Math.min(k, 1.4); }
/** 贴地冷雾：扁、慢、往外爬 */
function fogRing(E: Env, i: Inst, t: number, op: number, R: number, n: number) { reset(); tint(i.col ?? MIST, .9); O.up = 1; for (let k = 0; k < n; k++) { const T = 4.4, p = t + sd(i, k + 30) * T, q = p % T, g = Math.floor(p / T), a = (k + hs(i.seed, k + g * 17)) / n * PI2, d = R * Math.sqrt(hs(i.seed, k * 3 + g * 29 + 1)) * (.75 + .25 * q / T), h = .7 + R * .22 + .5 * hs(i.seed, k + g * 7), gy = i.gy; O.th = h * .8; O.flip = (k + g) & 1 ? 1 : -1; put(E, k & 1 ? E.id.surge : E.id.steam, i.pos[0] + Math.cos(a) * d, gy - h * .06, i.pos[2] + Math.sin(a) * d, h, .8 + q * .62, op * .42 * Math.sin(q / T * Math.PI), k & 1 ? 1.5 : 3.1); } }
