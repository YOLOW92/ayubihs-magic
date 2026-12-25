// 站前广场：把 plan.json 里 g=plaza 的件交给破坏模块。没有每帧的活：灯归 lamps.ts，水洼和地上的光已经画进地面补丁
import type { Ctx, V3 } from '../core/contracts';
import { groundY } from '../city/ground';
import type planJson from './plan.json';
export interface PlazaItem { a: string; p: V3; yaw: number; id: number }
export function create(ctx: Ctx, plan: typeof planJson) {
  const items: PlazaItem[] = [];
  return {
    /** 摆好的件和破坏模块编号，灯和声音按它找 */
    items,
    async init(): Promise<void> {
      await Promise.all(plan.place.filter(q => q.g === 'plaza').map(async q => {
        // 地铁口跨在洞上，用规格里的高度；别的落在真实地面上
        const [x, y, z] = q.p, p: V3 = [x, q.a === 'st_subway' ? y : groundY(x, z), z], id = await ctx.destruction.spawn(q.a.startsWith('st_') ? '../station/' + q.a : q.a, p, q.yaw); items.push({ a: q.a, p, yaw: q.yaw, id });
      }));
    },
    update(): void { /* 全部是破坏模块的构件，没被碰时一点不占 */ },
  };
}
