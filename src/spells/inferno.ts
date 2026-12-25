// 火龙卷的火柱：沿视线积分的体积火（和 volume.ts 的漏斗同一个路子）。根部白热、往上由黄转橙转暗红，边上裹黑烟，火舌按螺旋拉长。
// 每一帧由特效的 fireTornado 报一次“现在在哪、多粗、多高、多亮”（kinds.ts 的 twister），那边的数按特效年龄求值，所以倒流不用管。
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { U } from '../render/shared';
import { AXIS } from '../fx/sprites';

// uB 中心 | uF 年龄, 亮度 0..1, 高, 中段半径 | uG 中轴弯曲(米), 种子, 拧紧 0..1
const VERT = /* glsl */`precision highp float; precision highp int;
in vec3 position; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 uB; uniform vec4 uF, uG; out vec3 vD;
void main() { float w = uF.w * 2.1 + abs(uG.x) * 1.6; vec3 lo0 = uB - vec3(w, .3, w), hi0 = uB + vec3(w, uF.z * 1.08, w); vec2 lo = vec2(1.), hi = vec2(-1.); bool full = false;
  for (int i = 0; i < 8; i++) { vec4 q = projectionMatrix * viewMatrix * vec4(mix(lo0, hi0, vec3(i & 1, (i >> 1) & 1, i >> 2)), 1.); if (q.w < .2) full = true; else { lo = min(lo, q.xy / q.w); hi = max(hi, q.xy / q.w); } }
  if (full) { lo = vec2(-1.); hi = vec2(1.); } vec2 p = mix(clamp(lo, -1., 1.), clamp(hi, -1., 1.), position.xy); gl_Position = vec4(p, 0., 1.);
  vD = (vec4((p + vec2(projectionMatrix[2][0], projectionMatrix[2][1])) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1., 0.) * viewMatrix).xyz; }`;
const FRAG = /* glsl */`precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D tDepth, tNoise; uniform vec2 uRes; uniform float uHasDepth, uNow, uFrame; uniform vec3 cameraPosition, uB; uniform vec4 uF, uG; in vec3 vD; out vec4 o; ${AXIS}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p + mod(uFrame, 64.) * 5.588, vec2(.06711056, .00583715)))); }
vec2 mid(float y) { y = clamp(y, 0., 1.05); return uB.xz + axisAt(y, uNow).xz * uG.x * y; }
/** 外形：脚下一圈往里抽的火，腰上收紧，越往上越散 */
float rad(float y, float yy) { y = clamp(y, 0., 1.1); return uF.w * (.50 + .30 * y + .62 * y * y + (.62 - .85 * uG.w) * exp(-yy * yy / (uF.w * uF.w * (.10 + .25 * uG.w) + .3))); }
/** 黑体似的颜色：q 是热度，0 只剩暗红，1 以上白热 */
vec3 heat(float q) { return vec3(1., clamp(.10 + .42 * q + .16 * q * q, 0., .88), clamp(-.03 + .10 * q + .30 * q * q * q, .004, .72)); }
void main() {
  vec3 O = cameraPosition, D = vD; float H = uF.z, a = max(dot(D.xz, D.xz), 1e-5), sc = 0., y0 = .3, b = 0.; for (int i = 0; i < 3; i++) { vec2 c = mid(y0); sc = -dot(O.xz - c, D.xz) / a; y0 = clamp((O.y + D.y * sc - uB.y) / H, 0., 1.05); b = length(O.xz + D.xz * sc - c); }
  float R = max(rad(y0, max(y0 * H, 0.)), rad(min(y0 + .12, 1.05), 99.)) * 1.30; if (b > R) discard; float h = sqrt((R * R - b * b) / a), s0 = max(sc - h, .4), s1 = sc + h; if (uHasDepth > .5) s1 = min(s1, texelFetch(tDepth, ivec2(gl_FragCoord.xy / uRes * vec2(textureSize(tDepth, 0))), 0).r);
  if (abs(D.y) > 1e-3) { float u = (uB.y - .1 - O.y) / D.y, v = (uB.y + H * 1.05 - O.y) / D.y; s0 = max(s0, min(u, v)); s1 = min(s1, max(u, v)); } if (s1 <= s0) discard;
  const int N = 26; float ds = (s1 - s0) / float(N), st = s0 + ds * ign(gl_FragCoord.xy), T = 1., t = uF.x, len = length(D) * ds; vec3 C = vec3(0.);
  for (int i = 0; i < N; i++, st += ds) { vec3 p = O + D * st; float yy = p.y - uB.y, y = yy / H; vec2 q = p.xz - mid(y); float r = rad(y, max(yy, 0.)), l = length(q), rho = l / r; if (rho > 1.35) continue; float th = atan(q.y, q.x) * .15915494;
    // 三层火舌：都斜着往上爬，里面的快；纹路沿螺旋拉得很长
    float w = 1.05 - .35 * clamp(y, 0., 1.) + uG.z * .6, tw = yy / uF.w; vec2 s1_ = vec2(th * 2. + tw * .30 - uNow * w * 1.9, tw * .060 - t * .34 + uG.y), s2_ = vec2(th * 3. + tw * .62 - uNow * w * 2.9 + rho * .20, tw * .16 - t * .85 + rho * .22);
    vec3 n1 = textureLod(tNoise, s1_, 1.).rgb, n2 = textureLod(tNoise, s2_, 1.).rgb; float big = n1.r * .62 + n1.g * .38, fil = n2.b, sm = n2.r;
    float edge = rho + (big - .5) * .85 + (sm - .5) * .25, body = smoothstep(1.02, .52, edge); if (body < .004 && rho > .9) continue;
    float top = smoothstep(1.04, .50, y + (big - .5) * .75), core = exp(-rho * rho * (3.2 + 5. * y)) * smoothstep(.85, .05, y);
    // 热度：芯子和火舌的脊上热，往上、往外冷
    float q1 = body * (.22 + .80 * smoothstep(.36, .80, fil * .62 + big * .42)) + core * .52 * (.65 + .7 * fil) - .42 * y - .34 * smoothstep(.45, 1.05, edge) + .22 * exp(-yy / (uF.w * .8)); q1 *= top; q1 -= uG.w * .9 * smoothstep(uF.w * 2.6, 0., yy + (big - .5) * uF.w * 2.); /* 拔地以后根部先烂掉，收成尖 */
    float fire = smoothstep(.10, .40, q1), dn = (body * (.62 + .9 * smoothstep(.30, .62, big)) + core * 1.2) * top * 2.6 / uF.w; // 整柱透光一两成，不是一层纱
    float smoke = body * (1. - fire) * top * (.6 + 1.2 * smoothstep(.45, .7, sm)) * 1.9 / uF.w; float od = (dn * mix(.55, 1., fire) + smoke) * uF.y * len; if (od < 1e-3) continue; float al = 1. - exp(-od);
    vec3 em = heat(q1 * 1.05) * (pow(max(q1, 0.), 2.1) * 27. + .10) * fire, dark = vec3(.020, .017, .015) + vec3(.9, .26, .05) * .55 * smoothstep(-.12, .14, q1) * (1. - fire); // 黑烟里透一点里面的红
    C += T * al * (em + dark * (1. - fire * .8)); T *= 1. - al; if (T < .02) { T = 0.; break; } }
  float A = 1. - T; if (A < .004) discard; o = vec4(C, A); }`;

