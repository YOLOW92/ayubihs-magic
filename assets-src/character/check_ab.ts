// 同一套动作（跑、施法、倒流、松手、站着）量每帧耗时，录带开和关各跑一遍对比：CK=ab HERO=tape hero.sh check ab
import { ctx, p, run, keysOnly, pct } from './check';
if (process.argv[2] === 'ab') {
  const ms: number[] = [], one = (dt: number, rw = false) => { ctx.time.dt = rw ? -dt : dt; ctx.time.realDt = dt; ctx.time.now += rw ? -dt : dt; ctx.time.real += dt; ctx.time.frame++; const a = performance.now(); p.update!(ctx, ctx.time.dt); ms.push(performance.now() - a); }, say = (n: string) => { console.log((process.env.HERO ?? '老').padEnd(6), n.padEnd(8), `中位 ${pct(ms, .5).toFixed(3)} 20分位 ${pct(ms, .2).toFixed(3)} 99分位 ${pct(ms, .99).toFixed(3)} 毫秒`); ms.length = 0; };
  run(2); for (let i = 0; i < 1200; i++) one(1 / 60); say('站着'); keysOnly('KeyW', 'ShiftLeft'); for (let i = 0; i < 1200; i++) { if (i % 90 === 0) p.pose('cast'); one(1 / 60); } say('跑着施法'); keysOnly(); for (let i = 0; i < 60; i++) one(1 / 60); ms.length = 0;
  ctx.time.rewinding = true; ctx.bus.emit('rewind', { active: true }); for (let i = 0; i < 600; i++) one(1 / 60, true); ctx.time.rewinding = false; ctx.bus.emit('rewind', { active: false }); say('倒流'); for (let i = 0; i < 1200; i++) one(1 / 60); say('倒流后站着'); process.exit();
}
