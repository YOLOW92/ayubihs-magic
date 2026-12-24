// 动态光池。逻辑灯最多 192 盏（满了挤掉最弱的），画的时候按世界网格分格，每个像素只算本格最亮的 8 盏，数量变化不会触发着色器重编译。
// 单位：头顶天空亮度 = 1。intensity 是坎德拉式的量（照度 = intensity / 距离²）。参考：路灯 60 到 120，竖招牌 15 到 40，车大灯 200（配 dir/angle），一枚爆炎 6000 到 15000。
// 常亮的灯用 duration: Infinity；返回的句柄可以每帧改 pos（同一个数组）和 intensity。shadow:true 的灯里最亮的那盏投影，其余不投影。
import * as THREE from 'three';
import type { Ctx, Lights, V3 } from '../core/contracts';
import { U, GRID, CELL, MAXL, lightData, gridData, lightTex, gridTex } from './shared';

interface L { pos: V3; intensity: number; color: V3; range: number; birth: number; duration: number; end: number; curve: ((a: number) => number) | null; shadow: boolean; dir: V3 | null; cos: number; cur: number; key: number; stop(): void }
interface F { birth: number; duration: number; amount: number; dir: V3 }
const list: L[] = [], flashes: F[] = [], weight = new Float32Array(GRID * GRID * 8);
export const hero = new THREE.PointLight(0xffffff, 0, 60, 2);
hero.castShadow = true; hero.shadow.mapSize.set(512, 512); hero.shadow.camera.near = .15; hero.shadow.bias = -.004; hero.shadow.normalBias = .05; hero.shadow.radius = 2.5; hero.shadow.autoUpdate = false; hero.name = 'hero';
let heroOn: L | null = null, heroAge = 0, active = 0;
const HALF = GRID * CELL / 2;
/** 最亮的几盏，给雾里的光晕用：pos.xyz + color */
export const glow = Array.from({ length: 4 }, () => ({ p: new THREE.Vector4(), c: new THREE.Vector3(), s: 0 }));

