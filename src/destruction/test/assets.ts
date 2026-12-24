// 每件真资产：摆上不动能站住；唤醒后静置不乱跳；炸一下不出错；倒回去归位
declare const process: { argv: string[] };
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { readdirSync, readFileSync } from 'node:fs';
import { toDef } from '../asset';
import { HIDDEN, K, REST } from '../defs';
import { Sim } from '../sim/sim';
import { ACTIVE, FROZEN, GONE } from '../sim/state';
import { supportReport } from '../sim/structure';
await RAPIER.init(); const only = process.argv[2];
for (const f of readdirSync('city').filter((f: string) => f.endsWith('.json') && (!only || f.startsWith(only)))) {
  const j = JSON.parse(readFileSync('city/' + f, 'utf8')); if (!j.protos) continue; const def = toDef(j), sim = new Sim(RAPIER, 1400, 7), s = sim.s; let err = '';
  try {
    sim.push({ c: 'asset', id: 0, def }); sim.push({ c: 'spawn', asset: 0, id: 0, base: 0, pos: [0, 0, 0], yaw: 0.4, fixed: false }); sim.start(0); const go = (n: number) => { for (let i = 0; i < n; i++) { sim.advance(1 / 60); sim.give(sim.snapshot().buf); } }; go(30);
    const b = s.blds[0], y0 = s.pose[1]; let info = b.car ? `动体 ${s.nAlive}` : `静止 楼层柱 ${b.storeys.map(q => q.cols.length).join('/')} 最远支撑 ${supportReport(s, b)}`;
    if (b.car) { for (let k = 0; k < s.nb; k++) if (s.alive[k]) s.setBst(k, ACTIVE); let vm = 0; for (let i = 0; i < 120; i++) { go(1); if (i > 5) for (let k = 0; k < s.nb; k++) if (s.alive[k]) vm = Math.max(vm, Math.hypot(...s.lv.subarray(k * 3, k * 3 + 3))); } info += ` 唤醒后最大速度 ${vm.toFixed(2)} 沉降 ${((y0 - s.pose[1]) * 1000).toFixed(0)}mm 又睡 ${s.act.length === 0} 剩块 ${s.parts[0]?.length}/${b.nP}`; }
    else { b.dirty = true; go(60); let gone = 0; for (let p = 0; p < b.nP; p++) if (s.owner[p] !== REST) gone++; info += ` 自己掉了 ${gone}`; }
    const t0 = s.t; sim.push({ c: 'damage', q: { shape: 'sphere', pos: [b.max[0] * 0.9, Math.min(3, b.max[1] * 0.5), b.max[2]], radius: 4, amount: 3, kind: 'blast', impulse: 14 } }); go(150); let off = 0, broke = 0; for (let p = 0; p < b.nP; p++) { if (s.owner[p] === HIDDEN || s.st[p] === GONE) broke++; else if (s.owner[p] !== REST) off++; } info += ` | 炸后 碎 ${broke} 脱落 ${off} 体 ${s.nAlive}`; while (s.t > t0 - 0.1) sim.rewindTo(s.t - 0.05); go(30); let d = 0; for (let p = 0; p < b.nP; p++) if (s.st[p] === GONE || s.owner[p] === HIDDEN) d++; info += ` | 倒回 缺 ${d} 体 ${s.nAlive}`; err = info; void K; void FROZEN;
  } catch (e) { err = '出错 ' + (e as Error).stack?.slice(0, 300); }
  console.log(f.replace('.json', '').padEnd(16), err);
}
