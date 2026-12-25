// 黑烟柱：一根连着的体积，不是一串面片。根部完全不透，越往上越宽越淡，被风压弯；大包跟着上升的气流往上翻，包的大小跟柱子的粗细走。
import * as THREE from 'three';
import type { Shared } from './types';
import { MARCH, OVER, SLICE, unit, BOXV } from './dust';

export const PLUMES = 5;
const frag = /* glsl */`${MARCH} uniform sampler3D tN3; uniform vec3 uLo, uHi, uSunDir; uniform vec4 uB, uR, uQ, uTint; uniform vec2 uW; uniform int uSteps; ${SLICE}
// uB 根部、根半径 | uR 升到多高、下端断在多高、上升速度、浓度 | uQ 种子、总高、灯的倍数、- | uW 风（每升一米歪多少米）
float rad(float y) { return uB.w * .85 + .155 * y; } vec2 mid(float y) { return uB.xz + uW * y * (y / (y + uB.w * 5.)); }
void main() { vec3 O = cameraPosition, D = vD, m = 1. / D, a = (uLo - O) * m, b = (uHi - O) * m, lo = min(a, b), hi = max(a, b); float s0 = max(max(lo.x, max(lo.y, lo.z)), .2), s1 = min(min(hi.x, min(hi.y, hi.z)), sceneZ()); if (s1 <= s0) discard;
  // 柱子歪着，盒子大半是空的：先按圆柱收两遍
  float A = dot(D.xz, D.xz), y0 = .5 * (uLo.y + uHi.y), sc = s0, bb = 0.; for (int i = 0; i < 3; i++) { vec2 c = mid(clamp(y0 - uB.y, 0., uQ.y)); sc = -dot(O.xz - c, D.xz) / max(A, 1e-4); y0 = clamp(O.y + D.y * sc, uLo.y, uHi.y); bb = length(O.xz + D.xz * sc - c); }
  float yy = max(y0 - uB.y, 0.), R = rad(yy) * 1.35 + abs(D.y) * rad(yy) * .6; if (bb > R * 1.15 && abs(D.y) < .45 * sqrt(A)) discard; if (abs(D.y) < 1.2 * sqrt(A)) { float h = R * 1.5 / max(sqrt(A), .2); s0 = max(s0, sc - h); s1 = min(s1, sc + h); if (s1 <= s0) discard; }
  float n0 = float(uSteps), ds = (s1 - s0) / n0, s = s0 + ds * ign(gl_FragCoord.xy), len = length(D) * ds, Tr = 1., W = 0.; vec3 L = vec3(0.); float ph0 = fract(uNow / 1.5 + uQ.x), ph1 = fract(ph0 + .5), wt = abs(ph0 * 2. - 1.); vec4 li = litAt(mid(3.) / 240. + .5, uB.y + 2.);
  for (int i = 0; i < uSteps; i++, s += ds) { vec3 P = O + D * s; float y = P.y - uB.y; if (y < 0. || y > uR.x + 2.) continue; float r = rad(y); vec2 q = P.xz - mid(y); float d = length(q) / r; if (d > 1.45) continue;
    float et = log(r / uB.w) * 6.45; vec3 k = vec3(q.x / r, et, q.y / r) * .27 + vec3(uQ.x, 0., uQ.x * 2.7), v = vec3(0., uR.z * 1.5 / r * .27 * (1. - .45 * d * d), 0.); vec4 n1 = mix(textureLod(tN3, k - v * (ph0 - .5), 0.), textureLod(tN3, k + vec3(.41, .23, .67) - v * (ph1 - .5), 0.), wt), n2 = textureLod(tN3, k * 2.9 - v * fract(uNow * .23) * 0. - vec3(0., uNow * .12, 0.), 0.);
    float n = clamp((n1.r * .74 + n2.g * .26 - .5) * 1.8 + .5, 0., 1.), f = smoothstep(1.02, .62, d + (.5 - n) * 1.15) * smoothstep(uR.x, uR.x - r * 1.6, y + (.5 - n) * r) * smoothstep(uR.y - r * .6, uR.y + r * 2.2 + uB.w, y + (n - .5) * r * 2.) * smoothstep(uQ.y, uQ.y * .55, y + (.5 - n1.a) * uQ.y * .5); if (f < .004) continue;
    float al = 1. - exp(-f * uR.w * pow(uB.w / r, 1.05) * mix(1., .35 + 1.3 * smoothstep(.3, .75, n1.a), smoothstep(3., 14., y / uB.w)) * len), sh = mix(.35, 1.7, mix(n1.b, n2.b, .25)); vec3 S = (vZen * .42 + vMid * .16) * sh; if (uFlash.w > .01) S += vec3(.72, .82, 1.) * uFlash.w * 2.6 * sh; vec3 g = li.rgb * uQ.z * exp(-y * .16 / max(uB.w, .5)) * 1.6; g /= 1. + max(g.r, max(g.g, g.b)) * .35; S += g * mix(.6, 1.3, 1. - n1.b);
    L += Tr * al * S; W += Tr * al * s; Tr *= 1. - al; if (Tr < .015) break; }
  float al = 1. - Tr; if (al < .003) discard; o = fogged(L * uTint.rgb, al, O + D * (W / al)); }`;

