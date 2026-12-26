// 烟和尘：塌楼尘潮、落地扬尘、拆墙的灰、窗口横喷、灰瀑布、黑烟柱、蒸汽、冲击波掀起的贴地环。
// 贴着地的进尘图（dust.ts），离地 4 米以上的是一团团球（puffs.ts），黑烟柱是连着的体积（plume.ts）。
import * as THREE from 'three';
import type { FxHandle, FxKind, FxParams, GameEvents, V3 } from '../../../core/contracts';
import { hero } from '../../../render/lights';
import layoutJson from '../../../city/layout.json';
import type { Part, Shared } from '../types';
import { Dust, GREY, MIST, ROAD, sane } from '../dust';
import type { Box, Field } from '../arrive';
import { Puffs } from '../puffs';
import { Plumes } from '../plume';
import { Ash } from '../ash';

const KEEP = 32, WIND: V3 = [.9, 0, .35], SMOKE: V3 = [.092, .088, .087], ICE: V3 = [.60, .67, .76], clamp = (x: number, a = 0, b = 1) => x < a ? a : x > b ? b : x, ss = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** 整块往下压的快慢：t 秒压下 SINK·t² 米（三栋大楼从第六层断开，断口离地 21 到 22 米，重料 3.2 到 3.7 秒到地） */
const SINK = 2;
/** 确定性随机：同一个东西的第 n 个数永远一样 */
const hs = (seed: number, n: number) => { let t = (seed * 4294967296 + n * 2654435761) >>> 0; t = Math.imul(t ^ (t >>> 15), 1 | t); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** jet 窗口横喷 | puff 半空一团 | fall 断口往下漏 | trail 飞着的碎块后面 | steam 蒸汽 | breath 哈气 | column 烟柱 | ring 冲击波的画面扭曲 */
type Kind = 'jet' | 'puff' | 'fall' | 'trail' | 'steam' | 'breath' | 'column' | 'ring';
interface Em { k: Kind; born: number; created: number; seed: number; x: number; y: number; z: number; dx: number; dy: number; dz: number; r: number; a: number; dur: number; life: number; stop: number; fade: number; tint: V3; gy: number; /** 会挪的：t,x,y,z 一组 */ track: number[]; /** 半路改过的浓度：t,a 一组 */ hist: number[] }
interface Bld { name: string; box: Box; H: number }
type Tide = ReturnType<Dust['surge']>;
/** base 断口离地多高；land 估的下沿落到地面的时刻；mains 先后排过的尘潮，最后一个算数（倒流时往回退） */
interface Fall { b: Bld; t: number; mass: number; main: Tide; mains: Tide[]; hit: number; base: number; land: number }
const DEAD: FxHandle = { set() {}, stop() {}, alive: false };

export function create(): Part {
  let S: Shared, D: Dust, P: Puffs, C: Plumes, A: Ash, worker: Worker | null = null, warm = 6; const ems: Em[] = [], past: Em[] = [], blds: Bld[] = [], falls: Fall[] = []; let walls: Box[] = [];
  const st = { ms: 0, field: 0, surges: 0, puffs: 0, eye: 0, late: 0 };
  // ---- 到达场：六栋楼载入时各算一份；别处塌的现算，几毫秒到几十毫秒后回来 ----
  const ready = new Map<string, Field>(), wait = new Map<number, (f: Field) => void>(); let jobs = 0;
  const calc = (src: Box, gone: Set<string>, f: (f: Field) => void) => { if (!worker) return; const id = ++jobs; wait.set(id, f); worker.postMessage({ id, src, walls: [...walls, ...blds.filter(b => !gone.has(b.name) && Math.hypot(b.box[0] - src[0], b.box[1] - src[1]) > 2 && Math.hypot(b.box[0] - src[0], b.box[1] - src[1]) < 110).map(b => b.box)] }); };
  const fallen = (now: number) => new Set(falls.filter(f => f.t < now).map(f => f.b.name)), key = (b: Bld, g: Set<string>) => b.name + '|' + [...g].filter(n => n !== b.name).sort().join(',');
  const prepare = (b: Bld, g: Set<string>, use?: (f: Field) => void) => { const k = key(b, g), f = ready.get(k); if (f) return use?.(f); calc(b.box, g, q => { if (ready.size > 24) ready.delete(ready.keys().next().value!); ready.set(k, q); use?.(q); }); };

  const add = (k: Kind, o: Partial<Em> & { x: number; y: number; z: number }, delay = 0): Em => { const now = S.ctx.time.now, e: Em = { k, born: now + delay, created: now, seed: S.ctx.rand(), dx: 0, dy: 0, dz: 0, r: 1, a: 1, dur: 0, life: 4, stop: Infinity, fade: 1, tint: GREY, gy: 0, track: [], hist: [], ...o }; if (!sane('烟团 ' + k, e.x, e.y, e.z, e.dx, e.dy, e.dz, e.r, e.a, e.dur, e.life, e.gy, e.seed)) { e.stop = -1; return e; } ems.push(e); if (ems.length > 160) { let m = -1; for (let i = 0; i < ems.length; i++) if (ems[i].k !== 'column' && (m < 0 || ems[i].born + ems[i].life < ems[m].born + ems[m].life)) m = i; if (m >= 0) past.push(...ems.splice(m, 1)); } return e; };
  const at = (e: Em, now: number, o: V3) => { const t = e.track, n = t.length; if (!n) { o[0] = e.x; o[1] = e.y; o[2] = e.z; return o; } let i = n - 4; while (i > 0 && t[i] > now) i -= 4; const j = Math.min(i + 4, n - 4), u = j > i ? clamp((now - t[i]) / (t[j] - t[i] || 1)) : 0; for (let k = 0; k < 3; k++) o[k] = t[i + 1 + k] + (t[j + 1 + k] - t[i + 1 + k]) * u; return o; };
  const level = (e: Em, now: number) => { const h = e.hist; let i = h.length - 2; while (i >= 0 && h[i] > now) i -= 2; return i >= 0 ? h[i + 1] : e.a; };
  function handle(e: Em): FxHandle {
    return { set(q) { const now = S.ctx.time.now; if (S.ctx.time.rewinding) return; if (q.pos && sane('烟团挪动 ' + e.k, ...q.pos)) { const t = e.track; if (!t.length) t.push(e.born, e.x, e.y, e.z); if (now > t[t.length - 4] + 1 / 30) t.push(now, ...q.pos); else { t[t.length - 3] = q.pos[0]; t[t.length - 2] = q.pos[1]; t[t.length - 1] = q.pos[2]; } if (t.length > 4800) t.splice(4, 400); } if (q.intensity !== undefined && sane('烟团浓度 ' + e.k, q.intensity) && Math.abs(q.intensity - level(e, now)) > .01) { e.hist.push(now, q.intensity); if (e.hist.length > 2000) e.hist.splice(0, 200); } },
      stop(f = .6) { if (e.stop === Infinity) { e.stop = Math.max(S.ctx.time.now, e.born); e.fade = Math.max(f, .05); } }, get alive() { const n = S.ctx.time.now; return n >= e.created && n < Math.min(e.born + e.life, e.stop + (e.k === 'column' ? 8 : e.fade)); } };
  }
  const ground = (x: number, z: number) => S.ctx.destruction.groundHeight(x, z) || 0, icy = (p: V3) => (S.ctx.fx as unknown as { icy?: (p: V3) => boolean }).icy?.(p) ?? false;
  const splat = (p: V3, r0: number, r1: number, tau: number, h: number, rho: number, life: number, tint: V3, delay = 0, vel?: V3, ring = 0) => { const now = S.ctx.time.now; D.splat({ pos: p, r0, r1, tau, h, rho, life, tint, born: now + delay, created: now, vel, ring }); };

  function spawn(kind: FxKind, p: FxParams, delay: number): FxHandle | null {
    const now = S.ctx.time.now, [x, y, z] = p.pos, r = Math.max(p.radius, .05), k = p.intensity ?? 1, gy = ground(x, z), v: V3 = p.vel ?? [0, 0, 0], tint: V3 = p.color ? [...p.color] : GREY, up = y - gy;
    switch (kind) {
      case 'dustSurge': { // 塌楼事件紧接着会带着尺寸和吨位来（collapsed），到时把这份临时的换掉
        const s = D.surge({ pos: [x, gy, z], size: [r * 1.33, r * 1.1, r * 1.33], mass: r * r * 5, born: now + Math.min(delay, .05), created: now, tint: p.color ? [...p.color] : undefined, rho: 1.3 * k }); calc(s.box, fallen(now), f => { if (D.surges.includes(s)) D.lay(s, f); }); return { set() {}, stop() { s.dead = Math.min(s.dead, S.ctx.time.now); }, get alive() { const t = S.ctx.time.now; return t < s.born + 40 && t < s.dead; } }; }
      case 'groundDust': splat([x, gy, z], r * .3, r, .55, clamp(.35 + r * .16, .3, 2.2), .55 * k, 6, tint, delay, v, .45); return DEAD;
      case 'shockwave': { const D0 = S.ctx.destruction.raycast(O.set(x, y + .25, z), DOWN, Math.max(3, r * .5)), wet = !D0 || D0.kind === 'ground'; add('ring', { x, y, z, r, a: k, life: .55 }, delay); if (up < r * .5) splat([x, gy, z], r * .1, r * .98, .24, clamp(r * .07, .4, 1.2), (wet ? .26 : .8) * k, wet ? 1.3 : 2.4, p.color ? tint : wet ? MIST : GREY, delay, undefined, 1); return DEAD; }
      case 'dustPuff': { // 撞起来的尘：低处的冲开一圈，再往上鼓一小团；高处的一团横着喷、往下垂
        const m = 1.05 * k, seed = p.seed ?? S.ctx.rand(), dir = p.dir ?? [0, 0, 0]; if (up < 4) { splat([x, gy, z], r * .35, r * 1.55 + .5, .3 + .06 * r, r * .5 + .35, m, 3.4 + r * .7, tint, delay, [v[0] + dir[0] * 1.6, 0, v[2] + dir[2] * 1.6], Math.abs(dir[1]) > .7 ? .5 : .15); if (r > .55) add('puff', { x, y: y + r * .3, z, dx: v[0] + dir[0] * 2.2, dy: 1.1 + Math.max(v[1], 0) + dir[1] * 1.6, dz: v[2] + dir[2] * 2.2, r: r * .62, a: m * 1.5, life: 1.7 + r * .5, tint, gy, seed }, delay); return DEAD; }
        const e = add('puff', { x, y, z, dx: v[0] + dir[0] * 3, dy: v[1] + dir[1] * 2 + .4, dz: v[2] + dir[2] * 3, r: r * .85, a: m * 2, life: 3 + r * .6, tint, gy, seed }, delay); if (r > .8 && up > 4.5 && up < 40 && S.ctx.rand() < .3 && ems.reduce((n, q) => n + (q.k === 'fall' && q.born + q.life > now ? 1 : 0), 0) < 6) add('fall', { x: x + dir[0] * .4, y: y - .3, z: z + dir[2] * .4, r: .28 + .12 * r, a: 1.5 * k, dur: 2.4 + 1.6 * S.ctx.rand(), life: 6.5, tint, gy }, delay + .2); return handle(e); }
      case 'steam': return handle(add(r < .2 ? 'breath' : 'steam', { x, y, z, r, a: k, dur: p.duration ?? 6, life: r < .2 ? .7 : (p.duration ?? 6) + 5, tint: p.color ? tint : MIST, dx: v[0] + (p.dir?.[0] ?? 0), dy: v[1] + (p.dir?.[1] ?? 0), dz: v[2] + (p.dir?.[2] ?? 0), gy, seed: p.seed ?? S.ctx.rand() }, delay));
      case 'smokeColumn': { const dur = p.duration ?? 12; return handle(add('column', { x, y, z, r, a: k, dur, life: dur + 9, tint: p.color ? tint : SMOKE, gy, seed: p.seed ?? S.ctx.rand() }, delay)); }
    }
    return null;
  }

  // ---- 塌楼：整楼松开时先从墙根挤出一圈；底下第一层压碎的那一刻尘潮起步；每压碎一层，那一层四周的窗口先后横着喷 ----
  function collapsed(e: GameEvents['collapse']) {
    if (S.ctx.time.rewinding) return; const now = S.ctx.time.now, [x, y, z] = e.pos, storey = e.size[1] < 3.8, gy = ground(x, z), cold = icy([x, gy + 1, z]), tint = cold ? ICE : GREY, q = cold ? .7 : 1;
    // 旧特效在这个事件里放的临时尘潮和六团灰，由下面这一套替掉
    for (let i = D.surges.length - 1; i >= 0; i--) { const s = D.surges[i]; if (s.created === now && Math.hypot(s.box[0] - x, s.box[1] - z) < .5 && !falls.some(f => f.main === s)) D.surges.splice(i, 1); }
    for (let i = ems.length - 1; i >= 0; i--) { const m = ems[i]; if (m.created === now && m.k === 'puff' && Math.abs(m.x - x) <= e.size[0] * .56 + .5 && Math.abs(m.z - z) <= e.size[2] * .56 + .5) ems.splice(i, 1); }
    const b = blds.find(b => b.name === e.building) ?? blds.find(b => Math.hypot(b.box[0] - x, b.box[1] - z) < 6), home = !!b && Math.hypot(b.box[0] - x, b.box[1] - z) < Math.max(13, Math.hypot(b.box[2], b.box[3])), wide = home && Math.max(b!.box[2], b!.box[3]) >= 10 /* 大楼 */; let f: Fall | undefined; for (let i = falls.length - 1; i >= 0 && !f; i--) if (falls[i].b === b && now - falls[i].t < 14) f = falls[i];
    const launch = (born: number, mass: number, H: number) => { const src: Box = home ? b!.box : [x, z, Math.max(e.size[0], 4) / 2, Math.max(e.size[2], 4) / 2, 0], s = D.surge({ pos: [src[0], gy, src[1]], size: [src[2] * 2, H, src[3] * 2], yaw: src[4], mass, h: H, born, created: now, tint, rho: 1.3 * q }), use = (g: Field) => { if (D.surges.includes(s)) D.lay(s, g); }; if (home) prepare(b!, fallen(now), use); else calc(src, fallen(now), use); return s; };
    if (!storey) { if (e.mass < 40 || f && (f.hit <= now || e.mass < f.mass * 2)) return; if (f) f.main.dead = Math.min(f.main.dead, now); /* 先掉了一小块、紧接着大头才松开：按大头重排 */ const big = wide && e.mass > 800, H = Math.max(e.size[1], 6), base = Math.max(0, y - e.size[1] / 2 - gy), main = launch(now + Math.max(big ? 3.2 : 2.3 /* 大楼先沉后歪，第一层压碎多半在两秒到两秒八 */, base > 6 ? Math.sqrt(base / SINK) : 0), e.mass, H); if (b) { falls.push(f = { b, t: now, mass: e.mass, main, mains: [main], hit: Infinity, base, land: main.born }); for (const o of blds) if (o !== b) prepare(o, fallen(now + 1)); }
      const B = main.box, c = Math.cos(B[4]), s = Math.sin(B[4]), first = base > 6 ? Math.sqrt(2 * base / 9.8) : 0; /* 从半腰断的：头一批碎料掉到地上才有灰 */ for (let i = 0, n = big ? 22 : 10; i < n; i++) { const a = i / n * 6.283 + (big && i & 1 ? .5 : 0), u = clamp(Math.cos(a) * 1.5, -1, 1) * B[2], v = clamp(Math.sin(a) * 1.5, -1, 1) * B[3], wx = u * c + v * s, wz = -u * s + v * c, l = Math.hypot(wx, wz) || 1; if (big) splat([B[0] + wx, gy, B[1] + wz], 1.6, 6.8 + 2 * hs(i * .137, 3), .9, 4, 1.2 * q, 6.5, tint, first + .04 + .065 * (i * 7 % n), [wx / l * 4.2, 0, wz / l * 4.2], .1); /* 大楼先往下坐、慢慢歪的那两秒，墙根一圈一直往外冒 */ else splat([B[0] + wx, gy, B[1] + wz], 1, 4.2, .9, 1.7, .55 * q, 5, tint, first + .1 + .09 * (i * 7 % 10), [wx / l * 3.4, 0, wz / l * 3.4], .2); }
      if (big) spout(b!.box, gy, gy + base * (base > 6 ? 1 : .6) + .5, 10, tint, q, true, 1.8); return; }
    // 从半腰断的，压溃面还在半空：尘潮等它落到地面才起步，这一层的窗口也在它那么高的地方喷。事件里的高度是碎料堆顶，不是压溃面，只好照断口高度和下坐的快慢估
    if (f && f.hit > now && f.base > 6) { const T = Math.min(now - f.t, Math.sqrt(8 / SINK)); f.land = now + Math.max(.02, Math.sqrt(f.base / SINK) - T); }
    const left = f && f.base > 6 ? f.land - now : 0, up = left > .05 ? Math.max(y - gy, f!.base * (1 - (1 - left / Math.sqrt(f!.base / SINK)) ** 2)) : y - gy, born = left > .05 ? f!.land : now + (up > 6 ? Math.sqrt(2 * (up - 3) / 9.8) : .02);
    if (f && f.hit > now && f.main.born < now - .1) f.hit = now; /* 已经在往外跑了：接着跑，掐掉重来会整片闪没 */ else if (f && (f.hit > now || f.main.born > born + .15)) { f.hit = Math.min(f.hit, now); f.main.dead = Math.min(f.main.dead, now); f.mains.push(f.main = launch(born, f.mass, Math.max(f.b.H, 8))); }
    else if (!f && e.mass > 60 && y - gy < 6 && !D.surges.some(s => now - s.born < 4 && Math.hypot(s.box[0] - x, s.box[1] - z) < 14)) launch(born, e.mass, clamp(6 + e.mass / 60, 8, 24));
    const n = wide ? 4 + Math.round(S.ctx.rand()) : 6 + Math.round(4 * S.ctx.rand()); let live = 0; for (const m of ems) if (m.k === 'jet' && now - m.born < 1.5) live++; if (live > 40) return; // 大楼一层少几股、每股粗些：两三大片各报各的，十几层压下来不能把名额占光
    const B: Box = home ? b!.box : [x, z, e.size[0] / 2, e.size[2] / 2, 0], air = home && up > 6; spout(B, gy, gy + up, air ? n * 2 : n, tint, q, wide, air ? .35 : .16);
    // 压溃面还在半空：贴地的尘潮够不着，绕着那一圈鼓出十几团，把压碎的那道缝盖住，一边往外翻一边往下垂
    if (air) { const c = Math.cos(B[4]), s = Math.sin(B[4]), k = wide ? 16 : 9; for (let i = 0; i < k; i++) { const a = (i + S.ctx.rand()) / k * 6.283, u = clamp(Math.cos(a) * 1.5, -1, 1) * B[2], v = clamp(Math.sin(a) * 1.5, -1, 1) * B[3], wx = u * c + v * s, wz = -u * s + v * c, l = Math.hypot(wx, wz) || 1, V = 4 + 4 * S.ctx.rand(); add('puff', { x: B[0] + wx, y: gy + up + (S.ctx.rand() - .3) * 3.5, z: B[1] + wz, dx: wx / l * V, dy: -1.5 * S.ctx.rand(), dz: wz / l * V, r: (wide ? 2.6 : 1.9) + 1.3 * S.ctx.rand(), a: (wide ? 1.2 : 2.4) * q, life: 3.6 + 1.4 * S.ctx.rand(), tint, gy }, S.ctx.rand() * .3); } }
  }
  /** 一层四周的窗口先后往外喷 n 股，span 秒里喷完 */
  function spout(B: Box, gy: number, Y: number, n: number, tint: V3, q: number, wide: boolean, span: number) {
    const c = Math.cos(B[4]), s = Math.sin(B[4]); for (let i = 0; i < n; i++) { const side = (i + Math.floor(S.ctx.rand() * 2)) % 4, u = (S.ctx.rand() - .5) * 1.7, lx = side === 0 ? B[2] : side === 1 ? -B[2] : u * B[2], lz = side === 2 ? B[3] : side === 3 ? -B[3] : u * B[3], nx = side === 0 ? 1 : side === 1 ? -1 : 0, nz = side === 2 ? 1 : side === 3 ? -1 : 0, V = 14 + 10 * S.ctx.rand(), slant = (S.ctx.rand() - .5) * .5, ax = nx + (nx ? 0 : slant), az = nz + (nz ? 0 : slant);
      add('jet', { x: B[0] + (lx * c + lz * s), y: Math.max(gy + .6, Y + (S.ctx.rand() - .4) * 1.6), z: B[1] + (-lx * s + lz * c), dx: (ax * c + az * s) * V, dy: .5 + 1.5 * S.ctx.rand(), dz: (-ax * s + az * c) * V, r: (.9 + .8 * S.ctx.rand()) * (wide ? 1.4 : 1), a: (wide ? 1.3 : 2.6) * q /* 大楼一层层往外喷，太浓会把正在塌的楼整个挡住 */, life: 4.2 + 1.5 * S.ctx.rand(), tint, gy }, S.ctx.rand() * span); }
  }

  /** 地裂：裂缝几何还是旧特效画，这里沿它走的那条路线、按裂到的时刻往外冒土雾，再有几股往上喷 */
  function crack(i: { path: number[]; born: number; dur: number; r: number; k: number; col: V3 | null; seed: number }) {
    const q = i.path, n = q.length / 4; if (n < 2) return; const L = i.dur * 18, m = Math.round(clamp(L / 1.1, 5, 34)), now = S.ctx.time.now, T: V3 = i.col ? [...i.col] : ROAD, h0 = .35 + .16 * i.r * i.k;
    for (let k = 0; k < m; k++) { const u = (k + hs(i.seed, k)) / m * (n - 1), a = Math.min(n - 2, Math.floor(u)), f = u - a, g = (c: number) => q[a * 4 + c] + (q[a * 4 + 4 + c] - q[a * 4 + c]) * f, t = g(0) + .03, x = g(1), y = g(2), z = g(3), big = .6 + .9 * hs(i.seed, k + 50) ** 2, c = y - ground(x, z) < 1;
      if (c) D.splat({ pos: [x, y, z], r0: .35, r1: (.8 + .3 * i.r) * big, tau: .35, h: h0 * big * 1.5, rho: .42, life: 2.6 + 2 * hs(i.seed, k + 90), tint: T, born: t, created: now, vel: [(hs(i.seed, k + 130) - .5) * 1.6, 0, (hs(i.seed, k + 170) - .5) * 1.6], ring: .1 });
      if (k % 2 === 0 || !c) add('puff', { x, y: y + .15, z, dx: (hs(i.seed, k + 210) - .5) * 1.6, dy: 2.2 + 2.6 * hs(i.seed, k + 250), dz: (hs(i.seed, k + 290) - .5) * 1.6, r: (.26 + .10 * i.r) * big, a: 1, life: 1.6 + big * .6, tint: T, gy: y, seed: hs(i.seed, k + 330) }, t - now); }
  }

  // ---- 每帧求值 ----
  const W3: V3 = [0, 0, 0];
  function draw(e: Em, now: number) {
    const t = now - e.born; if (t < 0) return; const T = e.tint, r = e.r, sd = e.seed, vis = now > e.stop ? 1 - (now - e.stop) / e.fade : 1; at(e, now, W3); const [x, y, z] = W3; let sw = 1; if (storm > now) sw = S.swept(x, z, e.born); if (sw < .02) return;
    switch (e.k) {
      case 'jet': { // 一股：头快尾慢的五团连成一条，一秒内停住，然后往下垂
        for (let i = 0; i < 5; i++) { const q = t - i * .055; if (q <= 0) continue; const kd = 2.6 + i * .5, m = (1 - Math.exp(-q * kd)) / kd * (1 - i * .13), g = Math.max(0, q - .5), Y = y + e.dy * m * 3 - .55 * g * g / (1 + g * .55), R = r * (.55 + .30 * i * .3 + 1.9 * (1 - Math.exp(-q * 1.7))) * (.85 + .3 * hs(sd, i)); P.put(x + e.dx * m + WIND[0] * g * .5, Math.max(Y, e.gy + R * .35), z + e.dz * m + WIND[2] * g * .5, R, T, e.a * sw * ss(0, .05, q) * Math.pow(1 - clamp(q / e.life), 1.4) * (.55 + .45 * Math.exp(-q * 1.2)), hs(sd, i + 9), q * 1.1 * Math.exp(-q * .3), 1.7); } break; }
      case 'puff': { const u = t / e.life, m = (1 - Math.exp(-t * 1.7)) / 1.7, big = r > 1.2 ? 5 : r > .7 ? 3 : 2; for (let i = 0; i < big; i++) { const a = hs(sd, i) * 6.283, o = r * (i ? .5 + .5 * hs(sd, i + 7) : 0) * (.6 + .8 * (1 - Math.exp(-t * 2))), R = r * (.42 + .62 * (1 - Math.exp(-t * 2.4)) + .13 * t) * (.6 + .7 * hs(sd, i + 5)); P.put(x + Math.cos(a) * o + e.dx * m + WIND[0] * t * .25, Math.max(y + (hs(sd, i + 3) - .4) * o * 1.6 + e.dy * m - .32 * t * t / (1 + t * .5), e.gy + R * .3), z + Math.sin(a) * o + e.dz * m + WIND[2] * t * .25, R, T, e.a * sw * ss(0, .06, t) * Math.pow(1 - clamp(u), 1.5), hs(sd, i + 12), t * .8, 1.9); } break; }
      case 'fall': { // 断口往下漏的灰：一缕一缕掉，越漏越细，落地并进贴地的尘
        const N = 9, T0 = .19; for (let n = Math.max(0, Math.floor(t / T0) - N); n * T0 <= Math.min(t, e.dur); n++) { const q = t - n * T0, k = 1 - n * T0 / e.dur * .8, d = 3.6 * q + 2.6 * q * q * .5, Y = y - d; if (Y < e.gy + .2) continue; P.put(x + (hs(sd, n) - .5) * r * .8 + WIND[0] * q * .3, Y, z + (hs(sd, n + 40) - .5) * r * .8 + WIND[2] * q * .3, r * (.8 + 1.3 * q), T, e.a * sw * k * Math.exp(-q * .9), hs(sd, n + 80), -q * 1.5, 2); } break; }
      case 'trail': { // 飞着的碎块后面拖的灰：按抛物线回头看过去半秒，每隔一小段一团
        for (let i = 0; i < 10; i++) { const q = t - i * .045; if (q <= 0) break; const g = Math.min(q, e.dur), old = i * .045 + (q > e.dur ? q - e.dur : 0), R = r * (.75 + 2.6 * old) * (.8 + .4 * hs(sd, i + 30)), Y = y + e.dy * g - 4.9 * g * g; P.put(x + e.dx * g + (hs(sd, i) - .5) * R * .6, Math.max(Y, e.gy + R * .4), z + e.dz * g + (hs(sd, i + 9) - .5) * R * .6, R, T, e.a * sw * Math.exp(-old * 2.2) * ss(e.life, e.life * .4, t) * (1 - i * .08), hs(sd, i + 20), t * .7, 1.8); } break; }
      case 'steam': { const N = 12, T0 = .5, a0 = level(e, now); for (let n = Math.max(0, Math.floor(t / T0) - N); n * T0 <= Math.min(t, e.dur); n++) { const q = t - n * T0, u = q / (N * T0); if (u >= 1) continue; const R = r * (.30 + .85 * Math.pow(u, .7)) * (.7 + .6 * hs(sd, n + 7)), rise = r * 2.6 * Math.pow(u, .8) + q * .35; P.put(x + (hs(sd, n) - .5) * r * .5 + (WIND[0] * .55 + e.dx) * q * (.3 + .7 * u), y + R * .5 + rise, z + (hs(sd, n + 21) - .5) * r * .5 + (WIND[2] * .55 + e.dz) * q * (.3 + .7 * u), R, T, (.35 + 1.1 * hs(sd, n + 33)) * a0 * vis * sw * ss(0, .1, u) * Math.pow(1 - u, 1.4), hs(sd, n + 60), q * .9, 1.9); } break; }
      case 'breath': { const u = t / e.life, R = r * (.35 + 1.5 * Math.pow(u, .6)); P.put(x + e.dx * t * (1 - .5 * u), y + (e.dy * .3 + .12) * t, z + e.dz * t * (1 - .5 * u), R, T, .42 * e.a * ss(0, .12, u) * (1 - u) ** 1.6, sd, t, 1.2); break; }
      case 'column': { const k = level(e, now) * sw, off = Math.min(e.dur, e.stop - e.born), v = 3.2 + 1.7 * Math.sqrt(r), H = r * 25, top = Math.min(H, v * t * (1 - .22 * clamp(t * v / H))), foot = t > off ? v * .8 * (t - off) : -99; if (foot > H) return; PL.x = x; PL.y = y; PL.z = z; PL.r = r; PL.top = top; PL.foot = foot; PL.H = H; PL.v = v; PL.dens = 6.5 * k * ss(0, .5, t) * ss(off + 9, off + 2, t) / r * Math.sqrt(r); PL.seed = sd; PL.wx = WIND[0] / v * .95; PL.wz = WIND[2] / v * .95; PL.tint = T; C.put(PL); break; }
      case 'ring': { const u = t / .55; if (u < 1) { RG.pos[0] = x; RG.pos[1] = y; RG.pos[2] = z; RG.radius = r * (.08 + 1.1 * (1 - (1 - u) ** 2)); RG.strength = (1 - u) ** 1.6 * e.a; if (RG.strength > .003) S.ctx.render.distort(RG); } break; }
    }
  }
  /** 平时就冒的热气：井盖一缕、通风口一股，按离镜头远近最多画四处 */
  const vents: { x: number; y: number; z: number; r: number; s: number; d: number }[] = [];
  function idle(v: typeof vents[0], now: number, k: number) { const T0 = .62, N = 6, n1 = Math.floor(now / T0 + v.s), puff = .45 + .55 * Math.sin(now * .37 + v.s * 40) ** 2; for (let n = n1 - N; n <= n1; n++) { const q = now - (n - v.s) * T0, u = q / (N * T0); if (u < 0 || u >= 1) continue; const h = hs(v.s, n & 65535), R = v.r * (.5 + 2.1 * Math.pow(u, .8)) * (.7 + .6 * h); P.put(v.x + (h - .5) * v.r + WIND[0] * q * .45 * u, v.y + R * .4 + v.r * 4.2 * Math.pow(u, .85), v.z + (hs(v.s, (n & 65535) + 7) - .5) * v.r + WIND[2] * q * .45 * u, R, MIST, .62 * k * puff * ss(0, .12, u) * (1 - u) ** 1.5, h, q * .8, 1.7, .2); } }
  const PL = { x: 0, y: 0, z: 0, r: 1, top: 0, foot: 0, H: 1, v: 1, dens: 0, seed: 0, wx: 0, wz: 0, tint: SMOKE as readonly number[] }; let nw = 0, nz = 0; const byD = (a: { d: number }, b: { d: number }) => a.d - b.d;
  /** 离镜头多远，按分量记进前后分界的加权平均 */ function near(e: number[], x: number, y: number, z: number, k: number) { const d = -(e[2] * x + e[6] * y + e[10] * z + e[14]); if (d > 1 && d < 90) { const q = k / (d * d); nw += q; nz += q * d; } }
  const RG = { pos: [0, 0, 0] as V3, radius: 1, strength: 0, kind: 'ring' as const }, O = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0); let storm = -1;
  const end = (e: Em) => Math.min(e.born + e.life, e.stop + (e.k === 'column' ? 8 : e.fade));
  let sun: THREE.DirectionalLight | null = null; const fires: { p: V3; t: number; c: number; d: number; r: number }[] = [];
  return {
    name: '烟尘', kinds: ['dustSurge', 'dustPuff', 'groundDust', 'shockwave', 'steam', 'smokeColumn'],
    async init(s) {
      S = s; const buf = new Uint8Array(await (await fetch('assets/fx/v2/dust3.bin')).arrayBuffer()), n = new THREE.Data3DTexture(buf, 64, 64, 64); n.format = THREE.RGBAFormat; n.type = THREE.UnsignedByteType; n.minFilter = n.magFilter = THREE.LinearFilter; n.wrapS = n.wrapT = n.wrapR = THREE.RepeatWrapping; n.needsUpdate = true;
      D = new Dust(S, n); P = new Puffs(S, D.u); C = new Plumes(S, D.u); A = new Ash(S, D, .8); S.dust = D; S.layer.add(A.mesh, D.far, D.near, D.mirror); D.join(P.mesh); for (const m of C.meshes) D.join(m);
      const j = async (u: string) => (await fetch(u)).json(), [col, ...sz] = await Promise.all([j('assets/skyline/colliders.json'), ...layoutJson.buildings.map(b => j(`assets/city/${b.a}.json`).catch(() => null))]) as [{ boxes: number[][]; rest: Record<string, number[][]> }, ...({ size: V3 } | null)[]];
      walls = [...col.boxes, ...Object.values(col.rest).flat()].filter(b => b[1] - b[4] < 1.5 && b[1] + b[4] > 3).map(b => [b[0], b[2], b[3], b[5], b[6]]); // 架在头上的（高架、横梁）不挡尘
      if (S.ctx.params.get('station') === '1') { const C = await import('../../../station/clear'); walls = [...walls.filter(b => !C.skip(b[0], b[1])), ...C.halls.map(h => [...h] as Box)]; } // 有车站：让位的老盒子去掉，三个厅当实心
      layoutJson.buildings.forEach((b, i) => { const q = sz[i]?.size; if (!q) return; const d = q[2] / 2; blds.push({ name: b.a, H: q[1], box: [b.front[0] - Math.sin(b.yaw) * d, b.front[1] - Math.cos(b.yaw) * d, q[0] / 2, q[2] / 2, b.yaw] }); });
      worker = new Worker(new URL('../arrive.worker.ts', import.meta.url), { type: 'module' }); worker.onmessage = (e: MessageEvent<{ id: number; f: Field; ms: number }>) => { st.field = +e.data.ms.toFixed(1); wait.get(e.data.id)?.(e.data.f); wait.delete(e.data.id); }; await Promise.all(blds.map(b => new Promise<void>(r => prepare(b, new Set(), () => r()))));
      const gm = await j('assets/skyline/ground.json') as { covers: number[][] }; { const L = gm.covers.filter(c => Math.max(Math.abs(c[0]), Math.abs(c[1])) < 70), pick: number[][] = []; for (const c of L) if (pick.length < 8 && pick.every(q => Math.hypot(q[0] - c[0], q[1] - c[1]) > 17)) pick.push(c); pick.forEach((c, i) => vents.push({ x: c[0], y: ground(c[0], c[1]) + .02, z: c[1], r: i % 3 ? .2 : .34, s: hs(.37, i), d: 0 })); }
      (S.ctx.fx as unknown as { crack: typeof crack }).crack = crack; const B = S.ctx.bus; B.on('collapse', collapsed); B.on('fracture', e => { // 炸飞的大块：带速度的才拖
        const v = Math.hypot(...e.vel); if (S.ctx.time.rewinding || e.size < .7 || v < 5 || v > 26 || !/concrete|brick|tile|asphalt/.test(e.mat)) return; let live = 0; const now = S.ctx.time.now; for (const m of ems) if (m.k === 'trail' && now - m.born < 1.4) live++; if (live > 7) return; const gy = ground(e.pos[0], e.pos[2]), h = Math.max(e.pos[1] - gy, .1), T = (e.vel[1] + Math.sqrt(Math.max(e.vel[1] ** 2 + 19.6 * h, 0))) / 9.8; if (T < .35) return;
        add('trail', { x: e.pos[0], y: e.pos[1], z: e.pos[2], dx: e.vel[0], dy: e.vel[1], dz: e.vel[2], r: .15 + .13 * Math.min(e.size, 2), a: .8, dur: Math.min(T, 3), life: Math.min(T, 3) + 1.1, gy, tint: icy(e.pos) ? ICE : GREY }); }); B.on('lightning', e => { if (!S.ctx.time.rewinding) D.bolt(e.from, e.to, e.strength, S.ctx.time.now, S.ctx.time.now); }); const fire = (p: V3, r: number, d: number) => { if (S.ctx.time.rewinding) return; if (fires.length > 15) fires.shift(); fires.push({ p: [...p], t: S.ctx.time.now, c: S.ctx.time.now, d, r }); }; B.on('explosion', e => fire(e.pos, e.radius, 2)); B.on('ignite', e => fire(e.pos, e.radius, e.duration)); B.on('spell', e => { if ((e.id === 'wind' || e.id === 'firestorm') && e.phase !== 'end') storm = Math.max(storm, S.ctx.time.now + 60); });
      for (const m of [A.mesh, D.far, D.near, P.mesh, ...C.meshes]) m.visible = true; { const old = S.layer.onBeforeRender; S.layer.onBeforeRender = function (this: THREE.Scene, ...a: Parameters<typeof old>) { D.before(a[0], a[2]); old.apply(this, a); }; } D.late(S.ctx.time.now); D.warm(S.ctx.render.camera); A.warm(); S.compile(S.layer);
    },
    spawn,
    late(now) {
      const a = performance.now(), cam = S.ctx.render.camera, lvl = S.ctx.quality.level, T = S.ctx.time; cam.updateMatrixWorld(); // 光和雾跟着渲染走
      if (!sun) S.ctx.render.scene.traverse(o => { if ((o as THREE.DirectionalLight).isDirectionalLight && !sun) sun = o as THREE.DirectionalLight; }); const tune = (S.ctx.render as unknown as { tune?: Record<string, number> }).tune, u = D.u;
      if (sun && (S.u.uFlash.value as THREE.Vector4).w < .05) { const l: THREE.DirectionalLight = sun; (u.uSunDir.value as THREE.Vector3).copy(l.position).sub(l.target.position).normalize(); const k = l.intensity * .42; (u.uSun.value as THREE.Vector3).set(l.color.r * k, l.color.g * k, l.color.b * k); } if (tune) (u.uFogP.value as THREE.Vector3).set(tune.fog, tune.fogFall, tune.fogSky);
      if (T.rewinding) { for (let i = past.length - 1; i >= 0; i--) if (end(past[i]) > now) ems.push(...past.splice(i, 1)); } else while (past.length && end(past[0]) + KEEP < now) past.shift();
      P.begin(); C.begin(); for (let i = ems.length - 1; i >= 0; i--) { const e = ems[i]; if (now > end(e)) { ems.splice(i, 1); past.push(e); continue; } if (e.k !== 'ring' && e.k !== 'column' && !e.track.length) { const m = cam.matrixWorldInverse.elements; if (m[2] * e.x + m[6] * e.y + m[10] * e.z + m[14] > 14) continue; /* 整个在身后 */ } draw(e, now); }
      if (vents.length) { let m = 0; for (const v of vents) v.d = Math.hypot(v.x - cam.position.x, v.z - cam.position.z); vents.sort(byD); for (const v of vents) { if (v.d > 40 || m++ >= 4) break; idle(v, now, ss(40, 28, v.d)); } }
      // 前后两趟的分界：镜头前最亮的火或最大的烟团离多远，按分量加权，连着变
      const e = cam.matrixWorldInverse.elements; nw = nz = 0; for (const f of fires) { const t = now - f.t; if (t >= 0 && t < f.d) near(e, f.p[0], f.p[1], f.p[2], f.r * f.r * 8 * ss(f.d, f.d * .6, t)); } if (hero.intensity > 0) near(e, hero.position.x, hero.position.y, hero.position.z, 14); /* 手上的火球、正在飞的弹：最亮的那盏投影灯就在它身上 */ const pd = P.data0, pn = P.n; for (let i = 0; i < pn; i++) { const k = i * 16; near(e, pd[k], pd[k + 1], pd[k + 2], pd[k + 3] * pd[k + 3] * Math.min(pd[k + 7], 1)); } D.split = nw > .02 ? nz / nw : 0;
      D.late(now); const area = D.live ? D.area(cam) : 0, base = (+(S.ctx.params.get('dsteps') ?? 0) || (lvl === 'high' ? 24 : lvl === 'medium' ? 18 : 13)) * D.thin(now), quota = S.fill('烟尘', (area * base + P.cover * 2.2 + C.cover * 2) * .45); D.steps = Math.max(10, Math.round(base * Math.min(1, .35 + .65 * quota))); P.end((lvl === 'high' ? 6 : lvl === 'medium' ? 4 : 2.6) * quota * (1 - .55 * D.eye)); /* 人在尘里时看不远，烟团少画 */ C.end(Math.min(1, .4 + .6 * quota));
      D.gust(storm > now, now); A.late(now, T.frame); D.wantLit = A.on && A.cover; if (warm > 0) { warm--; D.warm(cam); for (const m of [A.mesh, D.far, D.near, P.mesh, ...C.meshes]) m.visible = true; } D.sync(P.cover); D.paint(); st.ms = st.ms * .9 + (performance.now() - a) * .1; st.surges = D.surges.length; st.puffs = P.drawn; st.eye = D.eye;
    },
    cut(now) { for (const L of [ems, past]) for (let i = L.length - 1; i >= 0; i--) { const e = L[i]; if (e.created > now + 1e-6) L.splice(i, 1); else { if (e.stop > now) e.stop = Infinity; const t = e.track, h = e.hist; while (t.length > 4 && t[t.length - 4] > now) t.length -= 4; while (h.length && h[h.length - 2] > now) h.length -= 2; } } for (let i = past.length - 1; i >= 0; i--) if (end(past[i]) > now) ems.push(...past.splice(i, 1)); for (let i = fires.length - 1; i >= 0; i--) if (fires[i].c > now) fires.splice(i, 1); for (let i = falls.length - 1; i >= 0; i--) { const f = falls[i]; if (f.t > now) falls.splice(i, 1); else { while (f.mains.length > 1 && f.main.created > now) { f.mains.pop(); f.main = f.mains[f.mains.length - 1]; } if (f.hit > now) { f.hit = Infinity; f.land = f.main.born; } } } D.cut(now); if (now < -1e7) storm = -1; },
    probe(now) { P.begin(); C.begin(); const L = [...ems, ...past].filter(e => now >= e.born && now <= end(e)).sort((a, b) => a.created - b.created || a.seed - b.seed); for (const e of L) draw(e, now); const a = P.data(), b = D.probe(now), o = new Float32Array(a.length + b.length + 1); o.set(a); o.set(b, a.length); o[a.length + b.length] = C.n; return o; },
    stats: () => ({ ms: +st.ms.toFixed(2), 到达场: st.field, 尘潮: st.surges, 烟团: st.puffs, 淹没: +st.eye.toFixed(2), 步: D.steps }),
  };
}
