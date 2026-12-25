// 车站总装：站台、站房、广场、电车、灯、声音。网址带 station=1 才读到这里；街区的让位在 clear.ts，由 src/city 调。
// 坐标都在 plan.json，规格在 docs/STATION.md。
import type { Ctx, System } from '../core/contracts';
import * as hall from './hall';
import * as lamps from './lamps';
import * as platform from './platform';
import * as plaza from './plaza';
import * as sound from './sound';
import * as train from './train';
import plan from './plan.json';
export function create(ctx: Ctx): System {
  const T = train.create(ctx, plan as unknown as train.Plan), V = platform.create(ctx, plan as unknown as platform.Plan, () => T), H = hall.create(ctx, plan), Z = plaza.create(ctx, plan), L = lamps.create(ctx, plan as unknown as lamps.Plan, T), S = sound.create(ctx, T); let ms = 0;
  return {
    name: 'station',
    async init() { await Promise.all([V.init(), H.init(), Z.init()]); /* 电车要先有桥：它会记下轨道件 */ await T.init(); await L.init(); await S.init(); },
    update() { const a = performance.now(); T.update(); V.update(); H.update(); Z.update(); L.update(); S.update(); ms = ms * 0.95 + (performance.now() - a) * 0.05; },
    stats() { const s = T.state; return { ms: +ms.toFixed(3), lamps: L.count, s: +s.s.toFixed(2), v: +s.v.toFixed(2), door: +s.door.toFixed(2), arr: +s.arr.toFixed(2), dep: +s.dep.toFixed(2), why: s.why, live: +s.live, wreck: +s.wreck, dark: +s.dark }; },
  };
}
