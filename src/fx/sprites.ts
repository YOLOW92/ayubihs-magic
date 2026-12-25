// 体积面片：一次实例化画完全部烟火。贴图是 assets-src/fx 模拟烘出来的图集数组：
// A = 右、左、上三个方向打光的结果 + 不透明度；B = 下、后、前 + 自发光（对数编码）；M = 帧间运动矢量。
import * as THREE from 'three';
import { U, SKY, SKYVIS, LIGHTS_PARS } from '../render/shared';

/** 每帧最多算 MAX_SPRITES 张候选，按屏幕面积挑，最多画 DRAWN 张 */
export const MAX_SPRITES = 900, DRAWN = 200, STRIDE = 32, HAZE = 10;
/** 龙卷中轴随高度的慢速蛇形弯曲：y 是 0..1 的高度，GLSL、碎屑、CPU 三处同一条 */
export const AXIS = 'vec3 axisAt(float y, float t) { return vec3(sin(y * 3.3 - t * 1.05) - sin(-t * 1.05), 0., cos(y * 2.7 - t * .83) - cos(-t * .83)); }';
export const axisX = (y: number, t: number) => Math.sin(y * 3.3 - t * 1.05) - Math.sin(-t * 1.05), axisZ = (y: number, t: number) => Math.cos(y * 2.7 - t * .83) - Math.cos(-t * .83);

