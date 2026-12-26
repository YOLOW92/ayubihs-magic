// 主角在大楼里走不走得通：一层一层爬楼梯上到顶，再把每个门洞正反各穿一次。走不过去就退出码 1。
//   A=tower_a ON=bld src/destruction/test/run.sh walk        ENVS="V=1" 把堵住的门洞和停下的地方都列出来
import * as THREE from 'three';
import { toDef, normalize, type Loaded } from '../asset';
import { Query } from '../query';
import { pmul, qrot } from '../sim/math';
import { View } from '../view';
import { real } from './harness';
declare const process: { env: Record<string, string | undefined>; exit(n: number): never };
const a = real()!, geo = new Map<string, THREE.BufferGeometry>(), cube = (h: number[]) => normalize(new THREE.BoxGeometry(2 * h[0], 2 * h[1], 2 * h[2])); for (const p of Object.values(a.protos)) { geo.set(p.mesh, cube(p.half)); for (const c of p.chunks) geo.set(c.mesh, cube(c.half)); }
const v = new View(new THREE.Scene(), new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial(), new THREE.PerspectiveCamera()), q = new Query(v), n = v.add({ json: a, def: toDef(a), geo } as Loaded, 0, [0, 0, 0], 0.6, false); q.index(n);
const R = 0.3, H = 1.7, M = new THREE.Vector3(), W = new THREE.Vector3(), T = new Float64Array(7);
/** 第 i 件坐标里的一点在世界哪儿 */
const at = (i: number, x: number, y: number, z: number) => { pmul(T, 0, v.rest, (n.base + i) * 7, [x, y, z, 0, 0, 0, 1], 0); return new THREE.Vector3(T[0], T[1], T[2]); };
/** 朝 to 走，到了（水平三十厘米内）返回 true。每帧 7 厘米，和游戏里跑步差不多 */
const go = (p: THREE.Vector3, to: THREE.Vector3, near = 0.3) => { for (let k = 0; k < 400; k++) { const x = to.x - p.x, z = to.z - p.z, d = Math.hypot(x, z); if (d < near) return true; const s = Math.min(0.07, d) / d; q.move(p, M.set(x * s, -0.05, z * s), R, H); } return false; };
const J = a.pieces, S = (i: number) => a.protos[J[i].p].solid!, floors = J.map((p, i) => ({ f: p.floor % 100, p: p.p, i })), doors = floors.filter(d => /^core_d/.test(d.p)).sort((x, y) => x.f - y.f), steps = floors.filter(d => /^stair/.test(d.p)); let bad = 0;
const say = (ok: boolean, s: string) => { if (!ok) bad++; console.log((ok ? '通过：' : '不过：') + s); };
// 爬楼：从一层楼梯间里一路走到顶层门外（tower_c 一层的楼梯门开在店铺后墙背后，从店里进不去，要先打穿那面墙）
{ const c0 = S(doors[0].i)[1], p = at(doors[0].i, c0[0], 0, -0.7); p.y = 0.3; for (let k = 0; k < 40; k++) q.move(p, M.set(0, -0.05, 0), R, H); let top = 0; const y0 = p.y;
  for (const d of doors) { const c = S(d.i)[1]; if (!go(p, at(d.i, c[0], 0, -0.7))) { console.log(`第 ${d.f + 1} 层楼梯门进不去，停在离门 ${p.distanceTo(at(d.i, c[0], 0, 0)).toFixed(2)} 米`); break; } const s = steps.find(e => e.f === d.f); if (!s) { top = d.f; break; } const L = S(s.i), m = (L.length - 1) / 2; let ok = true;
    for (let i = 0; i < m && ok; i++) ok = go(p, at(s.i, L[i][0], 0, L[i][2]), 0.12); const e = L[m - 1], g = L[m]; ok = ok && go(p, at(s.i, e[0], 0, e[2] - e[5] - 0.5)) && go(p, at(s.i, g[0], 0, g[2] - g[5] - 0.5)); for (let i = m; i < 2 * m && ok; i++) ok = go(p, at(s.i, L[i][0], 0, L[i][2]), 0.12); ok = ok && go(p, at(s.i, L[2 * m][0], 0, L[2 * m][2]), 0.3);
    const nx = doors.find(e => e.f === d.f + 1)!, o = nx && go(p, at(nx.i, c[0], 0, 0), 0.1), want = v.rest[(n.base + nx.i) * 7 + 1] - v.half[(n.base + nx.i) * 3 + 1]; if (!ok || !o || Math.abs(p.y - want) > 0.25) { console.log(`第 ${d.f + 1} 层往上：${ok ? '' : '梯段走不完 '}${o ? '' : '出不了门 '}脚下 ${p.y.toFixed(2)}，应到 ${want.toFixed(2)}`); break; } top = nx.f; }
  say(top === doors[doors.length - 1].f, `从一层走楼梯上到第 ${top + 1} 层，共 ${doors.length} 层，升高 ${(p.y - y0).toFixed(1)} 米`); }
// 每个门洞：从两边各穿一次。堵在门口的多半是家具，另外报数
{ let all = 0, thru = 0, wall = 0; const by: Record<string, number> = {}; for (const d of floors) { const L = a.protos[d.p].solid; if (!L || /^stair/.test(d.p)) continue; const h = a.protos[d.p].half; for (const c of L) { if (Math.abs(c[1] - h[1]) - c[4] > 0.05 || c[4] > h[1] - 0.5) continue; all++; let ok = 0; const D = h[2] + 0.75;
    for (const s of [1, -1]) { const p = at(d.i, c[0], -h[1] + 0.05, s * D), e = at(d.i, c[0], 0, -s * D); if (go(p, e)) { ok++; continue; } qrot(T, 0, v.rest, (n.base + d.i) * 7 + 3, 0, 0, 1); const w = at(d.i, c[0], 0, 0), z = Math.abs((p.x - w.x) * T[0] + (p.z - w.z) * T[2]), y = v.rest[(n.base + d.i) * 7 + 1] - h[1]; if (Math.abs(z - h[2] - R) < 0.03 /* 停在门洞中间的是撞上了门后面别的东西 */ && Math.sign((p.x - w.x) * T[0] + (p.z - w.z) * T[2]) === s) { wall++; } if (process.env.V) console.log(`${d.p} 第 ${d.f + 1} 层 ${s > 0 ? '外' : '里'}侧停在离墙中线 ${z.toFixed(2)} 米，高 ${(p.y - y).toFixed(2)}`); }
    if (ok) { thru++; } else by[d.p] = (by[d.p] ?? 0) + 1; } } say(!wall, `门洞 ${all} 个，走得通 ${thru} 个，被门洞本身挡住 ${wall} 次；两边都走不过去的（家具挡着）${JSON.stringify(by)}`); }
// 射线从门洞里穿得过去，打在门垛上照样挡
{ const d = doors[Math.min(3, doors.length - 1)], L = S(d.i), h = a.protos[d.p].half, r = (x: number) => { const o = at(d.i, x, -h[1] + 1.2, 0.5), e = at(d.i, x, -h[1] + 1.2, -0.5); return q.cast(o, W.copy(e).sub(o).normalize(), 1); }; say(!r(L[1][0]) && !!r(L[2][0]), '准星射线穿得过楼梯门洞，打得到旁边的墙'); }
process.exit(bad ? 1 : 0);
