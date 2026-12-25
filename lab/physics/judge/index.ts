// 裁判用的登记表：所有路线放进同一个包，同一套命令。
import type { Engine } from '../core/flat';
import { rapier, rapierFlat, reference } from '../engines/rapier';
import { custom } from '../custom/engine';
import { rapierSrc } from '../engines/rapier-src';
import { jolt, joltSt } from '../jolt/flat';
import { islands } from '../islands/engine';
import { tuneNpm, tuneAll } from '../tune/engines';
export const engines: Engine[] = [rapier, rapierFlat, reference, custom, rapierSrc, jolt, joltSt, islands, tuneNpm, tuneAll];
export const engine = (n: string) => { const e = engines.find(q => q.name === n); if (!e) throw new Error(`没有引擎 ${n}`); return e; };
