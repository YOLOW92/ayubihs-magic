// 找突然很慢的那几步慢在哪
declare const process: { argv: string[]; cpuUsage(): { user: number; system: number } };
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { warmUp } from '../sim/warm';
import { toDef } from '../asset';
import { make, real, run, cut } from './harness';
const cpu = () => { const c = process.cpuUsage(); return (c.user + c.system) / 1000; };
await RAPIER.init(); { const t = cpu(); warmUp(RAPIER, toDef(real()!)); console.log('预热', (cpu() - t).toFixed(0), 'ms'); }
const sim = await make(), s = sim.s; const wake = s.wakeCells.bind(s); let tk = 0; s.wakeCells = () => { const t = cpu(), more = wake(); tk = cpu() - t; return more; }; const orig = s.world.step.bind(s.world), of = s.flush.bind(s); let tw = 0, tf = 0, nf = 0; s.world.step = ((q: never) => { const t = cpu(); orig(q); tw = cpu() - t; }) as never; s.flush = () => { nf = s.dirtyParts.length; const t = cpu(); of(); tf = cpu() - t; };
for (let r = 0; r < 3; r++) {
  run(sim, 0.5); const t0 = s.t; cut(sim, (_x, z, f) => f === 0 && (r % 2 ? z > 0 : true));
  for (let i = 0; i < 240; i++) { const n0 = s.act.length, t = cpu(); sim.advance(1 / 60); const c = cpu() - t; const q = sim.snapshot(); sim.give(q.buf); if (c > 25) console.log(r, 'i', i, 'cpu', c.toFixed(1), 'world', tw.toFixed(1), 'flush', tf.toFixed(1), '醒层', tk.toFixed(1), 'dirty', nf, 'act', n0, '->', s.act.length, 'cols', s.world.colliders.len()); }
  while (s.t > t0 - 0.1) { sim.rewindTo(s.t - 0.06); sim.give(sim.snapshot().buf); }
}
