// 预热那段代码在各资产上会不会出错
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { readdirSync, readFileSync } from 'node:fs';
import { toDef } from '../asset';
import { K } from '../defs';
import { warmUp } from '../sim/warm';
await RAPIER.init(); for (const f of readdirSync('city').filter((f: string) => f.endsWith('.json'))) { const j = JSON.parse(readFileSync('city/' + f, 'utf8')); if (!j.protos) continue; const d = toDef(j); if (!d.protos.some(p => p.kind === K.column)) continue; const t = performance.now(); try { warmUp(RAPIER, d); console.log(f, (performance.now() - t).toFixed(0), 'ms'); } catch (e) { console.log(f, (e as Error).stack); } }
