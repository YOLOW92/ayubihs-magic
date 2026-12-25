// node lab/threads/core/test.ts：预算表、对齐、抢活。没有浏览器也能跑
import { budget } from './budget.ts'; import { table, send, claim, done, JOB } from './shared.ts';
const ok = (n: string, x: boolean) => { console.log((x ? '过 ' : '没过 ') + n); if (!x) process.exitCode = 1; };
for (const hc of [2, 4, 6, 8, 12, 16, 32]) { const b = budget(hc, true), n = budget(hc, false); console.log(hc, '核', b.physics, b.calc, b.load, '| 没有共享内存', n.physics, n.calc, n.load); ok('没有共享内存就退回现在的样子', n.physics === 1 && n.calc === 0); ok('常驻线程不超过逻辑核', hc < 6 ? b.physics === 1 && b.calc === 0 : 2 + b.physics + b.calc <= hc); }
ok('网址能强制', JSON.stringify(budget(16, true, '3,1,2')) === '{"hc":16,"sab":true,"physics":3,"calc":1,"load":2}');
const T = table([['ctl', Int32Array, 3], ['pose', Float64Array, 5], ['b', Uint8Array, 1], ['f', Float32Array, 7]]), U = table([['ctl', Int32Array, 3], ['pose', Float64Array, 5], ['b', Uint8Array, 1], ['f', Float32Array, 7]], T.sab);
ok('每列 64 字节对齐', [T.ctl, T.pose, T.b, T.f].every(a => a.byteOffset % 64 === 0)); T.f[6] = 2.5; ok('两边是同一块内存', U.f[6] === 2.5); send(T.ctl, 0); ok('只有一个人抢得到', claim(U.ctl, 0) && !claim(T.ctl, 0)); done(U.ctl, 0); ok('收得到', Atomics.load(T.ctl, 0) === JOB.DONE);
