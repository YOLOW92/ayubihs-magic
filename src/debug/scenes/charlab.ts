// 角色调试：?scene=charlab。__lab.view(角度, 距离, 高, 看点高, 视野) 跟拍机位（0=正后方，90=右侧），__lab.free() 还给游戏镜头。
import type { Ctx, V3 } from '../../core/contracts';
import type { Game } from '../../main';
export default async function (ctx: Ctx, game: Game) {
  const L = { a: 0, d: 3.3, h: 1.3, y: 1.05, f: 34, on: false, yaw: 0 }, p = ctx.player, up = p.update!.bind(p);
  p.update = (c, dt) => { up(c, dt); if (L.on) { const a = L.yaw + L.a * Math.PI / 180, x = p.pos.x + Math.sin(a) * L.d, z = p.pos.z + Math.cos(a) * L.d; game.cam = { pos: [x, p.pos.y + L.h, z], look: [p.pos.x, p.pos.y + L.y, p.pos.z], fov: L.f }; } };
  const lab = { view(a: number, d = 3.3, h = 1.3, y = 1.05, f = 34) { Object.assign(L, { a, d, h, y, f, on: true }); }, free() { L.on = false; game.cam = null; }, warp(q: V3 = [0, 0, 0], yaw = 0, pitch = -.06) { (p as unknown as { warp(a: V3, y: number, p: number): void }).warp(q, yaw, pitch); L.yaw = yaw; },
    keys(on: string[]) { for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'Space', 'KeyE']) game.key(k, on.includes(k)); }, pose: (n: 'idle' | 'cast' | 'hold' | 'slam' | 'raise' | 'rewind', w?: number) => p.pose(n, w), boom(x: number, z: number, s = 1) { ctx.bus.emit('explosion', { pos: [x, 1, z], radius: 6, strength: s }); ctx.bus.emit('shake', { pos: [x, 1, z], amount: s, duration: .9 }); } };
  (window as unknown as { __lab: typeof lab }).__lab = lab; lab.warp([0, 0, 0], 0);
}
