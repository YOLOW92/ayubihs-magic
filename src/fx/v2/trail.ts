// 火尾：沿一段弯弧（三个点）步进的一根火烟管子。陨石、带火飞出去的小碎片共用。头上白热，往后橙、暗红、黑烟，越老越粗越淡。
// 噪声钉在世界里不跟着头走：石头飞过去，烟留在原地翻，这才是尾巴，不是贴在石头后面的一张图。
import * as THREE from 'three';
import type { V3 } from '../../core/contracts';
import type { Shared } from './types';
import { SKY } from '../../render/shared';
import { U } from '../../render/shared';
import { BB } from './volume';

const VERT = /* glsl */`precision highp float; precision highp int; precision highp sampler2D;
in vec3 position; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition, uP0, uP2, uB, uFogP; uniform vec4 uR; ${SKY} out vec3 vD; flat out vec3 vTop, vSide; flat out vec4 vFog;
void main() { float w = max(uR.x, uR.y) * 1.25; vec3 m = (uP0 + uP2) * .5 + uB, lo0 = min(min(uP0, uP2), m) - w, hi0 = max(max(uP0, uP2), m) + w; vec2 lo = vec2(1.), hi = vec2(-1.); bool full = false;
  for (int i = 0; i < 8; i++) { vec4 q = projectionMatrix * viewMatrix * vec4(mix(lo0, hi0, vec3(i & 1, (i >> 1) & 1, i >> 2)), 1.); if (q.w < .2) full = true; else { lo = min(lo, q.xy / q.w); hi = max(hi, q.xy / q.w); } }
  if (full) { lo = vec2(-1.); hi = vec2(1.); } vec2 p = mix(clamp(lo, -1., 1.), clamp(hi, -1., 1.), position.xy); gl_Position = vec4(p, 0., 1.); vD = (vec4((p + vec2(projectionMatrix[2][0], projectionMatrix[2][1])) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1., 0.) * viewMatrix).xyz;
  vTop = skyCol(vec3(0., 1., 0.), 7.); vSide = (skyCol(normalize(vec3(1., .3, 0.)), 7.) + skyCol(normalize(vec3(-1., .3, 0.)), 7.)) * .5; vec3 rd = m - cameraPosition; float d = length(rd); rd /= max(d, 1e-3); vFog.a = exp(-uFogP.x * max(0., d - 35.) * smoothstep(17., 87., d) * exp(-max((m.y + cameraPosition.y) * .5, 0.) * uFogP.y)); vFog.rgb = skyCol(normalize(vec3(rd.x, max(rd.y, 0.) * .6 + .05, rd.z)), 6.5) * uFogP.z; }`;
// uR：头半径，尾半径，尾巴有多长时间(秒)，自发光 | uH：头上多少开，火烧多少秒，浓度，种子
const FRAG = /* glsl */`precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D;
uniform sampler3D tNoise3; uniform sampler2D tDepth; uniform vec2 uRes; uniform float uHasDepth, uFrame, uSteps, uNow; uniform vec3 cameraPosition, uP0, uP2, uB; uniform vec4 uR, uH; ${BB} in vec3 vD; flat in vec3 vTop, vSide; flat in vec4 vFog; out vec4 o;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p + mod(uFrame, 64.) * 5.588, vec2(.06711056, .00583715)))); }
void main() { vec3 A = uP2 - uP0; float La = max(length(A), 1e-3); vec3 a = A / La, O = cameraPosition - uP0, D = vD; float da = dot(D, a), oa = dot(O, a), Rm = max(uR.x, uR.y) * 1.15 + length(uB); vec3 dp = D - a * da, op = O - a * oa; float q2 = max(dot(dp, dp), 1e-6), q1 = dot(op, dp), q0 = dot(op, op) - Rm * Rm, ds = q1 * q1 - q2 * q0; if (ds <= 0.) discard; ds = sqrt(ds); float s0 = max((-q1 - ds) / q2, .05), s1 = (-q1 + ds) / q2;
  if (abs(da) > 1e-5) { float u = (-uR.x - oa) / da, v = (La + uR.y - oa) / da; s0 = max(s0, min(u, v)); s1 = min(s1, max(u, v)); } if (uHasDepth > .5) s1 = min(s1, texelFetch(tDepth, ivec2(gl_FragCoord.xy / uRes * vec2(textureSize(tDepth, 0))), 0).r); if (s1 <= s0) discard;
  float dt = (s1 - s0) / uSteps, t = s0 + dt * ign(gl_FragCoord.xy), len = length(D) * dt, T = 1.; vec3 L = vec3(0.); int N = int(uSteps); float B = smoothstep(2., 5., uR.x); // B：陨石那么大的一根，火舌要细、要顺着飞的方向拉长，前脸的火薄一点好露出石头
  for (int i = 0; i < N; i++, t += dt) { vec3 p = O + D * t; float sa = dot(p, a), s = clamp(sa / La, 0., 1.), w = pow(s, .55), r = mix(uR.x, uR.y, w), age = s * uR.z; vec3 c = A * s + uB * (4. * s * (1. - s)); vec3 e = p - c; float x = length(e) / r; if (x > 1.5) continue;
    vec3 k = (p + uP0) / mix(uR.x, uR.y, .35); k.y -= age * .35; k = (k - a * dot(k, a) * .55 * B) * (1. + 1.2 * B); float n = textureLod(tNoise3, k * .13 + uH.w, 0.).r * (.6 - .15 * B) + textureLod(tNoise3, k * .37 + uH.w * 1.7, 0.).r * (.4 + .15 * B), ed = x + (.42 - n) * (1.1 + .7 * w + .7 * B) + B * .35 * smoothstep(.1, -.7, sa / uR.x), f = smoothstep(1., .62, ed); if (f < .004) continue;
    float life = age / uH.y, hot = clamp(1.05 - .4 * B - life - .42 * x * x + (n - .42) * (1.1 + 2.2 * B), 0., 1.), K = 900. + (uH.x - 900.) * hot, fade = smoothstep(1., .35, s + (.5 - n) * .5), al = 1. - exp(-f * fade * uH.z * (hot > .2 ? 1.4 : 1.) / r * len), nu = textureLod(tNoise3, k * .13 + uH.w + vec3(.02, .07, .01), 0.).r, sh = .12 + 1.1 * clamp(.42 + e.y / r * .45 + (n - nu) * 2.4 + (n - .42) * .8, 0., 1.); // 往上看一眼噪声：这一包朝天还是背天，烟才有一团一团的明暗
    L += T * al * (chroma(K) * planck(K) * uR.w + (vTop * sh * 1.1 + vSide * (.15 + .4 * sh)) * .085 + vec3(.06, .018, .004) * smoothstep(1.4, .3, life) * uR.w * .22 * (1. - x * .6)); T *= 1. - al; if (T < .015) { T = 0.; break; } }
  float Al = 1. - T; if (Al < .004) discard; o = vec4(L * vFog.a + vFog.rgb * (Al * (1. - vFog.a)), Al); }`;