// 朝向的规矩：平视时面片竖直、底边贴地；俯角越大越转向镜头，绕烟团中心转，高度按椭球投影折算（从正上方看就是一团圆的）。
// 躺平的（a7.x<0）是俯视专用的地面尘；高柱子（龙卷、烟柱）俯视时淡出，换成一片片水平的（a7.w）。
const vert = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
in vec3 position; // xy 0..1
in vec4 a0, a1, a2, a3, a4, a5, a6, a7; // a7：受灯光上限（负 = 躺平），底部淡出高度（躺平时是往里拧的角度），中轴弯曲幅度（米），俯仰可见性（1 只在俯视，-1 只在平视）
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform vec3 uSun, uSunDir, uFogP; uniform float uNow; // uFogP：浓度、随高度衰减、天色系数
${SKY}${SKYVIS}${LIGHTS_PARS}${AXIS}
out vec3 vPX, vNX, vPY, vNY, vPZ, vNZ, vUv; out vec2 vQ; flat out vec2 vSz; out vec4 vFog; flat out vec4 vTex, vPar; out vec4 vCol; out vec2 vEx;
vec3 zen, mid; vec3 amb(vec3 d, vec3 P, float th) { vec3 h = normalize(vec3(d.x, max(d.y, .12), d.z)); return mix(mix(skyCol(h, 7.), mid, .35), zen * .11, smoothstep(.1, -.7, d.y)) * skyVis(P + d * th, normalize(vec3(d.x, max(d.y, .2), d.z))); }
void main() {
  const vec3 UP = vec3(0, 1, 0); bool lie = a7.x < 0.; float lim = abs(a7.x), pv = a5.w > 0. ? a5.w - 1. : .5;
  vec3 C = a0.xyz, toCam = cameraPosition - C; vec2 rc = (a3.xy + a3.zw) * .5, er = (a3.zw - a3.xy) * a1.xy; // 有烟那一块的中心和实际宽高
  // 离镜头太近就整片淡出（损失的浓度由 haze 的体积雾补上），朝向改跟镜头，不急转
  vec3 dq = toCam - UP * ((rc.y - pv) * a1.y); dq.y = max(abs(dq.y) - er.y * .42 * a1.w, 0.); float nk = length(dq) / max(.5 * mix(max(er.x, er.y), er.x, a1.w), .05), near = lie || a2.x < 0. ? 1. : smoothstep(.45, 1.25, nk);
  float dl = length(toCam); vec3 V = normalize(mix(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]), toCam / max(dl, 1e-3), a2.x < 0. ? 1. : smoothstep(.6, 1.7, nk)));
  vec3 cr = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), R = cross(UP, V); float rl = length(R); R = normalize(mix(cr, R / max(rl, 1e-4), smoothstep(.06, .30, rl)) + cr * 1e-3); R = normalize(R - V * dot(R, V));
  float sy = abs(V.y), k = a1.w * (1. - smoothstep(.32, .78, sy)), hs = 1.; vec3 Uf = cross(V, R), U0 = normalize(mix(Uf, UP, a1.w)), U = normalize(mix(Uf, UP, k));
  if (a1.w > 0.) hs = clamp(mix(1., sqrt(er.y * er.y * (1. - sy * sy) + er.x * er.x * sy * sy) / max(er.y, 1e-3), a1.w - k), .3, 3.);
  float cs = cos(a0.w), sn = sin(a0.w); vec3 r2 = R * cs + U * sn; U = U * cs - R * sn; R = r2; if (a0.w != 0.) U0 = U;
  if (lie) { R = vec3(cs, 0., sn); U = vec3(sn, 0., -cs); U0 = U; hs = 1.; }
  vec3 F = normalize(cross(R, U)); vec2 uv = mix(a3.xy, a3.zw, position.xy); float qx = (uv.x - .5) * a5.y + a6.z * uv.y * uv.y; // a6.z：整体被风吹斜
  vec3 P = C + U0 * ((rc.y - pv) * a1.y) + R * (qx * a1.x) + U * ((uv.y - rc.y) * a1.y * hs); if (a7.z > 0.) P += axisAt(clamp(uv.y, 0., 1.), uNow) * a7.z;
  float vy = lie ? abs(normalize(cameraPosition - P).y) : sy, top = smoothstep(.34, .74, vy), vis = near * (lie ? (a2.x < 0. ? smoothstep(.01, .10, vy) : a7.w < 0. ? smoothstep(.012, .09, vy) : smoothstep(.10, .42, vy)) : 1.) * (a7.w > 0. ? mix(1., top, a7.w) : mix(1., 1. - top, -a7.w));
  vec4 v = viewMatrix * vec4(P, 1.); vUv = vec3(uv, -v.z); vQ = (uv - .5) * 2.; vTex = a2; vCol = vec4(a4.rgb, a4.a * vis); vSz = a1.xy; vPar = vec4(lie ? a7.y : 0., a5.z, lie ? a1.z * clamp(.6 / max(vy, .04), 1., 7.) : a1.z, a5.w); /* 躺平的雾平视时几乎是一条线，和人相交的地方要按视角放宽，不然腰上一刀切 */ vEx = vec2(a5.x * vis, lie ? 0. : a7.y); gl_Position = projectionMatrix * v;
  if (!lie && vis <= .003) { gl_Position = vec4(2., 2., 2., 1.); return; }
  // 六个方向各收到多少光：天光 + 夕阳 + 灯池里的火和灯
  vec3 X = R * a5.y; float th = a1.z, am = a6.x * .30 * (lie ? 1. : mix(a1.w > .99 && a2.x >= 0. ? .42 : .8, 1.10, max(smoothstep(-.05, .75, uv.y), top * .7))); // 贴地的烟尘底下暗、顶上亮
  vec3 PA = vec3(P.x, max(P.y, .3), P.z); zen = skyCol(UP, 7.); mid = zen * .5 + skyCol(normalize(vec3(uSunDir.x, .25, uSunDir.z)), 8.) * .25 + skyCol(normalize(vec3(-uSunDir.x, .25, -uSunDir.z)), 8.) * .25; // 往平均天色靠一点，相邻的团不会一块粉一块蓝
  vPX = amb(X, PA, th) * am; vNX = amb(-X, PA, th) * am; vPY = amb(U, PA, th) * am; vNY = amb(-U, PA, th) * am; vPZ = amb(F, PA, th) * am; vNZ = amb(-F, PA, th) * am;
  vec3 l = vec3(dot(uSunDir, X), dot(uSunDir, U), dot(uSunDir, F)), s = l * l, c = uSun * a6.y * skyVis(PA, uSunDir);
  vPX += c * (l.x > 0. ? s.x : 0.); vNX += c * (l.x < 0. ? s.x : 0.); vPY += c * (l.y > 0. ? s.y : 0.); vNY += c * (l.y < 0. ? s.y : 0.); vPZ += c * (l.z > 0. ? s.z : 0.); vNZ += c * (l.z < 0. ? s.z * 1.8 : 0.); // 逆光透过来更亮
  if (uFlash.w > .01) { l = vec3(dot(uFlash.xyz, X), dot(uFlash.xyz, U), dot(uFlash.xyz, F)); s = l * l; c = vec3(.72, .82, 1.) * uFlash.w * 12.; vPX += c * (l.x > 0. ? s.x : 0.); vNX += c * (l.x < 0. ? s.x : 0.); vPY += c * (l.y > 0. ? s.y : 0.); vNY += c * (l.y < 0. ? s.y : 0.); vPZ += c * (l.z > 0. ? s.z : 0.); vNZ += c * (l.z < 0. ? s.z : 0.); }
  // 近处的灯单独累加，再软性封顶：紧挨着火的黑烟不会被照成一块发光的奶油
  ivec2 gc; float soft = th * .8 + .4; vec3 g0 = vec3(0.), g1 = g0, g2 = g0, g3 = g0, g4 = g0, g5 = g0; if ((a2.x >= 0. || a2.x < -1.5) && gridCell(P, gc)) { for (int t = 0; t < 2; t++) { uvec4 g = texelFetch(tGrid, ivec2(gc.x * 4 + t, gc.y), 0); bool fin = false;
    for (int j = 0; j < 4; j++) { if (g[j] == 255u) { fin = true; break; } int id = int(g[j]); vec4 a = texelFetch(tLights, ivec2(id, 0), 0), e = texelFetch(tLights, ivec2(id, 1), 0); vec3 d = a.xyz - P; float d2 = dot(d, d), r2 = a.w * a.w; if (d2 >= r2) continue;
      float w = d2 / r2; w = 1. - w * w; w *= w / (d2 + soft * soft); vec3 n = d / sqrt(d2 + soft * soft); if (e.w > -1.5) { vec4 sp = texelFetch(tLights, ivec2(id, 2), 0); w *= smoothstep(e.w, sp.w, dot(-n, sp.xyz)); }
      c = e.rgb * (w * .22 * a6.y); l = vec3(dot(n, X), dot(n, U), dot(n, F)); s = l * l; float iso = (1. - dot(n, n)) * .25; // 光源在烟团里面：往四面八方透
      g0 += c * (iso + (l.x > 0. ? s.x : 0.)); g1 += c * (iso + (l.x < 0. ? s.x : 0.)); g2 += c * (iso + (l.y > 0. ? s.y : 0.)); g3 += c * (iso + (l.y < 0. ? s.y : 0.)); g4 += c * (iso + (l.z > 0. ? s.z : 0.)); g5 += c * (iso + (l.z < 0. ? s.z : 0.)); }
    if (fin) break; }
    vec3 sm = g0 + g1 + g2 + g3 + g4 + g5; float kl = 1. / (1. + max(sm.r, max(sm.g, sm.b)) / (lim * (1. + uFlash.w * 16.))); /* 落雷那一下放开上限，尘从里面被照透 */ vPX += g0 * kl; vNX += g1 * kl; vPY += g2 * kl; vNY += g3 * kl; vPZ += g4 * kl; vNZ += g5 * kl; }
  // 和后期合成同一条雾
  vec3 rd = P - cameraPosition; float t = length(rd); rd /= max(t, 1e-3); vFog.a = exp(-uFogP.x * max(0., t - 35.) * smoothstep(17., 87., t) * exp(-max((P.y + cameraPosition.y) * .5, 0.) * uFogP.y)); vFog.rgb = skyCol(normalize(vec3(rd.x, max(rd.y, 0.) * .6 + .05, rd.z)), 6.5) * uFogP.z;
}`;
const frag = /* glsl */`
precision highp float; precision highp int; precision highp sampler2DArray; precision highp sampler2D;
uniform sampler2DArray tA, tB, tM; uniform sampler2D tDepth, tNoise; uniform vec2 uRes; uniform float uHasDepth; uniform vec2 uMv[16];
in vec3 vPX, vNX, vPY, vNY, vPZ, vNZ, vUv; in vec2 vQ; flat in vec2 vSz; in vec4 vFog; flat in vec4 vTex, vPar; in vec4 vCol; in vec2 vEx; out vec4 o;
vec3 cell(vec2 c, float f, float l) { c = clamp(c, .004, .996); return vec3((mod(f, 8.) + c.x) * .125, (floor(f * .125 + .001) + 1. - c.y) * .125, l); }
vec3 chroma(float K) { return vec3(1., clamp(.033 + (K - 1000.) * .000215, .02, .85), pow(clamp((K - 1900.) / 1900., 0., 1.), 1.5) * .5); }
float grain(vec2 q) { float a = texture(tNoise, q).b; return a * .6 + texture(tNoise, q * 3.1 + a * .05).r * .4; }
void main() {
  float z = vUv.z, fade = 1., th = vPar.z;
  if (uHasDepth > .5) { float s = texelFetch(tDepth, ivec2(gl_FragCoord.xy / uRes * vec2(textureSize(tDepth, 0))), 0).r, b = sqrt(max(0., 1. - dot(vQ, vQ) * .7)); fade = clamp((s - z + th * b * .75) / (th * 1.1 + .05), 0., 1.); fade = fade * fade * (3. - 2. * fade); if (fade <= .002) discard; }
  fade *= smoothstep(.25, .8 + min(th, 2.), z) * (vUv.y < 0. ? smoothstep(-.14, 0., vUv.y) : 1.); float lay = vTex.x;
  if (lay < -1.5) { // 贴地扩散的水雾环，没有贴图：极坐标噪声，外沿实、内侧拖着丝
    float r = length(vQ), a = atan(vQ.y, vQ.x) * .15915494, w = vPar.y, n = texture(tNoise, vec2(a * 3. + vTex.w, r * .5 - vTex.w * .7)).r * .6 + texture(tNoise, vec2(a * 9. + .3, r * 1.4 - vTex.w * 1.6)).b * .5, e = .84 + (n - .5) * .34;
    float g = smoothstep(e, e - .20, r) * smoothstep(e - w - n * .3, e - w * .15, r) * smoothstep(.15, .75, n), al = clamp(g * vCol.a * fade, 0., 1.); vec3 L = (vPX + vNX + vPY + vNY + vPZ * 2.4) * .28; o = vec4((L * vCol.rgb * vFog.a + vFog.rgb * (1. - vFog.a)) * al, al); return; }
  if (lay < 0.) { // 纯光晕，没有贴图
    float r = length(vQ), g = max(0., exp(-r * r * 4.5) - .0111); o = vec4(vCol.rgb * (g * vEx.x * fade), 0.); return; }
  vec2 mv = uMv[int(lay)], c = vec2(vUv.x, abs(vUv.y)); // 贴地的多往下画一截，镜像取样，烟就漫到前面的地上
  if (vPar.x != 0.) { vec2 e = c - .5; float w = max(0., 1. - length(e) * 2.); w *= w * vPar.x; c = mat2(cos(w), sin(w), -sin(w), cos(w)) * e + .5; } // 龙卷俯视：拧成旋臂
  float t = vTex.w;
  vec2 m0 = (texture(tM, cell(c, vTex.y, lay)).rg * 2. - 1.) * mv, m1 = (texture(tM, cell(c, vTex.z, lay)).rg * 2. - 1.) * mv;
  vec3 p = cell(c - m0 * t, vTex.y, lay), q = cell(c + m1 * (1. - t), vTex.z, lay);
  vec4 A = mix(texture(tA, p), texture(tA, q), t), B = mix(texture(tB, p), texture(tB, q), t);
  A.rgb *= A.rgb; B.rgb *= B.rgb; float a = clamp(A.a * 1.02 - .01, 0., 1.);
  // 近看时图集一像素能有好几厘米：叠一层随烟流动的细噪声，咬碎边缘、加一点明暗。变淡时先从薄处烂掉，而不是整片变透明
  float ph = fract((vTex.y + t) * .125), pg = fract(ph + .5); vec2 mf = mix(m0, m1, t) * 8., k = vSz * .16; // 流动贴图：两个相位交替，噪声跟着烟走又不会越拉越长
  float dn = mix(grain((c - mf * (pg - .5)) * k + lay * .37 + .5), grain((c - mf * (ph - .5)) * k + lay * .37), 1. - abs(ph * 2. - 1.)) - .5;
  float op = vCol.a * fade, er = clamp(1. - op, 0., 1.) * .72, lo = clamp(er * (.75 + dn * 1.6) - dn * .22 * (1. - a), 0., .95);
  a = clamp((a - lo) / (1. - lo), 0., 1.); float btm = vEx.y > 0. ? smoothstep(0., vEx.y, vUv.y + dn * vEx.y * .55) : 1.; a *= btm; // 悬空的烟尘、柱根没有平底
  float top = vPar.w < 0. ? smoothstep(1.05, .74, vUv.y + dn * .5) : 1.; a *= top; // 高柱子的顶端撕碎，不露出模拟域的边
  a = 1. - pow(1. - a * .985, max(op, 0.) * .55 + .45 * smoothstep(0., .22, op) + max(op - 1., 0.) * .45); float sh = 1. + dn * .42 * smoothstep(.1, .6, a);
  vec3 L = A.r * vPX + A.g * vNX + A.b * vPY + B.r * vNY + B.g * vNZ + B.b * vPZ, k3 = vCol.rgb * mix(vec3(1.25), vec3(1.), smoothstep(.1, .3, vCol.g)), col = mix(pow(L, vec3(1.35)) * 1.35, L, smoothstep(.1, .3, vCol.g)) * sh * k3 * a; // 黑烟吸光多，明暗反差比尘土大
  float le = (B.a * 13. - 12.) * .6931, E = max(exp(le) - 3.4e-4, 0.);
  if (vEx.x > 0. && E > 0.) { float K = vPar.y / (1. / 2200. - le / 23206.); col += chroma(K) * (pow(E, 1.18) * vEx.x * fade * top * btm * (1. + dn * .9)); }
  o = vec4(col * vFog.a + vFog.rgb * (a * (1. - vFog.a)), a);
}`;

/** 镜头钻进尘里：贴得太近的面片淡出后，用高斯团沿视线解析积分补上，人在尘里是均匀变糊，不是一块幕布扫过去 */
const hazeVert = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
in vec3 position; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform vec4 uP; uniform vec3 uSun, uSunDir;
${SKY}${SKYVIS}${LIGHTS_PARS}
out vec3 vD, vL0, vL1; out float vZ;
vec3 soft(vec3 c) { return c / (1. + max(c.r, max(c.g, c.b)) / 3.); }
void main() { vec2 q = position.xy * 2. - 1.; gl_Position = vec4(q, 0., 1.); vec3 d = vec3((q + uP.zw) * uP.xy, -1.); vD = (vec4(d, 0.) * viewMatrix).xyz; vec3 rd = normalize(vD), P0 = cameraPosition + rd * 2.5, P1 = cameraPosition + rd * 9.; P0.y = max(P0.y, .3); P1.y = max(P1.y, .3);
  vec3 a = skyCol(vec3(0, 1, 0), 7.) * .10 + (skyCol(vec3(.97, .24, 0.), 8.) + skyCol(vec3(-.97, .24, 0.), 8.) + skyCol(vec3(0., .24, .97), 8.) + skyCol(vec3(0., .24, -.97), 8.)) * .095 + uSun * // 和面片六个方向的受光加起来差不多亮、同一个色调
     (.10 + .25 * pow(max(dot(rd, uSunDir), 0.), 4.)); float sv = skyVis(cameraPosition + vec3(0., .5, 0.), vec3(0, 1, 0)); a *= sv * (1. + uFlash.w * 3.); vL0 = a + soft(lightFlux(P0) * .10); vL1 = a + soft(lightFlux(P1) * .10); }`;
