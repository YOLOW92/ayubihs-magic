// 离了地的灰和汽：窗口横喷、半空炸开的灰、断口往下漏的灰瀑布、碎块拖尾、蒸汽、哈气。每团是一个用噪声啃过边的球，沿视线走几步，有厚度、有明暗、人和墙穿得进去。不用贴图。
import * as THREE from 'three';
import type { Shared } from './types';
import { MARCH, OVER, SLICE, unit, HEAD0 } from './dust';
import { SKY } from '../../render/shared';

export const BALLS = 420, DRAWN = 150; const ST = 16;
const vert = /* glsl */`${HEAD0} in vec3 position; in vec4 a0, a1, a2, a3; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition, uSunDir; ${SKY}${SLICE}
flat out vec4 vC, vT, vN; flat out vec3 vZen, vMid, vLi; out vec3 vD; out float vZ;
void main() { vec3 c = a0.xyz, f = c - cameraPosition; float d = max(length(f), 1e-3), R = a0.w; f /= d; vec3 r = normalize(cross(f, vec3(0., 1., 0.)) + vec3(1e-4, 0., 0.)), u = cross(r, f); vec2 q = position.xy * 2. - 1.; float k = R * 1.04 / max(sqrt(max(1. - R * R / (d * d), .04)), .2); // 透视里球的轮廓比半径大一点
  vec3 P = d < R * 1.6 ? cameraPosition + f * max(.3, d - R * .2) + (r * q.x + u * q.y) * R * 2.2 : c + (r * q.x + u * q.y) * k; vec4 v = viewMatrix * vec4(P, 1.); gl_Position = projectionMatrix * v; vD = (P - cameraPosition) / max(-v.z, .05); vZ = -v.z; vC = a0; vT = a1; vN = a2;
  vZen = skyCol(vec3(0., 1., 0.), 7.); vMid = vZen * .4 + (skyCol(normalize(vec3(uSunDir.x, .22, uSunDir.z)), 7.) + skyCol(normalize(vec3(-uSunDir.x, .22, -uSunDir.z)), 7.)) * .3; vec4 li = litAt(c.xz / 240. + .5, c.y); float on = step(0., 118. - max(abs(c.x), abs(c.z))); vec3 g = mix(vec3(0.), li.rgb, on) * a3.x; vLi = g / (1. + max(g.r, max(g.g, g.b)) * .12); li.a = pow(li.a, .55); vZen *= mix(1., li.a, on); vMid *= mix(1., li.a, on); }`;
const frag = /* glsl */`${MARCH.replace('flat in vec3 vZen, vMid;', 'flat in vec3 vZen, vMid, vLi; flat in vec4 vC, vT, vN; in float vZ;')} uniform sampler3D tN3;
// vC 球心、半径 | vT 颜色、正中看穿过去的光学厚度 | vN 噪声的起点、翻滚到哪、每个半径几个包
void main() { vec3 O = cameraPosition - vC.xyz, D = vD; float R = vC.w, a = dot(D, D), b = dot(O, D), c = dot(O, O) - R * R, h = b * b - a * c; if (h <= 0.) discard; h = sqrt(h); float s0 = max((-b - h) / a, .15), s1 = min((-b + h) / a, sceneZ()); if (s1 <= s0) discard; float len = sqrt(a);
  const int N = 5; float ds = (s1 - s0) / float(N), s = s0 + ds * ign(gl_FragCoord.xy), Tr = 1., W = 0.; vec3 L = vec3(0.); float cs = cos(vN.z), sn = sin(vN.z), sig = vT.w / R * .8 * smoothstep(.2, 1.6, vZ);
  for (int i = 0; i < N; i++, s += ds) { vec3 p = (O + D * s) / R; float d = length(p); vec3 q = vec3(p.x, p.y * cs - p.z * sn, p.y * sn + p.z * cs) * vN.w * .25 + vec3(vN.x, vN.y - vN.z * .07, vN.x * 3.7); vec4 n = textureLod(tN3, q, 0.); float m = clamp((n.r * .7 + textureLod(tN3, q * 2.7, 0.).g * .3 - .5) * 1.8 + .5, 0., 1.);
    float f = smoothstep(.92, .50, d + (.5 - m) * 1.25) * smoothstep(1., .8, d); if (f < .004) continue; float al = 1. - exp(-f * sig * ds * len), sh = mix(.34, 1.5, n.b); L += Tr * al * ((vZen * (.24 + .52 * smoothstep(-.8, .8, p.y + (m - .5))) + vMid * .18) * sh + vLi * mix(.7, 1.25, n.b)); W += Tr * al * s; Tr *= 1. - al; }
  float A = 1. - Tr; if (A < .003) discard; o = fogged(L * vT.rgb, A, cameraPosition + D * (W / A)); }`;

