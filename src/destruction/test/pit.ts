// 陨石坑的土圈踩得上、坑里的大石头撞得着：node tools/bundle.mjs ./src/destruction/test/pit.ts x.mjs && node x.mjs
import * as THREE from 'three';
import { Query } from '../query';
import { View } from '../view';
import { Pits } from '../../spells/pit';
const v = new View(new THREE.Scene(), new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial(), new THREE.PerspectiveCamera()), q = new Query(v); let now = 0; const P = new Pits(() => now, 4, 170); q.rise = P;
for (const a of [0, 1, 2, 3, 4, 5]) { now = 0; P.cut(-1); P.add(0, 0, 0, 6.6, .37, 1.05, 0); P.rock([.5, .55, -.3], 1.9, 0); now = 5; const p = new THREE.Vector3(Math.cos(a) * 14, 0, Math.sin(a) * 14), m = new THREE.Vector3(); let worst = 0, jump = 0, top = 0, last = p.y, min = 99;
  for (let i = 0; i < 700; i++) { m.set(-Math.cos(a) * .04, -.03, -Math.sin(a) * .04); q.move(p, m, .3, 1.7); const g = q.height(p.x, p.z); worst = Math.max(worst, g - p.y); jump = Math.max(jump, Math.abs(p.y - last)); last = p.y; top = Math.max(top, p.y); min = Math.min(min, Math.hypot(p.x - .5, p.z + .3)); }
  console.log(worst < .02 && jump < .25 ? '通过' : '不过', `方向 ${a}：最高走到 ${top.toFixed(2)}，陷进地面最多 ${worst.toFixed(3)}，一步最多升降 ${jump.toFixed(2)}，离大石头中心最近 ${min.toFixed(2)}，停在 ${p.x.toFixed(1)},${p.y.toFixed(2)},${p.z.toFixed(1)}`); }
