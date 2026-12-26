// 动态光池。逻辑灯最多 192 盏（满了挤掉最弱的），画的时候按世界网格分格，每个像素只算本格最亮的 8 盏，数量变化不会触发着色器重编译。
// 单位：头顶天空亮度 = 1。intensity 是坎德拉式的量（照度 = intensity / 距离²）。参考：路灯 150 到 250，竖招牌 15 到 40，车大灯 200（配 dir/angle），一枚爆炎 6000 到 15000。
// 常亮的灯用 duration: Infinity；返回的句柄可以每帧改 pos（同一个数组）和 intensity。
// 遮挡：每盏灯（作用距离 7 米以上）都有一张由俯视高度图算出的低精度阴影，不会穿楼；shadow:true 的灯里最亮的那盏另有六面阴影图，车、人、柱子的影子都在。
// 倒流：松手那一刻，还没出生的灯立刻删掉，停得比现在晚的灯恢复成没停。重置（reset）时有限时长的灯全清，常亮灯保留。
import * as THREE from 'three';
import type { Ctx, Lights, V3 } from '../core/contracts';
import { U, GRID, CELL, MAXL, OCOLS, OROWS, lightData, lightPack, gridData, lightTex, lightTex2, gridTex } from './shared';

interface L { pos: V3; intensity: number; color: V3; range: number; birth: number; duration: number; end: number; curve: ((a: number) => number) | null; shadow: boolean; keep: boolean; dir: V3 | null; cos: number; cur: number; key: number; /** 光源半径（米），高光按它放宽 */ size: number; sl: number; /** 在数据贴图里的号，和上次排格子时的位置 */ gi: number; gx: number; gz: number; gk: number; ready: boolean; /** 光晕看不看得见（隔着楼就淡掉） */ gv: number; gt: number; stop(): void }
interface F { birth: number; duration: number; amount: number; dir: V3; /** 雷柱钻进云里的地方，云从那儿亮起来 */ top: V3 | null }
/** 闪完眼睛那一黑（0..1，最后一步压曝光用），和这一刻最亮那道雷的云顶 */
export const blink = { /** 正在闪（含中间那几下黑）：太阳的投影这段时间只转过去、转回来各重画一次，不跟着每一下闪来回换 */ live: false, dark: 0, seen: null as V3 | null };
const list: L[] = [], flashes: F[] = [], weight = new Float32Array(GRID * GRID * 8);
export const hero = new THREE.PointLight(0xffffff, 0, 60, 2);
hero.castShadow = true; hero.shadow.mapSize.set(1024, 1024); hero.shadow.camera.near = .15; hero.shadow.bias = -.004; hero.shadow.normalBias = .05; hero.shadow.radius = 26; hero.shadow.autoUpdate = false; hero.name = 'hero';
let heroOn: L | null = null, active = 0;
/** 投影灯的六个面：valid 是画好了的面，todo 是这一帧要画的面。换灯后先用低精度阴影顶着，每帧补两面，三帧补齐 */
/** cut：比本格最亮那盏弱这么多倍的灯不进格子，每个像素少算几盏 */ export const cfg = { cut: .05, /** 本格最亮的是爆炸、火这类瞬时灯时，比它弱这么多倍的看不出来，也不进格子，而且最多留 cap 盏 */ burst: .09, cap: 6 }; let cutWas = cfg.cut;
export const cube = { valid: 0, todo: 0, next: 0, tick: 0, /** 有刚亮起来的灯，低精度阴影要当帧画 */ fresh: false };
const HALF = GRID * CELL / 2, /** 路灯正下方那一格大约 40，比它还亮的只会是法术 */ HOT = 60;
/** 最亮的几盏，给雾里的光晕用：pos.xyz + color */
export const glow = Array.from({ length: 4 }, () => ({ p: new THREE.Vector4(), c: new THREE.Vector3(), s: 0, l: null as L | null }));

