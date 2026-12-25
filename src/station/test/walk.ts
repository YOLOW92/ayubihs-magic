// 主角走一遍站房，不开浏览器：用真的胶囊移动代码（src/destruction/query.ts）和真资产的碰撞盒。src/station/test/run.sh walk
// 广场 → 门洞 → 检票通道 → 西楼梯 → 站台门洞 → 扶梯下来 → 高架下通道 → 东楼梯上站台；再试每条检票通道
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { normalize, toDef, type Loaded } from '../../destruction/asset';
import { Query } from '../../destruction/query';
import { View } from '../../destruction/view';
import type { BuildingAsset, V3 } from '../../core/contracts';
const plan = JSON.parse(readFileSync('plan.json', 'utf8')) as { place: { a: string; p: V3; yaw: number; g: string }[] }, cube = (h: V3) => normalize(new THREE.BoxGeometry(h[0] * 2, h[1] * 2, h[2] * 2));
const load = (a: string) => { const j = JSON.parse(readFileSync(`station/${a}.json`, 'utf8')) as BuildingAsset, geo = new Map<string, THREE.BufferGeometry>(); for (const p of Object.values(j.protos)) { geo.set(p.mesh, cube(p.half)); if (p.lod) geo.set(p.lod, cube(p.half)); for (const c of p.chunks) geo.set(c.mesh, cube(c.half)); } return { json: j, def: toDef(j), geo } as Loaded; };
const v = new View(new THREE.Scene(), new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial(), new THREE.PerspectiveCamera()), q = new Query(v), L = new Map<string, Loaded>(); let id = 0;
for (const i of plan.place) { if (!/^(st_|train_st)/.test(i.a)) continue; let a = L.get(i.a); if (!a) { try { L.set(i.a, a = load(i.a)); } catch { console.log('没有 ' + i.a); continue; } } q.index(v.add(a, id++, i.p, i.yaw, false)); }
q.ground = { x0: -120, z0: -120, step: 1, nx: 240, nz: 240, y: new Int16Array(57600).fill(150), scale: 0.001 };
const pos = new THREE.Vector3(), d = new THREE.Vector3(), f = (n: number) => n.toFixed(2);
/** 朝 (x, z) 走，每秒 4 米；走不动就停 */
function go(x: number, z: number, s = 12) { let vy = 0, stuck = 0, t = 0; for (; t < s && stuck < 40; t += 1 / 60) { const dx = x - pos.x, dz = z - pos.z, l = Math.hypot(dx, dz); if (l < 0.12) break; const x0 = pos.x, y0 = pos.y, z0 = pos.z; vy = Math.max(vy, -20); d.set(dx / l * 4 / 60, vy / 60, dz / l * 4 / 60); const r = q.move(pos, d, 0.30, 1.70); vy = r.grounded ? -2 : vy - 20 / 60; stuck = Math.hypot(pos.x - x0, pos.y - y0, pos.z - z0) < 0.01 ? stuck + 1 : 0; } const l = Math.hypot(x - pos.x, z - pos.z); return `${l < 0.4 ? '到' : '卡住，还差 ' + f(l) + ' 米'}  (${f(pos.x)}, ${f(pos.y)}, ${f(pos.z)}) ${f(t)} 秒`; }
const walk = (name: string, from: V3, L_: [string, number, number][]) => { pos.set(...from); console.log('—— ' + name); for (const [n, x, z] of L_) { const r = go(x, z, 20); console.log(n.padEnd(12), r); if (r.startsWith('卡')) break; } };
walk('西口上 1 番线', [40, 0.15, 31.4], [['雨棚下', 46, 31.42], ['检票口前', 51.5, 31.42], ['出检票口', 55.4, 31.42], ['楼梯脚', 57.1, 35.6], ['楼上', 57.1, 56.9], ['站台', 62.5, 57]]);
walk('扶梯下来', [59.1, 8.3, 56.9], [['扶梯头', 59.1, 54.5], ['扶梯脚', 59.1, 37.6]]);
walk('通道上 2 番线', [58, 0.3, 33.5], [['绕过柱子', 58.4, 32.2], ['通道口', 60.6, 32.2], ['通道东头', 72, 34.1], ['东楼梯脚', 73.2, 35.7], ['东站台', 73.2, 56.8]]);
walk('厅里走一圈', [46, 0.15, 22.8], [['售票机前', 54.8, 22.8], ['候车一角', 50.6, 44], ['小卖部', 53, 50.3], ['货架间', 51, 52.6]]);
const y = plan.place.filter(p => p.a === 'st_gate').map(p => p.p[2]).sort((a, b) => a - b); for (let i = 1; i < y.length; i++) { pos.set(51.5, 0.2, (y[i] + y[i - 1]) / 2); console.log('检票通道 ' + i, go(55.4, (y[i] + y[i - 1]) / 2, 4)); }