const hazeFrag = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D tDepth, tNoise; uniform vec2 uRes; uniform float uHasDepth, uNow; uniform vec3 cameraPosition; uniform vec4 uHc[${HAZE}], uHs[${HAZE}]; uniform int uHn; // 中心、浓度 | 1/横向半径、1/竖向半径、颜色深浅、-
uniform vec3 uTint; in vec3 vD, vL0, vL1; out vec4 o;
float ef(float x) { float a = abs(x), t = 1. + a * (.278393 + a * (.230389 + a * (.000972 + a * .078108))); t *= t; return sign(x) * (1. - 1. / (t * t)); }
void main() { float s = uHasDepth > .5 ? texelFetch(tDepth, ivec2(gl_FragCoord.xy / uRes * vec2(textureSize(tDepth, 0))), 0).r : 200.; vec3 rd = vD; float od = 0., dk = 0., nr = 0.;
  for (int i = 0; i < uHn; i++) { vec4 c = uHc[i], q = uHs[i]; vec3 k = vec3(q.x, q.y, q.x), a = (cameraPosition - c.xyz) * k, d = rd * k; float dd = dot(d, d), b = -dot(a, d) / dd, m = dot(a, a) - b * b * dd, w = sqrt(dd * .5), g = c.w * exp(-m * .5) * .8862 / w, e = ef((min(s, 6.) - b) * w), t = g * (ef((s - b) * w) - e); od += t; dk += t * q.z; nr += g * (ef((min(s, 12.) - b) * w) - e); } od = 1.1 * (1. - exp(-od / 1.1)); /* 镜头前六米是清的，整体也有上限：人在尘里看得见身边的东西 */
  if (od < .004) discard; vec3 p = cameraPosition + rd * 2.2, p2 = cameraPosition + rd * 6.; float n = texture(tNoise, p.xy * .13 + p.z * .17 + uNow * vec2(.021, .006)).r * .55 + texture(tNoise, p2.xz * .055 + p2.y * .09 + uNow * vec2(.012, .009)).g * .45; od *= .55 + .9 * n;
  float al = 1. - exp(-od); vec3 L = mix(vL1, vL0, clamp(nr / max(od, 1e-3), 0., 1.)); o = vec4(uTint * vec3(1.10, 1., .88) * mix(.2, 1., clamp(dk / max(od, 1e-3), 0., 1.)) * L * al, al); }`;

export class Sprites {
  readonly data = new Float32Array(MAX_SPRITES * STRIDE); private out = new Float32Array(DRAWN * STRIDE);
  private key = new Float32Array(MAX_SPRITES); private idx = new Uint16Array(MAX_SPRITES); private buf: THREE.InstancedInterleavedBuffer; private geo: THREE.InstancedBufferGeometry;
  readonly mesh: THREE.Mesh; readonly haze: THREE.Mesh; readonly u; readonly h; n = 0; coverage = 0; drawn = 0; private hz = new Float32Array(HAZE); private hzN = 0;
  constructor() {
    const grid = (nx: number, ny: number, g: THREE.BufferGeometry) => { const p: number[] = [], ix: number[] = []; for (let y = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) p.push(x / nx, y / ny, 0); for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const a = y * (nx + 1) + x; ix.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1); } g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); };
    const g = this.geo = new THREE.InstancedBufferGeometry(); grid(4, 7, g);
    this.buf = new THREE.InstancedInterleavedBuffer(this.out, STRIDE, 1); this.buf.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < STRIDE / 4; i++) g.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)); g.instanceCount = 0;
    this.u = { tA: { value: null as THREE.Texture | null }, tB: { value: null as THREE.Texture | null }, tM: { value: null as THREE.Texture | null }, tDepth: { value: null as THREE.Texture | null }, uHasDepth: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uMv: { value: Array.from({ length: 16 }, () => new THREE.Vector2()) }, uNow: { value: 0 },
      uSun: { value: new THREE.Vector3(.35, .24, .16) }, uSunDir: { value: new THREE.Vector3(-.8, .52, .3).normalize() }, uFogP: { value: new THREE.Vector3(.0032, .035, .62) },
      tSky: U.tSky, uSkyR: U.uSkyR, uFlash: U.uFlash, tSkyVis: U.tSkyVis, uSkyVisOn: U.uSkyVisOn, tLights: U.tLights, tGrid: U.tGrid, tNoise: U.tNoise };
    const blend = { glslVersion: THREE.GLSL3, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } as const;
    this.mesh = new THREE.Mesh(g, new THREE.RawShaderMaterial({ ...blend, vertexShader: vert, fragmentShader: frag, uniforms: this.u })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 10; this.mesh.name = 'fx.sprites';
    this.h = { uP: { value: new THREE.Vector4() }, uHc: { value: Array.from({ length: HAZE }, () => new THREE.Vector4()) }, uHs: { value: Array.from({ length: HAZE }, () => new THREE.Vector4(1, 1, 1, 0)) }, uHn: { value: 0 }, uTint: { value: new THREE.Vector3(.3, .3, .28) } };
    const q = new THREE.BufferGeometry(); grid(12, 7, q); this.haze = new THREE.Mesh(q, new THREE.RawShaderMaterial({ ...blend, vertexShader: hazeVert, fragmentShader: hazeFrag, uniforms: { ...this.u, ...this.h } })); this.haze.frustumCulled = false; this.haze.renderOrder = 40; this.haze.name = 'fx.haze'; this.haze.visible = false;
  }
  begin() { this.n = 0; }
  /** 离镜头太近、已经淡出的那一张，换成一团高斯尘 */
  private fog(o: number, w: number, cx: number, cy: number, cz: number, ex: number, ey: number) {
    const d = this.data, sx = Math.max(ex * .30, .3), sy = Math.max(ey * .34, .3), rho = Math.min(d[o + 19], 1.1) * w * 1.05 / (sx * 2.5), f = rho * sx; if (f < .01) return; let k = this.hzN < HAZE ? this.hzN++ : -1; if (k < 0) { let m = 0; for (let i = 1; i < HAZE; i++) if (this.hz[i] < this.hz[m]) m = i; if (this.hz[m] >= f) return; k = m; }
    this.hz[k] = f; this.h.uHc.value[k].set(cx, cy, cz, rho); this.h.uHs.value[k].set(1 / sx, 1 / sy, d[o + 17] < .12 ? 0 : 1, 0); const t = this.h.uTint.value, q = d[o + 17] < .12 ? 0 : f; TW += q; t.x += d[o + 16] * q; t.y += d[o + 17] * q; t.z += d[o + 18] * q;
  }
  /** 预算、排序、上传；每个机位（主画面、水面倒影）各来一次。budget 是"相当于几张整屏"的填充量 */
  end(cam: THREE.Camera & { projectionMatrix: THREE.Matrix4 }, budget: number, main = true) {
    const d = this.data, k = this.key, ix = this.idx, e = cam.matrixWorldInverse.elements, pm = cam.projectionMatrix.elements, f = pm[5], as = f / pm[0], cw = cam.matrixWorld.elements, X = cw[12], Y = cw[13], Z = cw[14]; let n = 0;
    const cov = SCRATCH; let total = 0; if (main) { this.hzN = 0; TW = 0; this.h.uTint.value.set(0, 0, 0); this.h.uP.value.set(1 / pm[0], 1 / pm[5], pm[8], pm[9]); }
    for (let i = 0; i < this.n; i++) {
      const o = i * STRIDE, lay = d[o + 8], lie = d[o + 28] < 0, ex = d[o + 4] * (d[o + 14] - d[o + 12]), ey = d[o + 5] * (d[o + 15] - d[o + 13]), x = d[o], y = lie ? d[o + 1] : d[o + 1] + ((d[o + 13] + d[o + 15]) * .5 - (d[o + 23] > 0 ? d[o + 23] - 1 : .5)) * d[o + 5], z = d[o + 2], vz = -(e[2] * x + e[6] * y + e[10] * z + e[14]), up = d[o + 7];
      const dx = X - x, dy = Y - y, dz = Z - z, dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, sy = Math.abs(dy) / dist; let nearK = 1, vis = 1; if (!main && Math.max(ex, ey) < dist * .10) continue; // 倒影里不画小的
      if (!lie && lay >= 0) { const qy = Math.max(Math.abs(dy) - ey * .42 * up, 0), nk = Math.hypot(dx, qy, dz) / Math.max(.5 * (up * ex + (1 - up) * Math.max(ex, ey)), .05); if (nk < 1.25) { nearK = nk < .45 ? 0 : (nk - .45) / .8; nearK *= nearK * (3 - 2 * nearK); if (main) this.fog(o, 1 - nearK, x, y, z, ex, ey); } }
      const w7 = d[o + 31]; if (w7 && !lie) { let t = sy < .34 ? 0 : sy > .74 ? 1 : (sy - .34) / .4; t *= t * (3 - 2 * t); vis = w7 > 0 ? 1 - w7 + w7 * t : 1 + w7 * t; } vis *= nearK; if (vis <= .004) continue;
      const r = Math.max(ex, ey) * .5; if (vz < -r * (lie ? 1 : .3)) continue;
      const vx = e[0] * x + e[4] * y + e[8] * z + e[12], vy = e[1] * x + e[5] * y + e[9] * z + e[13], w = Math.max(vz, .5), sx = vx / w * f / as, py = vy / w * f;
      const ry0 = lie ? ey * .5 * Math.max(sy, .08) : .5 * Math.sqrt(ey * ey * (1 - sy * sy) + ex * ex * sy * sy), hx = ex * .5 / w * f / as, hy = ry0 / w * f, rx = Math.hypot(hx, d[o + 3] ? hy * .3 : 0), ry = Math.hypot(hy, d[o + 3] ? hx * .3 : 0);
      const cx = Math.min(1, sx + rx) - Math.max(-1, sx - rx), cy = Math.min(1, py + ry) - Math.max(-1, py - ry); if (cx <= 0 || cy <= 0) continue;
      cov[i] = cx * cy * .25 * (.3 + .7 * vis); IMP[i] = cov[i] * (d[o + 20] > 0 ? 5 : 1) * Math.min(1, .25 + d[o + 19]); k[i] = (lie ? dist : vz) - d[o + 27]; ix[n++] = i;
    }
    // 先按屏幕面积从大到小累加（发光的多给几倍分量），超预算的（远的、小的）渐隐掉
    sortDesc(ix, n, IMP, 6e5); let m = 0;
    for (let i = 0; i < n && i < DRAWN; i++) { const s = ix[i]; total += cov[s]; const w = Math.min(1 - Math.max(0, Math.min(1, (total - budget * .85) / (budget * .15))), n > DRAWN ? Math.min(1, (DRAWN - i) / 40) : 1); // 名额不够时末尾 40 张渐隐，不突然消失
      if (w <= .01) continue; FADE[s] = w; ix[m++] = s; }
    sortDesc(ix, m, k, 6e3); const q = this.out; for (let i = 0; i < m; i++) { const o = i * STRIDE, p = ix[i] * STRIDE, w = FADE[ix[i]]; for (let j = 0; j < STRIDE; j++) q[o + j] = d[p + j]; q[o + 19] *= w; q[o + 20] *= w; }
    this.geo.instanceCount = this.drawn = m; this.coverage = Math.min(total, budget);
    if (m) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, m * STRIDE); this.buf.needsUpdate = true; }
    if (main) { const t = this.h.uTint.value; if (TW > 0) t.multiplyScalar(1 / TW); else t.set(.28, .275, .26); this.h.uHn.value = this.hzN; }
  }
}
let TW = 0;
const SCRATCH = new Float32Array(MAX_SPRITES), FADE = new Float32Array(MAX_SPRITES), IMP = new Float32Array(MAX_SPRITES);
const PACK = new Uint32Array(MAX_SPRITES);
/** 按 key 从大到小排：量化成 22 位和下标拼在一个整数里，走原生排序 */
function sortDesc(ix: Uint16Array, n: number, key: Float32Array, scale: number) { for (let i = 0; i < n; i++) PACK[i] = (4194303 - Math.max(0, Math.min(4194303, key[ix[i]] * scale | 0))) * 1024 + ix[i]; const a = PACK.subarray(0, n).sort(); for (let i = 0; i < n; i++) ix[i] = a[i] & 1023; }
