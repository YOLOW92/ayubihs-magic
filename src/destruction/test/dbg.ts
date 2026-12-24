import { make, run } from './harness';
const sim = await make(), s = sim.s, b = s.blds[0]; run(sim, 0.5); const st = (n: string) => { let gone = 0, off = 0; const m = s.owner[b.base]; for (let p = b.base; p < b.base + b.nP; p++) { if (s.st[p]) gone++; else if (s.owner[p] !== m) off++; } console.log(n, s.t.toFixed(2), '碎', gone, '脱落', off, '动', s.act.length, 'bst', s.bst[Math.max(0, m)]); };
st('前'); sim.push({ c: 'damage', q: { shape: 'sphere', pos: [0, 0.5, 0], radius: 9, amount: 1, kind: 'frost', impulse: 0 } }); run(sim, 0.1); st('霜'); run(sim, 3); st('三秒后');
