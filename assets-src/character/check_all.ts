// 拼装自检：CK=all hero.sh check cost | wind | hand
//   cost  站、冲刺、绕圈跑施法、跳、反复近处爆炸，每帧毫秒的 20 分位、中位、99 分位（和返工前的代码交替跑着比）
//   wind  侧风、被推时身子往哪边歪：头相对胯往上风还是下风
import { ctx, p, dbg, run, keysOnly, press, pct } from './check';
const MODE = process.argv[2], hz = 1 / 60;
if (MODE === 'cost') {
  const ms: number[] = [], out: string[] = [], one = (n: string, k: number, f?: (i: number) => void) => { ms.length = 0; for (let i = 0; i < k; i++) { f?.(i); ctx.time.dt = ctx.time.realDt = hz; ctx.time.now += hz; ctx.time.real += hz; ctx.time.frame++; const a = performance.now(); p.update!(ctx, hz); ms.push(performance.now() - a); press.clear(); } out.push(`${n} ${pct(ms, .2).toFixed(3)}/${pct(ms, .5).toFixed(3)}/${pct(ms, .99).toFixed(2)}`); };
  const boom = (i: number, d: number) => ctx.bus.emit('explosion', { pos: [p.pos.x + Math.cos(i) * d, .7, p.pos.z + Math.sin(i) * d], radius: 6, strength: 1 });
  p.warp([0, 0, 0], Math.PI); run(3); one('站', 1500); keysOnly('KeyW', 'ShiftLeft'); run(1); one('冲刺', 1500); one('绕圈跑施法', 1500, i => { p.yaw += .03; if (i % 70 === 5) p.pose((['cast', 'slam', 'hold'] as const)[(i / 70 | 0) % 3]); }); p.pose('idle'); keysOnly('KeyW'); one('连跳', 1200, i => { if (i % 60 === 0) press.add('Space'); }); keysOnly(); run(2); one('反复挨炸', 1800, i => { if (i % 180 === 0) boom(i, i % 360 ? 2.6 : 1.2); }); console.log(out.join(' | ')); process.exit();
}
if (MODE === 'wind') {
  const P = dbg.rig.P, id = dbg.rig.id, head = () => [P[id.head * 3] - P[id.hips * 3], P[id.head * 3 + 2] - P[id.hips * 3 + 2]], cm = (v: number) => (v * 100).toFixed(1);
  for (const [n, x, z] of [['左侧风', 1, 0], ['右侧风', -1, 0], ['迎面', 0, -1], ['背后', 0, 1]] as const) { ctx.bus.emit('reset', {}); p.warp([0, 0, 0], Math.PI); keysOnly(); run(2); const a = head(); const g = (dbg as never as { react: unknown }).react as unknown as { gust: (x: number, y: number, z: number, o: Float32Array) => void }, old = g.gust; g.gust = (_x, _y, _z, o) => { o[0] = x * 12; o[1] = 0; o[2] = z * 12; }; run(2.5); const b = head(); g.gust = old; console.log(n, '风往', x, z, '吹；头相对胯挪了', cm(b[0] - a[0]), cm(b[1] - a[1]), '厘米', (b[0] - a[0]) * x + (b[1] - a[1]) * z < 0 ? '顶着风' : '顺着风'); }
  for (const [n, a] of [['从左炸', 0], ['从右炸', 180]] as const) { ctx.bus.emit('reset', {}); p.warp([0, 0, 0], Math.PI); run(2); const s = head(), r = a * Math.PI / 180; ctx.bus.emit('explosion', { pos: [Math.cos(r) * 3, 1, Math.sin(r) * 3], radius: 6, strength: 1 }); let m = 0; run(.5, () => { const h = head(); const d = (h[0] - s[0]) * -Math.cos(r); if (Math.abs(d) > Math.abs(m)) m = d; }); console.log(n, '头往背离爆心的方向最多', cm(m), '厘米'); }
  process.exit();
}
