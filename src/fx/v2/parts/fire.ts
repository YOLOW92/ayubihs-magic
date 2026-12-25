// 火和爆炸（docs/FX.md 第 6 节）：火球走小体积，持续的火走高分辨率序列图，陨石和带火飞出去的小碎片走弯管火尾。
// 每样东西只记出生时的参数，画面全由 now 算；灯跟着素材里记的发光量走，画面里火灭了灯就灭。
import * as THREE from 'three';
import type { Ctx, FxHandle, FxKind, FxParams, V3 } from '../../../core/contracts';
import { KEEP } from '../../../core/history';
import type { Part, Shared } from '../types';
import { Clips } from '../clip';
import { FireVolumes } from '../volume';
import { FireCards } from '../cards';
import { Trails } from '../trail';
import { Rock } from '../../rock';

const BASE = 'assets/fx/v2/', EM = 38, SMOKE: V3 = [.06, .057, .055], DUST: V3 = [.285, .275, .255], SPRAY: V3 = [.225, .23, .24];
const clamp = (x: number, a = 0, b = 1) => x < a ? a : x > b ? b : x, ss = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hs = (seed: number, n: number) => { let t = (seed * 4294967296 + n * 2654435761) >>> 0; t = Math.imul(t ^ (t >>> 15), 1 | t); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
type Lamp = ReturnType<Ctx['lights']['flash']>;
/** 带火飞出去的一小块（拳头以下）：抛物线，落地弹一下就停在那儿冒烟 */
interface Bit { v: V3; r: number; life: number; land: number }
interface Inst {
  kind: FxKind; born: number; created: number; seed: number; pos: V3; r: number; k: number; dur: number; vel: V3; gy: number; life: number; stop: number; fade: number; alive: boolean; dark: boolean; wet: boolean;
  track: number[]; hist: number[]; lamps: Lamp[]; clip: string; size: number; yaw: number; wide: number; rate: number; bits: Bit[] | null; /** 发光的地方离登记点往外多远：贴墙的登记点在墙皮里，灯要挂在墙外 */ ox: number; oz: number; /** 殉爆：车身四面喷出去的短火舌，朝哪边 */ jets: number[] | null;
}
const P: V3 = [0, 0, 0], A: V3 = [0, 0, 0], B: V3 = [0, 0, 0], C: V3 = [0, 0, 0], GO = new THREE.Vector3(), GD = new THREE.Vector3(), WIND: V3 = [.9, 0, .35];
/** 法术给的半径是“伤人的半径”，看得见的火球直径取它的几倍 */ const DIA = 2.5;
/** 火球在模拟里烧到这一刻就灭了；之后只剩烟 */ const OUT = .66, END = 2.95;
/** 模拟时间：火球直径 D 米，火烧 0.11·D 秒（真实的 1.4 倍，看得清），之后按 D 的平方根走，越走越慢，烟一直在翻不会冻住 */
function simOf(i: Inst, t: number) { const a = i.rate, t1 = OUT / a; if (t <= t1) return a * t; const u = t - t1, b = .44 * Math.sqrt(9 / (DIA * i.r)), L = END - OUT; return OUT + L * (1 - Math.exp(-(b * u + (a - b) * .2 * (1 - Math.exp(-u / .2))) / L)); }
const seekT = (q: number[], now: number, o: V3) => { let a = 0, b = q.length / 4 - 1; if (now >= q[b * 4]) a = b; else while (b - a > 1) { const c = (a + b) >> 1; if (q[c * 4] <= now) a = c; else b = c; } const p = a * 4, n = Math.min(a + 1, q.length / 4 - 1) * 4, u = n > p ? clamp((now - q[p]) / (q[n] - q[p] || 1)) : 0; for (let k = 0; k < 3; k++) o[k] = q[p + 1 + k] + (q[n + 1 + k] - q[p + 1 + k]) * u; return o; };
const at = (i: Inst, now: number, o: V3) => { if (i.track.length >= 4) return seekT(i.track, now, o); o[0] = i.pos[0]; o[1] = i.pos[1]; o[2] = i.pos[2]; return o; };

export function create(): Part {
  let S: Shared, ctx: Ctx, clips: Clips, vol: FireVolumes, cards: FireCards, tails: Trails, rock: Rock, sun: THREE.DirectionalLight | null = null, warm = 8, frame = -1, flushed = -1, ms = 0; const list: Inst[] = [], past: Inst[] = [];
  const sunC = new THREE.Vector3(.35, .24, .16), sunD = new THREE.Vector3(-.8, .52, .3).normalize(), fog = new THREE.Vector3(.0032, .035, .62), W = { pos: [0, 0, 0] as V3, radius: 1, strength: 0, kind: 'haze' as 'haze' | 'ring' };
  const warp = (kind: 'haze' | 'ring', x: number, y: number, z: number, radius: number, strength: number) => { if (strength < .003) return; W.kind = kind; W.pos[0] = x; W.pos[1] = y; W.pos[2] = z; W.radius = radius; W.strength = strength; ctx.render.distort(W); };
  const over = (i: Inst) => Math.min(i.born + i.life, i.stop + i.fade), ray = (p: V3, x: number, y: number, z: number, max: number) => ctx.destruction.raycast(GO.set(p[0], p[1], p[2]), GD.set(x, y, z), max);
  const icy = (p: V3) => (ctx.fx as unknown as { icy?: (p: V3) => boolean }).icy?.(p) ?? false;
  const lamp = (i: Inst, c: V3, intensity: number, range: number, dur: number, y: number, curve: (t: number) => number, shadow = false) => { const lag = i.born - i.created; i.lamps.push(ctx.lights.flash({ pos: [i.pos[0] + i.ox, i.pos[1] + y, i.pos[2] + i.oz], color: c, intensity, range, duration: dur, curve: a => { const t = a - lag; if (t < 0) return 0; const o = i.born + t - i.stop; return o > i.fade ? 0 : curve(t) * (o > 0 ? 1 - o / i.fade : 1); }, shadow: shadow && !ctx.params.has('noshadow') })); };

  function make(kind: FxKind, p: FxParams, delay: number): Inst {
    const now = ctx.time.now, D = ctx.destruction, raw = p.seed ?? ctx.rand(); return { kind, born: now + delay, created: now, seed: raw > 1 ? (raw * .6180339887) % 1 : raw, pos: [p.pos[0], p.pos[1], p.pos[2]], r: Math.max(p.radius, .05), k: p.intensity ?? 1, dur: p.duration ?? (kind === 'fire' ? 12 : 3), vel: p.vel ? [p.vel[0], p.vel[1], p.vel[2]] : [0, 0, 0], gy: Math.min(D.groundHeight(p.pos[0], p.pos[2]) || 0, p.pos[1]), life: 1, stop: Infinity, fade: 1, alive: true, dark: !!(p as { dark?: boolean }).dark, wet: false, track: [], hist: [], lamps: [], clip: '', size: 1, yaw: 0, wide: 1, rate: 1, bits: null, ox: 0, oz: 0, jets: null };
  }
  /** 火球：先看周围挤不挤，挑哪一套模拟；之后不变。射线只在这里打 */
  function ball(i: Inst, plain: boolean) {
    const r = i.r, D = DIA * r, s = i.seed, down = ray([i.pos[0], i.pos[1] + .25, i.pos[2]], 0, -1, 0, Math.max(3, r * 1.3)); i.wet = !down || down.kind === 'ground'; if (down && down.point.y > i.gy) i.gy = down.point.y; const h = i.pos[1] - i.gy, up = Math.max(i.pos[1], i.gy + .9), reach = D * .8, hit: (ReturnType<typeof ray>)[] = plain ? [] : [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, z]) => ray([i.pos[0], up, i.pos[2]], x, 0, z, reach)); // 车、人、碎块不算墙
    const wall = hit.map(q => q && Math.abs(q.normal.y) < .4 && q.kind !== 'body' && q.kind !== 'ground' ? q : null), low = h < 1.1 * r; let best = -1; for (let k = 0; k < wall.length; k++) if (wall[k] && (best < 0 || wall[k]!.distance < wall[best]!.distance)) best = k; const d = best < 0 ? 1e9 : wall[best]!.distance, x2 = wall[0] && wall[1], z2 = wall[2] && wall[3];
    i.yaw = s * 6.2832; i.clip = low ? (s * 7 % 1 < .5 ? 'G1' : 'G2') : 'A'; const pick = (n: string) => { if (vol.has(n)) i.clip = n; };
    if (d < r * (low ? .5 : 1.2)) { const n = wall[best]!.normal, off = d + .35; pick('W'); if (i.clip === 'W') { i.yaw = Math.atan2(-n.z, n.x); i.pos[0] -= n.x * off; i.pos[2] -= n.z * off; i.ox = n.x * (.35 + r * .55); i.oz = n.z * (.35 + r * .55); } }
    else if (low && (x2 || z2)) { const a = x2 ? wall[0]! : wall[2]!, b = x2 ? wall[1]! : wall[3]!, half = (a.distance + b.distance) / 2, m = vol.meta_('S'); if (m) { const sz = D / dia('S'), want = (half + .3) / (HALF * sz); if (want < 1.45) { pick('S'); i.wide = Math.max(1, want); const c = (a.distance - b.distance) / 2; i.yaw = x2 ? 0 : -Math.PI / 2; if (s < .5) i.yaw += Math.PI; if (x2) i.pos[0] += c; else i.pos[2] += c; } } }
    if (!vol.has(i.clip)) i.clip = vol.has('G1') ? 'G1' : ''; if (i.clip[0] === 'G' || i.clip === 'S') i.pos[1] = i.gy; i.size = D / dia(i.clip); i.rate = OUT / (.11 * D); i.life = OUT / i.rate + (D < 2.4 ? 1 + D : clamp(5 + 2.4 * Math.sqrt(D), 8, 15)) * (i.dark && D > 2.4 ? .45 : 1);
  }
  const HALF = .20, dias = new Map<string, number>();
  /** 这一套里火球最大有多宽（域宽的几成） */
  const dia = (n: string) => { let d = dias.get(n); if (d === undefined) { const m = vol.meta_(n); if (!m) return .55; let k = 0; while (k < m.times.length - 1 && m.times[k] < .42) k++; const b = m.box[k]; d = n === 'S' ? b[5] - b[2] : n === 'W' ? Math.max(b[4] - b[1], b[5] - b[2]) : ((b[3] - b[0]) + (b[5] - b[2])) / 2; dias.set(n, d); } return d; };
  /** 不经法术、自己点的一处小火（漏油、招牌）：不留焦痕、不另撒余烬；lit 带不带灯 */
  function light(x: number, y: number, z: number, r: number, delay: number, dur: number, seed: number, lit: number, wide = 1) {
    const f = make('fire', { pos: [x, y, z], radius: r, duration: dur, seed, intensity: lit }, delay); f.life = dur + 1.5; f.wide = wide; if (lit > .01) lamp(f, [1, .45, .16], 330 * r * r * lit, 6 + r * 9, delay + dur + 2, r * .8, t => ss(0, .8, t) * ss(dur + 1.5, dur, t) * flicker(f, t)); f.hist.push(f.created, f.r, f.k, f.dur); list.push(f);
  }
  /** 刚被打烂的车（破坏发的 fracture）：两秒半内在它身上炸开的就是油箱 */ const wrecks: number[] = [];
  const isCar = (p: V3) => { const now = ctx.time.now; for (let k = 0; k < wrecks.length; k += 4) if (now - wrecks[k] > .15 && now - wrecks[k] < 2.5 && (wrecks[k + 1] - p[0]) ** 2 + (wrecks[k + 3] - p[2]) ** 2 < 20) return true; return false; };
  /** 殉爆另加的：四面火舌；油从车底顺着低处淌，火沿油面每秒约一米往前烧 */
  function tank(i: Inst) {
    const s = i.seed, D = ctx.destruction; i.jets = []; for (let q = 0; q < 4; q++) i.jets.push(s * 6.28 + q * 1.571 + (hs(s, q + 200) - .5) * .5, .7 + .6 * hs(s, q + 210)); let x = i.pos[0], z = i.pos[2], a = hs(s, 220) * 6.28, y = i.gy;
    for (let q = 0; q < 6; q++) { let ba = a, by = 1e9; for (let n = -2; n <= 2; n++) { const e = a + n * .5, h = (D.groundHeight(x + Math.cos(e) * .9, z + Math.sin(e) * .9) || 0) + Math.abs(n) * .006 + hs(s, q * 5 + n + 230) * .008; if (h < by) { by = h; ba = e; } } a = ba; x += Math.cos(a) * .9; z += Math.sin(a) * .9; const g = D.groundHeight(x, z) || 0; if (Math.abs(g - y) > .5) break; y = g; light(x + (hs(s, q + 270) - .5) * .5, g + .01, z + (hs(s, q + 280) - .5) * .5, .22 + .30 * hs(s, q + 240), i.born - i.created + .5 + q * .9, 9 - q * .8 + 2 * hs(s, q + 250), hs(s, q + 260), q === 1 || q === 4 ? .8 : 0, 1.7); }
  }
  /** 招牌、布棚被燎着：往斜上方探几条线，碰到塑料、布、木头就在那儿点一小片，最多四处 */
  function catches(i: Inst, c: V3) { let n = 0; for (let q = 0; q < 6 && n < 4; q++) { const a = (q + hs(i.seed, q + 300)) / 6 * 6.2832, e = .1 + .7 * hs(i.seed, q + 310), h = ray(c, Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e), i.r * 1.4); if (!h || h.kind === 'body' || h.kind === 'ground' || (h.mat !== 'plastic' && h.mat !== 'fabric' && h.mat !== 'wood')) continue; light(h.point.x + h.normal.x * .12, h.point.y - .15, h.point.z + h.normal.z * .12, .30 + .2 * hs(i.seed, q + 320), i.born - i.created + .2 + h.distance * .05, 5 + 5 * hs(i.seed, q + 330), hs(i.seed, q + 340), 0); n++; } }
  /** 起爆那一下要一起出的：火星、余烬、碎石、焦痕、灯、贴地滚开的尘，外加几块带火的小碎片和一两处二次小爆 */
  function burst(i: Inst, child: boolean) {
    const r = i.r, k = i.k, D = DIA * r, low = i.clip !== 'A', big = Math.sqrt(r / 4), later = (f: () => void) => f(), c: V3 = [i.pos[0] + i.ox, Math.max(i.pos[1], i.gy) + (low && i.clip !== 'W' ? r * .3 : 0), i.pos[2] + i.oz];
    const m = vol.meta_(i.clip), curve = (n: number) => (t: number) => { if (!m) return 0; const e = glowAt(m, simOf(i, t)); return e * (1 + 2.2 * Math.exp(-t * 26)) * (1 + .10 * Math.sin(t * 31 / Math.sqrt(D / 9) + n) + .07 * Math.sin(t * 53 / Math.sqrt(D / 9) + n * 2)) * ss(0, .02, t); };
    if (!i.dark) { const I = (i.clip === 'W' ? 3400 : 7200) * k * (r < 6 ? (r / 4.2) ** 2 : 2.04 * Math.sqrt(r / 6)), R = 10 + r * 7.5, T = OUT / i.rate + 1.2; if (r < 6) lamp(i, [1, .50, .18], I, R, T, r * .5, curve(0), true); else { lamp(i, [1, .55, .22], I * .6, R, T, r * .35, curve(0), true); lamp(i, [1, .42, .13], I * .5, R, T, r * 1.2, curve(2)); } }
    if (child) return; later(() => { ctx.fx.spawn('sparks', { pos: c, radius: 2.2 * big, intensity: 1.4 * k, seed: i.seed }); ctx.fx.spawn('embers', { pos: c, radius: r * .8, intensity: .8 * k, duration: .7, seed: i.seed }); ctx.fx.spawn('debrisSpray', { pos: [c[0], i.gy + .2, c[2]], radius: Math.min(r * .35, 1.6), intensity: (low ? 1 : .4) * k, seed: i.seed, scrap: -1 } as FxParams); });
    if (!i.dark && r > 2.4) { ctx.fx.spawn('paper', { pos: [c[0], c[1] + r * .6, c[2]], radius: r * .8, intensity: .5 * Math.min(1, k), vel: [0, 3.5, 0], seed: i.seed, burn: true } as FxParams); catches(i, c); if (low && isCar(i.pos)) tank(i); }
    if (low && i.clip !== 'W') { ctx.render.decal({ pos: [i.pos[0], i.gy, i.pos[2]], normal: [0, 1, 0], radius: r * .85, kind: 'scorch', birth: i.born + .05, grow: .25, seed: i.seed }); S.dust?.splat({ pos: [i.pos[0], i.gy, i.pos[2]], r0: r * .7, r1: r * 2.1, tau: .30 * big, h: clamp(r * .22, .4, 2.2), rho: (i.wet ? .22 : .5) * Math.min(1, k), life: i.wet ? 2.4 : 6, tint: i.wet ? SPRAY : DUST, born: i.born, created: i.created, swirl: 1 }); }
    if (!i.dark && r > 2.4) { i.bits = []; const n = Math.min(8, Math.round(3 + r * .7)), G = ctx.destruction; for (let q = 0; q < n; q++) { const a = i.ox || i.oz ? Math.atan2(i.oz, i.ox) + (hs(i.seed, q + 40) - .5) * 2.6 : (q + 1.6 * hs(i.seed, q + 40)) / n * 6.2832, e = .45 + .75 * hs(i.seed, q + 50), v = (7 + 8 * hs(i.seed, q + 60)) * big, vx = Math.cos(a) * Math.cos(e) * v, vz = Math.sin(a) * Math.cos(e) * v, vy = Math.sin(e) * v; let g = i.gy, T = 0; for (let z = 0; z < 2; z++) { T = (vy + Math.sqrt(Math.max(0, vy * vy + 19.6 * (c[1] - g)))) / 9.8; g = G.groundHeight(c[0] + vx * T, c[2] + vz * T) || 0; } i.bits.push({ v: [vx, vy, vz], r: .025 + .05 * hs(i.seed, q + 70) ** 2, life: T + 1.2 + 1.6 * hs(i.seed, q + 80), land: T }); } }
    if (!i.dark && r >= 4 && i.clip !== 'W') { const n = r > 7 ? 2 : 1; for (let q = 0; q < n; q++) { const a = hs(i.seed, q + 90) * 6.2832, d = r * (.5 + .7 * hs(i.seed, q + 91)), x = i.pos[0] + Math.cos(a) * d, z = i.pos[2] + Math.sin(a) * d, y = ctx.destruction.groundHeight(x, z) || 0; if (!low || Math.abs(y - i.gy) > 1.5) continue; const e = make('fireball', { pos: [x, y + .1, z], radius: .4 + .35 * hs(i.seed, q + 92), intensity: .8, seed: hs(i.seed, q + 93) }, .4 + 2.1 * hs(i.seed, q + 94) + (i.born - i.created)); e.dark = true; ball(e, true); list.push(e); } }
  }
  const glowAt = (m: NonNullable<ReturnType<FireVolumes['meta_']>>, t: number, c = 0) => { const T = m.times, G = m.glow, n = T.length; if (t <= T[0]) return G[0][c]; if (t >= T[n - 1]) return G[n - 1][c]; let a = 0, b = n - 1; while (b - a > 1) { const q = (a + b) >> 1; if (T[q] <= t) a = q; else b = q; } return G[a][c] + (G[b][c] - G[a][c]) * (t - T[a]) / (T[b] - T[a]); };

  /** 某一刻的火球 */
  function drawBall(i: Inst, t: number, vis: number) {
    if (!i.clip) return; const m = vol.meta_(i.clip)!, sim = simOf(i, t), D = DIA * i.r, u = Math.max(0, t - OUT / i.rate), q = clamp(u / (i.life - OUT / i.rate)), w = Math.max(0, u - .6), rise = .11 * Math.sqrt(9.8 * D);
    // 烧完以后：模拟越走越慢，剩下的升高、变大、被风带走用整体的运动接上；从薄处先烂掉
    const small = ss(.6, 3, D); vol.put({ clip: i.clip, x: i.pos[0] + WIND[0] * w * w / (w + 3) * .8, y: i.pos[1] + rise * w * w / (w + 1.5), z: i.pos[2] + WIND[2] * w * w / (w + 3) * .8, size: i.size * (1 + .035 * w), t: sim, yaw: i.yaw, wide: i.wide, glow: EM * i.k, opacity: vis * (1 - .55 * ss(.15, .7, q) - .45 * ss(.6, 1, q)) * (1 - (1 - small) * ss(.05, .5, u)), seed: i.seed, hot: 2 * Math.exp(-t / .035) });
    const y = i.pos[1] + (glowAt(m, sim, 1) - m.org[1]) * i.size; for (let n = 0; n < i.lamps.length; n++) i.lamps[n].pos[1] = n ? y + i.r * .7 : Math.max(y, i.gy + .5);
    const cy = i.clip === 'A' || i.clip === 'W' ? i.pos[1] : i.gy + i.r * .5; if (t < .4) { const e = t / .4; warp('ring', i.pos[0], cy, i.pos[2], i.r * (.5 + 4.5 * (1 - (1 - e) * (1 - e))), (1 - e) * (1 - e) * .9 * i.k); } if (t > .1 && t < 4) warp('haze', i.pos[0], cy + i.r * (.9 + t * .3), i.pos[2], i.r * 1.5, .5 * ss(4, .8, t) * i.k);
    if (i.jets && t > .1 && t < .85) for (let n = 0; n < i.jets.length; n += 2) { const a = i.jets[n], L = 2.6 * i.jets[n + 1], q = t - .1 - n * .02; if (q <= 0) continue; const far = L * (1 - Math.exp(-q * 9)), back = L * .9 * ss(.2, .7, q), ca = Math.cos(a), sa = Math.sin(a), b = i.gy + .7; A[0] = i.pos[0] + ca * (1 + far); A[2] = i.pos[2] + sa * (1 + far); A[1] = b + far * .22; C[0] = i.pos[0] + ca * (.7 + back); C[2] = i.pos[2] + sa * (.7 + back); C[1] = b; B[0] = (A[0] + C[0]) * .5; B[2] = (A[2] + C[2]) * .5; B[1] = (A[1] + C[1]) * .5 - .05 * far; tails.put(A, B, C, .5 * i.jets[n + 1], .22, .3, EM * ss(.7, .15, q), 2150, .5, 2.2 * ss(.75, .3, q), i.seed + n, 14); }
    if (i.bits) for (let n = 0; n < i.bits.length; n++) { const b = i.bits[n]; const t0 = i.r * (.5 + .4 * hs(i.seed, n + 130)) / Math.hypot(b.v[0], b.v[1], b.v[2]) /* 还埋在火球里的时候看不见 */; if (t < t0 || t > b.life + 1.2) continue; const span = Math.min(t - t0 * .8, .35 + .5 * hs(i.seed, n + 140)), f = clamp(1 - t / b.life), r = b.r * (.7 + .3 * f); fly(i, b, t, A); fly(i, b, t - span * .5, B); fly(i, b, t - span, C); tails.put(A, B, C, r, r + .30 * span + .02, span, EM * .55 * i.k * f, 2000 - 500 * (1 - f), .10 + .16 * hs(i.seed, n + 120), .75 * ss(b.life + 1.2, b.life * .6, t), i.seed + n * .17, 12); }
  }
  /** 小碎片这一刻在哪 */
  const fly = (i: Inst, b: Bit, t: number, o: V3) => { const e = Math.min(Math.max(t, 0), b.land), y0 = Math.max(i.pos[1], i.gy) + (i.clip === 'A' || i.clip === 'W' ? 0 : i.r * .3); o[0] = i.pos[0] + i.ox + b.v[0] * e; o[2] = i.pos[2] + i.oz + b.v[2] * e; o[1] = y0 + b.v[1] * e - 4.9 * e * e; if (t > b.land) { const q = t - b.land; o[0] += b.v[0] * .12 * (1 - Math.exp(-q * 4)); o[2] += b.v[2] * .12 * (1 - Math.exp(-q * 4)); o[1] += Math.max(0, 1.6 * q - 4.9 * q * q); } return o; };

  /** 持续的火。一前一后两层，相位、快慢、高矮都不同；底边坐在烧着的东西上 */
  const CARD = { layer: '', x: 0, y: 0, z: 0, h: 1, t: 0, opacity: 1, glow: 0, tint: SMOKE, sit: 'ground' as 'ground' | 'air' | 'wall', flip: false, thick: .2, wide: 1, lean: [0, 0] as [number, number], foot: 0, seed: 0 };
  const flicker = (i: Inst, t: number) => { const L = i.r > 1.6 ? 'fb' : 'fs', h = 4.3 * i.r, sp = clamp(Math.sqrt(7.2 / h), .7, 2.2); return .55 + .45 * clamp(cards.glow(L, t * sp + i.seed * 9).e * 1.3, 0, 1.3); };
  function drawFire(i: Inst, now: number, t: number, vis: number) {
    const g = ss(0, .7, t) * ss(i.dur + 1.5, i.dur, t) * vis, r = i.r; if (g < .01) return; at(i, now, P); const cam = ctx.render.camera.position, dx = cam.x - P[0], dz = cam.z - P[2], l = Math.hypot(dx, dz) || 1, L = r > 1.6 ? 'fb' : 'fs', n = r < .45 && i.wide < 1.2 ? 1 : r > 1.6 ? 4 : 3;
    for (let k = 0; k < n; k++) { const h = r * (k ? 3.3 + 1.2 * hs(i.seed, k + 20) : 4.6) * (.45 + .55 * g), sp = clamp(Math.sqrt(7.2 / h), .7, 2.4), side = k ? (k & 1 ? 1 : -1) * r * (.32 + .22 * hs(i.seed, k + 10)) : 0, dep = k === 0 ? 0 : (k === 2 ? -.4 : .32) * r; CARD.layer = L; CARD.x = P[0] + dz / l * side + dx / l * dep; CARD.z = P[2] - dx / l * side + dz / l * dep; CARD.y = P[1] - h * .012; CARD.h = h; CARD.t = t * sp * (.9 + .13 * hs(i.seed, k + 30)) + hs(i.seed, k + 5) * 9; CARD.opacity = ss(0, .35, g) * (k ? .92 : 1); CARD.glow = EM * .85 * g; CARD.flip = hs(i.seed, k + 40) < .5; CARD.thick = Math.max(.1, r * .30); CARD.seed = i.seed + k * .3; CARD.wide = i.wide; CARD.lean[0] = WIND[0] * .05 + i.vel[0] * .30; CARD.lean[1] = WIND[2] * .05 + i.vel[2] * .30; cards.put(CARD); }
    for (const q of i.lamps) { q.pos[0] = P[0] + r * .10 * Math.sin(t * 9); q.pos[1] = P[1] + r * .85; q.pos[2] = P[2] + r * .10 * Math.cos(t * 11); } warp('haze', P[0], P[1] + r * 2.2, P[2], r * 1.4, .35 * g);
  }
  function drawMeteor(i: Inst, now: number, t: number, vis: number) {
    const r = i.r, end = Math.min(i.dur, i.stop - i.born), hd = Math.min(t, end), big = r > 1, span = Math.min(hd, big ? 1.5 : 1.1), gone = Math.max(0, t - end); at(i, i.born + hd, A); at(i, i.born + hd - span * .5, B); at(i, i.born + hd - span, C); const q = ss(big ? 4.5 : 3, .2, gone); void vis;
    if (big) { tails.put(A, B, C, r * 1.25, r * (1.6 + 1.5 * span) + gone * .8, span, EM * 1.3 * i.k * ss(.35, 0, gone), 2250, .62, 2.6 * q, i.seed, 36); if (hd > span + .05) { const s2 = Math.min(hd - span, 2.4); at(i, i.born + hd - span * .85, A); at(i, i.born + hd - span * .85 - s2 * .5, B); at(i, i.born + hd - span * .85 - s2, C); tails.put(A, B, C, r * (1.6 + 1.3 * span) + gone, r * 5 + gone, s2, 0, 1000, .2, 1.1 * q, i.seed + .4, 20); } }
    else tails.put(A, B, C, r * .9, r * 2 + .5 * span + gone * .5, span, EM * clamp(.6 + i.k, 0, 1) * ss(.4, 0, gone), 2050, .42, 1.8 * q, i.seed, 20);
    if (t < end) { at(i, now, P); at(i, now - .05, Q); const m = rock.mesh, u = rock.u.uDir.value; m.visible = true; m.position.set(P[0], P[1], P[2]); m.scale.setScalar(r * .95); m.rotation.set(t * 1.7 + i.seed * 6, t * 1.1, t * .6); u.set(P[0] - Q[0], P[1] - Q[1], P[2] - Q[2]); if (u.lengthSq() > 1e-6) u.normalize(); else u.set(0, -1, 0); for (const L of i.lamps) { const b = big ? r * 1.6 : 0; L.pos[0] = P[0] - u.x * b; L.pos[1] = P[1] - u.y * b; L.pos[2] = P[2] - u.z * b; } }
  }
  const Q: V3 = [0, 0, 0];
  /** 火龙卷外围：柱子是法术画的（inferno.ts）。这里补脚下一圈被往里抽的火、柱外裹上来又甩出去的黑烟。由旧特效每帧报一次，全按年龄算 */
  const twists: number[] = [];
  const twist = (x: number, y: number, z: number, age: number, k: number, high: number, r: number, seed: number) => { if (twists.length < 24) twists.push(x, y, z, age, k, high, r, seed); };
  function drawTwist(o: number) {
    const [x, y, z, t, k, H, R, seed] = [twists[o], twists[o + 1], twists[o + 2], twists[o + 3], twists[o + 4], twists[o + 5], twists[o + 6], twists[o + 7]]; if (k < .02) return;
    for (let n = 0; n < 7; n++) { const T = 1.5 + .5 * hs(seed, n), p = t / T + n / 7, c = Math.floor(p), q = p - c, a = hs(seed, n * 7 + c * 13) * 6.2832 + q * 3.4, d = R * (2.3 - 1.7 * q), e = Math.sin(Math.min(1, q * 1.15) * Math.PI), h = R * (1.1 + .9 * hs(seed, n + 30)) * (.6 + .6 * q); if (e < .05) continue; CARD.layer = 'fs'; CARD.x = x + Math.cos(a) * d; CARD.z = z + Math.sin(a) * d; CARD.y = y - h * .012; CARD.h = h; CARD.t = t * 1.4 + n * 2.7; CARD.opacity = k * e; CARD.glow = EM * 1.1 * k; CARD.flip = hs(seed, n + 40) < .5; CARD.thick = R * .25; CARD.wide = 1; CARD.seed = n * .3; CARD.lean[0] = -(Math.cos(a) * .45 + Math.sin(a) * .5); CARD.lean[1] = -(Math.sin(a) * .45 - Math.cos(a) * .5); cards.put(CARD); }
    const m = vol.meta_('A') ? 'A' : 'G1', M = vol.meta_(m); if (!M) return; // 黑烟借火球烧完以后那几帧：真模拟出来的烟团，不是面片
    for (let n = 0; n < 3; n++) { const T = 5.4, p = t / T + n / 3, c = Math.floor(p), q = p - c, a = hs(seed, n * 5 + c * 11 + 70) * 6.2832 + q * 4.2, d = R * (.7 + 1.5 * q), sz = R * (4.4 + 3.2 * q) / dia(m) * .5; vol.put({ clip: m, x: x + Math.cos(a) * d + WIND[0] * q * 5, y: y + H * (.52 + .48 * q), z: z + Math.sin(a) * d + WIND[2] * q * 5, size: sz, t: 1.25 + q * 1.3, yaw: a, glow: EM * .5, opacity: k * Math.sin(Math.PI * Math.min(1, q * 1.05)) ** .6 * .9, seed: n * .31 + c * .17 }); }
  }
  function recall(i: Inst, now: number) { const h = i.hist; if (h.length <= 4) return; let a = h.length - 4; while (a > 0 && h[a] > now) a -= 4; i.r = h[a + 1]; i.k = h[a + 2]; if (i.dur !== h[a + 3]) { i.dur = h[a + 3]; i.life = i.dur + (i.kind === 'meteorTrail' ? 6 : 1.5); } }
  const handle = (i: Inst): FxHandle => ({
    set(q) { const now = ctx.time.now; if (ctx.time.rewinding || !i.alive || i.kind === 'fireball') return; if (q.pos) { const t = i.track, n = t.length; if (!n) t.push(i.born, i.pos[0], i.pos[1], i.pos[2]); if (now > t[t.length - 4] + 1 / 45 || n < 8) t.push(now, q.pos[0], q.pos[1], q.pos[2]); else { t[t.length - 3] = q.pos[0]; t[t.length - 2] = q.pos[1]; t[t.length - 1] = q.pos[2]; } }
      const r = q.radius ?? i.r, k = q.intensity ?? i.k, d = q.duration ?? i.dur; if (Math.abs(r - i.r) > i.r * .004 || Math.abs(k - i.k) > .004 || d !== i.dur) { i.hist.push(now, r, k, d); recall(i, now); } },
    stop(f = .6) { if (i.stop < Infinity || !i.alive) return; i.stop = Math.max(ctx.time.now, i.born); i.fade = Math.max(f, .01); if (i.kind === 'meteorTrail') i.fade = Math.max(f, 5); },
    get alive() { const n = ctx.time.now; return i.alive && n >= i.created && n < over(i); },
  });
  const DEAD: FxHandle = { set() { }, stop() { }, alive: false };

  function evaluate(now: number) {
    vol.begin(); tails.begin(); rock.mesh.visible = false; for (let o = 0; o < twists.length; o += 8) drawTwist(o); twists.length = 0;
    for (const i of list) { const t = now - i.born; if (t < 0 || now > over(i)) continue; recall(i, now); const vis = now > i.stop ? Math.max(0, 1 - (now - i.stop) / i.fade) : 1; if (i.kind === 'fireball') drawBall(i, t, vis); else if (i.kind === 'fire') drawFire(i, now, t, vis); else if (i.kind === 'meteorTrail') drawMeteor(i, now, t, vis); else { at(i, now, P); warp('haze', P[0], P[1], P[2], i.r, .6 * i.k * vis * ss(0, .5, t) * ss(i.dur + 1, i.dur, t)); } }
  }
  /** 别的几路也往序列图里放东西，要等大家都放完、机位定了才排序上传：挂在特效层开画前，一帧一次 */
  function flush() { const f = ctx.time.frame; if (f === flushed) return; flushed = f; vol.end(1e9); cards.end(); }
  function drop(i: Inst) { i.alive = false; for (const l of i.lamps) l.stop(); }

  const self: Part = {
    name: '火', kinds: [],
    async init(s) {
      S = s; ctx = s.ctx; clips = new Clips(ctx.render.renderer); if (!clips.ok) { console.warn('显卡不认 BC7，火照旧用旧特效'); return; }
      try { await clips.open(BASE); } catch { console.warn('新火的素材没找到，照旧用旧特效'); return; }
      vol = new FireVolumes(S, clips); cards = new FireCards(S, clips); tails = new Trails(S); rock = new Rock(); rock.mesh.name = 'fx2.rock'; await Promise.all([vol.load(BASE), cards.load(BASE)]); S.volumes = vol; S.cards = cards; if (cards.has('fs')) (ctx.fx as unknown as { twist?: typeof twist }).twist = twist; ctx.render.scene.add(rock.mesh);
      if (vol.has('G1')) self.kinds.push('fireball'); if (cards.has('fs') && cards.has('fb')) self.kinds.push('fire'); self.kinds.push('meteorTrail', 'heatHaze');
      const F = ctx.render.fxScene, was = F.onBeforeRender; F.onBeforeRender = (...a) => { was.apply(F, a); flush(); };
      ctx.bus.on('fracture', e => { if (e.mat === 'car' && e.size > 1.3 && !ctx.time.rewinding) { if (wrecks.length > 60) wrecks.splice(0, 4); wrecks.push(ctx.time.now, e.pos[0], e.pos[1], e.pos[2]); } });
      const all: THREE.Object3D[] = []; for (const o of [...S.layer.children, rock.mesh]) if (o.name.startsWith('fx2.')) all.push(o); const v = all.map(o => o.visible); for (const o of all) o.visible = true; await Promise.all([ctx.render.renderer.compileAsync(S.layer, ctx.render.camera), ctx.render.renderer.compileAsync(ctx.render.scene, ctx.render.camera)]).catch(() => 0); all.forEach((o, i) => { o.visible = v[i]; });
    },
    spawn(kind, p, delay) {
      if (kind === 'fireball') { if (p.seed === undefined && !S.once('火球', p.pos, Math.max(p.radius * .4, .5), .06)) return DEAD; }
      const i = make(kind, p, delay); if (kind === 'fireball') { if (i.k > .5 && icy(i.pos)) { i.r *= .8; i.k *= .45; } ball(i, false); burst(i, false); }
      else if (kind === 'fire') {
        i.life = i.dur + 1.5; if (i.pos[1] - i.gy < .5) ctx.render.decal({ pos: [i.pos[0], i.gy, i.pos[2]], normal: [0, 1, 0], radius: i.r * 1.15, kind: 'scorch', birth: i.born + .2, grow: 2.5, seed: i.seed }); ctx.fx.spawn('embers', { pos: i.pos, radius: i.r * .7, intensity: clamp(i.dur * .1 * i.r, .15, 2), duration: i.dur, seed: i.seed });
        if (i.k > .01) lamp(i, [1, .45, .16], 330 * i.r * i.r * i.k, 6 + i.r * 9, 3600, i.r * .8, t => ss(0, .8, t) * ss(i.dur + 1.5, i.dur, t) * flicker(i, t)); }
      else if (kind === 'meteorTrail') { i.life = i.dur + 6; i.fade = 5; i.track.push(i.born, i.pos[0], i.pos[1], i.pos[2]); lamp(i, [1, .52, .2], (i.r > 1 ? 1600 : 9000) * i.k * i.r, 75, 3600, 0, t => t > i.dur + .2 || i.born + t > i.stop + .1 ? 0 : ss(0, .3, t) * (.9 + .1 * Math.sin(t * 40))); }
      else i.life = i.dur + 1;
      i.hist.push(i.created, i.r, i.k, i.dur); list.push(i); return handle(i);
    },
    late(now) {
      if (!self.kinds.length) return; const a = performance.now(); if (ctx.time.frame === frame) return; frame = ctx.time.frame;
      if (!sun) ctx.render.scene.traverse(o => { if (!sun && (o as THREE.DirectionalLight).isDirectionalLight) sun = o as THREE.DirectionalLight; }); const tune = (ctx.render as unknown as { tune?: Record<string, number> }).tune; if (sun && !(((S.u.uFlash.value as THREE.Vector4).w) > .05)) { sunD.copy(sun.position).sub(sun.target.position).normalize(); const k = sun.intensity * .42; sunC.set(sun.color.r * k, sun.color.g * k, sun.color.b * k); } if (tune) fog.set(tune.fog, tune.fogFall, tune.fogSky); vol.sky(sunC, sunD, fog); cards.sky(sunC, sunD, fog); tails.sky(fog);
      if (ctx.time.rewinding) { for (let n = past.length - 1; n >= 0; n--) if (over(past[n]) > now) list.push(past.splice(n, 1)[0]); } else for (let n = past.length - 1; n >= 0; n--) if (over(past[n]) + KEEP < now) drop(past.splice(n, 1)[0]);
      for (let n = list.length - 1; n >= 0; n--) if (now > over(list[n])) past.push(list.splice(n, 1)[0]); evaluate(now);
      if (warm > 0) { warm--; const c = ctx.render.camera, p = GO.set(0, 0, -4).applyMatrix4(c.matrixWorld); vol.warm(warm, p); for (const n of cards.names) { CARD.layer = n; CARD.x = p.x; CARD.y = Math.max(p.y, .5); CARD.z = p.z; CARD.h = .02; CARD.t = warm * .2; CARD.opacity = .02; CARD.glow = .001; cards.put(CARD); } tails.put([p.x, p.y, p.z], [p.x + .01, p.y, p.z], [p.x + .02, p.y, p.z], .01, .01, .1, .001, 1500, .2, .1, 0, 4); }
      ms = ms * .9 + (performance.now() - a) * .1;
    },
    cut(now) { for (let k = wrecks.length - 4; k >= 0; k -= 4) if (wrecks[k] > now) wrecks.splice(k, 4); for (const l of [list, past]) for (let n = l.length - 1; n >= 0; n--) { const i = l[n]; if (i.created > now + 1e-6) { drop(i); l.splice(n, 1); continue; } if (i.stop > now) i.stop = Infinity; const t = i.track, h = i.hist; while (t.length > 4 && t[t.length - 4] > now) t.length -= 4; recall(i, now); while (h.length > 4 && h[h.length - 4] > now) h.length -= 4; if (l === past && over(i) > now) { l.splice(n, 1); list.push(i); } } },
    probe(now) { const o: number[] = []; if (!self.kinds.length) return new Float32Array(0); for (let n = past.length - 1; n >= 0; n--) if (over(past[n]) > now) list.push(past.splice(n, 1)[0]); list.sort((a, b) => a.born - b.born || a.seed - b.seed); cards.begin(); evaluate(now); vol.probe(o); cards.probe(o); tails.probe(o); vol.begin(); cards.begin(); tails.begin(); return new Float32Array(o); },
    stats(): Record<string, number | string> { return self.kinds.length ? { 件: list.length, 体积: vol.drawn, 步数: +vol.steps.toFixed(1), 图: cards.drawn, 显存MB: +(clips.bytes / 1e6).toFixed(0), ms: +ms.toFixed(2) } : {}; },
  };
  return self;
}
