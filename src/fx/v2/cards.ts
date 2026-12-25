// 高分辨率序列图：六向受光 + 自发光 + 运动矢量，和旧图集同一套通道，但一套一张、一格最大 512。火和烟柱用，烟尘、元素那两路也从这里画。
// 用法：init 里 S.cards 已填好；late 里每帧 put 一次要画的，不 put 就没有。数据全由调用的人按 now 算，这里不记任何东西。
import * as THREE from 'three';
import type { CardSpec, Cards, Shared } from './types';
import { SKY, SKYVIS, LIGHTS_PARS } from '../../render/shared';
import { Clips, seek, type CardMeta } from './clip';
import { BB } from './volume';

const STRIDE = 24, MAX = 64;
const VERT = /* glsl */`precision highp float; precision highp int; precision highp sampler2D;
in vec3 position; in vec4 a0, a1, a2, a3, a4, a5; // a0 底边中点, 格高 | a1 两帧, 中间几成, 不透明度 | a2 染色, 自发光 | a3 翻面, 转角, 软接触厚度, 坐法(0 贴地 1 悬空 2 贴墙) | a4 墙法线, 横向拉宽 | a5 顺风歪(世界 x,z 每格高), 贴底淡出, 种子
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition, uSun, uSunDir, uFogP; uniform float uAsp; ${SKY}${SKYVIS}${LIGHTS_PARS}
out vec3 vPX, vNX, vPY, vNY, vPZ, vNZ, vUv; out vec2 vQ; flat out vec4 vF, vT, vP; out vec4 vFog;
void main() { const vec3 UP = vec3(0., 1., 0.); float H = a0.w, W = H * uAsp * a4.w; vec3 B = a0.xyz, C = B + UP * H * .4, to = cameraPosition - C; float dl = length(to); vec3 V = to / max(dl, 1e-3);
  float sy = abs(V.y), k = (a3.w == 1. ? .4 : 1.) * (1. - smoothstep(.45, .85, sy)); vec3 cr = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), R = cross(UP, V); float rl = length(R); R = normalize(mix(cr, R / max(rl, 1e-4), smoothstep(.06, .3, rl)) + cr * 1e-3); R = normalize(R - V * dot(R, V)); vec3 U = normalize(mix(cross(V, R), UP, k));
  float cs = cos(a3.y), sn = sin(a3.y); vec3 r2 = R * cs + U * sn; U = U * cs - R * sn; R = r2; vec3 F = normalize(cross(R, U)); vec2 uv = position.xy; if (a3.w == 0.) uv.y = uv.y * 1.03 - .03; // 贴地的底边压到路面以下，软接触来收
  float ctr = a3.w == 1. ? .5 : 0.; vec3 P = B + R * ((uv.x - .5) * W) + U * ((uv.y - ctr) * H) + vec3(a5.x, 0., a5.y) * (max(uv.y, 0.) * max(uv.y, 0.) * H); if (a3.w == 2.) P += a4.xyz * (H * .06 + uv.y * H * .05);
  float nk = dl / max(H * .5, .1), near = smoothstep(.30, .85, nk); vec4 v = viewMatrix * vec4(P, 1.); vUv = vec3(uv.x, uv.y, -v.z); vQ = (position.xy - .5) * 2.; vF = vec4(a1.xyz, a1.w * near); vT = a2; vP = vec4(a3.x, a3.z, a5.z, a5.w); gl_Position = near <= .003 ? vec4(2., 2., 2., 1.) : projectionMatrix * v;
  vec3 X = R * a3.x, PA = vec3(P.x, max(P.y, .4), P.z), zen = skyCol(UP, 7.) * skyVis(PA, UP), mid = (skyCol(normalize(vec3(1., .3, 0.)), 7.) + skyCol(normalize(vec3(-1., .3, 0.)), 7.) + skyCol(normalize(vec3(0., .3, 1.)), 7.) + skyCol(normalize(vec3(0., .3, -1.)), 7.)) * .25 * skyVis(PA, UP); if (uFlash.w > .01) { vec3 f = vec3(.72, .82, 1.) * uFlash.w * 4.; zen += f; mid += f * .5; }
  vec3 G = lightFlux(PA) * .05; G /= 1. + max(G.r, max(G.g, G.b)) / 1.2; if (a2.w > 0.) G *= .30; /* 自己那盏灯不许把自己的烟照成棕色 */ vec3 s = mid * .28 + G; vPX = vNX = vPZ = vNZ = s; vPY = zen * .34 + G * .6; vNY = mid * .08 + G; vec3 l = vec3(dot(uSunDir, X), dot(uSunDir, U), dot(uSunDir, F)), q = l * l, c = uSun * skyVis(PA, uSunDir);
  if (l.x > 0.) vPX += c * q.x; else vNX += c * q.x; if (l.y > 0.) vPY += c * q.y; else vNY += c * q.y; if (l.z > 0.) vPZ += c * q.z; else vNZ += c * q.z * 1.6;
  vec3 rd = P - cameraPosition; float t = length(rd); rd /= max(t, 1e-3); vFog.a = exp(-uFogP.x * max(0., t - 35.) * smoothstep(17., 87., t) * exp(-max((P.y + cameraPosition.y) * .5, 0.) * uFogP.y)); vFog.rgb = skyCol(normalize(vec3(rd.x, max(rd.y, 0.) * .6 + .05, rd.z)), 6.5) * uFogP.z; }`;
