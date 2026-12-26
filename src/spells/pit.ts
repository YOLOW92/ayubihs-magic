// 陨石坑有多高：和 relics.ts 里坑的顶点着色器是同一套式子、同一张噪声图，人才踩得准翻起来的土圈，不会陷进去。
// 坑里的大石头给几个盒子挡人。都由出现时刻决定，倒流回去就没了。
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { U } from '../render/shared';

export const CR = 1.9; // 坑的外沿，半径 1 = 土圈脊线
interface Pit { x: number; y: number; z: number; r: number; seed: number; high: number; birth: number }
export interface Rock { p: Float64Array; h: Float32Array; birth: number; k: number }
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
let D: Uint8Array | null = null, N = 256;
/** textureLod(tNoise, uv, 0) 的一个通道 */
function nz(u: number, v: number, c: number) {
  if (!D) { const i = (U.tNoise.value as THREE.DataTexture).image as { data: Uint8Array; width: number }; D = i.data; N = i.width; }
  const x = u * N - .5, y = v * N - .5, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, M = N - 1, g = (p: number, q: number) => D![((q & M) * N + (p & M)) * 4 + c];
  return ((g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b) / 255;
}
/** 着色器里的 hgt：px、pz 以半径为单位 */
export function shape(px: number, pz: number, r0: number, seed: number) {
  const r = Math.hypot(px, pz), qx = px * r0, qz = pz * r0, ar = nz(qx * .031 + seed, qz * .031 + seed, 0), ag = nz(qx * .031 + seed, qz * .031 + seed, 1), b = nz(qx * .13 + seed * 3, qz * .13 + seed * 3, 0), e = nz(qx * .34, qz * .34, 1);
  const w = r + (ar - .5) * .42, rim = Math.exp(-(((w - 1) / (w < 1 ? .30 : .24)) ** 2)), out = 1 - ss(1.15, CR, r), lumps = (b - .35) * .55 + (e - .5) * .26;
  return (rim * (.70 + .9 * (ag - .35)) + lumps * ss(.15, .9, r) * (.35 + rim) + .05) * out - (1 - out) * .35;
}
/** 几家一起报隆起：陨石坑、地裂翘起的路面。高度取最高的，石头合在一起 */
export interface Rise { rise(x: number, z: number, g: number): number; rocks(x: number, z: number, r: number): { p: Float64Array; h: Float32Array }[] }
const all: Rise[] = [], both: { p: Float64Array; h: Float32Array }[] = [];
export function addRise(ctx: Ctx, o: Rise) {
  all.push(o); ctx.destruction.setRise?.({
    rise(x, z, g) { let up = 0; for (const a of all) up = Math.max(up, a.rise(x, z, g)); return up; },
    rocks(x, z, r) { both.length = 0; for (const a of all) both.push(...a.rocks(x, z, r)); return both; } });
}
export class Pits implements Rise {
  private pits: Pit[] = []; private stones: Rock[] = []; private near: Rock[] = []; private n = 0;
  /** maxPit、maxRock：画面上最多同时留几个，和 relics.ts 的环一样大；画的被顶掉了，这边也一起没 */
  constructor(private now: () => number, private maxPit: number, private maxRock: number) {}
  add(x: number, y: number, z: number, r: number, seed: number, high: number, birth: number) { if (this.pits.length >= this.maxPit) this.pits.shift(); this.pits.push({ x, y, z, r, seed, high, birth }); }
  /** 小的不挡，踩过去就是 */
  rock(p: V3, size: number, birth: number) { const k = this.n++; if (this.stones.length && this.stones[0].k <= k - this.maxRock) this.stones = this.stones.filter(s => s.k > k - this.maxRock); if (size < .5) return; const h = size * .62; this.stones.push({ p: new Float64Array([p[0], p[1], p[2], 0, 0, 0, 1]), h: new Float32Array([h, h, h]), birth, k }); }
  cut(now: number) { this.pits = this.pits.filter(p => p.birth <= now); this.stones = this.stones.filter(p => p.birth <= now); }
  /** 落点 (x,y,z) 正踩在旧土圈上，就给回旧坑的地面高度 */
  base(x: number, y: number, z: number) { for (const p of this.pits) if (Math.hypot(x - p.x, z - p.z) < p.r * CR && Math.abs(this.rise(x, z, p.y) + p.y - y) < .5) return p.y; return y; }
  /** (x,z) 处比原来的地面 g 高出多少米 */
  rise(x: number, z: number, g: number) {
    let up = 0; for (const p of this.pits) { const dx = x - p.x, dz = z - p.z, R = p.r * CR; if (dx * dx + dz * dz > R * R) continue; const t = this.now() - p.birth; if (t < .06) continue; up = Math.max(up, p.y + shape(dx / p.r, dz / p.r, p.r, p.seed) * p.high * (1 - Math.exp(-t * 9)) * Math.min(1, (t - .06) / .2) - g); } // 头 0.06 秒不算：落地那一下石头要按平地摆
    return up;
  }
  /** 身边要挡人的石头 */
  rocks(x: number, z: number, r: number) { const L = this.near; L.length = 0; const n = this.now(); for (const s of this.stones) if (s.birth <= n && Math.abs(s.p[0] - x) < s.h[0] + r && Math.abs(s.p[2] - z) < s.h[2] + r) L.push(s); return L; }
}