const MAX = 14;
export class Trails {
  private mesh: THREE.Mesh[] = []; private n = 0; private s; private log: number[] = [];
  constructor(private S: Shared) {
    this.s = { uRes: { value: new THREE.Vector2(1, 1) }, uFrame: U.uFrame, uFogP: { value: new THREE.Vector3(.0032, .035, .62) } }; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    for (let i = 0; i < MAX; i++) { const u: Record<string, THREE.IUniform> = { ...S.u, ...this.s, uP0: { value: new THREE.Vector3() }, uP2: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3() }, uR: { value: new THREE.Vector4() }, uH: { value: new THREE.Vector4() }, uSteps: { value: 20 } };
      const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, uniforms: u, vertexShader: VERT, fragmentShader: FRAG, name: 'fx2.trail' }), o = new THREE.Mesh(g, m);
      o.name = 'fx2.trail'; o.frustumCulled = false; o.visible = false; o.renderOrder = 11.2; o.onBeforeRender = r => { const t = r.getRenderTarget(); this.s.uRes.value.set(t ? t.width : r.domElement.width, t ? t.height : r.domElement.height); m.uniformsNeedUpdate = true; }; this.mesh.push(o); S.layer.add(o); }
  }
  begin() { this.n = 0; for (const m of this.mesh) m.visible = false; }
  /** 头、中、尾三个位置（尾是最老的）；r0、r1 头尾半径；span 尾巴多少秒长；glow 自发光；kelvin 头上温度；burn 火烧多少秒后只剩烟；rho 浓度 */
  put(h: V3, m: V3, t: V3, r0: number, r1: number, span: number, glow: number, kelvin: number, burn: number, rho: number, seed: number, steps = 20) {
    if (this.n >= MAX || rho < .01 || (h[0] - t[0]) ** 2 + (h[1] - t[1]) ** 2 + (h[2] - t[2]) ** 2 < 1e-4) return; const o = this.mesh[this.n++], u = (o.material as THREE.RawShaderMaterial).uniforms; o.visible = true;
    (u.uP0.value as THREE.Vector3).set(h[0], h[1], h[2]); (u.uP2.value as THREE.Vector3).set(t[0], t[1], t[2]); (u.uB.value as THREE.Vector3).set(m[0] - (h[0] + t[0]) * .5, m[1] - (h[1] + t[1]) * .5, m[2] - (h[2] + t[2]) * .5); (u.uR.value as THREE.Vector4).set(r0, r1, span, glow); (u.uH.value as THREE.Vector4).set(kelvin, burn, rho, seed); u.uSteps.value = steps;
  }
  sky(fog: THREE.Vector3) { this.s.uFogP.value.copy(fog); }
  probe(out: number[]) { for (let i = 0; i < this.n; i++) { const u = (this.mesh[i].material as THREE.RawShaderMaterial).uniforms; for (const k of ['uP0', 'uP2', 'uB', 'uR', 'uH']) out.push(...(u[k].value as THREE.Vector4).toArray()); } }
}
