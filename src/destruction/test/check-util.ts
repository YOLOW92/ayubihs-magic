import { REST } from '../defs';
import { obbExt } from '../sim/math';
import { FROZEN, INTACT, type State } from '../sim/state';
/** 静止的体必须一路挨到地面（按包围盒放宽 8 厘米连通） */
export function floating(s: State): number[] {
  const B: number[][] = [], id: number[] = [], g = 0.08; const P = new Float64Array(7), E = new Float64Array(3);
  for (let b = 0; b < s.nb; b++) if (s.alive[b] && s.fade[b] === Infinity && s.bst[b] === FROZEN) for (const p of s.parts[b]) { s.partPose(p, P); obbExt(E, P, 3, s.half[p * 3], s.half[p * 3 + 1], s.half[p * 3 + 2]); B.push([P[0] - E[0], P[1] - E[1], P[2] - E[2], P[0] + E[0], P[1] + E[1], P[2] + E[2]]); id.push(b); }
  for (let p = 0; p < s.nParts; p++) if (s.owner[p] === REST && s.st[p] === INTACT) { const i = p * 7; obbExt(E, s.rest, i + 3, s.half[p * 3], s.half[p * 3 + 1], s.half[p * 3 + 2]); B.push([s.rest[i] - E[0], s.rest[i + 1] - E[1], s.rest[i + 2] - E[2], s.rest[i] + E[0], s.rest[i + 1] + E[1], s.rest[i + 2] + E[2]]); id.push(-1 - p); }
  const seen = new Uint8Array(B.length), bodySeen = new Set<number>(), Q: number[] = []; const hit = (i: number) => { if (seen[i]) return; seen[i] = 1; Q.push(i); if (id[i] >= 0 && !bodySeen.has(id[i])) { bodySeen.add(id[i]); for (let k = 0; k < B.length; k++) if (id[k] === id[i]) hit(k); } };
  B.forEach((b, i) => { if (b[1] < g + 0.02) hit(i); }); while (Q.length) { const a = B[Q.pop()!]; for (let k = 0; k < B.length; k++) if (!seen[k]) { const b = B[k]; if (a[0] < b[3] + g && a[3] > b[0] - g && a[1] < b[4] + g && a[4] > b[1] - g && a[2] < b[5] + g && a[5] > b[2] - g) hit(k); } }
  const F = new Set<number>(); seen.forEach((v, i) => { if (!v) F.add(id[i]); }); for (const b of [...F].slice(0, 4)) if (b >= 0) { const p = s.parts[b][0]; console.log('   悬空体', b, '件', s.parts[b].length, 'kind', s.kind[p], 'mass', s.mass[p] | 0, 'half', [...s.half.subarray(p * 3, p * 3 + 3)].map(v => v.toFixed(2)).join(), 'pos', [...s.pose.subarray(b * 7, b * 7 + 3)].map(v => v.toFixed(2)).join(), 'q', [...s.pose.subarray(b * 7 + 3, b * 7 + 7)].map(v => v.toFixed(2)).join(), '生', s.born[b].toFixed(1)); } return [...F];
}
