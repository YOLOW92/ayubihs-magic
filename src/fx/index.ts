// 特效总管：登记、按年龄求值、合并事件、控制填充量。所有画面都是 (种类, 出生时刻, 参数, 种子, now) 的函数，倒流不用特殊处理。
import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import type { Ctx, Fx, FxHandle, FxKind, FxParams, MatKind, V3 } from '../core/contracts';
import { Sprites, STRIDE } from './sprites';
import { pool as loaders } from '../load/pool';
import { Bits, SLOTS } from './bits';
import { Bolts, Cracks, Crystals, Shards } from './ribbon';
import { U } from '../render/shared';
import { Rock } from './rock';
import { wrap, type Claim } from './v2';
import { DEFS, DUST, swept, type Env, type Inst, type LayerMeta } from './kinds';

import { KEEP } from '../core/history'; // 死掉的特效再留这么久，供倒流。和物理能倒的秒数是同一个数
const DUSTY: Partial<Record<MatKind, V3>> = { concrete: DUST, tile: [.36, .34, .31], brick: [.30, .19, .14], asphalt: [.17, .165, .16], soil: [.18, .14, .10], wood: [.30, .24, .18] };
const MOVING = new Set<FxKind>(['meteorTrail', 'tornado', 'fireTornado', 'lens']), DOWN = new THREE.Vector3(0, -1, 0), T0 = new THREE.Vector3();

