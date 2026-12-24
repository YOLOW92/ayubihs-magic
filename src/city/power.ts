// 按位置供电：停电先闪几下再灭，恢复时一片一片亮。完全由 now 求值，倒流自动成立。
// 一次停电拆成一大片 + 路口周围六小块，各有各的灭、亮时刻，交给渲染模块的 setPower；所有材质都读它的 powerAt。
import type { Ctx, V3 } from '../core/contracts';
export { POWER as powerGLSL, U as sharedUniforms } from '../render/shared';
interface Zone { x: number; z: number; r: number; t0: number; back: number; seed: number }
let zones: Zone[] = []; const told = new Map<Zone, number>();
const fract = (v: number) => v - Math.floor(v), hash = (n: number) => fract(Math.sin(n * 127.1) * 43758.5453);
function level(z: Zone, now: number): number {
  const t = now - z.t0; if (t < 0) return 1;
  if (t < 0.8) return hash(Math.floor(t * 16) + z.seed) > 0.35 + t * 0.6 ? 0.45 + 0.5 * hash(Math.floor(t * 16) + z.seed + 7) : 0.04;
  if (t < z.back) return 0; const u = t - z.back; return u > 1 ? 1 : hash(Math.floor(u * 14) + z.seed + 31) > 0.55 - u * 0.55 ? 0.45 + 0.54 * u : 0.05;
}
/** 0..1，和着色器里的 powerAt 同一套区域 */
export function powerAt(x: number, z: number, now: number): number { let p = 1; for (const q of zones) { const l = level(q, now); if (l >= 1) continue; const d = Math.hypot(x - q.x, z - q.z), e = Math.min(1, Math.max(0, (d / q.r - 0.85) / 0.15)); p = Math.min(p, l + (1 - l) * e * e * (3 - 2 * e)); } return p; }
export function initPower(ctx: Ctx) {
  const drop = (keep: (z: Zone) => boolean) => { for (const z of zones) if (!keep(z)) { if (told.has(z)) ctx.render.setPower([z.x, 0, z.z], z.r, 1); told.delete(z); } zones = zones.filter(keep); };
  ctx.bus.on('blackout', (e: { pos: V3; radius: number; duration: number }) => {
    if (ctx.time.rewinding) return; const now = ctx.time.now, D = Math.max(e.duration, 2), s = Math.floor(now * 60) % 997; drop(() => false);
    zones.push({ x: e.pos[0], z: e.pos[2], r: e.radius, t0: now, back: D * 0.72, seed: s });
    // 小块跟着路口街区走，落在停电范围里的才加
    [[-52, -40], [-6, -52], [44, -40], [-58, 34], [34, 44], [92, 6]].forEach(([x, z], i) => { const d = Math.hypot(x - e.pos[0], z - e.pos[2]); if (d < e.radius) zones.push({ x, z, r: 46, t0: now + 0.05 + 0.1 * hash(i + s) + d * 0.002, back: D * (0.76 + 0.22 * hash(i * 3.7 + s)), seed: s + i * 13 }); });
  });
  ctx.bus.on('reset', () => drop(() => false));
  // 松开倒流键后，还没发生的停电作废
  ctx.bus.on('rewind', e => { if (!e.active) drop(z => z.t0 <= ctx.time.now + 1e-3); });
}
const p3: V3 = [0, 0, 0];
export function updatePower(ctx: Ctx) { for (const z of zones) { const l = level(z, ctx.time.now); if (told.get(z) === l) continue; told.set(z, l); p3[0] = z.x; p3[2] = z.z; ctx.render.setPower(p3, z.r, l); } }
export const outages = () => zones.length;
