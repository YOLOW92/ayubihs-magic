// 查悬空：停下那一刻靠着谁，后来那个支撑怎么了
import { make, run, cut } from './harness';
import { FROZEN, ACTIVE } from '../sim/state';
import { floating } from './check-util';
const sim = await make(), s = sim.s, sup = new Map<number, string[]>(), orig = s.setBst.bind(s), log = new Map<number, string[]>(); const L = (b: number, m: string) => { if (!log.has(b)) log.set(b, []); log.get(b)!.push(`${s.t.toFixed(2)}${m}`); };
s.setBst = (b: number, st: number, q = false) => { if (st === FROZEN && s.bst[b] === ACTIVE) { const o: string[] = []; const r = s.rb[b]; if (r) for (let i = 0; i < r.numColliders(); i++) s.world.contactPairsWith(r.collider(i), c => { const p = s.colPart.get(c.handle); let n = 0; s.world.contactPair(r.collider(i), c, m => { n += m.numContacts(); }); if (n) o.push(p === undefined ? '地' : s.owner[p] < 0 ? '楼' + p : `体${s.owner[p]}${s.bst[s.owner[p]] === FROZEN ? '停' : '动'}y${s.pose[s.owner[p] * 7 + 1].toFixed(2)}`); }); sup.set(b, o); L(b, '停'); } else if (st === ACTIVE && s.bst[b] === FROZEN) L(b, '醒'); orig(b, st, q); };
const ok = s.kill.bind(s); s.kill = (b: number) => { L(b, '死'); ok(b); }; const of = s.startFade.bind(s); s.startFade = (b: number) => { L(b, '淡'); of(b); };
run(sim, 0.5); cut(sim, (_x, z, f) => f === 0 && z > 0); run(sim, 15);
for (const b of floating(s).slice(0, 8)) { console.log('悬空', b, 'y', s.pose[b * 7 + 1].toFixed(2), '历史', log.get(b)?.slice(-5).join(' '), '| 停时靠着', sup.get(b)?.join(' ')); for (const o of sup.get(b) ?? []) { const m = /体(\d+)/.exec(o); if (m) console.log('     ', o, '→ 活', s.alive[+m[1]], 'bst', s.bst[+m[1]], '件', s.parts[+m[1]]?.length, 'y', s.pose[+m[1] * 7 + 1].toFixed(2), '历史', log.get(+m[1])?.slice(-6).join(' ')); } }
