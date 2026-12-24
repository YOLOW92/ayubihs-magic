declare const process: { argv: string[] };
import { make, run, cut, report, evs } from './harness';
import { REST } from '../defs';
const sim = await make(); let s = sim.s; run(sim, 0.1); cut(sim, (_x, z, f) => f === 0 && z > 0);
for (let i = 0; i < 40; i++) {
  run(sim, 0.05); let b = -1; for (let k = 0; k < s.nb; k++) if (s.alive[k] && s.parts[k].length > 40) b = k; if (b < 0) { console.log(s.t.toFixed(2), 'none'); continue; }
  const F: string[] = []; if (s.rb[b]) for (let c = 0; c < s.rb[b]!.numColliders(); c++) s.world.contactPairsWith(s.rb[b]!.collider(c), o => { const p = s.colPart.get(o.handle), q = s.colPart.get(s.rb[b]!.collider(c).handle)!; if (p === undefined) { F.push('G'); return; } let im = 0, dd = 9; s.world.contactPair(s.rb[b]!.collider(c), o, m => { for (let k = 0; k < m.numContacts(); k++) { im += m.contactImpulse(k); dd = Math.min(dd, m.contactDist(k)); } }); if (im > 0) F.push(`${s.blds[0].def.pieces[(p - 0) * 9 + 8]}k${s.kind[p]}${s.owner[p] === REST ? 'S' : 'D'}~k${s.kind[q]}:${(im * 60 / 1000).toFixed(0)}kN d${(dd * 1000).toFixed(0)}`); });
  console.log(s.t.toFixed(2), 'n', s.parts[b].length, 'p', [...s.pose.subarray(b * 7, b * 7 + 7)].map(v => +v.toFixed(3)).join(' '), 'v', [...s.lv.subarray(b * 3, b * 3 + 3), ...s.av.subarray(b * 3, b * 3 + 3)].map(v => +v.toFixed(2)).join(' '), 'pm', s.pmass[b] | 0, F.length, F.slice(0, 8).join(' | '));
}
