// 物理一步里各段占多少：solve [half|all]，要用 GROUND=1 才和真街区一样（height.bin、colliders.json 要在云机器上）
declare const process: { argv: string[]; env: Record<string, string | undefined> };
import { cut, make, run } from './harness';
import { K } from '../defs';
import { mix } from '../sim/state';
const m = process.argv[2] ?? 'half'; for (let r = 0; r < 2; r++) {
  const sim = await make(), s = sim.s, w = s.world, S = { step: 0, 粗检: 0, 细检: 0, 解算: 0, 装配: 0, 求解: 0, ccd: 0, 岛: 0, 外面: 0 }; let line = ''; w.profilerEnabled = true; const E = process.env, H = +(E.H ?? 60); if (E.B) s.budget = +E.B; if (E.MIX) mix.v = +E.MIX; run(sim, 0.4); cut(sim, (_x, z, f) => f === 0 && (m === 'all' || z > 0)); let n = 0, tot = 0;
  for (let i = 0; i < 6 * H; i++) { const c = sim.advance(1 / H); sim.give(sim.snapshot().buf); tot += c; n++; const st = w.timingStep(); S.step += st; S.粗检 += w.timingBroadPhase(); S.细检 += w.timingNarrowPhase(); S.解算 += w.timingSolver(); S.装配 += w.timingVelocityAssembly(); S.求解 += w.timingVelocityResolution(); S.ccd += w.timingCcd(); S.岛 += w.timingIslandConstruction(); S.外面 += sim.last - st;
    if (i % (H / 2) === H / 2 - 1) { let single = 0, big = 0, cols = 0, fro = 0, frc = 0; for (const b of s.act) { if (s.parts[b].length > 1) big++; else single++; for (const p of s.parts[b]) if (s.col[p]) cols++; } for (let b = 0; b < s.nb; b++) if (s.alive[b] && s.bst[b] === 2) { fro++; if (s.solid[b]) frc++; } let st0 = 0; for (let p = 0; p < s.nParts; p++) if (s.colOwner[p] === -1) st0++; let pairs = 0; w.contactPairsWith; line += `\n   ${s.t.toFixed(1)}s ${c.toFixed(1)}ms 动${s.act.length}(大块${big} 单${single} 碰撞体${cols}) 停${fro}/实${frc} 静止构件${st0} 刚体${w.bodies.len()} 碰撞体${w.colliders.len()} 每步均${(tot / n).toFixed(1)}`; void pairs; tot = n = 0; } }
  console.log(r ? '第二次' : '第一次', Object.entries(S).map(([k, v]) => k + ' ' + v.toFixed(0)).join('  '), line); void K;
}
