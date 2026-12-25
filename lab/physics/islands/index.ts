// 只装本方案和现状的引擎表：打包时顶替 ../engines/index.ts，不受别人半成品影响。
import type { Engine } from '../core/flat';
import { rapier, rapierFlat, reference } from '../engines/rapier';
import { islands } from './engine';
import { rapierUnmap } from './unmap';
export const engines: Engine[] = [rapier, rapierFlat, reference, islands, rapierUnmap];
export const engine = (n: string) => { const e = engines.find(q => q.name === n); if (!e) throw new Error(`没有引擎 ${n}，有：${engines.map(q => q.name).join(' ')}`); return e; };