export class Puffs {
  readonly mesh: THREE.Mesh; n = 0; drawn = 0; cover = 0; private d = new Float32Array(BALLS * ST); private out = new Float32Array(DRAWN * ST); private key = new Float32Array(BALLS); private ix: number[] = []; private buf: THREE.InstancedInterleavedBuffer; private g: THREE.InstancedBufferGeometry;
  constructor(private S: Shared, u: Record<string, THREE.IUniform>) {
    const g = this.g = new THREE.InstancedBufferGeometry(), q = unit(); g.setAttribute('position', q.getAttribute('position')); g.setIndex(q.getIndex()); g.instanceCount = 0; this.buf = new THREE.InstancedInterleavedBuffer(this.out, ST, 1); this.buf.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < 4; i++) g.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4));
    this.mesh = new THREE.Mesh(g, new THREE.RawShaderMaterial({ ...OVER, vertexShader: vert, fragmentShader: frag, uniforms: u })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 10.4; this.mesh.name = 'fx2.puffs'; this.mesh.visible = false;
    this.mesh.onBeforeRender = (r, _s, _c, _g, m) => { const t = r.getRenderTarget(); (u.uRes.value as THREE.Vector2).set(t ? t.width : r.domElement.width, t ? t.height : r.domElement.height); (m as THREE.RawShaderMaterial).uniformsNeedUpdate = true; }; this.ix.length = 0;
  }
  private byArea = (a: number, b: number) => this.d[b * ST + 13] * Math.min(1, this.d[b * ST + 7]) - this.d[a * ST + 13] * Math.min(1, this.d[a * ST + 7]);
  private byDepth = (a: number, b: number) => this.key[b] - this.key[a];
  begin() { this.n = 0; }
  /** 放一团：球心、半径、颜色、光学厚度、种子、翻滚（弧度）、几个包、受灯光多少 */
  put(x: number, y: number, z: number, r: number, tint: readonly number[], tau: number, seed: number, roll: number, lumps = 1.6, light = .16) {
    if (tau < .01 || r <= 0 || this.n >= BALLS) return; const k = this.n++ * ST, d = this.d; d[k] = x; d[k + 1] = y; d[k + 2] = z; d[k + 3] = r; d[k + 4] = tint[0]; d[k + 5] = tint[1]; d[k + 6] = tint[2]; d[k + 7] = tau; d[k + 8] = seed * 7.13 % 1; d[k + 9] = seed * 3.71 % 1; d[k + 10] = roll; d[k + 11] = lumps; d[k + 12] = light; d[k + 13] = d[k + 14] = d[k + 15] = 0;
  }
  /** 裁剪、按屏幕面积限量、远到近排好。budget 是相当于几张满屏 */
  end(budget: number) {
    const c = this.S.ctx.render.camera, e = c.matrixWorldInverse.elements, f = c.projectionMatrix.elements[5], as = f / c.projectionMatrix.elements[0], d = this.d, K = this.key, ix = this.ix; let m = 0; ix.length = 0; this.cover = 0;
    for (let i = 0; i < this.n; i++) { const k = i * ST, x = d[k], y = d[k + 1], z = d[k + 2], r = d[k + 3], vz = -(e[2] * x + e[6] * y + e[10] * z + e[14]); if (vz < -r) continue; const w = Math.max(vz, .6), vx = (e[0] * x + e[4] * y + e[8] * z + e[12]) / w * f / as, vy = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w * f, hy = r / w * f, hx = hy / as; if (Math.abs(vx) > 1 + hx || Math.abs(vy) > 1 + hy || hy < .004) continue; const cov = Math.min(1, hx) * Math.min(1, hy) * .78; K[i] = vz; d[k + 13] = cov; ix.push(i); }
    ix.sort(this.byArea); let keep = 0; for (let j = 0; j < ix.length && j < DRAWN; j++) { const k = ix[j] * ST; this.cover += d[k + 13]; const w = Math.min(clamp01((budget * 1.15 - this.cover) / (budget * .25)), ix.length > DRAWN ? Math.min(1, (DRAWN - j) / 30) : 1); if (w <= .02) continue; d[k + 7] *= w; ix[keep++] = ix[j]; } ix.length = keep;
    ix.sort(this.byDepth); for (const i of ix) { const k = i * ST, o = m++ * ST; for (let j = 0; j < ST; j++) this.out[o + j] = d[k + j]; } this.g.instanceCount = this.drawn = m; this.mesh.visible = m > 0; if (m) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, m * ST); this.buf.needsUpdate = true; }
  }
  /** 只读，算前后分界用 */ get data0() { return this.d; }
  data() { return this.d.slice(0, this.n * ST); }
}
const clamp01 = (x: number) => x < 0 ? 0 : x > 1 ? 1 : x;