const FRAG = /* glsl */`precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D tA, tB, tM, tDepth, tNoise; uniform vec2 uRes, uMv; uniform vec4 uGrid; uniform float uHasDepth; ${BB} // uGrid：列、行、一格多少像素宽高
in vec3 vPX, vNX, vPY, vNY, vPZ, vNZ, vUv; in vec2 vQ; flat in vec4 vF, vT, vP; in vec4 vFog; out vec4 o;
vec2 cell(vec2 c, float f) { c = clamp(c, 1.5 / uGrid.zw, 1. - 1.5 / uGrid.zw); return (vec2(mod(f, uGrid.x), floor(f / uGrid.x + .001)) + c) / uGrid.xy; }
void main() {
  float z = vUv.z, fade = 1.; if (uHasDepth > .5) { float s = texelFetch(tDepth, ivec2(gl_FragCoord.xy / uRes * vec2(textureSize(tDepth, 0))), 0).r; fade = clamp((s - z) / vP.y + .5, 0., 1.); fade *= fade * (3. - 2. * fade); if (fade <= .002) discard; } fade *= smoothstep(.2, 1., z);
  vec2 c = vec2(vP.x < 0. ? 1. - vUv.x : vUv.x, abs(vUv.y)), sg = vec2(1., 1.); float t = vF.z; vec2 m0 = (texture(tM, cell(c, vF.x)).rg * 2. - 1.) * uMv, m1 = (texture(tM, cell(c, vF.y)).rg * 2. - 1.) * uMv, p = cell(c - m0 * t, vF.x), q = cell(c + m1 * (1. - t), vF.y);
  vec4 A = mix(texture(tA, p), texture(tA, q), t), B = mix(texture(tB, p), texture(tB, q), t); A.rgb *= A.rgb; B.rgb *= B.rgb; float a = A.a, op = vF.w; vec2 ns = c * 1.7 + vP.w; float n = texture(tNoise, ns).b * .6 + texture(tNoise, ns * 2.9 + .3).r * .4 - .5;
  float lo = clamp((1. - op) * (.7 + n * 1.4), 0., .95); a = clamp((a - lo) / (1. - lo), 0., 1.) * min(1., op * 3.) * fade; if (vP.z > 0.) a *= smoothstep(0., vP.z, vUv.y + n * vP.z * .6); // 变淡先从薄处烂
  if (vT.w > 0.) { float e = abs(c.x - .5) * 2.; a *= smoothstep(.95, .35, vUv.y + n * .7) * smoothstep(1., .5, e + n * .6 + vUv.y * .15); } // 带火的那种：火上头的烟自己散成碎絮，不露出图的方框，上面接烟柱
  vec3 L = A.r * vPX + A.g * vNX + A.b * vPY + B.r * vNY + B.g * vNZ + B.b * vPZ, C = L * vT.rgb * a; float le = (B.a * 14. - 12.) * .6931, E = max(exp(le) - 3.4e-4, 0.);
  if (vT.w > 0. && E > 0.) { float f = 1. - exp(-E * 5.); a = max(a, f * .85 * fade * min(1., op * 1.5)); } /* 火焰本身也挡东西：亮的地方后面看不穿，不是贴上去的一层纱 */
  if (vT.w > 0. && E > 0.) C += chroma(1. / (1. / 2200. - le / 23206.)) * (E * vT.w * fade * min(1., op * 1.5)); if (a < .003 && C.r < .002) discard; o = vec4(C * vFog.a + vFog.rgb * (a * (1. - vFog.a)), a); }`;