const base = new Uint8Array(gridData.length).fill(255), baseW = new Float32Array(weight.length), dyn: L[] = [], stat: L[] = []; let lastSig = -1, lastN = -1, hadDyn = false; export let gridDirty = true;
/** 把一盏灯写进数据贴图，并按贡献插进它照得到的每一格（每格留最亮的 8 盏） */
function put(l: L, i: number, grid: Uint8Array, W: Float32Array, h: boolean) {
  const r = l.range, o = i * 4, k = l.cur, o1 = (MAXL + i) * 4, o2 = (MAXL * 2 + i) * 4; lightData[o] = l.pos[0]; lightData[o + 1] = l.pos[1]; lightData[o + 2] = l.pos[2]; lightData[o + 3] = r; lightData[o1] = l.color[0] * k; lightData[o1 + 1] = l.color[1] * k; lightData[o1 + 2] = l.color[2] * k; lightData[o1 + 3] = h ? -3 : l.dir ? l.cos : -2;
  if (l.dir) { lightData[o2] = l.dir[0]; lightData[o2 + 1] = l.dir[1]; lightData[o2 + 2] = l.dir[2]; lightData[o2 + 3] = Math.min(1, l.cos + (1 - l.cos) * .5); }
  const x0 = Math.max(0, Math.floor((l.pos[0] - r + HALF) / CELL)), x1 = Math.min(GRID - 1, Math.floor((l.pos[0] + r + HALF) / CELL)), z0 = Math.max(0, Math.floor((l.pos[2] - r + HALF) / CELL)), z1 = Math.min(GRID - 1, Math.floor((l.pos[2] + r + HALF) / CELL));
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    const dx = Math.max(0, Math.abs((x + .5) * CELL - HALF - l.pos[0]) - CELL / 2), dz = Math.max(0, Math.abs((z + .5) * CELL - HALF - l.pos[2]) - CELL / 2), d2 = dx * dx + dz * dz; if (d2 > r * r) continue;
    const w = k / (d2 + 4) * (1 - d2 / (r * r)), c = (z * GRID + x) * 8, g = z * GRID * 16 + x * 16; if (w < .02 && !h) continue; let s = 0; while (s < 8 && W[c + s] >= w) s++; if (s === 8) continue;
    for (let t = 7; t > s; t--) { W[c + t] = W[c + t - 1]; grid[g + t] = grid[g + t - 1]; } W[c + s] = w; grid[g + s] = i;
  }
}
/** 渲染前调用：按 now 求每盏灯的亮度，填贴图和网格 */
export function buildLights(now: number, cam: THREE.Vector3) {
  let best: L | null = null, bs = 0; active = 0;
  for (const l of list) { const a = now - l.birth; l.cur = a < 0 || a > l.duration || now >= l.end ? 0 : l.intensity * (l.curve ? l.curve(a) : l.duration === Infinity ? 1 : (1 - a / l.duration) ** 2); if (l.cur > 0) { active++; if (l.shadow) { const s = l.cur / (1 + Math.hypot(l.pos[0] - cam.x, l.pos[2] - cam.z) * .05); if (s > bs) { bs = s; best = l; } } } }
  // 常亮不动的灯先画进"底图"缓存，只有它们变了才重算；每帧只把在变的灯插进底图的副本。什么都没变就连上传也省了
  let sig = 0, sn = 0; dyn.length = 0; for (const l of list) { if (l.cur <= 0) continue; const p = l.pos, k = l.cur + p[0] * 1.31 + p[1] * 2.17 + p[2] * 3.71; if (l.duration === Infinity && !l.curve && !l.shadow && l.key === k) { sig = (sig * 31 + k * 997 + l.range) % 1e12; if (sn < MAXL) stat[sn++] = l; } else dyn.push(l); l.key = k; }
  gridDirty = dyn.length > 0 || hadDyn; hadDyn = dyn.length > 0; if (sig !== lastSig || sn !== lastN) { lastSig = sig; lastN = sn; gridDirty = true; base.fill(255); baseW.fill(0); for (let i = 0; i < sn; i++) put(stat[i], i, base, baseW, false); }
  if (gridDirty) { gridData.set(base); if (dyn.length) { weight.set(baseW); dyn.sort((a, b) => b.cur - a.cur); let i = sn; for (const l of dyn) { if (i >= MAXL) break; put(l, i++, gridData, weight, l === best); } } lightTex.needsUpdate = true; }
  for (const g of glow) g.s = 0; for (const l of list) if (l.cur > 0) { const k = l.cur, d = Math.hypot(l.pos[0] - cam.x, l.pos[1] - cam.y, l.pos[2] - cam.z), gs = k / (d + 6); let s = 0; while (s < 4 && glow[s].s >= gs) s++; if (s < 4) { const e = glow[3]; for (let t = 3; t > s; t--) glow[t] = glow[t - 1]; glow[s] = e; e.s = gs; e.p.set(l.pos[0], l.pos[1], l.pos[2], l.range); e.c.set(l.color[0] * k, l.color[1] * k, l.color[2] * k); } }
  if (best) { if (heroOn !== best) { heroOn = best; heroAge = 0; } hero.position.set(...best.pos); hero.color.setRGB(...best.color); hero.intensity = best.cur; hero.distance = best.range; hero.shadow.needsUpdate = heroAge === 0 || heroAge % 8 === 4; heroAge++; /* 六个面都要重画，很贵：首帧画，之后每 8 帧跟一次 */ } else { hero.intensity = 0; heroOn = null; }
  // 落雷：主击 + 两次回击，全按年龄求值
  let f = 0; const dir = U.uFlash.value; for (const e of flashes) { const a = now - e.birth; if (a < 0 || a > e.duration) continue; const q = a / e.duration, v = e.amount * (Math.exp(-q * 9) + .75 * Math.exp(-(((q - .28) / .05) ** 2)) + .45 * Math.exp(-(((q - .47) / .07) ** 2)) + .12 * (1 - q)); if (v > f) { f = v; dir.set(e.dir[0], e.dir[1], e.dir[2], v); } } if (f === 0) dir.w = 0;
}
export function clearLights() { list.length = 0; flashes.length = 0; }
export function create(ctx: Ctx): Lights {
  const T = ctx.time;
  return {
    name: 'lights',
    flash(o) {
      const dir = o.dir ? (() => { const n = Math.hypot(...o.dir!) || 1; return o.dir!.map(v => v / n) as V3; })() : null;
      const l: L = { pos: o.pos, intensity: o.intensity, color: o.color, range: o.range, birth: T.now, duration: o.duration, end: Infinity, curve: o.curve ?? null, shadow: !!o.shadow, dir, cos: Math.cos(o.angle ?? .5), cur: o.intensity, key: NaN, stop() { l.end = Math.min(l.end, T.now); } };
      if (list.length >= 400) { let w = 0; for (let i = 1; i < list.length; i++) if (list[i].cur < list[w].cur) w = i; list.splice(w, 1); }
      list.push(l); return l;
    },
    skyFlash(amount, duration, dir = [.3, .85, -.4]) { const n = Math.hypot(...dir) || 1; flashes.push({ birth: T.now, duration, amount, dir: [dir[0] / n, dir[1] / n, dir[2] / n] }); },
    late() { if (T.frame % 30) return; const old = T.now - 90; for (let i = list.length - 1; i >= 0; i--) { const l = list[i]; if (Math.min(l.birth + l.duration, l.end) < old || (!T.rewinding && l.birth > T.now + 1e-3)) list.splice(i, 1); } for (let i = flashes.length - 1; i >= 0; i--) if (flashes[i].birth + flashes[i].duration < old || (!T.rewinding && flashes[i].birth > T.now + 1e-3)) flashes.splice(i, 1); },
    stats: () => ({ total: list.length, active, shadow: heroOn ? 1 : 0 }),
  };
}
