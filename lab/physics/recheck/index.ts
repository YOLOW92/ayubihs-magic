// 复测用的登记表：除了 tune（它要打过补丁的 src，另打一份），全部方案同在一个包里。
import type { Engine } from '../core/flat';
import { rapier, rapierFlat, reference } from '../engines/rapier';
import { rapierSrc } from '../engines/rapier-src';
import { custom } from '../custom/engine';
import { jolt, joltSt } from '../jolt/flat';
import { islands } from '../islands/engine';
import { rapierUnmap } from '../islands/unmap';
export const engines: Engine[] = [rapier, rapierFlat, reference, rapierUnmap, islands, jolt, joltSt, rapierSrc, custom];
export const engine = (n: string) => { const e = engines.find(q => q.name === n); if (!e) throw new Error(`没有引擎 ${n}，有：${engines.map(q => q.name).join(' ')}`); return e; };