/** 低精度阴影的格子：第 0 行给瞬时灯，其余给常亮灯。位置变了就把那一行标脏，index.ts 里画 */
export const slotPos = new Float32Array(OCOLS * OROWS * 4), slotDirty = new Uint8Array(OCOLS * OROWS); const slotOf: (L | null)[] = new Array(OCOLS * OROWS).fill(null); let readyN = 0;
export function slotDone(s: number) { slotDirty[s] = 0; const l = slotOf[s]; if (l && !l.ready) { l.ready = true; readyN++; } }
function track(l: L) {
  if (l.range < 7) return; const p = l.pos;
  if (l.sl < 0) { const inf = l.duration === Infinity; for (let s = inf ? OCOLS : 0, e = inf ? slotOf.length : OCOLS; s < e; s++) if (!slotOf[s]) { slotOf[s] = l; l.sl = s; l.ready = !inf; if (!inf) cube.fresh = true; slotPos[s * 4 + 3] = 0; break; } if (l.sl < 0) return; }
  const o = l.sl * 4; if (slotPos[o + 3] !== l.range || Math.abs(slotPos[o] - p[0]) + Math.abs(slotPos[o + 1] - p[1]) + Math.abs(slotPos[o + 2] - p[2]) > .2 + l.range * .004) { slotPos[o] = p[0]; slotPos[o + 1] = p[1]; slotPos[o + 2] = p[2]; slotPos[o + 3] = l.range; slotDirty[l.sl] = 1; }
}
function drop(i: number) { const l = list[i]; if (l.sl >= 0) { slotOf[l.sl] = null; slotPos[l.sl * 4 + 3] = 0; slotDirty[l.sl] = 0; l.sl = -1; } if (heroOn === l) heroOn = null; l.cur = 0; /* 还占着贴图里的号，下次重排前按灭处理 */ list.splice(i, 1); }

