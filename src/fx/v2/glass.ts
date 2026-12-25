// 碎玻璃：普通玻璃是尖角的长条片，翻着往下落，每转到能照见灯和天的角度就闪一下；落地碎第二次，小片弹开、滑停。钢化玻璃（车窗）直接是小颗粒。
// 片子的反光是真的查：反射方向取天空，再看这一格里的几盏灯有没有落在反射方向上。
import * as THREE from 'three';
import type { V3 } from '../../core/contracts';
import { SKY, SKYVIS, LIGHTS_PARS } from '../../render/shared';
import type { Shared } from './types';
import { FLIGHT, Pool, land } from './sparks';

export class Glass {
  readonly pool: Pool; readonly mesh: THREE.Mesh; private seed = 13;
  constructor(S: Shared, n: number, private ground: (x: number, z: number) => number) {
    this.pool = new Pool(n); const P: number[] = []; // x = 角号（-1 圆心），y = 上下，z = 1 表示侧边
    for (let i = 0; i < 5; i++) { const j = (i + 1) % 5; P.push(-1, 1, 0, j, 1, 0, i, 1, 0, i, 1, 1, j, 1, 1, i, -1, 1, j, 1, 1, j, -1, 1, i, -1, 1); }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); this.pool.attrs(g); g.instanceCount = n;
    const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { uNow: S.u.uNow, tSky: S.u.tSky, uSkyR: S.u.uSkyR, uFlash: S.u.uFlash, tSkyVis: S.u.tSkyVis, uSkyVisOn: S.u.uSkyVisOn, tLights: S.u.tLights, tGrid: S.u.tGrid }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: /* glsl */`precision highp float; precision highp int; precision highp sampler2D; in vec3 position; in vec4 b0, b1, b2, b3, b4; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform float uNow; flat out vec4 vC; out vec2 vE; ${SKY}${SKYVIS}${LIGHTS_PARS}${FLIGHT}
// b2.x：0 尖片，1 颗粒，2 冰片 | b3.w：1 落地就碎（自己消失）| b4.z 长宽比
vec2 corner(float c, float sd) { float a = (c + (h1(sd * 3.1 + c * 1.3) - .5) * .9) * 1.2566; return vec2(cos(a), sin(a)) * mix(.45, 1., h1(sd * 5.3 + c * 1.7)); }
mat3 spin(vec3 a, float t) { float c = cos(t), s = sin(t), i = 1. - c; return mat3(c + a.x*a.x*i, a.x*a.y*i + a.z*s, a.x*a.z*i - a.y*s, a.x*a.y*i - a.z*s, c + a.y*a.y*i, a.y*a.z*i + a.x*s, a.x*a.z*i + a.y*s, a.y*a.z*i - a.x*s, c + a.z*a.z*i); }
/** 反射方向上有没有灯：最近的几盏里挑，窄窄一束，所以转到了才闪 */
vec3 glint(vec3 P, vec3 R) { ivec2 c; vec3 s = vec3(0.); if (!gridCell(P, c)) return s; uvec4 q = texelFetch(tGrid, ivec2(c.x * 4, c.y), 0); for (int k = 0; k < 4; k++) { if (q[k] == 255u) break; int id = int(q[k]); vec4 a = texelFetch(tLights, ivec2(id, 0), 0), e = texelFetch(tLights, ivec2(id, 1), 0); vec3 L = a.xyz - P; float d2 = dot(L, L); if (d2 > a.w * a.w) continue; float x = max(dot(R, L / sqrt(d2 + 1e-4)), 0.); s += e.rgb * lightFall(d2, a.w) * pow(x, 60.); } return s; }
void main() { float t = uNow - b0.w, sd = b2.z, sz = b2.y; gl_Position = vec4(2., 2., 2., 1.); vC = vec4(0.); vE = vec2(0.); if (t < 0. || t > b1.w || (b3.w > .5 && t > b2.w)) return;
  bool fall = t < b2.w; float up = max(0., -flightV(min(b2.w, 1e4), b1, b3, b4).y) * b3.z, rest = b2.w + up * .20387 * (1. + b3.z), T = min(t, rest); vec3 p = bounce(t, b0, b1, b2, b3, b4, .55);
  if (distance(p, cameraPosition) > 55. * sz / .1) return; // 小片远处不画
  vec3 q = position; vec2 cn = q.x < -.5 ? vec2(0.) : corner(q.x, sd); if (q.x > 2.5 && h1(sd * 1.9) < .55) cn = mix(corner(2., sd), corner(0., sd), (q.x - 2.) / 3.); float th = b2.x > .5 && b2.x < 1.5 ? .7 : clamp(.004 / sz, .02, .2); // 四毫米厚
  vec3 f = vec3(cn.x, q.y * th, cn.y * b4.z), fn = q.z > .5 ? normalize(vec3(cn.x, 0., cn.y)) : vec3(0., q.y, 0.); vec3 ax = normalize(vec3(h1(sd * 1.7) - .5, (h1(sd * 2.9) - .5) * .5, h1(sd * 3.3) - .5) + 1e-3); float w = (3. + 11. * h1(sd * 8.3)) * clamp(.12 / sz, .5, 1.6);
  mat3 M = spin(ax, sd * 40. + T * w), F = spin(vec3(0., 1., 0.), sd * 60.); float lie = smoothstep(rest - .09, rest, t); M = lie > .999 ? F : mat3(normalize(mix(M[0], F[0], lie)), normalize(mix(M[1], F[1], lie)), normalize(mix(M[2], F[2], lie)));
  vec3 n = normalize(M * fn), P = p + M * f * sz * smoothstep(b1.w, b1.w * .9, t); if (!fall) P.y += .006; vec4 v4 = viewMatrix * vec4(P, 1.); gl_Position = projectionMatrix * v4;
  vec3 V = normalize(cameraPosition - p); if (dot(n, V) < 0.) n = -n; float nv = dot(n, V), fr = .08 + .92 * pow(1. - nv, 5.); vec3 R = reflect(-V, n); float sv = skyVis(p, vec3(0., 1., 0.)); vec3 up3 = skyCol(vec3(0., 1., 0.), 6.) * sv, L = min(lightFlux(p), vec3(80.));
  vec3 env = R.y > 0. ? skyCol(normalize(vec3(R.x, max(R.y, .02), R.z)), 3.) * mix(.45, 1., smoothstep(.1, .5, R.y)) * sv + L * .03 : up3 * .10 + L * .05; vec3 gl = min(glint(p, R) * (fall ? 22. : 6.), vec3(120.));
  bool ice = b2.x > 1.5; if (q.z > .5) vC = vec4((up3 * .55 + L * .10) * (ice ? vec3(.75, .88, 1.) : vec3(.30, .62, .50)) + gl * .3, ice ? .75 : .8); // 断口：光从厚度里漏出来，发绿
  else { float a = ice ? .30 : b2.x > .5 ? .22 : fall ? .10 : .05; vC = vec4(env * fr * (fall ? 3.4 : 1.6) + gl * (.25 + fr) + (up3 * .5 + L * .09) * a * (ice ? vec3(.85, .94, 1.) : vec3(.45, .75, .66)), clamp(a + fr * .8, 0., .95)); }
  vE = vec2(q.x < -.5 ? 0. : 1., q.z); }`,
      fragmentShader: /* glsl */`precision highp float; flat in vec4 vC; in vec2 vE; out vec4 o; void main() { float k = vE.y > .5 ? 1. : 1. + .6 * smoothstep(.86, 1., vE.x); o = vec4(vC.rgb * k, min(vC.a * k, .95)); }` }); m.forceSinglePass = true;
    this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'fx2.glass'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.visible = false;
  }
  /** kind 0 尖片 1 颗粒 2 冰片；aspect 窄边比长边；shatter 落地就碎。返回落点（共用对象，马上用） */
  add(kind: 0 | 1 | 2, p: V3, v: V3, size: number, aspect: number, life: number, shatter: boolean, birth: number, gy: number, created: number) {
    const k = .15 + .012 / size, g = 9.8, h = land(p[0], Math.max(p[1], gy + .02), p[2], v[0], v[1], v[2], k, g, 0, 0, life, this.ground, gy); this.seed = this.seed * 16807 % 2147483647;
    const a = this.pool.arr, o = this.pool.take(birth, birth + (shatter && h.t < 1e5 ? h.t : life), created); a[o] = p[0]; a[o + 1] = Math.max(p[1], gy + .02); a[o + 2] = p[2]; a[o + 4] = v[0]; a[o + 5] = v[1]; a[o + 6] = v[2]; a[o + 7] = life; a[o + 8] = kind; a[o + 9] = size; a[o + 10] = this.seed / 2147483647; a[o + 11] = h.t; a[o + 12] = k; a[o + 13] = g; a[o + 14] = kind === 1 ? .32 : .2; a[o + 15] = shatter && h.t < 1e5 ? 1 : 0; a[o + 16] = a[o + 17] = 0; a[o + 18] = aspect; a[o + 19] = 0; return h;
  }
}