export function create(ctx: Ctx): Fx {
  const sp = new Sprites(), low = ctx.quality.level === 'low', bits = new Bits(low ? 1100 : 2200, low ? 1100 : 2200), bolts = new Bolts(), cracks = new Cracks(), ice = new Crystals(), shards = new Shards(), rock = new Rock();
  /** list 还活着或还没出生的，每帧求值；past 已经播完的，按结束时刻排，只有倒流时才翻回来 */
  const list: Inst[] = [], past: Inst[] = [];
  const E: Env = { ctx, sp, bits, bolts, cracks, ice, shards, rock, layers: [], id: {}, wind: [.9, 0, .35], now: 0, slots: 0, cam: [0, 0, 0], storms: [], spawn: (k, p, d = 0) => make(k, p, d), slot };
  const cost = { sprites: 0, insts: 0, past: 0, coverage: 0, haze: 0, ms: 0, sort: 0 }; let ready = false, budget = 28, warm = 8;
  const over = (i: Inst) => Math.min(i.born + i.life, i.stop + i.fade);

  /** 新特效（fx2=1）接手的种类：这边只留个空壳，不求值，只给 near() 去重用 */
  let claim: Claim | null = null; const gone: Inst[] = [], ghost = (kind: FxKind, p: FxParams) => { const g = { kind, born: ctx.time.now, created: ctx.time.now, pos: [...(kind === 'lightningBolt' && p.to ? p.to : p.pos)], r: p.radius, stop: -1, fade: .01, life: 0, alive: false } as unknown as Inst; if (gone.length > 63) gone.shift(); gone.push(g); return g; };
  function make(kind: FxKind, p: FxParams, delay = 0): Inst {
    if (claim?.(kind, p, delay)) return ghost(kind, p);
    const now = ctx.time.now, D = ctx.destruction, r = Math.max(p.radius, .05);
    const i: Inst = { kind, born: now + delay, created: now, seed: p.seed ?? ctx.rand(), pos: [...p.pos], dir: p.dir ? norm(p.dir) : null, to: p.to ? [...p.to] : null, r, k: p.intensity ?? 1, dur: p.duration ?? DUR[kind] ?? 6, col: p.color ? [...p.color] : null, vel: p.vel ? [...p.vel] : [0, 0, 0], stop: Infinity, fade: 1, gy: D.groundHeight(p.pos[0], p.pos[2]) || 0, track: [], path: [], hist: [], slot: 0, light: null, life: 0, alive: true, prio: DEFS[kind].prio, wet: false, scrap: (p as { scrap?: number }).scrap ?? 0, dark: (p as { dark?: boolean }).dark };
    if (WETTABLE.has(kind) || (i.pos[1] - i.gy > 2.5 && FLAT.has(kind))) floor(i); if (i.pos[1] < i.gy) i.gy = i.pos[1]; if (MOVING.has(kind)) i.track.push(now, ...i.pos);
    i.seed = i.seed > 1 ? (i.seed * .6180339887) % 1 : i.seed; DEFS[kind].burst?.(E, i); i.life = DEFS[kind].life(i); i.hist.push(now, i.r, i.k, i.dur); list.push(i); return i;
  }
  /** 脚下是什么：楼板上炸开起的是水泥灰，雨后的路面上起的是水雾 */
  function floor(i: Inst) { const h = ctx.destruction.raycast(T0.set(i.pos[0], i.pos[1] + .25, i.pos[2]), DOWN, Math.max(3, i.r * 1.3)); i.wet = !h || h.kind === 'ground'; if (h && h.point.y > i.gy) i.gy = h.point.y; }
  /** 龙卷槽：先找时间上不重叠的；都占着就抢最早结束的那个，它从此没有碎屑 */
  function slot(i: Inst) { const end: number[] = new Array(SLOTS + 1).fill(-Infinity), who: (Inst | null)[] = new Array(SLOTS + 1).fill(null); for (const l of [past, list]) for (const o of l) if (o.slot > 0 && o !== i) { const e = Math.min(over(o), o.born + 1e6); if (e > end[o.slot]) { end[o.slot] = e; who[o.slot] = o; } } let best = 1; for (let s = 1; s <= SLOTS; s++) { if (end[s] <= i.born) return s; if (end[s] < end[best]) best = s; } if (who[best]) who[best]!.slot = 0; return best; }
  /** 参数有没有被中途改过：按 now 取当时的值，倒流时才对得上 */
  function recall(i: Inst, now: number) { const h = i.hist; if (h.length <= 4) return; let a = h.length - 4; while (a > 0 && h[a] > now) a -= 4; i.r = h[a + 1]; i.k = h[a + 2]; if (i.dur !== h[a + 3]) { i.dur = h[a + 3]; i.life = DEFS[i.kind].life(i); } }
  function handle(i: Inst): FxHandle {
    return {
      set(q) {
        const now = ctx.time.now; if (ctx.time.rewinding || !i.alive) return; // 倒流时从记录里读，不接受改动
        if (q.pos) { const t = i.track, n = t.length; if (!n) t.push(i.born, ...i.pos); if (now > (t[t.length - 4] ?? -1e9) + 1 / 45 || n < 8) t.push(now, q.pos[0], q.pos[1], q.pos[2]); else { t[t.length - 3] = q.pos[0]; t[t.length - 2] = q.pos[1]; t[t.length - 1] = q.pos[2]; } if (t.length > 4 * 4000) t.splice(4, 4 * 500); }
        const r = q.radius ?? i.r, k = q.intensity ?? i.k, d = q.duration ?? i.dur; if (Math.abs(r - i.r) > i.r * .004 || Math.abs(k - i.k) > .004 || d !== i.dur) { const h = i.hist; if (now > h[h.length - 4] + 1 / 45) h.push(now, r, k, d); else { h[h.length - 3] = r; h[h.length - 2] = k; h[h.length - 1] = d; } if (h.length > 4 * 4000) h.splice(4, 4 * 500); i.r = r; i.k = k; if (d !== i.dur) { i.dur = d; i.life = DEFS[i.kind].life(i); } }
        if (q.dir) i.dir = norm(q.dir); if (q.color) i.col = [...q.color];
      },
      stop(fade = .6) { if (i.stop < Infinity || !i.alive) return; i.stop = Math.max(ctx.time.now, i.born); i.fade = Math.max(fade, .01); },
      get alive() { const n = ctx.time.now; return i.alive && n >= i.created && n < over(i); },
    };
  }
  /** 同类、同时、同地的合成一个：法术直接 spawn 又发 explosion 事件时不会炸两次 */
  function near(kind: FxKind, pos: V3, dist: number, within: number) { const now = ctx.time.now; for (let n = list.length - 1; n >= 0; n--) { const i = list[n]; if (i.kind === kind && now - i.created <= within && (i.pos[0] - pos[0]) ** 2 + (i.pos[1] - pos[1]) ** 2 + (i.pos[2] - pos[2]) ** 2 < dist * dist) return i; } for (let n = gone.length - 1; n >= 0; n--) { const i = gone[n]; if (i.kind === kind && now >= i.created && now - i.created <= within && (i.pos[0] - pos[0]) ** 2 + (i.pos[1] - pos[1]) ** 2 + (i.pos[2] - pos[2]) ** 2 < dist * dist) return i; } return null; }

  // ---- 事件：一帧里可能来几百条，先归并到格子里，再按"能量 x 离镜头远近"挑。名额用完的不丢，并成 8 米的大格，排到下一轮 ----
  type Cell = { x: number; y: number; z: number; w: number; r: number; vx: number; vy: number; vz: number; mat: MatKind; hard: number; nx: number; ny: number; nz: number; at: number }; const cells = new Map<number, Cell>(), pool: Cell[] = [], big = new Map<number, Cell>();
  const cellAt = (m: Map<number, Cell>, key: number, mat: MatKind) => { let c = m.get(key); if (!c) { c = pool.pop() ?? {} as Cell; c.x = c.y = c.z = c.w = c.r = c.vx = c.vy = c.vz = c.hard = c.nx = c.ny = c.nz = 0; c.mat = mat; c.at = ctx.time.now; m.set(key, c); } return c; }, keyOf = (x: number, y: number, z: number, s: number) => (Math.floor(x / s) + 512) * 1048576 + (Math.floor(y / s) + 64) * 1024 + Math.floor(z / s) + 512;
  function gather(pos: V3, w: number, r: number, vel: V3, mat: MatKind, hard: number, n: V3 | null) {
    const c = cellAt(cells, keyOf(pos[0], pos[1], pos[2], 2.6), mat); if (w > c.w && c.w > 0) c.mat = mat;
    c.x += pos[0] * w; c.y += pos[1] * w; c.z += pos[2] * w; c.vx += vel[0] * w; c.vy += vel[1] * w; c.vz += vel[2] * w; c.w += w; c.r = Math.max(c.r, r); c.hard += hard; if (n) { c.nx += n[0] * w; c.ny += n[1] * w; c.nz += n[2] * w; }
  }
  /** 这儿冻着没有（法术模块接上）：冻过的东西碎了扬的是冷白的霜气，也薄一些 */
  const ICY: V3 = [.60, .67, .76], icy = (p: V3) => (self as { icy?: (p: V3) => boolean }).icy?.(p) ?? false;
  const Z: V3 = [0, 0, 0]; let roundAt = -1, puffs = 0, bitsUsed = 0;
  /** 一格变成特效。返回有没有用掉一个扬尘名额 */
  function pop(c: Cell) {
    const p: V3 = [c.x / c.w, c.y / c.w, c.z / c.w], r = Math.min(c.r * (1 + .15 * Math.log2(1 + c.w)), 6), dir: V3 | undefined = c.nx || c.ny || c.nz ? [c.nx, c.ny + .2 * c.w, c.nz] : undefined, vel: V3 = [c.vx / c.w * .35, Math.max(c.vy / c.w, 0) * .3, c.vz / c.w * .35], cold = c.mat !== 'glass' && icy(p), col = cold && DUSTY[c.mat] ? ICY : DUSTY[c.mat]; let used = false;
    if (c.mat === 'glass') { make('glassBurst', { pos: p, dir, radius: Math.min(r, 2.5), intensity: Math.min(2.5, .25 + c.w * .35), vel }); bitsUsed += 60; return false; }
    if (r > .35 && col) { const o = near('dustPuff', p, r * .7, .3); if (!o || o.r < r * .6) { make('dustPuff', { pos: p, dir, radius: r, intensity: Math.min(1, .45 + c.w * .12) * (cold ? .6 : 1), vel, color: col }); used = true; } }
    if (bitsUsed < 420) { if (c.hard > .3) { make('debrisSpray', { pos: p, dir, radius: Math.min(r * .7, 1.6), intensity: Math.min(1.5, .12 + c.hard * .16), vel, color: col, scrap: c.mat === 'car' ? 2 : c.mat === 'steel' ? 1 : used ? -1 : 0 } as FxParams); bitsUsed += 40; }
      if (c.mat === 'steel' || c.mat === 'car') { make('sparks', { pos: p, dir, radius: .5, intensity: Math.min(1.4, .2 + c.w * .2) }); bitsUsed += 30; } }
    return used;
  }
  function flush() {
    const now = ctx.time.now; if (now - roundAt > .25 || now < roundAt) { roundAt = now; puffs = 0; bitsUsed = 0; } if (!cells.size && !big.size) return;
    const c0 = ctx.render.camera.position, rank = (c: Cell) => c.w / (1 + Math.hypot(c.x / c.w - c0.x, c.z / c.w - c0.z) * .035); let round = 0;
    while (cells.size && round++ < 24) { if (round > 5) return; /* 一帧最多变五格，剩下的下一帧接着变，不挤在一帧里 */ let best: Cell | null = null, bk = 0, bw = 0; for (const [k, c] of cells) { const w = rank(c); if (w > bw) { bw = w; best = c; bk = k; } } if (!best) break; if (puffs >= (best.w > 3 ? 12 : 9)) break; cells.delete(bk); if (pop(best)) puffs++; pool.push(best); } // 晚到的大块允许超额 3 个
    for (const c of cells.values()) { const p = 1 / c.w, b = cellAt(big, keyOf(c.x * p, c.y * p, c.z * p, 8), c.mat); b.x += c.x; b.y += c.y; b.z += c.z; b.vx += c.vx; b.vy += c.vy; b.vz += c.vz; b.w += c.w; b.r = Math.max(b.r, Math.min(c.r * 1.5 + .35, 3.4)); b.hard = Math.max(b.hard, c.hard); b.nx += c.nx; b.ny += c.ny; b.nz += c.nz; pool.push(c); } cells.clear();
    for (const [k, b] of big) { if (puffs >= 12 && now - b.at < .7) continue; big.delete(k); if (now - b.at < .7 && pop(b)) puffs++; pool.push(b); }
  }
  const wetSplash = (p: V3, r: number, k: number) => { const g = ctx.destruction.groundHeight(p[0], p[2]) || 0; if (p[1] - g < r * .6 + .3 && !near('waterSplash', p, r * .8, .3)) make('waterSplash', { pos: [p[0], g, p[2]], radius: r, intensity: k }); };
  function listen() {
    const b = ctx.bus; const on = <K extends Parameters<typeof b.on>[0]>(k: K, f: (e: never) => void) => b.on(k, ((e: never) => { if (ready && !ctx.time.rewinding) f(e); }) as never);
    on('explosion', (e: { pos: V3; radius: number; strength: number }) => {
      const r = Math.min(Math.max(1.2, 4.2 * Math.cbrt(e.strength)), Math.max(e.radius, 1.2)), k = Math.min(1.3, .55 + .45 * e.strength); if (near('fireball', e.pos, r, .15)) return;
      const cold = icy(e.pos); make('fireball', { pos: e.pos, radius: cold ? r * .8 : r, intensity: cold ? k * .45 : k }); /* 冻着的地方：火被冰雾压下去，主角是冰（field.ts 出） */ make('shockwave', { pos: e.pos, radius: Math.max(e.radius * 1.4, r * 2.4), intensity: Math.min(1, .6 * e.strength) }, .02);
      const g = ctx.destruction.groundHeight(e.pos[0], e.pos[2]) || 0; if (e.pos[1] - g < r * 1.2) for (let n = 0; n < 3; n++) { const a = ctx.rand() * 6.283, d = r * (.2 + .5 * ctx.rand()); make('steam', { pos: [e.pos[0] + Math.cos(a) * d, g, e.pos[2] + Math.sin(a) * d], radius: r * (.18 + .14 * ctx.rand()), duration: 6 + 5 * ctx.rand(), intensity: .4 }, 1.6 + n * .8); }
    });
    on('impact', (e: { pos: V3; normal: V3; energy: number; mat: MatKind }) => { const q = Math.log10(Math.max(e.energy, 1)); if (q < 2.4) return; const w = (q - 2) ** 2 * .35; gather(e.pos, w, .18 * (q - 1.4) ** 1.5, Z, e.mat, q > 3.6 ? q - 3.4 : 0, e.normal); if (q > 3.8 && e.normal[1] > .6) wetSplash(e.pos, Math.min(.5 * (q - 3), 2), .8); });
    on('fracture', (e: { pos: V3; size: number; mat: MatKind; vel: V3; count: number }) => gather(e.pos, .6 + e.size, .5 + e.size * .55, e.vel, e.mat, .8 + e.size * .3, null));
    on('glass', (e: { pos: V3; normal: V3; area: number; vel: V3 }) => gather(e.pos, .4 + Math.min(e.area, 8) * .5, Math.sqrt(Math.max(e.area, .2)) * .5, e.vel, 'glass', 0, e.normal));
    on('dust', (e: { pos: V3; radius: number; density: number; vel: V3 }) => gather(e.pos, .5 + e.density * e.radius, e.radius, e.vel, 'concrete', 0, null));
    on('spark', (e: { pos: V3; dir: V3; count: number }) => { if (!near('sparks', e.pos, .6, .08)) make('sparks', { pos: e.pos, dir: e.dir, radius: .6, intensity: e.count / 45 }); });
    on('ignite', (e: { pos: V3; radius: number; duration: number }) => { if (near('fire', e.pos, e.radius, 2)) return; make('fire', { pos: e.pos, radius: e.radius, duration: e.duration }); make('smokeColumn', { pos: [e.pos[0], e.pos[1] + e.radius * 1.15, e.pos[2]], radius: Math.max(.35, e.radius * .55), duration: e.duration + 3, intensity: .8 }, .4); });
    on('freeze', (e: { pos: V3; radius: number }) => { if (near('frostSpread', e.pos, e.radius * .6, .4)) return; make('frostSpread', { pos: e.pos, radius: e.radius, duration: 8 }); });
    on('lightning', (e: { from: V3; to: V3; strength: number }) => { if (near('lightningBolt', e.to, 1.5, .06)) return; make('lightningBolt', { pos: e.from, to: e.to, radius: 1, intensity: e.strength }); wetSplash(e.to, 1.6, 1.2); make('steam', { pos: e.to, radius: .9, duration: 5, intensity: .7 }, .25); ctx.render.decal({ pos: e.to, normal: [0, 1, 0], radius: 1.1, kind: 'scorch', birth: ctx.time.now, grow: .05 }); });
    on('quake', (e: { pos: V3; dir: V3; length: number; strength: number }) => { if (near('groundCrack', e.pos, 2, .3)) return; const d = norm(e.dir); make('groundCrack', { pos: e.pos, to: [e.pos[0] + d[0] * e.length, e.pos[1], e.pos[2] + d[2] * e.length], radius: 2.2, intensity: e.strength }); });
    on('collapse', (e: { pos: V3; size: V3; mass: number }) => {
      const g = ctx.destruction.groundHeight(e.pos[0], e.pos[2]) || 0, sx = e.size[0], sz = e.size[2];
      // 半空中某一层被压碎：灰从那一层的四周横着喷出来
      if (e.size[1] < 3.8 && e.pos[1] - g > 4.5) { const n = 4 + Math.round(3 * ctx.rand()); for (let k = 0; k < n; k++) { const s = Math.floor(ctx.rand() * 4), u = (ctx.rand() - .5) * .9, d: V3 = s === 0 ? [1, .05, 0] : s === 1 ? [-1, .05, 0] : s === 2 ? [0, .05, 1] : [0, .05, -1], p: V3 = [e.pos[0] + (s < 2 ? d[0] * sx * .5 : u * sx), e.pos[1] + (ctx.rand() - .5) * 1.5, e.pos[2] + (s < 2 ? u * sz : d[2] * sz * .5)]; if (!near('dustPuff', p, 2, .25)) make('dustPuff', { pos: p, dir: d, radius: 1.7 + 1.5 * ctx.rand(), intensity: .95, vel: [d[0] * (3 + 4 * ctx.rand()), -1.2, d[2] * (3 + 4 * ctx.rand())] }, ctx.rand() * .15); } return; }
      const r = Math.min(26, Math.max(5, Math.max(sx, sz) * .75)); if (near('dustSurge', [e.pos[0], g, e.pos[2]], r, 1.6)) return;
      const cold = icy([e.pos[0], g + 1, e.pos[2]]), tint = cold ? ICY : undefined; make('dustSurge', { pos: [e.pos[0], g, e.pos[2]], radius: r, color: tint, intensity: cold ? .7 : 1 }, e.size[1] < 3.8 ? .05 : .55); for (let n = 0; n < 6; n++) make('dustPuff', { pos: [e.pos[0] + (ctx.rand() - .5) * sx, Math.max(g, e.pos[1] + (ctx.rand() - .6) * e.size[1] * .5), e.pos[2] + (ctx.rand() - .5) * sz], radius: 2.2 + 2.2 * ctx.rand(), intensity: .85, vel: [0, -2, 0], color: tint }, n * .16);
    });
    b.on('rewind', e => { if (!e.active) cut(ctx.time.now); }); b.on('reset', () => { cut(-1e8); });
  }
  /** 倒流松手：之后的历史作废 */
  function cut(now: number) {
    for (const l of [list, past]) for (let n = l.length - 1; n >= 0; n--) { const i = l[n]; if (i.created > now + 1e-6) { drop(i); l.splice(n, 1); } else { if (i.stop > now) i.stop = Infinity; const t = i.track, h = i.hist; while (t.length > 4 && t[t.length - 4] > now) t.length -= 4; recall(i, now); while (h.length > 4 && h[h.length - 4] > now) h.length -= 4; } }
    revive(now, true); /* 停用被撤销的，结束时刻变了，要整遍找 */ bits.purge(now); bolts.ring.purge(now); cracks.seg.purge(now); cracks.slab.purge(now); ice.ring.purge(now); shards.ring.purge(now); for (const c of cells.values()) pool.push(c); for (const c of big.values()) pool.push(c); cells.clear(); big.clear(); roundAt = -1;
  }
  function drop(i: Inst) { i.alive = false; i.light?.stop(); if (i.more) for (const l of i.more) l.stop(); }
  /** 倒流：结束时刻又在 now 之后的，搬回来接着播 */
  function revive(now: number, all = false) { for (let n = past.length - 1; n >= 0; n--) { const i = past[n]; if (!all && over(i) < now - 1) break; if (over(i) > now) { past.splice(n, 1); list.push(i); } } }

  /** 下载、解压、抠通道都在载入线程里，从创建时就开始；传显卡等到 init */
  const base = 'assets/fx/', bc7 = !!(ctx.render.renderer.getContext() as WebGL2RenderingContext).getExtension('EXT_texture_compression_bptc'), quiet = <T>(p: Promise<T>) => { p.catch(() => 0); return p; };
  const early = { meta: fetch(base + 'atlas.json').then(r => r.json()) as Promise<{ layers: LayerMeta[] }>, atlas: bc7 ? quiet(Promise.all(['a', 'b'].map(n => loaders().run<'ktx'>({ k: 'ktx', url: `${base}${n}.bc7.ktx2` })))) : Promise.reject(new Error('显卡不认 BC7')), mv: quiet(loaders().run<'rg'>({ k: 'rg', url: base + 'mv.webp' })) }; quiet(early.atlas);
  async function load() {
    const meta = await early.meta, tex = (m: { w: number; h: number; layers: number; mips: { data: Uint8Array; width: number; height: number }[] }) => new THREE.CompressedArrayTexture(m.mips as never, m.w, m.h, m.layers, THREE.RGBA_BPTC_Format as never, THREE.UnsignedByteType);
    // 打包时转好的 BC7；没有这份文件或显卡不认，就照旧现场转码
    const old = async () => { const k = new KTX2Loader().detectSupport(ctx.render.renderer), r = await Promise.all([k.loadAsync(base + 'a.ktx2'), k.loadAsync(base + 'b.ktx2')]); k.dispose(); return r; }, [[A, B], mv] = await Promise.all([early.atlas.then(m => m.map(tex)).catch(e => { console.warn('特效贴图现场转码：' + e); return old(); }), early.mv]);
    for (const t of [A, B]) { t.colorSpace = THREE.NoColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 1; t.needsUpdate = true; }
    const n = meta.layers.length, w = mv.w, h = mv.h / n, rg = mv.data;
    const M = new THREE.DataArrayTexture(rg, w, h, n); M.format = THREE.RGFormat; M.type = THREE.UnsignedByteType; M.minFilter = M.magFilter = THREE.LinearFilter; M.unpackAlignment = 1; M.needsUpdate = true;
    sp.u.tA.value = A; sp.u.tB.value = B; sp.u.tM.value = M; E.layers = meta.layers; meta.layers.forEach((l, i) => { E.id[l.name] = i; sp.u.uMv.value[i].set(l.mv[0], l.mv[1]); }); for (const t of [A, B, M]) ctx.render.renderer.initTexture(t);
  }
  /** 夕阳和雾跟着渲染模块走；天光、灯光由着色器直接读它的 uniform */
  let sunL: THREE.DirectionalLight | null = null; const tune = (ctx.render as unknown as { tune?: Record<string, number> }).tune;
  function environment() {
    const u = sp.u; if (!sunL) { ctx.render.scene.traverse(o => { if ((o as THREE.DirectionalLight).isDirectionalLight && !sunL) sunL = o as THREE.DirectionalLight; }); if (!sunL) return; }
    if (U.uFlash.value.w < .05) { u.uSunDir.value.copy(sunL.position).sub(sunL.target.position).normalize(); const k = sunL.intensity * .42; u.uSun.value.set(sunL.color.r * k, sunL.color.g * k, sunL.color.b * k); } if (tune) u.uFogP.value.set(tune.fog, tune.fogFall, tune.fogSky);
  }
  const FR = new THREE.Frustum(), FM = new THREE.Matrix4(), BS = new THREE.Sphere();
  function frustum(cam: THREE.PerspectiveCamera) { cam.updateMatrixWorld(); FR.setFromProjectionMatrix(FM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); }
  /** 小特效要不要求值：出画面的跳过；同时活着的越多，越先放掉离得远、只剩一点点大的（渐隐，不突然没） */
  function seen(i: Inst, least: number) { if (i.track.length) return 1; BS.center.set(i.pos[0], i.pos[1] + i.r, i.pos[2]); BS.radius = i.r * 4 + 3; const q = i.r / Math.max(BS.center.distanceTo(ctx.render.camera.position), .1) / least; return q < 1 || !FR.intersectsSphere(BS) ? 0 : Math.min(1, (q - 1) * 2); }
  /** 预热一：每种特效空放一遍再清掉，把求值和撒碎屑的代码跑热，第一次施法时主线程不卡 */
  function rehearse() {
    const t0 = ctx.time.now, far: V3 = [900, -400, 900]; for (let n = 0; n < 3; n++) for (const k of Object.keys(DEFS) as FxKind[]) { if (k === 'lens' || k === 'heatHaze') continue; const i = make(k, { pos: far, to: [910, -400, 905], radius: k === 'frostSpread' ? 3 : 2, duration: 2, seed: .1 + n * .3 }); for (const t of [.05, .3, .8, 1.6, 2.6]) { E.now = t0 + t; sp.begin(); DEFS[k].sprites?.(E, i, t, 1); sp.end(ctx.render.camera, 28); } }
    for (let n = 0; n < 60; n++) { gather([900 + n % 9 * 3, -400, 900 + n % 7 * 3], 1, 1, Z, n % 5 ? 'concrete' : 'steel', 1, Z); if (n % 20 === 19) flush(); } E.now = t0; sp.begin(); cut(-1e8); for (const v of bits.u.uTor.value) v.w = 0;
  }
  /** 预热二：头几帧在镜头前真画几张几乎看不见的，驱动才会把着色器和贴图备好；倒影那一趟也要画到陨石 */
  function dryRun() {
    const c = ctx.render.camera, p = T0.set(0, 0, -6).applyMatrix4(c.matrixWorld), y = Math.max(p.y, 1.2); const d = sp.data; for (let l = -2; l < E.layers.length; l++) { const o = sp.n++ * STRIDE; d.fill(0, o, o + STRIDE); d.set([p.x, y, p.z, 0, 1, 1, .3, l === -2 ? 0 : 1, l, 0, 1, .5, 0, 0, 1, 1, .3, .3, .3, .012, l < 0 ? 1e-3 : 0, 1, 1, 0, 1, 1, 0, 0, l === -2 ? -4 : 4], o); }
    for (const m of all) m.visible = true; for (const m of [bits.oSolid, bits.oGlass, bits.oStreak]) (m.geometry as THREE.InstancedBufferGeometry).instanceCount = 8; rock.mesh.position.set(p.x, y, p.z); rock.mesh.scale.setScalar(.002); rock.mesh.frustumCulled = warm === 0; if (warm === 7 || warm === 4) ctx.lights.flash({ pos: [p.x, y, p.z], color: [1, 1, 1], intensity: warm === 7 ? .02 : .03, range: 60, duration: .25, shadow: true }); // 隔奇数帧来两次：投影灯的着色器分"上一趟画的是倒影 / 主画面"两种，都要编译到
  }
  const all = [sp.mesh, sp.haze, ...bits.meshes, bolts.mesh, cracks.mesh, cracks.blocks, ice.mesh, shards.mesh, rock.mesh];
  const solid = all.filter(m => m !== sp.mesh && m !== sp.haze && m !== bits.streak && m !== bits.oStreak);
  const self: Fx = {
    name: 'fx',
    async init() {
      const R = ctx.render, baked = (R as { baked?: Promise<unknown> }).baked; R.fxScene.add(sp.mesh, sp.haze, bits.streak, bits.oStreak); // 光点放特效层：主画面里一两个像素的亮点会被 TAA 当噪声抹掉。排序和剔除放到真正画之前做：那时机位才是最终的
      R.fxScene.onBeforeRender = (_r, _s, c) => { const a = performance.now(), main = c === R.camera; sp.end(c, main ? budget : budget * .3, main); sp.haze.visible = main && sp.h.uHn.value > 0; cost.sort = cost.sort * .9 + (performance.now() - a) * .1; if (main) { cost.sprites = sp.drawn; cost.coverage = sp.coverage; cost.haze = sp.h.uHn.value; } }; R.scene.add(...solid);
      // 几何原点都在世界原点，别让俯视高度图、环境图、水面反射把没展开的几何画进去：单独一层，只给主相机看
      R.camera.layers.enable(2); for (const m of all) if (m !== rock.mesh && m !== sp.mesh && m !== sp.haze) { m.layers.set(2); m.userData.reflect = false; }
      sp.mesh.onBeforeRender = sp.haze.onBeforeRender = (r, _s, _c, _g, m) => { const t = r.getRenderTarget(), w = t ? t.width : r.domElement.width, h = t ? t.height : r.domElement.height, v = sp.u.uRes.value; if (v.x !== w || v.y !== h) { v.set(w, h); (m as THREE.RawShaderMaterial).uniformsNeedUpdate = true; } };
      // 翘起的路面板要接着斑马线：路面材质编译时顺手记下它的标线贴图（只读，不改它的着色器）
      R.scene.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (!m || m.name !== 'ground') return; const f = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { f.call(m, s, r); const t = s.uniforms.uMark?.value as THREE.Texture | undefined; if (t) { cracks.u.uMark.value = t; cracks.u.uMarkOn.value = 1; } }; });
      // 把场景里所有着色器交给显卡进程去编。真画的时候都画进缓冲，颜色空间是线性的；目标空着时编出来的是直接上屏的那一版，一个也用不上，第一帧又得停下来重编一遍
      const issue = () => { const v = all.map(m => m.visible), at = R.renderer.getRenderTarget(), rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }); all.forEach(m => m.visible = true); R.renderer.setRenderTarget(rt); const made = [R.renderer.compileAsync(R.fxScene, R.camera), R.renderer.compileAsync(R.scene, R.camera)]; R.renderer.setRenderTarget(at); rt.dispose(); all.forEach((m, i) => m.visible = v[i]); return Promise.all(made).catch(() => 0); };
      // 街区进了场景、占位的环境图也在，就先交一遍，和下载、解贴图叠着做：Windows 第一次来光编译就要十来秒，等贴图齐了再开始就是干等。贴图齐了再交一遍，编过的不会重编，只补还缺的
      if (R.scene.environment && !ctx.params.has('x_late')) { void issue(); performance.mark('细 先交编译'); }
      try { await load(); performance.mark('细 特效贴图'); await baked; /* 环境图先就位再编译，不然同一个着色器编两遍 */ ready = true; } catch (e) { console.error('特效图集没加载成：' + e); ready = true; } listen(); rehearse();
      const made = issue(); performance.mark('细 交编译'); await made; performance.mark('细 编完');
    },
    spawn(kind, p) { if (!DEFS[kind]) return { set() {}, stop() {}, alive: false }; const dup = p.seed === undefined && (kind === 'fireball' || kind === 'lightningBolt' || kind === 'dustSurge') ? near(kind, kind === 'lightningBolt' && p.to ? p.to : p.pos, Math.max(p.radius * .4, .5), .06) : null; return handle(dup ?? make(kind, p)); },
    update() { E.now = ctx.time.now; if (!ctx.time.rewinding) flush(); },
    // 按年龄求值；此时法术、破坏都更新完了
    late() {
      const a = performance.now(), now = ctx.time.now, cam = ctx.render.camera; E.now = now; E.slots = 0; E.cam[0] = cam.position.x; E.cam[1] = cam.position.y; E.cam[2] = cam.position.z; rock.mesh.visible = false; E.storms.length = 0; for (const l of [past, list]) for (const i of l) if ((i.kind === 'tornado' || i.kind === 'fireTornado') && now > i.born) E.storms.push(i); sp.begin(); for (const v of bits.u.uTor.value) v.w = 0;
      if (ctx.time.rewinding) revive(now); else while (past.length && over(past[0]) + KEEP < now) drop(past.shift()!);
      for (let n = list.length - 1; n >= 0; n--) { const i = list[n]; if (now < i.born) continue; recall(i, now); const end = over(i); if (now > end) { list.splice(n, 1); let k = past.length; while (k > 0 && over(past[k - 1]) > end) k--; past.splice(k, 0, i); } }
      // 大的先求值（面片名额有上限，别让一堆小尘把龙卷和火挤掉）；小的不在画面里或远到只剩几个像素就跳过
      frustum(cam); const least = .008 * (1 + Math.max(0, list.length - 110) / 85); for (let pass = 0; pass < 2; pass++) for (let n = list.length - 1; n >= 0; n--) { const i = list[n], t = now - i.born; if (t < 0 || (i.prio > 4 ? 0 : 1) !== pass) continue; const vis = now > i.stop ? 1 - (now - i.stop) / i.fade : 1, d = DEFS[i.kind]; const m = pass === 0 ? 1 : seen(i, least); if (d.sprites && m > 0) d.sprites(E, i, t, vis * m); d.tick?.(E, i, t, vis); }
      environment(); budget += ((ctx.quality.ultra ? 44 : ctx.quality.level === 'high' ? 28 : ctx.quality.level === 'medium' ? 17 : 10) * (1 - .2 * (ctx.quality.lite ?? 0)) - budget) * .05; /* 慢慢变，面片渐隐，不会一下少一片 */ sp.mesh.visible = sp.n > 0; sp.haze.visible = false; sp.u.uNow.value = shards.u.uNow.value = now;
      bits.update(now, E.slots); bolts.u.uNow.value = cracks.u.uNow.value = ice.u.uNow.value = now; bolts.mesh.visible = bolts.ring.live(now); cracks.mesh.visible = cracks.seg.live(now); cracks.blocks.visible = cracks.slab.live(now); ice.mesh.visible = ice.ring.live(now); shards.mesh.visible = shards.ring.live(now);
      const D = ctx.render.depth.texture; sp.u.tDepth.value = D; sp.u.uHasDepth.value = D ? 1 : 0; bolts.u.uPx.value = 2 * Math.tan(cam.fov * Math.PI / 360) / Math.max(ctx.render.renderer.domElement.height * ctx.quality.scale, 270); bits.u.uPx.value = bolts.u.uPx.value / Math.max(ctx.quality.fxScale, .25);
      if (warm > 0) { warm--; dryRun(); }
      cost.ms = cost.ms * .9 + (performance.now() - a) * .1; cost.insts = list.length; cost.past = past.length; if (!sp.n) cost.sprites = cost.coverage = 0;
    },
    stats: () => ({ sprites: cost.sprites, insts: cost.insts, past: cost.past, haze: cost.haze, coverage: +cost.coverage.toFixed(1), ms: +(cost.ms + cost.sort).toFixed(2) }),
  };
  // 自查用（fxlab 的 __fx.check）：在时刻 now 求一遍值但不画，返回这一刻全部面片的数据
  const out = Object.assign(self, { probe(now: number, back = false) { const T = ctx.time, keep = T.now, rw = T.rewinding; T.now = now; T.rewinding = back; self.late!(ctx, 0); T.now = keep; T.rewinding = rw; return sp.data.slice(0, sp.n * STRIDE); }, cut });
  return ctx.params.get('fx2') === '1' ? wrap(ctx, out, { claim: f => { claim = f; }, mark: (k, q) => { ghost(k, q); }, swept: (x, z, born) => swept(E, { born }, x, z) }) : out;
}
/** 贴着地面铺开的：放在屋顶、桥面上时认脚下那层，不掉到街上去 */
const FLAT = new Set<FxKind>(['groundDust', 'coldFog', 'frostSpread', 'fire', 'steam', 'waterSplash', 'debrisSpray', 'dustSurge']);
const WETTABLE = new Set<FxKind>(['fireball', 'shockwave', 'tornado', 'fireTornado']);
const DUR: Partial<Record<FxKind, number>> = { smokeColumn: 12, heatHaze: 3, embers: 2, coldFog: 8, tornado: 10, fireTornado: 10, steam: 6, fire: 12, meteorTrail: 3, frostSpread: 8, lens: 5, scorch: 4, groundCrack: 0 };
function norm(d: V3): V3 { const l = Math.hypot(d[0], d[1], d[2]) || 1; return [d[0] / l, d[1] / l, d[2] / l]; }