const MAX = 3;
export class Inferno {
  private mesh: THREE.Mesh[] = []; private n = 0; private s = { tDepth: { value: null as THREE.Texture | null }, uRes: { value: new THREE.Vector2(1, 1) }, uHasDepth: { value: 0 } };
  constructor(ctx: Ctx) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    for (let i = 0; i < MAX; i++) {
      const u = { ...this.s, uNow: U.uNow, uFrame: U.uFrame, tNoise: U.tNoise, uB: { value: new THREE.Vector3() }, uF: { value: new THREE.Vector4(0, 0, 10, 1) }, uG: { value: new THREE.Vector4() } };
      const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, uniforms: u, vertexShader: VERT, fragmentShader: FRAG, name: 'spell.inferno' }), o = new THREE.Mesh(g, m);
      o.name = 'spell.inferno'; o.frustumCulled = false; o.visible = false; o.renderOrder = 11; o.onBeforeRender = r => { const t = r.getRenderTarget(), D = ctx.render.depth.texture; this.s.uRes.value.set(t ? t.width : r.domElement.width, t ? t.height : r.domElement.height); this.s.tDepth.value = D; this.s.uHasDepth.value = D ? 1 : 0; m.uniformsNeedUpdate = true; }; this.mesh.push(o); ctx.render.fxScene.add(o);
    }
    (ctx.fx as { inferno?: Inferno }).inferno = this;
  }
  /** 每帧开头（法术 update 里）清掉上一帧的 */
  begin() { this.n = 0; for (const m of this.mesh) m.visible = false; }
  put(x: number, y: number, z: number, age: number, k: number, high: number, r: number, bend: number, seed: number, tight: number, lift = 0) {
    if (this.n >= MAX || k < .004) return; const m = this.mesh[this.n++], u = (m.material as THREE.RawShaderMaterial).uniforms; m.visible = true; (u.uB.value as THREE.Vector3).set(x, y, z); (u.uF.value as THREE.Vector4).set(age, k, high, r); (u.uG.value as THREE.Vector4).set(bend, seed, tight, lift);
  }
}
