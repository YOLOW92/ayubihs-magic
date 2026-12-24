// 体积面片：一次实例化画完全部烟火。贴图是 assets-src/fx 模拟烘出来的图集数组：
// A = 右、左、上三个方向打光的结果 + 不透明度；B = 下、后、前 + 自发光（对数编码）；M = 帧间运动矢量。
import * as THREE from 'three';
import { U, SKY, SKYVIS, LIGHTS_PARS } from '../render/shared';

/** 每帧最多算 MAX_SPRITES 张候选，按屏幕面积挑，最多画 DRAWN 张 */
export const MAX_SPRITES = 640, DRAWN = 200, STRIDE = 28;

const vert = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
in vec3 position; // xy 0..1
in vec4 a0, a1, a2, a3, a4, a5, a6;
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform vec3 uSun, uSunDir, uFogP; // uFogP：浓度、随高度衰减、天色系数
${SKY}${SKYVIS}${LIGHTS_PARS}
out vec3 vPX, vNX, vPY, vNY, vPZ, vNZ, vUv; out vec2 vQ; flat out vec2 vSz; out vec4 vFog; flat out vec4 vTex, vCol, vPar;
vec3 zen; vec3 amb(vec3 d, vec3 P, float th) { vec3 h = normalize(vec3(d.x, max(d.y, .12), d.z)); return mix(skyCol(h, 7.), zen * .11, smoothstep(.1, -.7, d.y)) * skyVis(P + d * th, normalize(vec3(d.x, max(d.y, .2), d.z))); }
void main() {
  vec3 C = a0.xyz, toCam = cameraPosition - C; float dl = length(toCam); vec3 V = toCam / max(dl, 1e-3);
  vec3 R = cross(vec3(0, 1, 0), V); float rl = length(R); R = rl > 1e-3 ? R / rl : vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 U = cross(V, R); U = normalize(mix(U, vec3(0, 1, 0), a1.w)); vec3 F = normalize(cross(R, U));
  float cs = cos(a0.w), sn = sin(a0.w); vec3 r2 = R * cs + U * sn; U = U * cs - R * sn; R = r2;
  vec2 uv = mix(a3.xy, a3.zw, position.xy), q = uv - vec2(.5, a5.w > 0. ? a5.w - 1. : .5); q.x *= a5.y; q.x += a6.z * uv.y * uv.y; // a6.z：整体被风吹斜
  vec3 P = C + R * (q.x * a1.x) + U * (q.y * a1.y); vec4 v = viewMatrix * vec4(P, 1.);
  vUv = vec3(uv, -v.z); vQ = (uv - .5) * 2.; vTex = a2; vCol = a4; vSz = a1.xy; vPar = vec4(a5.x, a5.z, a1.z, a5.w); gl_Position = projectionMatrix * v;
  // 六个方向各收到多少光：天光 + 夕阳 + 灯池里的火和灯
  vec3 X = R * a5.y; float th = a1.z, am = a6.x * .30 * mix(a1.w > .99 && a2.x >= 0. ? .45 : .8, 1.08, smoothstep(-.05, .75, uv.y)); // 贴地的烟尘底下暗、顶上亮
  vec3 PA = vec3(P.x, max(P.y, .3), P.z); zen = skyCol(vec3(0, 1, 0), 7.);
  vPX = amb(X, PA, th) * am; vNX = amb(-X, PA, th) * am; vPY = amb(U, PA, th) * am; vNY = amb(-U, PA, th) * am; vPZ = amb(F, PA, th) * am; vNZ = amb(-F, PA, th) * am;
  vec3 l = vec3(dot(uSunDir, X), dot(uSunDir, U), dot(uSunDir, F)), s = l * l, c = uSun * a6.y * skyVis(PA, uSunDir);
  vPX += c * (l.x > 0. ? s.x : 0.); vNX += c * (l.x < 0. ? s.x : 0.); vPY += c * (l.y > 0. ? s.y : 0.); vNY += c * (l.y < 0. ? s.y : 0.); vPZ += c * (l.z > 0. ? s.z : 0.); vNZ += c * (l.z < 0. ? s.z * 1.8 : 0.); // 逆光透过来更亮
  if (uFlash.w > .01) { l = vec3(dot(uFlash.xyz, X), dot(uFlash.xyz, U), dot(uFlash.xyz, F)); s = l * l; c = vec3(.72, .82, 1.) * uFlash.w * 12.; vPX += c * (l.x > 0. ? s.x : 0.); vNX += c * (l.x < 0. ? s.x : 0.); vPY += c * (l.y > 0. ? s.y : 0.); vNY += c * (l.y < 0. ? s.y : 0.); vPZ += c * (l.z > 0. ? s.z : 0.); vNZ += c * (l.z < 0. ? s.z : 0.); }
  ivec2 gc; float soft = th * .8 + .4; if (a2.x >= 0. && gridCell(P, gc)) for (int t = 0; t < 2; t++) { uvec4 g = texelFetch(tGrid, ivec2(gc.x * 4 + t, gc.y), 0); bool fin = false;
    for (int k = 0; k < 4; k++) { if (g[k] == 255u) { fin = true; break; } int id = int(g[k]); vec4 a = texelFetch(tLights, ivec2(id, 0), 0), e = texelFetch(tLights, ivec2(id, 1), 0); vec3 d = a.xyz - P; float d2 = dot(d, d), r2 = a.w * a.w; if (d2 >= r2) continue;
      float w = d2 / r2; w = 1. - w * w; w *= w / (d2 + soft * soft); vec3 n = d / sqrt(d2 + soft * soft); if (e.w > -1.5) { vec4 sp = texelFetch(tLights, ivec2(id, 2), 0); w *= smoothstep(e.w, sp.w, dot(-n, sp.xyz)); }
      c = e.rgb * (w * .22 * a6.y); l = vec3(dot(n, X), dot(n, U), dot(n, F)); s = l * l; float iso = (1. - dot(n, n)) * .25; // 光源在烟团里面：往四面八方透
      vPX += c * (iso + (l.x > 0. ? s.x : 0.)); vNX += c * (iso + (l.x < 0. ? s.x : 0.)); vPY += c * (iso + (l.y > 0. ? s.y : 0.)); vNY += c * (iso + (l.y < 0. ? s.y : 0.)); vPZ += c * (iso + (l.z > 0. ? s.z : 0.)); vNZ += c * (iso + (l.z < 0. ? s.z : 0.)); }
    if (fin) break; }
  // 和合成那边同一条雾
  vec3 rd = P - cameraPosition; float t = length(rd); rd /= max(t, 1e-3); vFog.a = exp(-uFogP.x * t * exp(-max((P.y + cameraPosition.y) * .5, 0.) * uFogP.y)); vFog.rgb = skyCol(normalize(vec3(rd.x, max(rd.y, 0.) * .6 + .05, rd.z)), 6.5) * uFogP.z;
}`;
const frag = /* glsl */`
precision highp float; precision highp int; precision highp sampler2DArray; precision highp sampler2D;
uniform sampler2DArray tA, tB, tM; uniform sampler2D tDepth, tNoise; uniform vec2 uRes; uniform float uHasDepth; uniform vec2 uMv[16];
in vec3 vPX, vNX, vPY, vNY, vPZ, vNZ, vUv; in vec2 vQ; flat in vec2 vSz; in vec4 vFog; flat in vec4 vTex, vCol, vPar; out vec4 o;
vec3 cell(vec2 c, float f, float l) { c = clamp(c, .004, .996); return vec3((mod(f, 8.) + c.x) * .125, (floor(f * .125 + .001) + 1. - c.y) * .125, l); }
vec3 chroma(float K) { return vec3(1., clamp(.033 + (K - 1000.) * .000215, .02, .85), pow(clamp((K - 1900.) / 1900., 0., 1.), 1.5) * .5); }
float grain(vec2 q) { float a = texture(tNoise, q).b; return a * .6 + texture(tNoise, q * 3.1 + a * .05).r * .4; }
void main() {
  float z = vUv.z, fade = 1., th = vPar.z;
  if (uHasDepth > .5) { float s = texelFetch(tDepth, ivec2(gl_FragCoord.xy / uRes * vec2(textureSize(tDepth, 0))), 0).r, b = sqrt(max(0., 1. - dot(vQ, vQ) * .7)); fade = clamp((s - z + th * b * .75) / (th * 1.1 + .05), 0., 1.); fade = fade * fade * (3. - 2. * fade); if (fade <= .002) discard; }
  fade *= smoothstep(.25, .8 + min(th, 2.), z) * (vUv.y < 0. ? smoothstep(-.14, 0., vUv.y) : 1.); float lay = vTex.x;
  if (lay < 0.) { // 纯光晕，没有贴图
    float r = length(vQ), g = max(0., exp(-r * r * 4.5) - .0111); o = vec4(vCol.rgb * (g * vPar.x * fade), 0.); return; }
  vec2 mv = uMv[int(lay)], c = vec2(vUv.x, abs(vUv.y)); // 贴地的多往下画一截，镜像取样，烟就漫到前面的地上
  float t = vTex.w;
  vec2 m0 = (texture(tM, cell(c, vTex.y, lay)).rg * 2. - 1.) * mv, m1 = (texture(tM, cell(c, vTex.z, lay)).rg * 2. - 1.) * mv;
  vec3 p = cell(c - m0 * t, vTex.y, lay), q = cell(c + m1 * (1. - t), vTex.z, lay);
  vec4 A = mix(texture(tA, p), texture(tA, q), t), B = mix(texture(tB, p), texture(tB, q), t);
  A.rgb *= A.rgb; B.rgb *= B.rgb; float a = clamp(A.a * 1.02 - .01, 0., 1.);
  // 近看时图集一像素能有好几厘米：叠一层随烟流动的细噪声，咬碎边缘、加一点明暗。变淡时先从薄处烂掉，而不是整片变透明
  float ph = fract((vTex.y + t) * .125), pg = fract(ph + .5); vec2 mf = mix(m0, m1, t) * 8., k = vSz * .16; // 流动贴图：两个相位交替，噪声跟着烟走又不会越拉越长
  float dn = mix(grain((c - mf * (pg - .5)) * k + lay * .37 + .5), grain((c - mf * (ph - .5)) * k + lay * .37), 1. - abs(ph * 2. - 1.)) - .5;
  float op = vCol.a * fade, er = clamp(1. - op, 0., 1.) * .72, lo = clamp(er * (.75 + dn * 1.6) - dn * .22 * (1. - a), 0., .95);
  a = clamp((a - lo) / (1. - lo), 0., 1.); if (vPar.w > 0.) a *= smoothstep(0., .30, vUv.y + dn * .16); // 悬空的烟尘没有平底
  float top = vPar.w < 0. ? smoothstep(1.04, .5, vUv.y + dn * .7) : 1.; a *= top; // 高柱子的顶端撕碎，不露出模拟域的边
  a = 1. - pow(1. - a * .985, max(op, 0.) * .55 + .45 * smoothstep(0., .22, op) + max(op - 1., 0.) * .45); float sh = 1. + dn * .42 * smoothstep(.1, .6, a);
  vec3 L = A.r * vPX + A.g * vNX + A.b * vPY + B.r * vNY + B.g * vNZ + B.b * vPZ, k3 = vCol.rgb * mix(vec3(1.25), vec3(1.), smoothstep(.1, .3, vCol.g)), col = mix(pow(L, vec3(1.35)) * 1.35, L, smoothstep(.1, .3, vCol.g)) * sh * k3 * a; // 黑烟吸光多，明暗反差比尘土大
  float le = (B.a * 13. - 12.) * .6931, E = max(exp(le) - 3.4e-4, 0.);
  if (vPar.x > 0. && E > 0.) { float K = vPar.y / (1. / 2200. - le / 23206.); col += chroma(K) * (pow(E, 1.18) * vPar.x * fade * top * (1. + dn * .9)); }
  o = vec4(col * vFog.a + vFog.rgb * (a * (1. - vFog.a)), a);
}`;

export class Sprites {
  readonly data = new Float32Array(MAX_SPRITES * STRIDE); private out = new Float32Array(DRAWN * STRIDE);
  private key = new Float32Array(MAX_SPRITES); private idx = new Uint16Array(MAX_SPRITES); private buf: THREE.InstancedInterleavedBuffer; private geo: THREE.InstancedBufferGeometry;
  readonly mesh: THREE.Mesh; readonly u; n = 0; coverage = 0; drawn = 0;
  constructor() {
    const g = this.geo = new THREE.InstancedBufferGeometry(), N = 4, p: number[] = [], ix: number[] = [];
    for (let y = 0; y <= N; y++) for (let x = 0; x <= N; x++) p.push(x / N, y / N, 0);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const a = y * (N + 1) + x; ix.push(a, a + 1, a + N + 2, a, a + N + 2, a + N + 1); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix);
    this.buf = new THREE.InstancedInterleavedBuffer(this.out, STRIDE, 1); this.buf.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 7; i++) g.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)); g.instanceCount = 0;
    this.u = { tA: { value: null as THREE.Texture | null }, tB: { value: null as THREE.Texture | null }, tM: { value: null as THREE.Texture | null }, tDepth: { value: null as THREE.Texture | null }, uHasDepth: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uMv: { value: Array.from({ length: 16 }, () => new THREE.Vector2()) },
      uSun: { value: new THREE.Vector3(.35, .24, .16) }, uSunDir: { value: new THREE.Vector3(-.8, .52, .3).normalize() }, uFogP: { value: new THREE.Vector3(.0032, .035, .62) },
      tSky: U.tSky, uSkyR: U.uSkyR, uFlash: U.uFlash, tSkyVis: U.tSkyVis, uSkyVisOn: U.uSkyVisOn, tLights: U.tLights, tGrid: U.tGrid, tNoise: U.tNoise };
    const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vert, fragmentShader: frag, uniforms: this.u, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 10; this.mesh.name = 'fx.sprites';
  }
  begin() { this.n = 0; }
  /** 预算、排序、上传；每个机位（主画面、水面倒影）各来一次。budget 是"相当于几张整屏"的填充量 */
  end(cam: THREE.Camera & { projectionMatrix: THREE.Matrix4 }, budget: number) {
    const d = this.data, k = this.key, ix = this.idx, e = cam.matrixWorldInverse.elements, f = cam.projectionMatrix.elements[5], as = f / cam.projectionMatrix.elements[0]; let n = 0;
    const cov = SCRATCH; let total = 0;
    for (let i = 0; i < this.n; i++) {
      const o = i * STRIDE, x = d[o], y = d[o + 1] + ((d[o + 13] + d[o + 15]) * .5 - (d[o + 23] > 0 ? d[o + 23] - 1 : .5)) * d[o + 5], z = d[o + 2], vz = -(e[2] * x + e[6] * y + e[10] * z + e[14]), r = Math.max(d[o + 4], d[o + 5]) * .5;
      if (vz < -r * .3) continue;
      const vx = e[0] * x + e[4] * y + e[8] * z + e[12], vy = e[1] * x + e[5] * y + e[9] * z + e[13], w = Math.max(vz, .5), sx = vx / w * f / as, sy = vy / w * f;
      const hx = d[o + 4] * (d[o + 14] - d[o + 12]) * .5 / w * f / as, hy = d[o + 5] * (d[o + 15] - d[o + 13]) * .5 / w * f, rx = Math.hypot(hx, hy * .3) + r * .1 / w, ry = Math.hypot(hy, hx * .3) + r * .1 / w;
      const cx = Math.min(1, sx + rx) - Math.max(-1, sx - rx), cy = Math.min(1, sy + ry) - Math.max(-1, sy - ry); if (cx <= 0 || cy <= 0) continue;
      cov[i] = cx * cy * .25; IMP[i] = cov[i] * (d[o + 20] > 0 ? 5 : 1); k[i] = vz - d[o + 27]; ix[n++] = i;
    }
    // 先按屏幕面积从大到小累加（发光的多给几倍分量），超预算的（远的、小的）渐隐掉
    sortDesc(ix, n, IMP, 6e5); let m = 0;
    for (let i = 0; i < n && i < DRAWN; i++) { const s = ix[i]; total += cov[s]; const w = Math.min(1 - Math.max(0, Math.min(1, (total - budget * .85) / (budget * .15))), n > DRAWN ? Math.min(1, (DRAWN - i) / 40) : 1); // 名额不够时末尾 40 张渐隐，不突然消失
      if (w <= .01) continue; FADE[s] = w; ix[m++] = s; }
    sortDesc(ix, m, k, 6e3); const q = this.out; for (let i = 0; i < m; i++) { const o = i * STRIDE, p = ix[i] * STRIDE, w = FADE[ix[i]]; for (let j = 0; j < STRIDE; j++) q[o + j] = d[p + j]; q[o + 19] *= w; q[o + 20] *= w; }
    this.geo.instanceCount = this.drawn = m; this.coverage = Math.min(total, budget);
    if (m) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, m * STRIDE); this.buf.needsUpdate = true; }
  }
}
const SCRATCH = new Float32Array(MAX_SPRITES), FADE = new Float32Array(MAX_SPRITES), IMP = new Float32Array(MAX_SPRITES);
const PACK = new Uint32Array(MAX_SPRITES);
/** 按 key 从大到小排：量化成 22 位和下标拼在一个整数里，走原生排序 */
function sortDesc(ix: Uint16Array, n: number, key: Float32Array, scale: number) { for (let i = 0; i < n; i++) PACK[i] = (4194303 - Math.max(0, Math.min(4194303, key[ix[i]] * scale | 0))) * 1024 + ix[i]; const a = PACK.subarray(0, n).sort(); for (let i = 0; i < n; i++) ix[i] = a[i] & 1023; }
