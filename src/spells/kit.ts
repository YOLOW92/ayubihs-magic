// 法术共用的两样小画面：火团（掌心的、飞出去的）和被吸过来的雨水小石子。
// 立即模式：每帧谁要画谁报一次位置，数字全由法术的年龄算出来，倒流时照样报，所以自动倒放。都在特效层，不写深度，自己比深度图。
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { U } from '../render/shared';

const BALLS = 12;
const PARS = `precision highp float; precision highp int; precision highp sampler2D;`;
const DEPTH = `uniform sampler2D tDepth; uniform vec2 uRes; uniform float uHasDepth; float clear_(float z, float th) { return uHasDepth > .5 ? smoothstep(-th * .1, th, texelFetch(tDepth, ivec2(gl_FragCoord.xy / uRes * vec2(textureSize(tDepth, 0))), 0).r - z + th * .5) : 1.; }`;
const blend = { transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } as const;

export interface Motes { pos: V3; /** 从多远吸过来 */ radius: number; /** 0..1 多密 */ amount: number; /** 脚下多高 */ ground: number; /** 粗细倍数 */ size: number; /** 0..1 被火映红 */ warm: number; /** 只画这之后出发的 */ since: number; /** 一趟几秒 */ period: number; /** 离中心多远就收掉 */ stop: number }
export class Kit {
  private b0 = new THREE.InstancedBufferAttribute(new Float32Array(BALLS * 4), 4); private b1 = new THREE.InstancedBufferAttribute(new Float32Array(BALLS * 4), 4); private b2 = new THREE.InstancedBufferAttribute(new Float32Array(BALLS * 2), 2);
  private ball: THREE.Mesh; private geo = new THREE.InstancedBufferGeometry(); private n = 0; private suck: { mesh: THREE.Mesh; u: Record<string, { value: unknown }>; on: boolean }[] = [];
  private s = { tDepth: { value: null as THREE.Texture | null }, uRes: { value: new THREE.Vector2(1, 1) }, uHasDepth: { value: 0 }, uNow: { value: 0 }, tNoise: U.tNoise as { value: THREE.Texture } };
  constructor(private ctx: Ctx) {
    const g = this.geo; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); for (const [k, a] of [['i0', this.b0], ['i1', this.b1], ['i2', this.b2]] as const) { a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); } g.instanceCount = 1;
    const bm = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.s, ...blend, name: 'spell.ball', vertexShader: `${PARS} in vec3 position; in vec4 i0, i1; in vec2 i2; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; out vec3 vQ; flat out vec4 vP;
void main() { vec3 v = normalize(cameraPosition - i0.xyz), D = i1.xyz; float s = i1.w; vec3 r = cross(D, v); float l = length(r); r = l > .02 ? r / l : normalize(cross(vec3(.1, 1., .05), v)); vec3 u = cross(v, r); float T = s * l, K = 2.2; if (dot(u, D) < 0.) u = -u;
  vec3 P = i0.xyz + r * position.x * K * i0.w + (position.y > 0. ? u * K * i0.w : -u * K * i0.w - D * s * i0.w); vec4 q = viewMatrix * vec4(P, 1.); gl_Position = projectionMatrix * q; if (i2.x <= 0.) gl_Position = vec4(2., 2., 2., 1.);
  vQ = vec3(position.x * K, position.y > 0. ? K : -K - T, -q.z); vP = vec4(i2, T, i0.w); }`,
      fragmentShader: `${PARS} ${DEPTH} uniform sampler2D tNoise; uniform float uNow; in vec3 vQ; flat in vec4 vP; out vec4 o;
void main() { vec2 q = vQ.xy; float T = vP.z, y = q.y > 0. ? q.y : q.y / (1. + T * .62), sd = vP.y; float back = clamp(-q.y / (1. + T), 0., 1.);
  vec2 n = textureLod(tNoise, vec2(q.x * .11 + sd, q.y * .055 + uNow * 1.1), 0.).rg + textureLod(tNoise, vec2(q.x * .27 - sd, q.y * .12 + uNow * 2.3), 0.).gr * .5 - .75;
  float d = length(vec2((q.x + n.x * (.35 + back * 1.3)) * (1. + back * .7), y + n.y * .45)), e = smoothstep(1.35, .25, d + n.x * .5), core = exp(-d * d * 4.5), glow = exp(-dot(q, q) * .9) * .06;
  float heat = clamp(e * (1. - back * .55) + core, 0., 1.6); vec3 c = mix(vec3(1., .16, .02), vec3(1., .46, .13), smoothstep(.15, .75, heat)); c = mix(c, vec3(1., .82, .58), smoothstep(.8, 1.5, heat)); c = mix(c, vec3(1., .86, .68), smoothstep(1.1, 2.1, vP.x) * smoothstep(.35, .9, heat) * .8); // 蓄得越满，芯子越白
  float a = e * .55; o = vec4(c * (e * e * 9. + core * 34. + glow * 7.) * vP.x, a * min(vP.x, 1.)) * clear_(vQ.z, vP.w * 1.2); o *= smoothstep(2.2, 1.7, abs(q.x)) * smoothstep(2.2, 1.7, q.y) * smoothstep(-2.2 - T, -1.5 - T, q.y); }` });
    this.ball = this.add(g, bm, 'spell.ball', 22);
    for (const n of [260, 520]) {
      const m = new THREE.InstancedBufferGeometry(), a = new Float32Array(n * 4); m.setAttribute('position', g.getAttribute('position')); m.setIndex(g.getIndex()); for (let i = 0; i < n * 4; i++) a[i] = (Math.sin(i * 78.233 + 1.7) * 43758.5453 % 1 + 1) % 1; for (let i = 0; i < n; i++) a[i * 4] = (i + .5) / n; m.setAttribute('i0', new THREE.InstancedBufferAttribute(a, 4)); m.instanceCount = n;
      const u = { ...this.s, uC: { value: new THREE.Vector4() }, uP: { value: new THREE.Vector4() }, uQ: { value: new THREE.Vector4() }, uE: { value: 0 } } as Record<string, { value: unknown }>;
      const mm = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: u, ...blend, name: 'spell.motes', vertexShader: `${PARS} in vec3 position; in vec4 i0; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform vec4 uC, uP, uQ; uniform float uNow, uE; out vec3 vQ; flat out vec4 vC; // uC 中心、半径 | uP 密度、地面、粗细、映红 | uQ 起始时刻、周期、收掉的距离
float h(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
vec3 at(float p, vec3 o, bool stone, float sp) { float lift = stone ? smoothstep(0., .45, p) : 1., e = pow(clamp(stone ? (p - .3) / .7 : p, 0., 1.), 2.6), k = 1. - e, a = e * sp; o.y += stone ? lift * (uC.w * .16) * k : -(1. - p) * .12 * uC.w * .3; vec3 c = vec3(o.x * cos(a) - o.z * sin(a), o.y, o.x * sin(a) + o.z * cos(a)); return uC.xyz + c * k; }
void main() { gl_Position = vec4(2., 2., 2., 1.); if (i0.x > uP.x) return; float T = uQ.y * (.65 + .7 * i0.y), g = uNow / T + i0.z, c = floor(g), p = g - c, s = i0.w + c * .37, t0 = uNow - p * T; if (t0 < uQ.x) return; bool stone = h(s + 3.1) < .3;
  float A = h(s) * 6.2832, R = uC.w * (stone ? .25 + .75 * sqrt(h(s + 1.)) : .45 + .55 * h(s + 1.)), Y = stone ? uP.y + .02 - uC.y : mix(max(uP.y - uC.y, -uC.w), uC.w, h(s + 2.)) * .8; vec3 o = vec3(cos(A) * R, Y, sin(A) * R); float sp = (h(s + 5.) - .3) * 2.4;
  vec3 P = at(p, o, stone, sp), P0 = at(max(p - .018 / T, 0.), o, stone, sp), d = P - P0; float L = length(d); if (distance(P, uC.xyz) < uQ.z) return; vec3 v = normalize(cameraPosition - P); d = L > 1e-4 ? d / L : vec3(0., 1., 0.); vec3 r = cross(d, v); float rl = length(r); r = rl > .05 ? r / rl : normalize(cross(v, vec3(.3, 1., .2)));
  float z = -(viewMatrix * vec4(P, 1.)).z, px = uE * z, w = stone ? (.010 + .022 * pow(h(s + 7.), 3.)) * (1. + (uP.z - 1.) * .45) : (.0035 + .003 * h(s + 7.)) * uP.z, ww = max(w, px * .7), ll = max(L + w * 2., ww * 2.), thin = min(1., w / ww); if (stone) { float a = uNow * (4. + 9. * h(s + 9.)); vec3 b = cross(v, r); d = normalize(r * cos(a) + b * sin(a)); r = cross(d, v); ll = ww * (1.3 + h(s + 11.)); }
  vec4 q = viewMatrix * vec4(P + r * position.x * ww + d * position.y * ll * .5 * (stone ? 2. : 1.), 1.); gl_Position = projectionMatrix * q; vQ = vec3(position.xy, -q.z); float near = 1. / (.25 + dot(P - uC.xyz, P - uC.xyz) / (uC.w * uC.w * .06)), f = smoothstep(0., .12, p) * thin * smoothstep(0., .25, uNow - uQ.x);
  vec3 fire = vec3(1., .42, .12) * uP.w * near; vC = stone ? vec4((vec3(.055, .052, .05) + fire * .3) * f, f * .95) : vec4((vec3(.36, .44, .54) + fire * 1.6) * f * .8, f * .16); if (stone) vQ.x += 4.; }`,
        fragmentShader: `${PARS} ${DEPTH} in vec3 vQ; flat in vec4 vC; out vec4 o; void main() { bool st = vQ.x > 2.; vec2 q = vec2(st ? vQ.x - 4. : vQ.x, vQ.y); float g = st ? smoothstep(1., .75, max(abs(q.x) + abs(q.y) * .35, abs(q.y) + abs(q.x) * .3)) : (1. - q.x * q.x) * (1. - q.y * q.y); o = vC * max(g, 0.) * clear_(vQ.z, .05); if (st) o.rgb *= .7 + .5 * q.y; }` });
      this.suck.push({ mesh: this.add(m, mm, 'spell.motes', 21), u, on: false });
    }
  }
  private add(g: THREE.BufferGeometry, m: THREE.Material, name: string, order: number) {
    const o = new THREE.Mesh(g, m); o.name = name; o.frustumCulled = false; o.renderOrder = order; o.visible = false; this.ctx.render.fxScene.add(o);
    o.onBeforeRender = (r) => { const t = r.getRenderTarget(), D = this.ctx.render.depth.texture; this.s.uRes.value.set(t ? t.width : r.domElement.width, t ? t.height : r.domElement.height); this.s.tDepth.value = D; this.s.uHasDepth.value = D ? 1 : 0; (m as THREE.RawShaderMaterial).uniformsNeedUpdate = true; }; return o;
  }
  begin() { this.n = 0; for (const s of this.suck) s.on = false; }
  /** 火团。heat 1 = 正常亮；tail 拖尾长几个半径 */
  fire(x: number, y: number, z: number, r: number, heat: number, dx = 0, dy = 1, dz = 0, tail = .4, seed = 0) { if (this.n >= BALLS || heat <= .004 || r <= 0) return; const i = this.n++; this.b0.setXYZW(i, x, y, z, r); this.b1.setXYZW(i, dx, dy, dz, tail); this.b2.setXY(i, heat, seed); }
  /** 0 = 掌心，1 = 引力。每个每帧只画一处 */
  motes(slot: 0 | 1, m: Motes) { const s = this.suck[slot]; s.on = m.amount > .004; (s.u.uC.value as THREE.Vector4).set(m.pos[0], m.pos[1], m.pos[2], m.radius); (s.u.uP.value as THREE.Vector4).set(m.amount, m.ground, m.size, m.warm); (s.u.uQ.value as THREE.Vector4).set(m.since, m.period, m.stop, 0); }
  end() {
    const c = this.ctx, cam = c.render.camera; this.s.uNow.value = c.time.now; this.geo.instanceCount = Math.max(1, this.n); this.ball.visible = this.n > 0; if (this.n) { this.b0.needsUpdate = this.b1.needsUpdate = this.b2.needsUpdate = true; }
    const px = 2 * Math.tan(cam.fov * Math.PI / 360) / Math.max(c.render.renderer.domElement.height * c.quality.scale * Math.max(c.quality.fxScale, .25), 200); for (const s of this.suck) { s.mesh.visible = s.on; s.u.uE.value = px; }
  }
}