const base = new Uint8Array(gridData.length).fill(255), baseW = new Float32Array(weight.length), dyn: L[] = [], stat: L[] = [], order: L[] = [], byCur = (a: L, b: L) => b.cur - a.cur; let age = 0; let lastSig = -1, lastN = -1; export let gridDirty = true;
/** data 把一盏灯写进数据贴图；put 另外按贡献插进它照得到的每一格（每格留最亮的 8 盏） */
function data(l: L, i: number, h: boolean) {
  const r = l.range, o = i * 4, k = l.cur, o1 = (MAXL + i) * 4, o2 = (MAXL * 2 + i) * 4; lightData[o] = l.pos[0]; lightData[o + 1] = l.pos[1]; lightData[o + 2] = l.pos[2]; lightData[o + 3] = r; lightData[o1] = l.color[0] * k; lightData[o1 + 1] = l.color[1] * k; lightData[o1 + 2] = l.color[2] * k; lightData[o1 + 3] = h ? -3 : l.dir ? l.cos : -2;
  if (l.dir) { lightData[o2] = l.dir[0]; lightData[o2 + 1] = l.dir[1]; lightData[o2 + 2] = l.dir[2]; lightData[o2 + 3] = 1; }
  // 表面着色用的那份，压成四个 32 位整数，格式见 shared.ts
  const P = lightPack, p = l.pos, d = l.dir, q = (v: number, m: number) => v < 0 ? 0 : v > m ? m : Math.round(v), m = Math.max(l.color[0], l.color[1], l.color[2]) * k; P[o] = q((p[0] + 160) * 204.796875, 65535) | q((p[2] + 160) * 204.796875, 65535) << 16; P[o + 1] = q((p[1] + 8) * 512, 65535) | q(r / .75, 255) << 16 | q(l.size * 64, 255) << 24;
  const e = m > 1e-4 ? Math.max(-15, Math.min(16, Math.ceil(Math.log2(m)))) : -15, u = k * 511 / 2 ** e; P[o + 2] = q(l.color[0] * u, 511) | q(l.color[1] * u, 511) << 9 | q(l.color[2] * u, 511) << 18 | e + 15 << 27;
  let ox = 0, oz = 0; if (d) { const a = Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2]) || 1; ox = d[0] / a; oz = d[2] / a; if (d[1] < 0) { const x = ox; ox = (1 - Math.abs(oz)) * (x < 0 ? -1 : 1); oz = (1 - Math.abs(x)) * (oz < 0 ? -1 : 1); } }
  P[o + 3] = q((ox + 1) * 127.5, 255) | q((oz + 1) * 127.5, 255) << 8 | (h ? 126 : d ? q(l.cos * 125, 125) : 127) << 16 | (l.duration === Infinity ? 1 : 0) << 23 | (l.ready && l.sl >= 0 ? l.sl : 255) << 24;
}
function put(l: L, i: number, grid: Uint8Array, W: Float32Array, h: boolean, hot = false) {
  data(l, i, h); const r = l.range, k = l.cur, x0 = Math.max(0, Math.floor((l.pos[0] - r + HALF) / CELL)), x1 = Math.min(GRID - 1, Math.floor((l.pos[0] + r + HALF) / CELL)), z0 = Math.max(0, Math.floor((l.pos[2] - r + HALF) / CELL)), z1 = Math.min(GRID - 1, Math.floor((l.pos[2] + r + HALF) / CELL));
  const px = l.pos[0] + HALF, pz = l.pos[2] + HALF, rr = r * r, ir = 1 / rr, cut = cfg.cut, burst = cfg.burst, cap = cfg.cap; // 一盏远程的灯要过上千格，乱战里这段是主线程上最热的一处，写平一点
  for (let z = z0; z <= z1; z++) {
    const b0 = z * CELL - pz, b1 = pz - (z + 1) * CELL, dz = b0 > 0 ? b0 : b1 > 0 ? b1 : 0, zz = dz * dz; if (zz > rr) continue; let c = (z * GRID + x0) * 8 - 8, g = (z * GRID + x0) * 16 - 16;
    for (let x = x0; x <= x1; x++) {
      c += 8; g += 16; const a0 = x * CELL - px, a1 = px - (x + 1) * CELL, dx = a0 > 0 ? a0 : a1 > 0 ? a1 : 0, d2 = dx * dx + zz; if (d2 > rr) continue;
      let w = k / (d2 + 4) * (1 - d2 * ir); const W0 = W[c]; if (l.keep) w = Math.max(w, W[c + 7] * 1.001 + 1e-6); /* 再弱也占一个位子 */ else if (w < .02 && !h || w < W0 * (hot || W0 > HOT ? burst : cut) || W[c + 7] >= w) continue; let s = 0; while (W[c + s] >= w) s++;
      for (let t = 7; t > s; t--) { W[c + t] = W[c + t - 1]; grid[g + t] = grid[g + t - 1]; } W[c + s] = w; grid[g + s] = i;
      if (hot && s === 0) for (let t = 7; t > 0 && (t >= cap || W[c + t] < w * burst); t--) { grid[g + t] = 255; W[c + t] = 0; }
    }
  }
}
/** 渲染前调用：按 now 求每盏灯的亮度，填贴图和网格 */
export function buildLights(now: number, cam: THREE.Vector3) {
  let best: L | null = null, bs = 0; active = 0;
  for (const l of list) { const a = now - l.birth; l.cur = a < 0 || a > l.duration || now >= l.end ? 0 : l.intensity * (l.curve ? l.curve(a) : l.duration === Infinity ? 1 : (1 - a / l.duration) ** 2); if (l.cur > 0) { active++; track(l); if (l.shadow) { const s = l.cur / (1 + Math.hypot(l.pos[0] - cam.x, l.pos[2] - cam.z) * .05) * (l === heroOn ? 1.6 : 1); if (s > bs) { bs = s; best = l; } } } }
  // 投影灯：换灯时六面作废重画
  cube.todo = 0; if (best) { if (heroOn !== best) { heroOn = best; cube.valid = 0; } if (cube.valid !== 63) { for (let f = 0, n = 0; f < 6 && n < 2; f++) if (!(cube.valid & 1 << f)) { cube.todo |= 1 << f; n++; } } else if (++cube.tick % 3 === 0) { cube.todo = 1 << cube.next; cube.next = (cube.next + 1) % 6; } } else heroOn = null;
  const lit = cube.valid === 63;
  // 常亮不动的灯先画进"底图"缓存，只有它们变了才重算；每帧只把在变的灯插进底图的副本。什么都没变就连上传也省了
  let sig = readyN, sn = 0; dyn.length = 0; for (const l of list) { if (l.cur <= 0) continue; const p = l.pos, k = l.cur + p[0] * 1.31 + p[1] * 2.17 + p[2] * 3.71; if (l.duration === Infinity && !l.curve && !l.shadow && l.key === k) { sig = (sig * 31 + k * 997 + l.range) % 1e12; if (sn < MAXL) stat[sn++] = l; } else dyn.push(l); l.key = k; }
  // 哪一格有哪几盏灯，隔八帧才整个重排，有灯挪出两米多就隔四帧，突然变亮隔一帧就重排（从零慢慢亮起来的不算，按它满亮度的八分之一起比，不然每帧都在排）；中间几帧只更新亮度，新亮的灯直接插进去，灭了的亮度写 0
  if (cfg.cut !== cutWas) { cutWas = cfg.cut; lastSig = -1; } gridDirty = false; let redo = (dyn.length > 0 || order.length > 0) && ++age >= 8; for (const l of dyn) { if (redo) break; if (l.gi >= 0 && (age >= 3 && Math.abs(l.pos[0] - l.gx) + Math.abs(l.pos[2] - l.gz) > 2.5 || age >= 1 && l.cur > Math.max(l.gk, l.intensity * .12) * 1.6)) redo = true; } if (sig !== lastSig || sn !== lastN) { lastSig = sig; lastN = sn; redo = true; base.fill(255); baseW.fill(0); for (let i = 0; i < sn; i++) put(stat[i], i, base, baseW, false); }
  const seat = (l: L) => { const i = sn + order.length; order.push(l); l.gi = i; l.gx = l.pos[0]; l.gz = l.pos[2]; l.gk = l.cur; if (i < MAXL) put(l, i, gridData, weight, l === best && lit, true); };
  if (redo) { age = 0; gridDirty = true; for (const l of order) l.gi = -1; order.length = 0; gridData.set(base); weight.set(baseW); dyn.sort(byCur); for (const l of dyn) seat(l); gridTex.needsUpdate = true; }
  else { for (const l of order) if (l.gi < MAXL) data(l, l.gi, l === best && lit); for (const l of dyn) if (l.gi < 0) { seat(l); gridTex.needsUpdate = true; } }
  if (redo || order.length) lightTex.needsUpdate = lightTex2.needsUpdate = true;
  for (const g of glow) g.s = 0; for (const l of list) if (l.cur > 0) { const k = l.cur, d = Math.hypot(l.pos[0] - cam.x, l.pos[1] - cam.y, l.pos[2] - cam.z), gs = k / (d + 6); let s = 0; while (s < 4 && glow[s].s >= gs) s++; if (s < 4) { const e = glow[3]; for (let t = 3; t > s; t--) glow[t] = glow[t - 1]; glow[s] = e; e.s = gs; e.l = l; e.p.set(l.pos[0], l.pos[1], l.pos[2], l.range); e.c.set(l.color[0] * k, l.color[1] * k, l.color[2] * k); } }
  if (best) { hero.position.set(...best.pos); hero.color.setRGB(...best.color); hero.intensity = lit ? best.cur : 0; hero.distance = best.range; U.uHeroR.value = best.size; } else hero.intensity = 0;
  // 落雷：亮一两帧，黑六十毫秒，再弱弱地闪两下，四分之一秒内结束。时刻和特效的 boltCurve、电弧是同一套（0、.102、.204 秒），全按年龄求值
  let f = 0; const dir = U.uFlash.value; blink.dark = 0; blink.live = false; for (const e of flashes) { const a = now - e.birth, q = a / e.duration; if (a < 0 || q > 1) continue; blink.live = true; const v = e.amount * (1 - q) ** .3 * Math.max(Math.exp(-Math.max(0, a - .02) / .009), .06 * Math.exp(-a / .12), .52 * Math.exp(-(((a - .112) / .017) ** 2)), .27 * Math.exp(-(((a - .215) / .022) ** 2))); blink.dark = Math.max(blink.dark, Math.min(1, e.amount) * (a < .04 ? 0 : a < .1 ? 1 : .55 * Math.exp(-(a - .1) / .16))); if (v > f) blink.seen = e.top; if (v > f) { f = v; dir.set(e.dir[0], e.dir[1], e.dir[2], v); } } if (f < .004) dir.w = 0;
}
export function clearLights() { while (list.length) drop(list.length - 1); flashes.length = 0; }
/** 时间线从 now 重新开始：之后的事都没发生过 */
function cut(now: number) { for (let i = list.length - 1; i >= 0; i--) { const l = list[i]; if (l.birth > now + 1e-6) drop(i); else if (l.end > now) l.end = Infinity; } for (let i = flashes.length - 1; i >= 0; i--) if (flashes[i].birth > now + 1e-6) flashes.splice(i, 1); }
export function create(ctx: Ctx): Lights {
  const T = ctx.time;
  ctx.bus.on('rewind', e => { if (!e.active) cut(T.now); });
  ctx.bus.on('reset', () => { for (let i = list.length - 1; i >= 0; i--) if (list[i].duration !== Infinity || list[i].end <= T.now) drop(i); flashes.length = 0; U.uFlash.value.w = 0; });
  const self = {
    name: 'lights', list, cfg /* 测试台用 */,
    flash(o) {
      const dir = o.dir ? (() => { const n = Math.hypot(...o.dir!) || 1; return o.dir!.map(v => v / n) as V3; })() : null, inf = o.duration === Infinity, size = dir ? .2 : inf ? Math.min(4, Math.max(.12, o.range * .09)) : Math.min(3, Math.cbrt(o.intensity) / 8);
      const l: L = { pos: o.pos, intensity: o.intensity, color: o.color, range: Math.min(191.25, Math.ceil(o.range / .75) * .75) /* 贴图里按 0.75 米一档存，两边要一致 */, birth: T.now, duration: o.duration, end: Infinity, curve: o.curve ?? null, shadow: !!o.shadow, keep: !!o.keep, dir, cos: Math.cos(o.angle ?? .5), cur: o.intensity, key: NaN, size, sl: -1, gi: -1, gx: 0, gz: 0, gk: 0, ready: false, gv: 1, gt: 1, stop() { l.end = Math.min(l.end, T.now); } };
      if (list.length >= 400) { let w = 0; for (let i = 1; i < list.length; i++) if (list[i].cur < list[w].cur) w = i; drop(w); }
      list.push(l); return l;
    },
    skyFlash(amount, duration, dir = [.3, .85, -.4], top) { const n = Math.hypot(...dir) || 1; flashes.push({ birth: T.now, duration, amount, dir: [dir[0] / n, dir[1] / n, dir[2] / n], top: top ? [...top] : null }); },
    /** 隔一阵清掉太旧、倒流也够不着的 */
    late() { if (T.frame % 30) return; const old = T.now - 90; for (let i = list.length - 1; i >= 0; i--) if (Math.min(list[i].birth + list[i].duration, list[i].end) < old) drop(i); for (let i = flashes.length - 1; i >= 0; i--) if (flashes[i].birth + flashes[i].duration < old) flashes.splice(i, 1); },
    stats: () => ({ total: list.length, active, shadow: heroOn ? 1 : 0 }),
  } as Lights & { list: L[]; cfg: typeof cfg }; return self;
}
