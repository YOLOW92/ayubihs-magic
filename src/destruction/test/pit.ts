// 陨石坑的土圈踩得上、坑里的大石头撞得着：node tools/bundle.mjs ./src/destruction/test/pit.ts x.mjs && node x.mjs
import * as THREE from 'three';
import { Query } from '../query';
import { View } from '../view';
import { Pits } from '../../spells/pit';
const v = new View(new THREE.Scene(), new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial(), new THREE.PerspectiveCamera()), q = new Query(v); let now = 0; const P = new Pits(() => now, 4, 170); q.rise = P;
for (const a of [0, 1, 2, 3, 4, 5]) { now = 0; P.cut(-1); P.add(0, 0, 0, 6.6, .37, 1.05, 0); P.rock([.5, .55, -.3], 1.9, 0); now = 5; const p = new THREE.Vector3(Math.cos(a) * 14, 0, Math.sin(a) * 14), m = new THREE.Vector3(); let worst = 0, jump = 0, top = 0, last = p.y, min = 99;
  for (let i = 0; i < 700; i++) { m.set(-Math.cos(a) * .04, -.03, -Math.sin(a) * .04); q.move(p, m, .3, 1.7); const g = q.height(p.x, p.z); worst = Math.max(worst, g - p.y); jump = Math.max(jump, Math.abs(p.y - last)); last = p.y; top = Math.max(top, p.y); min = Math.min(min, Math.hypot(p.x - .5, p.z + .3)); }
  console.log(worst < .02 && jump < .25 ? '通过' : '不过', `方向 ${a}：最高走到 ${top.toFixed(2)}，陷进地面最多 ${worst.toFixed(3)}，一步最多升降 ${jump.toFixed(2)}，离大石头中心最近 ${min.toFixed(2)}，停在 ${p.x.toFixed(1)},${p.y.toFixed(2)},${p.z.toFixed(1)}`); }

// 地裂翘起的路面板：板面上取点，和顶点着色器同一套式子算出来的高度比；再横着走过一整条裂缝
import { Slabs } from '../../spells/slabs';
import { mulberry } from '../sim/math';
{
  let at = 0; const R = mulberry(5), A = new Float32Array(760 * 16).fill(1e9), S = new Slabs(A, 760, () => now), v = new Float32Array(16), put = (x: number, z: number, lean: number, tilt: number, lift: number, birth: number) => { v.set([x, 0, z, 0, R() * .5, lean, tilt, lift, .55 + .45 * R(), .42 + .42 * R(), .32 + .24 * R(), R(), .5 + .7 * R(), 0, 0, 0]); v[3] = birth; A.set(v, at * 16); S.set(at, v); at = (at + 1) % 760; };
  let bad = 0, n = 0; now = 3; for (let k = 0; k < 400; k++) { const tilt = .1 + .5 * R(), lift = .5 * R(), lean = R() * 6.28, x = k * 6 % 240 - 120, z = Math.floor(k / 40) * 8 - 40; put(x, z, lean, tilt, lift, 0); const a = v[8], b = v[9], cy = Math.cos(v[4]), sy = Math.sin(v[4]);
    for (let j = 0; j < 6; j++) { const f = R() * 6.28, r = .85 * R(), X = Math.cos(f) * r * a, Z = Math.sin(f) * r * b, qx = X * cy - Z * sy, qz = X * sy + Z * cy, t = 3, kk = 1 - Math.exp(-t * 7) * Math.cos(t * 12), th = tilt * kk, u = qx * Math.cos(lean) + qz * Math.sin(lean), wx = x + qx + Math.cos(lean) * (u * Math.cos(th) - u), wz = z + qz + Math.sin(lean) * (u * Math.cos(th) - u), y = u * Math.sin(th) + lift * kk; n++; if (Math.abs(S.rise(wx, wz, 0) - Math.max(0, y)) > .02) bad++; } }
  console.log(bad ? '不过' : '通过', `板面高度和画面一致：${n} 个点里 ${bad} 个差过两厘米`);
  const B = new Float32Array(760 * 16).fill(1e9), T = new Slabs(B, 760, () => now); at = 0; for (let i = 0; i < 40; i++) for (const s of [-1, 1]) { const stand = R() < .13; v.set([i * 1.05 - 20, 0, s * (.5 + .6 * R()), 0, (R() - .5) * .5, s > 0 ? -Math.PI / 2 : Math.PI / 2, stand ? .95 + .4 * R() : .12 + .4 * R(), stand ? .1 : .1 + .3 * R(), .55 + .45 * R(), .42 + .42 * R(), .32 + .24 * R(), R(), .8, 0, 0, 0]); B.set(v, at * 16); T.set(at++, v); }
  q.rise = T; let worst = 0, jump = 0, top = 0, stuck = 0; for (let k = 0; k < 24; k++) { const p = new THREE.Vector3(k * 1.5 - 18, 0, -5), m = new THREE.Vector3(); let last = 0; for (let i = 0; i < 420; i++) { m.set(0, -.03, .04); q.move(p, m, .3, 1.7); worst = Math.max(worst, q.height(p.x, p.z) - p.y); jump = Math.max(jump, Math.abs(p.y - last)); last = p.y; top = Math.max(top, p.y); } if (p.z < 3) stuck++; }
  console.log(worst < .02 && jump < .25 && stuck < 3 ? '通过' : '不过', `横穿裂缝 24 次：陷进板子最多 ${worst.toFixed(3)}，一步最多升降 ${jump.toFixed(2)}，最高踩到 ${top.toFixed(2)}，被卡住 ${stuck} 次`);
  now = -1; console.log(T.rise(0, .6, 0) === 0 ? '通过' : '不过', '倒回去以后地面是平的'); now = 3; let z = 0; const t0 = performance.now(); for (let i = 0; i < 2e5; i++) z += T.rise((i % 400) * .1 - 20, .5, 0); console.log('每次', ((performance.now() - t0) / 2e5 * 1000).toFixed(2), '微秒', z > 0);
}