class Layer {
  n = 0; readonly src = new Float32Array(MAX * STRIDE); private out = new Float32Array(MAX * STRIDE); private geo = new THREE.InstancedBufferGeometry(); private buf; readonly mesh: THREE.Mesh; private key = new Float32Array(MAX); private ord: number[] = []; near = 1e9; readonly u: Record<string, THREE.IUniform>;
  constructor(S: Shared, readonly m: CardMeta, t: { A: THREE.Texture; B: THREE.Texture; M: THREE.Texture }, shared: Record<string, THREE.IUniform>) {
    const g = this.geo, p: number[] = [], ix: number[] = []; for (let y = 0; y <= 5; y++) for (let x = 0; x <= 2; x++) p.push(x / 2, y / 5, 0); for (let y = 0; y < 5; y++) for (let x = 0; x < 2; x++) { const a = y * 3 + x; ix.push(a, a + 1, a + 4, a, a + 4, a + 3); } g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix);
    this.buf = new THREE.InstancedInterleavedBuffer(this.out, STRIDE, 1); this.buf.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < STRIDE / 4; i++) g.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)); g.instanceCount = 0;
    this.u = { ...S.u, ...shared, tA: { value: t.A }, tB: { value: t.B }, tM: { value: t.M }, uAsp: { value: m.aspect }, uMv: { value: new THREE.Vector2(m.mv[0], m.mv[1]) }, uGrid: { value: new THREE.Vector4(m.cols, m.h / m.cell[1], m.cell[0], m.cell[1]) } };
    const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, name: 'fx2.cards' });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.name = 'fx2.card.' + m.name; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.onBeforeRender = r => { const t = r.getRenderTarget(), v = shared.uRes.value as THREE.Vector2; v.set(t ? t.width : r.domElement.width, t ? t.height : r.domElement.height); mat.uniformsNeedUpdate = true; }; for (let i = 0; i < MAX; i++) this.ord.push(i);
  }
  /** 占屏面积（相当于几张整屏） */ cover(cam: THREE.PerspectiveCamera) { let s = 0; const f = cam.projectionMatrix.elements[5], p = cam.position; for (let i = 0; i < this.n; i++) { const o = i * STRIDE, d = this.src, h = d[o + 3], q = Math.max(Math.hypot(d[o] - p.x, d[o + 1] + h * .4 - p.y, d[o + 2] - p.z), .5); s += Math.min(1, h * f / q * .5) * Math.min(1, h * this.m.aspect * d[o + 19] * f / cam.aspect / q * .5); } return s; }
  /** 由远到近排好、上传。q 是配额：不够时先丢占屏大的那几张的浓度，不突然少一张 */
  flush(cam: THREE.PerspectiveCamera) {
    const n = this.n, k = this.key, d = this.src, p = cam.position, O = this.ord; this.near = 1e9; for (let i = 0; i < n; i++) { const o = i * STRIDE; k[i] = (d[o] - p.x) ** 2 + (d[o + 1] - p.y) ** 2 + (d[o + 2] - p.z) ** 2; if (k[i] < this.near) this.near = k[i]; }
    for (let i = 0; i < n; i++) { let j = i; const v = i; while (j > 0 && k[O[j - 1]] < k[v]) { O[j] = O[j - 1]; j--; } O[j] = v; } for (let i = 0; i < n; i++) { const a = i * STRIDE, b = O[i] * STRIDE; for (let j = 0; j < STRIDE; j++) this.out[a + j] = d[b + j]; }
    this.geo.instanceCount = n; this.mesh.visible = n > 0; if (n) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, n * STRIDE); this.buf.needsUpdate = true; }
  }
}
const Q = new Float64Array(4), G = { e: 0, y: .3, k: 1500 };
export class FireCards implements Cards {
  private layers = new Map<string, Layer>(); private list: Layer[] = []; private s; drawn = 0; private stamp = -1;
  constructor(private S: Shared, private clips: Clips) { this.s = { uRes: { value: new THREE.Vector2(1, 1) }, uSun: { value: new THREE.Vector3(.35, .24, .16) }, uSunDir: { value: new THREE.Vector3(-.8, .52, .3).normalize() }, uFogP: { value: new THREE.Vector3(.0032, .035, .62) } }; }
  async load(base: string) { for (const m of this.clips.pack.card) { const l = new Layer(this.S, m, await this.clips.card(base, m), this.s); this.layers.set(m.name, l); this.list.push(l); this.S.layer.add(l.mesh); } }
  has(n: string) { return this.layers.has(n); }
  get names() { return this.list.map(l => l.m.name); }
  /** 清空。平时不用自己调：新的一帧第一次 put 会自动清掉上一帧的，几路谁先谁后都行 */
  begin() { this.stamp = this.S.ctx.time.frame; for (const l of this.list) l.n = 0; }
  put(c: CardSpec & { /** 横向拉宽几倍 */ wide?: number; /** 顺风歪：每一格高往世界 x、z 偏几格高 */ lean?: [number, number]; /** 底部淡出到多高（格高的几成），悬空的烟用 */ foot?: number; seed?: number }) {
    if (this.stamp !== this.S.ctx.time.frame) this.begin(); const l = this.layers.get(c.layer); if (!l || l.n >= MAX || c.opacity <= .004) return; const m = l.m, o = l.n++ * STRIDE, d = l.src; seek(m.times, c.t, m.loop, Q);
    d[o] = c.x; d[o + 1] = c.y; d[o + 2] = c.z; d[o + 3] = c.h; d[o + 4] = Q[0]; d[o + 5] = Q[1]; d[o + 6] = Q[2]; d[o + 7] = c.opacity; d[o + 8] = c.tint[0]; d[o + 9] = c.tint[1]; d[o + 10] = c.tint[2]; d[o + 11] = c.glow; d[o + 12] = c.flip ? -1 : 1; d[o + 13] = c.roll ?? 0; d[o + 14] = c.thick ?? Math.max(.15, c.h * .12); d[o + 15] = c.sit === 'ground' ? 0 : c.sit === 'air' ? 1 : 2;
    const n = c.n; d[o + 16] = n ? n[0] : 0; d[o + 17] = n ? n[1] : 0; d[o + 18] = n ? n[2] : 0; d[o + 19] = c.wide ?? 1; const e = c.lean; d[o + 20] = e ? e[0] : 0; d[o + 21] = e ? e[1] : 0; d[o + 22] = c.foot ?? 0; d[o + 23] = c.seed ?? 0;
  }
  glow(layer: string, t: number) { const l = this.layers.get(layer); if (!l) { G.e = 0; return G; } const T = l.m.glow; seek(l.m.times, t, l.m.loop, Q); const a = T[Q[0]], b = T[Q[1]], w = Q[2]; G.e = a[0] + (b[0] - a[0]) * w; G.y = a[1] + (b[1] - a[1]) * w; G.k = a[2] + (b[2] - a[2]) * w; return G; }
  /** 外壳里各路都 put 完以后由画的人收尾：要在渲染前一刻，那时机位才定 */
  end() { if (this.stamp !== this.S.ctx.time.frame) this.begin(); const cam = this.S.ctx.render.camera; let w = 0, n = 0; for (const l of this.list) { if (l.n) w += l.cover(cam); l.flush(cam); n += l.n; } this.drawn = n; this.S.fill('序列图', w); let r = 0; for (const l of this.list) if (l.n) { r = 0; for (const o of this.list) if (o.n && o.near > l.near) r++; l.mesh.renderOrder = 10.2 + r * .02; } }
  sky(sun: THREE.Vector3, dir: THREE.Vector3, fog: THREE.Vector3) { this.s.uSun.value.copy(sun); this.s.uSunDir.value.copy(dir); this.s.uFogP.value.copy(fog); }
  probe(out: number[]) { for (const l of this.list) for (let i = 0; i < l.n * STRIDE; i++) out.push(l.src[i]); }
}
