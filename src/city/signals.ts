// 信号灯相位。涩谷是全向步行：两个车行相位之后，所有人行灯一起绿。按 now 求值，停电就灭
import type { Ctx } from '../core/contracts';
import type { Placed } from './props';
export const CYCLE = 84;
export type Lamp = 'green' | 'yellow' | 'red';
/** phase 0 = 东西向车流，1 = 南北向 */
export function vehicle(phase: number, now: number): Lamp { const t = ((now + 55 + CYCLE * 100) % CYCLE), s = phase ? 27 : 0, u = t - s; return u >= 0 && u < 21 ? 'green' : u >= 21 && u < 24 ? 'yellow' : 'red'; }
/** 人行灯：54 到 76 秒绿，之后闪 5 秒 */
export function walk(now: number): 'green' | 'flash' | 'red' { const t = (now + 55 + CYCLE * 100) % CYCLE; return t >= 54 && t < 76 ? 'green' : t >= 76 && t < 81 ? 'flash' : 'red'; }
export function createSignals(_ctx: Ctx, _placed: Placed[]) { return { update(_: Ctx) {} }; }
