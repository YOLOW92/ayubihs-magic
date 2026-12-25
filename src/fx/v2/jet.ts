// 断管喷水：一股水柱，按“每一小团水几时出的管口”算位置，所以压力忽高忽低会顺着水柱往上传，停水时从下往上断。水膜在 water.ts，散开的水珠在 sparks.ts，两边用同一套公式。
import * as THREE from 'three';
export const JETS = 4;
export interface Jet { x: number; y: number; z: number; /** 喷多高（米） */ h: number; /** 秒 */ dur: number; born: number; created: number; /** 粗细倍数：主管 1，楼里断管 .3 */ k: number; /** 朝哪边歪 */ lx: number; lz: number }
export const JET = /* glsl */`
uniform vec4 uJet[${JETS}]; uniform vec4 uJetP[${JETS}]; uniform vec4 uJetQ[${JETS}]; // 管口,出生 | 初速,秒数,粗细,- | 歪x,歪z,-,-
bool jetOn(float slot) { vec4 q = uJetP[int(slot) - 9]; float t = uNow - uJet[int(slot) - 9].w; return q.y > 0. && t > 0. && t < q.y + 3.; }
float jetAge(float slot) { return uNow - uJet[int(slot) - 9].w; }
/** e 秒时出管口那一团水的初速：头 0.25 秒冲起来，中间喘，最后五分之一慢慢没压 */
float jetV(vec4 q, float e) { return q.x * smoothstep(0., .25, e) * (1. - .75 * smoothstep(q.y * .72, q.y, e)) * (.93 + .05 * sin(e * 9.1) + .04 * sin(e * 23.7) + .05 * sin(e * 3.3)); }
vec3 jetAt(int i, float e, float s, vec2 dir, float spread) { vec4 q = uJetP[i]; float v = jetV(q, e), kd = .10, y = v * s - 4.905 * s * s; vec2 h = uJetQ[i].xy * v * s + dir * (.055 * q.z + spread * s * (.35 + .22 * s)); return uJet[i].xyz + vec3(h.x, y, h.y) * (1. - kd * s * .5); }
/** 散开的水珠：每颗按自己的周期反复从管口出发 */
vec3 jetDrop(float t, float slot, float sd, out float vis) { int i = int(slot) - 9; vec4 q = uJetP[i]; float T = .35 + 2.1 * q.x / 9.81, P = T * (1. + .3 * fract(sd * 17.)), ph = t / P + sd, n = floor(ph), s = fract(ph) * P, e = t - s, r = fract(sin((n + sd * 91.) * 12.9898) * 43758.5453), r2 = fract(r * 91.7); vis = 0.; if (e < 0. || e > q.y) return uJet[i].xyz;
  float a = r * 6.2832; vec3 p = jetAt(i, e, s, vec2(cos(a), sin(a)), (.3 + 3.2 * r2 * r2) * (.5 + .5 * q.z)); p.y -= .8 * r2 * s * s * .5; if (p.y < uJet[i].y - .02) return p; vis = smoothstep(0., .12, s); return p; }`;
export const jetUniforms = () => ({ uJet: { value: Array.from({ length: JETS }, () => new THREE.Vector4()) }, uJetP: { value: Array.from({ length: JETS }, () => new THREE.Vector4()) }, uJetQ: { value: Array.from({ length: JETS }, () => new THREE.Vector4()) } });
