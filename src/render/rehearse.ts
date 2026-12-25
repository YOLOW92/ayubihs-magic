// 加载收尾时把九个法术连着空放一遍再重来：没跑过的函数要现场编译，新的灯影、贴花、缓冲要现场开，都挤在玩家第一次出手那一刻就是一顿。
// 真按键真出手，走的就是玩家那条路。自己带 warm() 的法术已经在塌楼排练里放过，跳过。放的时候人被加载画面挡着；放完重置，人站回原处。
import type { Ctx, Player, V3 } from '../core/contracts';
/** 每个法术按住几帧（一帧三十分之一秒），出手后再等几帧 */
const PLAN: [number, number][] = [[2, 8], [2, 8], [16, 12], [2, 8], [14, 8], [12, 8], [14, 12], [12, 10], [16, 34]];
export async function rehearseSpells(ctx: Ctx, step: (n: number, dt: number) => Promise<void>) {
  const I = ctx.input, P = ctx.player as Player & { warp?(p: V3, yaw: number, pitch: number): void }, home: V3 = [P.pos.x, P.pos.y, P.pos.z], yaw = P.yaw, pitch = P.pitch, on = P.enabled, D = 1 / 30;
  P.enabled = true;
  try {
    for (let i = 0; i < PLAN.length; i++) { if ((ctx.spells?.list[i] as { warm?: unknown } | undefined)?.warm) continue; const k = `Digit${i + 1}`; I.inject({ key: k, down: true }); await step(1, D); I.inject({ key: k, down: false }); I.inject({ mouse: 'left', down: true }); await step(PLAN[i][0], D); I.inject({ mouse: 'left', down: false }); await step(PLAN[i][1], D); }
    I.inject({ key: 'Digit1', down: true }); await step(1, D); I.inject({ key: 'Digit1', down: false });
  } finally { P.enabled = on; ctx.destruction.reset(); ctx.bus.emit('reset', {}); await step(3, 1 / 60); P.warp?.(home, yaw, pitch); }
}