export interface PlumeP { x: number; y: number; z: number; /** 根半径 */ r: number; /** 现在顶在多高 */ top: number; /** 断气以后下端升到多高，没断是 -99 */ foot: number; /** 总高 */ H: number; v: number; dens: number; seed: number; wx: number; wz: number; tint: readonly number[] }
const BY = (a: { d: number }, b: { d: number }) => a.d - b.d;
export class Plumes {
  readonly meshes: THREE.Mesh[] = []; n = 0; cover = 0; private list: (PlumeP & { d: number })[] = [];
  constructor(private S: Shared, u: Record<string, THREE.IUniform>) {
    for (let i = 0; i < PLUMES; i++) { const V = () => ({ value: new THREE.Vector4() }), m = new THREE.Mesh(unit(), new THREE.RawShaderMaterial({ ...OVER, vertexShader: BOXV, fragmentShader: frag, uniforms: { ...u, uLo: { value: new THREE.Vector3() }, uHi: { value: new THREE.Vector3() }, uB: V(), uR: V(), uQ: V(), uTint: V(), uW: { value: new THREE.Vector2() }, uSteps: { value: 22 } } })); m.frustumCulled = false; m.renderOrder = 9.5 + i * .01; m.visible = false; m.name = 'fx2.plume'; m.onBeforeRender = (r, _s, c, _g, mat) => { const t = r.getRenderTarget(), M = mat as THREE.RawShaderMaterial; (u.uRes.value as THREE.Vector2).set(t ? t.width : r.domElement.width, t ? t.height : r.domElement.height); if (c !== this.S.ctx.render.camera) M.uniforms.uSteps.value = 9; else M.uniforms.uSteps.value = m.userData.steps; M.uniformsNeedUpdate = true; }; this.meshes.push(m); }
  }
  begin() { this.n = 0; }
  put(p: PlumeP) { let q = this.list[this.n]; if (!q) this.list.push(q = { ...p, d: 0 }); else Object.assign(q, p); const c = this.S.ctx.render.camera.position; q.d = Math.hypot(p.x - c.x, p.z - c.z); this.n++; }
  /** 近的先占名额；画的时候远的在前 */
  end(quota: number) {
    const L = this.list, cam = this.S.ctx.render.camera; for (let i = this.n; i < L.length; i++) L[i].d = 1e9; L.sort(BY); this.cover = 0; for (let i = 0; i < PLUMES; i++) { const m = this.meshes[PLUMES - 1 - i], p = L[i]; if (i >= this.n || p.dens < .01) { m.visible = false; continue; } m.visible = true; const u = (m.material as THREE.RawShaderMaterial).uniforms, h = Math.min(p.top + 2, p.H), R = (p.r + .155 * h) * 1.4, ex = p.wx * h, ez = p.wz * h, b = p.y + Math.max(p.foot - p.r, 0);
      (u.uLo.value as THREE.Vector3).set(p.x + Math.min(ex, 0) - R, b, p.z + Math.min(ez, 0) - R); (u.uHi.value as THREE.Vector3).set(p.x + Math.max(ex, 0) + R, p.y + h, p.z + Math.max(ez, 0) + R); (u.uB.value as THREE.Vector4).set(p.x, p.y, p.z, p.r); (u.uR.value as THREE.Vector4).set(p.top, p.foot, p.v, p.dens); (u.uQ.value as THREE.Vector4).set(p.seed, p.H, .16, 0); (u.uTint.value as THREE.Vector4).set(p.tint[0], p.tint[1], p.tint[2], 1); (u.uW.value as THREE.Vector2).set(p.wx, p.wz);
      const f = 1 / Math.tan(cam.fov * Math.PI / 360), a = Math.min(1, R * f / cam.aspect / Math.max(p.d, 1)) * Math.min(1, h * f / 2 / Math.max(p.d, 1)); m.userData.steps = Math.max(9, Math.round((a > .02 ? 24 : 14) * quota)); this.cover += a * m.userData.steps * .55; } }
  hide() { for (const m of this.meshes) m.visible = false; }
}
