// 水：溅起来的水冠、冲击波从湿路面掀起的一圈水帘、断管的水柱。都是一张会破的水膜：越薄洞越多，洞边收成亮的细丝，最后只剩水珠（水珠在 sparks.ts）。
import * as THREE from 'three';
import { SKY, SKYVIS, LIGHTS_PARS } from '../../render/shared';
import type { Shared } from './types';
import { Pool } from './sparks';
import { JET, JETS } from './jet';

export const enum Wt { Crown = 0, Front = 1, Jet = 2 }
const NU = 72, NV = 12;
export class Water {
  readonly pool: Pool; readonly mesh: THREE.Mesh; readonly jets: THREE.Mesh;
  constructor(S: Shared, n: number, extra: Record<string, THREE.IUniform>) {
    this.pool = new Pool(n, 12); const P: number[] = [], ix: number[] = []; for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) P.push(i / NU, j / NV, 0); for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = j * (NU + 1) + i, b = a + NU + 1; ix.push(a, a + 1, b, a + 1, b + 1, b); }
    const pos = new THREE.Float32BufferAttribute(P, 3), geo = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', pos); g.setIndex(ix); return g; }, g = geo(); this.pool.attrs(g, 'd'); g.instanceCount = n;
    const js = new Float32Array(JETS * 2 * 12); for (let i = 0; i < JETS * 2; i++) { js[i * 12 + 6] = i >> 1; js[i * 12 + 7] = Wt.Jet; js[i * 12 + 8] = i & 1; } const jb = new THREE.InstancedInterleavedBuffer(js, 12, 1), gj = geo(); for (let i = 0; i < 3; i++) gj.setAttribute('d' + i, new THREE.InterleavedBufferAttribute(jb, 4, i * 4)); gj.instanceCount = JETS * 2;
    const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { uNow: S.u.uNow, tNoise: S.u.tNoise, tSky: S.u.tSky, uSkyR: S.u.uSkyR, uFlash: S.u.uFlash, tSkyVis: S.u.tSkyVis, uSkyVisOn: S.u.uSkyVisOn, tLights: S.u.tLights, tGrid: S.u.tGrid, ...extra }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: /* glsl */`precision highp float; precision highp int; precision highp sampler2D; in vec3 position; in vec4 d0, d1, d2; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform float uNow; uniform sampler2D tNoise; out vec3 vP; out vec4 vT; flat out vec3 vUp, vLg; ${SKY}${SKYVIS}${LIGHTS_PARS}${JET}
vec3 lim(vec3 c, float m) { return c * min(1., m / max(max(c.r, max(c.g, c.b)), 1e-4)); }
// d0 中心,出生 | d1 起始半径,最大半径,高,种类 | d2 种子（水柱是里外层）,寿命,快慢,稠
void main() { gl_Position = vec4(2., 2., 2., 1.); vP = vUp = vLg = vec3(0.); vT = vec4(0.); float ty = d1.w, u = position.x, v = position.y, th = u * 6.2831853; vec2 c = vec2(cos(th), sin(th)); vec3 o;
  if (ty > 1.5) { int i = int(d1.z); if (!jetOn(float(i) + 9.)) return; vec4 q = uJetP[i]; float t = uNow - uJet[i].w, T = .2 + 2.04 * q.x / 9.81, s = v * T, e = t - s; if (e < 0.) { s = t; e = 0.; } float n = textureLod(tNoise, vec2(u * 2., e * .9 + d2.x * .37), 1.).r, w = textureLod(tNoise, vec2(u, e * .31 + .5), 2.).g; o = jetAt(i, max(e, 0.), s, c, (d2.x > .5 ? 1. : .5) * (.5 + n) * (.5 + .5 * q.z) * (.7 + .6 * w)); if (e > q.y) return; o.y = max(o.y, uJet[i].y);
    vT = vec4(u * 2., e * 2.2 + d2.x * .4, (d2.x > .5 ? .5 : .9) * smoothstep(d2.x > .5 ? .22 : .34, .05, v) * (.8 + .4 * n) * smoothstep(0., .02, v), .85); }
  else { float t = uNow - d0.w, a = t / d2.y; if (a < 0. || a > 1.) return; float sd = d2.x * 37., R1 = mix(d1.x, d1.y, 1. - exp(-t / d2.z)), n = textureLod(tNoise, vec2(u * (ty > .5 ? 5. : 2.) + sd, sd), 1.).r, f = textureLod(tNoise, vec2(u * (ty > .5 ? 9. : 3.) + sd * 1.7, sd), 3.).b, aa = clamp(a * (.8 + .5 * n), 0., 1.), H = d1.z * (.45 + .9 * n + (ty > .5 ? .25 : .9) * f * f * smoothstep(.55, 1., v)) * 4. * aa * (1. - aa);
    float lean = ty > .5 ? .55 : .42 + .5 * a; R1 *= .94 + .12 * n; o = d0.xyz + vec3(c.x, 0., c.y) * (R1 + H * lean * v * v + (ty > .5 ? 0. : R1 * .1 * v)) + vec3(0., v * H, 0.); vT = vec4(u * max(1., floor(6.2831853 * d1.y / 2.1)), v * d1.z * .7 - t * 1.4 + sd, d2.w * (1. - a) * (1. - (ty > .5 ? .75 : .55) * v) * smoothstep(0., .06, a), ty > .5 ? .8 : .5); }
  vP = o; vUp = skyCol(vec3(0., 1., 0.), 6.) * skyVis(o + vec3(0., .5, 0.), vec3(0., 1., 0.)); vLg = lim(lightFlux(o + vec3(0., .3, 0.)), 14.); /* 火边上的水再亮也不该白成一片 */ gl_Position = projectionMatrix * viewMatrix * vec4(o, 1.); }`,
      fragmentShader: /* glsl */`precision highp float; precision highp int; precision highp sampler2D; in vec3 vP; in vec4 vT; flat in vec3 vUp, vLg; out vec4 o; uniform vec3 cameraPosition; uniform sampler2D tNoise; ${SKY}
void main() { if (vT.z <= .004) discard; vec2 q = vec2(vT.x, vT.y * .5); vec4 a = texture(tNoise, q), b = texture(tNoise, q * 3. + .31); /* 横向的倍数必须是整数，不然接缝看得见 */ float web = a.b * .5 + b.b * .3 + a.r * .2, cut = 1. - vT.z * 1.15, fw = clamp(fwidth(web), .02, .25), h = smoothstep(cut - fw, cut + fw + .03, web); if (h < .02) discard;
  float rim = smoothstep(.16, .0, web - cut), foam = clamp(vT.w * (.35 + 1.1 * b.r) + rim * .25 - .2, 0., 1.);
  vec3 V = normalize(cameraPosition - vP), n = normalize(V * .75 + vec3(0., .25, 0.) + (vec3(a.r, a.g, b.r) - .5) * 2.2 + (vec3(b.g, b.b, a.b) - .5) * 1.1); /* 不用屏幕导数求法线，那样是两像素一块的马赛克 */ float F = .03 + .97 * pow(1. - max(dot(n, V), 0.), 5.); vec3 R = reflect(-V, n);
  vec3 env = R.y > 0. ? skyCol(R, 3.) * smoothstep(-.1, .5, R.y) : vUp * .12; env += vLg * .05 * smoothstep(.2, .9, abs(n.x + n.z)); vec3 white = (vUp * .62 + vLg * .10) * (.65 + .5 * n.y); // 掺了气的水是散射，发白；清的水膜只看得见反光和边
  float al = h * mix(.16 + .5 * F + rim * .25, .78, foam); o = vec4((env * (F * 1.5 + rim * .22) * (1. - foam) + white * foam * .78 + white * .10) * h, al); }` }); m.forceSinglePass = true;
    const mesh = (g: THREE.BufferGeometry, name: string) => { const o = new THREE.Mesh(g, m); o.name = name; o.frustumCulled = false; o.renderOrder = 6; o.visible = false; o.layers.set(2); o.userData.reflect = false; return o; }; this.mesh = mesh(g, 'fx2.water'); this.jets = mesh(gj, 'fx2.jets');
  }
  add(kind: Wt, x: number, y: number, z: number, r0: number, r1: number, h: number, life: number, tau: number, thick: number, seed: number, birth: number, created: number) { const a = this.pool.arr, o = this.pool.take(birth, birth + life, created); a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 4] = r0; a[o + 5] = r1; a[o + 6] = h; a[o + 7] = kind; a[o + 8] = seed; a[o + 9] = life; a[o + 10] = tau; a[o + 11] = thick; }
}
