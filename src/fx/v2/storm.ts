// 绕着龙卷走的小东西走哪条路：地面吸入层（从三倍芯径往里抢）→ 芯壁上绕着往上爬 → 顶上甩出去。漏斗本体由法术画（src/spells/volume.ts）。
// 转速按兰金涡外圈的幂律：角速度 ∝ r^-1.7，芯壁一圈 1.15 秒，三倍半径处约 7.4 秒。转角沿路径积分有闭式，任何时刻直接求值，倒流成立。
// 位置、强弱、出生读旧特效给 tornado / fireTornado 登记的那八个槽。
import * as THREE from 'three';
import { AXIS } from '../sprites';
import { SLOTS } from '../bits';

export const STORM = /* glsl */`
uniform vec4 uTor[${SLOTS}]; uniform vec4 uTorP[${SLOTS}]; uniform vec4 uTorQ[${SLOTS}]; uniform vec4 uTorE[${SLOTS}]; // 中心,强度 | 高,底半径,顶半径,- | 出生,热,弯曲,- | 湿,尘,-,-
${AXIS}
/** b4.w = 槽号 + 1；b4.z：0 只在风里，1 只在火里，2 都有，3 只在湿地上，4 只在有尘处 */
bool stormOn(float slot, float mode) { int i = int(slot) - 1; if (uTor[i].w <= .001) return false; if (mode < 1.5) return abs(mode - uTorQ[i].y) < .5; if (mode < 2.5) return true; if (uTorQ[i].y > .5) return false; return mode < 3.5 ? uTorE[i].x > .5 : uTorE[i].x < .5; }
/** 从 r0 匀速 c（正数往外）走 s 秒转过的角，W 是芯壁角速度 */
float turn(float r0, float c, float s, float rc, float W) { if (abs(c) < .02) return W * pow(rc / r0, 1.7) * s; float r1 = r0 + c * s; return W * pow(rc, 1.7) * (pow(r0, -.7) - pow(max(r1, .05), -.7)) / (.7 * c); }
vec3 stormAt(float back, vec4 b1, vec4 b2, vec4 b4, out float vis) { int i = int(b4.w) - 1; vec4 c = uTor[i], q = uTorP[i], e = uTorQ[i]; float sd = b2.z, t = uNow - e.x - back, rc = q.y * 1.75 * (.88 + .3 * h1(sd * 7.7)), T = b1.w * (.85 + .3 * h1(sd * 4.4));
  float ph = t / T + h1(sd * 3.1), n = floor(ph), u = fract(ph), s = u * T, W = 5.46, Ta = T * .38, Tb = T * .40, Tc = T - Ta - Tb; float R0 = rc * (2.2 + 1.5 * h1(sd * 5.9 + n)), a = sd * 6.283 + n * 2.4, r, y;
  float ca = (rc - R0) / Ta; if (s < Ta) { r = R0 + ca * s; a += turn(R0, ca, s, rc, W); y = .012 + .05 * h1(sd * 2.1) * (s / Ta) + .02 * abs(sin(t * 4. + sd * 40.)); }
  else { a += turn(R0, ca, Ta, rc, W); float v = min(s - Ta, Tb), k = v / Tb, top = .25 + .6 * h1(sd * 9.3 + n); r = rc * (1. + .25 * k); a += turn(rc, .25 * rc / Tb, v, rc, W); y = mix(.012 + .05 * h1(sd * 2.1), top, k * k * (3. - 2. * k)); if (s > Ta + Tb) { float w = s - Ta - Tb, r1 = rc * 1.25, co = rc * 1.5 / Tc; r = r1 + co * w; a += turn(r1, co, w, rc, W); y += .06 * w / Tc - .10 * (w / Tc) * (w / Tc); } }
  vis = c.w * smoothstep(0., .05, u) * smoothstep(1., .88, u); y = max(y, 0.);
  return c.xyz + vec3(cos(a) * r, y * q.x + .15 + .12 * sin(t * 5. + sd * 9.), sin(a) * r) + axisAt(y, uNow) * e.z * y; }
float stormAge(float slot) { return uNow - uTorQ[int(slot) - 1].x; }`;

/** 每个槽一份、永不改写的实例。kinds 每行：[种类, 个数, 模式, 尺寸从, 到, 一趟秒数] */
export function orbits(rows: [number, number, number, number, number, number][], heat = 0) {
  let sd = 4711; const R = () => (sd = sd * 16807 % 2147483647) / 2147483647, n = rows.reduce((s, r) => s + r[1], 0), a = new Float32Array(SLOTS * n * 20); let o = 0;
  for (let s = 0; s < SLOTS; s++) for (const [k, c, mode, z0, z1, T] of rows) for (let i = 0; i < c; i++, o += 20) { a[o + 7] = T; a[o + 8] = k; a[o + 9] = z0 + (z1 - z0) * R() ** 2; a[o + 10] = R(); a[o + 11] = 1e6; a[o + 12] = .1; a[o + 15] = heat + 500 * R(); a[o + 18] = mode; a[o + 19] = s + 1; }
  return { buf: new THREE.InstancedInterleavedBuffer(a, 20, 1), per: n };
}
