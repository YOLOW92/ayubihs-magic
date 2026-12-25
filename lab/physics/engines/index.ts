// 新方案在这里登记一行就能进擂台。
import type { Engine } from '../core/flat';
import { rapier, rapierFlat, reference } from './rapier';
import { custom } from '../custom/engine';
import { rapierSrc } from './rapier-src';
import { game } from './game';
export const engines: Engine[] = [rapier, rapierFlat, reference, custom, rapierSrc, game];
export const engine = (n: string) => { const e = engines.find(q => q.name === n); if (!e) throw new Error(`没有引擎 ${n}，有：${engines.map(q => q.name).join(' ')}`); return e; };
