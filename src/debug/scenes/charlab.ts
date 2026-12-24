// 角色调试：?scene=charlab。__lab.view(角度, 距离, 高, 看点高, 视野) 跟拍机位（0=正后方，90=右侧），__lab.free() 还给游戏镜头。
import type { Ctx, V3 } from '../../core/contracts';
import type { Game } from '../../main';
export default async function (ctx: Ctx, game: Game) {
  const L = { a: 0, d: 3.3, h: 1.3, y: 1.05, f: 34, on: false, yaw: 0 }, p = ctx.player, up = p.update!.bind(p);
  p.update = (c, dt) => { up(c, dt); if (L.on) { const a = L.yaw + L.a * Math.PI / 180, x = p.pos.x + Math.sin(a) * L.d, z = p.pos.z + Math.cos(a) * L.d; game.cam = { pos: [x, p.pos.y + L.h, z], look: [p.pos.x, p.pos.y + L.y, p.pos.z], fov: L.f }; } };
  const lab = { view(a: number, d = 3.3, h = 1.3, y = 1.05, f = 34) { Object.assign(L, { a, d, h, y, f, on: true }); }, free() { L.on = false; game.cam = null; }, warp(q: V3 = [0, 0, 0], yaw = 0, pitch = -.06) { (p as unknown as { warp(a: V3, y: number, p: number): void }).warp(q, yaw, pitch); L.yaw = yaw; },
    /** 找最近的墙，背贴墙站着，测镜头拉近 */
    wall() { const o = p.pos.clone(); o.y += 1.4; let best = 1e9, bx = 0, bz = 0; for (let i = 0; i < 32; i++) { const a = i / 32 * Math.PI * 2, d = o.clone().set(Math.sin(a), 0, Math.cos(a)), h = ctx.destruction.raycast(o, d, 80); if (h && h.kind !== 'ground' && Math.abs(h.normal.y) < .3 && h.distance < best) { best = h.distance; bx = h.point.x + h.normal.x * .9; bz = h.point.z + h.normal.z * .9; L.yaw = Math.atan2(-h.normal.x, -h.normal.z); } } if (best < 1e8) lab.warp([bx, ctx.destruction.groundHeight(bx, bz), bz], L.yaw, -.05); return [best, bx, bz]; },
    keys(on: string[]) { for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'Space', 'KeyE']) game.key(k, on.includes(k)); }, pose: (n: 'idle' | 'cast' | 'hold' | 'slam' | 'raise' | 'rewind', w?: number) => p.pose(n, w), boom(x: number, z: number, s = 1) { ctx.bus.emit('explosion', { pos: [x, 1, z], radius: 6, strength: s }); ctx.bus.emit('shake', { pos: [x, 1, z], amount: s, duration: .9 }); } };
  (window as unknown as { __lab: typeof lab }).__lab = lab; lab.warp([0, 0, 0], 0);
}
