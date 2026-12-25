// 按位置供电：停电先闪几下再灭，恢复时一片一片亮。完全由 now 求值，倒流自动成立。
// 一次停电拆成一大片 + 路口周围六小块，各有各的灭、亮时刻，全部留在历史里；每帧从历史挑出当前暗着的写进渲染的 8 个槽，
// 所以几次停电叠在一起、倒回去再放，同一时刻的明暗都一样。
import type { Ctx, V3 } from '../core/contracts';
export { POWER as powerGLSL, U as sharedUniforms } from '../render/shared';
interface Zone { x: number; z: number; r: number; t0: number; back: number; seed: number; /** 事件时刻 */ ev: number }
interface Slot { x: number; z: number; r: number; l: number }
/** 渲染有 8 个槽，留 1 个给别人 */
const SLOTS = 7, KEEP = 90;
let zones: Zone[] = [], now0 = NaN; const on: Slot[] = [], told = new Map<string, Slot>();
const fract = (v: number) => v - Math.floor(v), hash = (n: number) => fract(Math.sin(n * 127.1) * 43758.5453), key = (s: Slot) => `${s.x.toFixed(1)},${s.z.toFixed(1)},${s.r.toFixed(1)}`;
function level(z: Zone, now: number): number {
  const t = now - z.t0; if (t < 0) return 1;
  if (t < 0.8) return hash(Math.floor(t * 16) + z.seed) > 0.35 + t * 0.6 ? 0.45 + 0.5 * hash(Math.floor(t * 16) + z.seed + 7) : 0.04;
  if (t < z.back) return 0; const u = t - z.back; return u > 1 ? 1 : hash(Math.floor(u * 14) + z.seed + 31) > 0.55 - u * 0.55 ? 0.45 + 0.54 * u : 0.05;
}
/** now 时刻暗着的区：同一处的并成一个，按"暗掉多少面积"取前几个 */
function solve(now: number): Slot[] {
  if (now === now0) return on; now0 = now; on.length = 0;
  for (const z of zones) { const l = level(z, now); if (l >= 1) continue; const s = on.find(q => Math.hypot(q.x - z.x, q.z - z.z) < 0.5 && Math.abs(q.r - z.r) < 0.5); if (s) s.l = Math.min(s.l, l); else on.push({ x: z.x, z: z.z, r: z.r, l }); }
  if (on.length > SLOTS) { on.sort((a, b) => (1 - b.l) * b.r - (1 - a.l) * a.r || a.x - b.x || a.z - b.z); on.length = SLOTS; } return on;
}
/** 0..1，和着色器里的 powerAt 同一套区域 */
export function powerAt(x: number, z: number, now: number): number { let p = 1; for (const q of solve(now)) { const d = Math.hypot(x - q.x, z - q.z), e = Math.min(1, Math.max(0, (d / q.r - 0.85) / 0.15)); p = Math.min(p, q.l + (1 - q.l) * e * e * (3 - 2 * e)); } return p; }
export function initPower(ctx: Ctx) {
  ctx.bus.on('blackout', (e: { pos: V3; radius: number; duration: number }) => {
    if (ctx.time.rewinding) return; const now = ctx.time.now, D = Math.max(e.duration, 2), s = Math.floor(now * 60) % 997; now0 = NaN; zones = zones.filter(z => z.t0 + z.back + 1 > now - KEEP);
    zones.push({ x: e.pos[0], z: e.pos[2], r: e.radius, t0: now, back: D * 0.72, seed: s, ev: now });
    // 小块跟着路口街区走，落在停电范围里的才加
    [[-52, -40], [-6, -52], [44, -40], [-58, 34], [34, 44], [92, 6]].forEach(([x, z], i) => { const d = Math.hypot(x - e.pos[0], z - e.pos[2]); if (d < e.radius) zones.push({ x, z, r: 46, t0: now + 0.05 + 0.1 * hash(i + s) + d * 0.002, back: D * (0.76 + 0.22 * hash(i * 3.7 + s)), seed: s + i * 13, ev: now }); });
  });
  ctx.bus.on('reset', () => { zones = []; now0 = NaN; });
  // 松开倒流键后，还没发生的停电作废（小块比大块晚一点点灭，跟着同一次事件走）
  ctx.bus.on('rewind', e => { if (!e.active) { zones = zones.filter(z => z.ev <= ctx.time.now + 1e-3); now0 = NaN; } });
}
const p3: V3 = [0, 0, 0];
export function updatePower(ctx: Ctx) {
  if (!zones.length && !told.size) return; const S = solve(ctx.time.now), set = (s: Slot, l: number) => { p3[0] = s.x; p3[2] = s.z; ctx.render.setPower(p3, s.r, l); };
  for (const [k, s] of told) if (!S.some(q => key(q) === k)) { set(s, 1); told.delete(k); } // 先腾槽再写新的
  for (const s of S) { const k = key(s), o = told.get(k); if (o?.l === s.l) continue; set(s, s.l); told.set(k, { ...s }); }
}
export const outages = () => on.length;
