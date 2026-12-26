// 尘：全场的尘都写进一张俯视图（尘图），画的时候整屏只沿视线走一次，来源再多也是一个价。
// 每帧：尘图（320 格见方，盖 240 米）→ 光图（四个高度上灯、天光照得到多少）→ 屏幕上步进。全部由 now 决定。
import * as THREE from 'three';
import type { V3 } from '../../core/contracts';
import { U, SKY, SKYVIS, LIGHTS_PARS } from '../../render/shared';
import type { DustField, Shared } from './types';
import { N as AN, unhalf, type Box, type Field } from './arrive';

export const SPAN = 240, MAP = 320, SLOTS = 8, SPLATS = 256;
const ST = 16, L26 = 26, clamp = (x: number, a = 0, b = 1) => x < a ? a : x > b ? b : x, ss = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const GREY: V3 = [.33, .315, .29], ROAD: V3 = [.20, .19, .175], MIST: V3 = [.50, .54, .58];
/** 尘头高度、浓度随路程和时刻的变化：GLSL 和 CPU 各一份，改一处要改两处。A = 折算路程、真路程、撞墙抬升、街窄；T = 出生多久；s = (起步速度, 起步头高, 走远以后的头高, 浓度) */
const FLOW = /* glsl */`
float arriveT(float s, float u0) { return (s + s * s / ${(2 * L26).toFixed(1)}) / u0; }
float settle(float T) { return .10 + .90 * exp(-pow(max(T - 2.6, 0.) * .36, 1.25)); }
vec3 tide(vec4 A, float T, vec4 s) { float age = T - arriveT(A.x, s.x), src = exp(-A.y * .16);
  float h = (s.z + (s.y - s.z) * exp(-A.y * .030)) * (1. + src * .55 * exp(-T * .22)) * (1. + A.z * 1.15 * exp(-max(age - .6, 0.) * .5)) * (.85 + .3 * A.w) * (1. + .38 * exp(-max(age, 0.) * 1.15)) * smoothstep(-1.1, .55, age) * settle(T);
  float rho = s.w * (.28 + .72 * exp(-A.y * .012)) * (.11 + .89 * exp(-max(age - .8, 0.) * .62)) * smoothstep(42., 14., T); return vec3(age, h, rho); }`;
const settle = (T: number) => .10 + .90 * Math.exp(-Math.pow(Math.max(T - 2.6, 0) * .36, 1.25));

export const HEAD0 = /* glsl */`precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D; precision highp sampler2DArray;`;
const HEAD = HEAD0;
/** 尘潮：一栋楼一张 128 米见方的到达场 */
const surgeV = /* glsl */`${HEAD} in vec3 position; uniform vec4 uA[${SLOTS}], uB[${SLOTS}], uC[${SLOTS}]; uniform float uNow; out vec2 vP; out vec3 vA; flat out vec4 vB, vC; flat out float vT;
void main() { int i = gl_InstanceID; vec4 a = uA[i]; vP = a.xy + position.xy * ${AN}.; vA = vec3(position.xy, a.w); vB = uB[i]; vC = uC[i]; vT = uNow - a.z; gl_Position = vec4(vP / ${SPAN / 2}., 0., 1.); if (vT < -.2 || vT > 42.) gl_Position = vec4(2., 2., 2., 1.); }`;
const surgeF = /* glsl */`${HEAD} uniform sampler2DArray tArr; uniform sampler2D tNoise, tBlow; uniform float uBlow; in vec2 vP; in vec3 vA; flat in vec4 vB, vC; flat in float vT; layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; ${FLOW}
void main() { vec4 A = textureLod(tArr, vA, 0.); if (A.x > 400.) discard;
  // 尘头不是一道齐的弧：二三十米一档的舌头先到或后到大半秒，舌头里面再有十米上下的大鼓包
  vec4 n1 = textureLod(tNoise, vP * .0065 + vC.w, 0.), n2 = textureLod(tNoise, vP * .017 - vT * .004 + vC.w * 3., 0.); float reach = smoothstep(1., 9., A.y), big = (n1.r - .5) * 1.3 + (n2.g - .5) * .9; A.x = max(0., A.x - (n1.g - .5) * 13. * reach - (n2.r - .5) * 5. * reach); vec3 f = tide(A, vT, vB); f.y *= clamp(1. + big * (.35 + .65 * reach), .45, 1.7); f.z *= smoothstep(62., 40., A.y); if (uBlow > 0.) f.z *= textureLod(tBlow, vP / ${SPAN}. + .5, 0.).r; if (f.x < -1.15 || f.z < .003) discard;
  // 尘往哪边走：真路程增大的方向
  float e = 1. / ${AN}.; vec2 g = vec2(textureLod(tArr, vA + vec3(e, 0., 0.), 0.).x - textureLod(tArr, vA - vec3(e, 0., 0.), 0.).x, textureLod(tArr, vA + vec3(0., e, 0.), 0.).x - textureLod(tArr, vA - vec3(0., e, 0.), 0.).x); g /= max(length(g), .5);
  float v = vB.x / (1. + A.x / ${L26}.) * (.25 + .75 * exp(-max(f.x, 0.) * .75)) * exp(-vT * .12); f.z *= smoothstep(1., 14., min(min(vA.x, vA.y), min(1. - vA.x, 1. - vA.y)) * ${AN}.);
  o0 = f.z * vec4(1., f.y, g * v); o1 = f.z * vec4(vC.rgb, clamp((f.x + 1.2) * .25, 0., 1.)); }`;
/** 小团：落地扬尘、裂缝土雾、火球贴地外滚、冷雾 */
const splatV = /* glsl */`${HEAD} in vec3 position; in vec4 a0, a1, a2, a3; uniform float uNow; uniform vec2 uWind; out vec2 vQ; flat out vec4 vB, vV; flat out vec4 vC;
void main() { float q = uNow - a2.w, life = a1.w; if (life <= 0. || q < 0. || q > life) { gl_Position = vec4(2., 2., 2., 1.); vQ = vec2(0.); vB = vV = vC = vec4(0.); return; }
  float g = 1. - exp(-q / a1.x), R = mix(a0.z, a0.w, g) * (1. + .03 * q), k = (1. - exp(-q * 1.4)) / 1.4; vec2 c = a0.xy + a3.xy * k + uWind * max(q - .6, 0.) * .4; vQ = position.xy * 2. - 1.;
  float h = a1.y * (.35 + .65 * min(1., g * 1.3)) * (1. + .10 * q) * mix(1., .30, smoothstep(life * .25, life * .85, q)); vB = vec4(a1.z * smoothstep(0., .07, q) * pow(1. - q / life, 1.3), h, R, a3.z); vV = vec4(a3.xy * exp(-q * 1.4), (a0.w - a0.z) / a1.x * exp(-q / a1.x), 0.); vC = vec4(a2.rgb, 0.); gl_Position = vec4((c + vQ * R * 1.25) / ${SPAN / 2}., 0., 1.); }`;
const splatF = /* glsl */`${HEAD} uniform sampler2D tBlow; uniform float uBlow; in vec2 vQ; flat in vec4 vB, vV, vC; layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;
void main() { float d = length(vQ) * 1.25; if (d > 1.24) discard; float ring = vB.w, rho = vB.x * mix(smoothstep(1.24, .5, d), smoothstep(1.24, 1., d) * mix(1., smoothstep(.15, .75, d), .85), ring), h = vB.y * mix(1.15 - .5 * d * d, .6 + .55 * smoothstep(.4, .85, d), ring); if (uBlow > 0.) rho *= textureLod(tBlow, gl_FragCoord.xy / ${MAP}., 0.).r; if (rho < .002) discard; vec2 v = vV.xy + vQ / max(length(vQ), .1) * vV.z * min(d, 1.); o0 = rho * vec4(1., max(h, .05), v); o1 = rho * vec4(vC.rgb, clamp(.3 + (1. - d) * .95, 0., 1.)); }`;
/** 落灰图：每个尘潮各留一层，取最厚的 */
export const ASH_GL = /* glsl */`${HEAD} in vec2 vP; uniform sampler2DArray tArr; uniform vec4 uA[${SLOTS}], uB[${SLOTS}]; uniform int uN; uniform float uNow; out vec4 o; ${FLOW}
void main() { float m = 0.; for (int i = 0; i < uN; i++) { vec4 a = uA[i]; vec2 q = (vP - a.xy) / ${AN}.; if (any(greaterThan(abs(q - .5), vec2(.496)))) continue; vec4 A = textureLod(tArr, vec3(q, a.w), 0.); if (A.x > 400.) continue; float age = uNow - a.z - arriveT(A.x, uB[i].x); m = max(m, smoothstep(.6, 9., age) * (.25 + .75 * exp(-A.y * .028)) * smoothstep(60., 36., A.y) * min(1., uB[i].w)); } o = vec4(m, 0., 0., 1.); }`;
const quadV = /* glsl */`${HEAD} in vec3 position; out vec2 vU; void main() { vU = position.xy; gl_Position = vec4(position.xy * 2. - 1., 0., 1.); }`;
/** 光图：四块，离地 0.9、3.2、8、17 米。rgb = 灯和闪电（隔着尘衰减过），a = 看得见多少天 */
export const SLICE = /* glsl */`uniform sampler2D tLit; vec4 litAt(vec2 q, float y) { float u = y < 3.2 ? (y - .9) / 2.3 : y < 8. ? 1. + (y - 3.2) / 4.8 : 2. + (y - 8.) / 9.; u = clamp(u, 0., 2.999); float k = floor(u); q = clamp(q, .004, .996) * .5; return mix(textureLod(tLit, q + vec2(mod(k, 2.), floor(k * .5)) * .5, 0.), textureLod(tLit, q + vec2(mod(k + 1., 2.), floor((k + 1.) * .5)) * .5, 0.), u - k); }`;
const litF = /* glsl */`${HEAD} in vec2 vU; uniform sampler2D tM0; uniform vec3 uSun, uSunDir; uniform vec4 uBo0[2], uBo1[2]; out vec4 o; ${SKYVIS}${LIGHTS_PARS}
void main() { vec2 t = floor(vU * 2.), q = fract(vU * 2.); float k = t.x + t.y * 2., y = k < .5 ? .9 : k < 1.5 ? 3.2 : k < 2.5 ? 8. : 17.; vec3 P = vec3((q.x - .5) * ${SPAN}., y, (q.y - .5) * ${SPAN}.); vec4 m = textureLod(tM0, q, 0.); float dens = m.x < .002 ? .0 : min(m.x * smoothstep(m.y / m.x * 2.2, m.y / m.x, y), .9);
  vec3 s = uSun * skyVis(P, uSunDir) * .8; ivec2 c;
  if (gridCell(P, c)) for (int i = 0; i < 2; i++) { uvec4 g = gridSlot(c, i); bool fin = false; for (int j = 0; j < 4; j++) { if (g[j] == 255u) { fin = true; break; } int id = int(g[j]); vec4 a = texelFetch(tLights, ivec2(id, 0), 0); vec3 L = a.xyz - P; float d2 = dot(L, L); if (d2 >= a.w * a.w) continue; float len = sqrt(d2) + 1e-3; vec4 e = texelFetch(tLights, ivec2(id, 1), 0); float w = d2 / (a.w * a.w); w = 1. - w * w; float f = w * w / (d2 + .9); if (e.w > -1.5) f *= coneFall(L / len, texelFetch(tLights, ivec2(id, 2), 0).xyz, e.w); s += e.rgb * f * exp(-len * dens * .20); } if (fin) break; }
  // 雷柱是一条线：照度按到线的距离反比，尘里越近越亮
  for (int i = 0; i < 2; i++) { vec4 a = uBo0[i]; if (a.w <= 0.) continue; vec3 ab = uBo1[i].xyz - a.xyz; float u = clamp(dot(P - a.xyz, ab) / max(dot(ab, ab), 1e-3), 0., 1.), d = length(P - a.xyz - ab * u); s += vec3(.70, .80, 1.) * a.w * 170. / pow(d + 1.2, 1.5) * exp(-d * (.012 + dens * .12)); }
  o = vec4(min(s, vec3(400.)), skyVis(P, vec3(0., 1., 0.))); }`;

/** 屏幕上只画尘的外接盒那一块；vD 沿视线深度归一，乘多少就是多少米的线性深度 */
export const BOXV = /* glsl */`${HEAD} in vec3 position; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition, uLo, uHi, uSunDir; out vec3 vD; flat out vec3 vZen, vMid; ${SKY}
void main() { vec2 lo = vec2(1.), hi = vec2(-1.); bool full = false; for (int i = 0; i < 8; i++) { vec4 q = projectionMatrix * viewMatrix * vec4(mix(uLo, uHi, vec3(i & 1, (i >> 1) & 1, i >> 2)), 1.); if (q.w < .2) full = true; else { lo = min(lo, q.xy / q.w); hi = max(hi, q.xy / q.w); } }
  if (full) { lo = vec2(-1.); hi = vec2(1.); } vec2 p = mix(clamp(lo, -1., 1.), clamp(hi, -1., 1.), position.xy); gl_Position = vec4(p, 0., 1.);
  vD = (vec4((p + vec2(projectionMatrix[2][0], projectionMatrix[2][1])) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1., 0.) * viewMatrix).xyz;
  vZen = skyCol(vec3(0., 1., 0.), 7.); vMid = vZen * .4 + skyCol(normalize(vec3(uSunDir.x, .22, uSunDir.z)), 7.) * .35 + skyCol(normalize(vec3(-uSunDir.x, .22, -uSunDir.z)), 7.) * .25; }`;
export const MARCH = /* glsl */`${HEAD} uniform sampler2D tDepth; uniform vec2 uRes; uniform float uHasDepth, uNow, uFrame; uniform vec3 cameraPosition, uFogP; in vec3 vD; flat in vec3 vZen, vMid; out vec4 o; ${SKY}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p + mod(uFrame, 64.) * 5.588, vec2(.06711056, .00583715)))); }
float sceneZ() { return uHasDepth > .5 ? texelFetch(tDepth, ivec2(gl_FragCoord.xy / uRes * vec2(textureSize(tDepth, 0))), 0).r : 400.; }
vec4 fogged(vec3 L, float a, vec3 P) { vec3 rd = P - cameraPosition; float t = length(rd); rd /= max(t, 1e-3); float k = exp(-uFogP.x * max(0., t - 35.) * smoothstep(17., 87., t) * exp(-max((P.y + cameraPosition.y) * .5, 0.) * uFogP.y)); return vec4(L * k + skyCol(normalize(vec3(rd.x, max(rd.y, 0.) * .6 + .05, rd.z)), 6.5) * uFogP.z * (1. - k) * a, a); }`;
const dustF = /* glsl */`${MARCH} uniform sampler2D tM0, tM1; uniform sampler3D tN3; uniform vec3 uLo, uHi, uSunDir; uniform vec4 uEye, uPl; uniform vec2 uCut; uniform int uSteps; ${SLICE}
// uEye：镜头在不在尘里、远处的浓度封顶、近处六米的封顶、灯的倍数 | uPl：人在哪、身边减多少 | uCut：这一趟画哪一段深度
void main() {
  vec3 O = cameraPosition, D = vD, m = 1. / D, a = (uLo - O) * m, b = (uHi - O) * m, lo = min(a, b), hi = max(a, b); float dith = ign(gl_FragCoord.xy), zs = sceneZ(), s0 = max(max(lo.x, max(lo.y, lo.z)), max(uCut.x, .12)), s1 = min(min(hi.x, min(hi.y, hi.z)), min(uCut.y, zs)); if (s1 <= s0) discard;
  // 先拿尘图粗探一遍，把空的头尾掐掉，步数都花在有尘的地方
  float f0 = -1., f1 = -1.; const int C = 12; for (int i = 0; i < C; i++) { float u = (float(i) + fract(dith * 1.618 + .2)) / float(C); u *= .3 + .7 * u; vec3 P = O + D * mix(s0, s1, u); vec4 q = textureLod(tM0, P.xz / ${SPAN}. + .5, 0.); if (q.x > .006 && P.y < q.y / q.x * 2.1 + 1.2) { if (f0 < 0.) f0 = float(i); f1 = float(i); } }
  if (f0 < 0.) discard; { float u0 = max(f0 - 1., 0.) / float(C), u1 = min(f1 + 2., float(C)) / float(C); u0 *= .3 + .7 * u0; u1 *= .3 + .7 * u1; float w = s1 - s0; s1 = s0 + w * u1; s0 += w * u0; }
  float len = length(D), n0 = float(uSteps), Tr = 1., W = 0., Z = 0., ph0 = fract(uNow / 1.7), ph1 = fract(ph0 + .5), wt = abs(ph0 * 2. - 1.); vec3 Lo = vec3(0.), sky = vZen * .58 + vMid * .52; float drift = uNow * .011;
  // 空处迈大步；一步里就要挡掉大半的地方退回去缩成小步，云的表面才是细的，不是一层层切片
  float span = s1 - s0, bs = span / n0 * 1.35, st = min(bs * .5, (1.2 + .2 * s0 * len) / len), s = s0 + st * dith; bool thick = false; 
  for (int i = 0; i < uSteps; i++) {
    if (s > s1) break; float big = bs * (.5 + (s - s0) / span), dt = st * len; if (i < 8) big = min(big, (1.2 + .2 * s * len) / len); /* 近处的边不许一步跨过去 */ vec3 P = O + D * s; vec2 q = P.xz / ${SPAN}. + .5; vec4 A = textureLod(tM0, q, 0.); float rho = A.x, h = A.y / max(rho, 1e-4); if (rho < .004 || P.y > h * 2.1 + 1.2) { s += st; st = min(st * 1.8, big); thick = false; continue; }
    vec4 B = textureLod(tM1, q, 0.) / rho; float e = B.a; vec2 v = A.zw / rho; float yh = P.y / h;
    // 大包顺着尘走的方向挪，两个相位轮流淡入淡出；慢下来以后自然停住
    vec3 k = P * vec3(.056, .074, .056) + vec3(0., -uNow * .020, drift), kv = vec3(v.x, -1.2 * length(v) * .35, v.y) * .056 * 1.7; vec4 n1 = mix(textureLod(tN3, k - kv * (ph0 - .5), 0.), textureLod(tN3, k + vec3(.37, .11, .53) - kv * (ph1 - .5), 0.), wt);
    float fine = clamp(1.35 - dt * .55, 0., 1.); vec4 n2 = textureLod(tN3, P * vec3(.19, .22, .19) - vec3(v.x, .5, v.y) * .012 * uNow * 0. + vec3(drift * 2.3, -uNow * .05, .2), 0.); float n = n1.r * .74 + (n2.r * .6 + n2.g * .4) * .26 * mix(.6, 1., fine) + .13 * (1. - mix(.6, 1., fine));
    n = mix(n, n2.r * .55 + n2.g * .45, smoothstep(2.6, .7, h) * mix(.35, 1., fine)); n = clamp((n - .5) * 1.75 + .5, 0., 1.); // 矮的、小的一团，包也要小
    // 轮廓：前沿半腰往前拱、顶上往后倒，顶面和前沿都被大包啃成菜花边
    float nose = .055 * (1. - pow(abs(yh - .32) * 1.5, 2.)), ed = smoothstep(.27, .345, e + nose + (n - .5) * mix(.26, .50, smoothstep(.0, .3, yh))), tp = smoothstep(1.06, .84, yh + (.5 - n) * 1.5);
    float in_ = smoothstep(.45, .95, e), gap = mix(1., .06 + 2.3 * smoothstep(.42, .80, n1.a * .62 + n * .42), in_); float dens = rho * ed * tp * gap;
    dens += .028 * min(1., rho * 9.) * smoothstep(.40, .8, e) * exp(-P.y / (h * 2.4 + 1.2)) * (.45 + 1.1 * n1.a); // 沉下去以后还飘着的那层薄的
    float dl = s * len; { float cap = mix(uEye.z, uEye.y, smoothstep(3.5, 10., dl)); dens *= mix(1., min(1., cap * 1.7 / max(rho, .05)), uEye.x); } /* 按比例压，不是削平：压完仍然一团一团有浓淡 */ { vec3 w = P - uPl.xyz; w.y *= .5; dens *= 1. - uPl.w * exp(-dot(w, w) * .16); } if (dens < .0015) { s += st; st = min(st * 1.6, big); continue; }
    if (!thick && dens * dt > .8 && dt > .5) { thick = true; s = max(s0, s - st * .7); st = max(st * .28, .45 / len); continue; } thick = true;
    float al = 1. - exp(-dens * dt), open = exp(-max(h * (1.02 + (n - .5) * 1.1) - P.y, 0.) * min(rho, 1.) * .33), sh = mix(.30, 1.55, mix(n1.b, n2.b, .3 * fine)); sh = mix(sh, 1., in_ * .35) * mix(1., .62 + .76 * n1.a, uEye.x); /* 人在里面时把一团一团的明暗拉开，不然是一层灰布 */
    vec4 li = litAt(q, P.y); li.a = pow(li.a, .55); /* 水泥灰反照率高，光在里面来回散射好多次，比只算一次亮得多，背阴处也不黑 */ vec3 L = sky * li.a * 1.18 * (.20 + .88 * open) * sh + vMid * (.15 + .11 * uEye.x) * li.a; if (uFlash.w > .01) L += vec3(.72, .82, 1.) * uFlash.w * .8 * li.a * (.25 + .75 * open) * sh;
    vec3 g = li.rgb * uEye.w; g /= 1. + max(g.r, max(g.g, g.b)) * .21; float gl = dl < 16. ? smoothstep(.70, .92, n2.g) * 2.2 * (1. - dl / 16.) : 0.; L += g * (mix(.45, 1.35, mix(n1.b, n2.b, .35)) + gl);
    Lo += Tr * al * B.rgb * L; W += Tr * al; Z += Tr * al * s; Tr *= 1. - al; if (Tr < .012) break; s += st; st = min(max(st * 1.25, min(.75 / dens, 6.) / len), big); }
  if (W < .003) discard; o = fogged(Lo, 1. - Tr, O + D * (Z / W)); }`;

/** 三分之一分辨率画好的尘放大进特效层：九个邻居按深度像不像加权：起步抖动的花纹正好三乘三一循环，这样抹得最干净，人和车的边也不糊 */
const upF = /* glsl */`${HEAD} uniform sampler2D tDepth, tLow; uniform vec2 uRes; uniform float uHasDepth; out vec4 o; float Z(vec2 uv) { return uHasDepth > .5 ? texelFetch(tDepth, ivec2(uv * vec2(textureSize(tDepth, 0))), 0).r : 400.; }
void main() { vec2 L = vec2(textureSize(tLow, 0)), uv = gl_FragCoord.xy / uRes, q = uv * L - .5, b = floor(q + .5), f = q - b; float z = Z(uv), ws = 1e-5; vec4 s = vec4(0.); vec3 wx = vec3(.5 * (.5 - f.x) * (.5 - f.x), .75 - f.x * f.x, .5 * (.5 + f.x) * (.5 + f.x)), wy = vec3(.5 * (.5 - f.y) * (.5 - f.y), .75 - f.y * f.y, .5 * (.5 + f.y) * (.5 + f.y)); wx = mix(wx, vec3(.3333), .5); wy = mix(wy, vec3(.3333), .5); for (int i = 0; i < 9; i++) { ivec2 k = ivec2(i % 3, i / 3); vec2 p = clamp(b + vec2(k) - 1., vec2(0.), L - 1.); vec4 c = texelFetch(tLow, ivec2(p), 0); float w = wx[k.x] * wy[k.y] / (.05 + abs(Z((p + .5) / L) - z) / z) + 1e-4; s += c * w; ws += w; } o = s / ws; if (o.a < .003) discard; }`;
interface Surge { box: Box; field: Field | null; slot: number; born: number; created: number; dead: number; u0: number; h0: number; h1: number; rho: number; tint: V3; reach: number }
/** 几张小图的后台场景，不进主画面 */
function pass(vs: string, fs: string, u: Record<string, THREE.IUniform>, add: boolean) { return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false, side: THREE.DoubleSide, ...(add ? { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor } : { blending: THREE.NoBlending }) }); }
export const OVER = { glslVersion: THREE.GLSL3, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } as const;
export function unit() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; }

/** 坏数（NaN、无穷）一进来就把整片尘和倒影带没了，在门口拦下来，测试时报一次是谁 */
const told = new Set<string>(); export function sane(who: string, ...v: number[]) { for (const x of v) if (!Number.isFinite(x)) { if (!told.has(who)) { told.add(who); console.warn('@特效 坏数：' + who + ' ' + v.join(',')); } return false; } return true; }

export class Dust implements DustField {
  readonly surges: Surge[] = []; far!: THREE.Mesh; near!: THREE.Mesh; readonly u: Record<string, THREE.IUniform>;
  /** 走多少步；镜头里最亮的火、烟团离镜头多远（没有就是 0，一趟画完） */ steps = 24; split = 0; wind = new THREE.Vector2(.9, .35); live = false; eye = 0; private cap = 3;
  /** 要不要光图（落灰那张也用） */ wantLit = false;
  /** 风吹开灰的一张 24 格见方的图：只在龙卷刮着和刮完的一阵子里算 */ private blow = (() => { const t = new THREE.DataTexture(new Uint8Array(576).fill(255), 24, 24, THREE.RedFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.unpackAlignment = 1; return t; })();
  gust(on: boolean, now: number) { this.mu.uBlow.value = on && this.live ? 1 : 0; if (!on || !this.live) return; let b = now - 6; for (const s of this.surges) if (now > s.born && now - s.born < 42) b = Math.max(b < now - 5.9 ? 0 : b, s.born); const d = this.blow.image.data as Uint8Array; for (let j = 0; j < 24; j++) for (let i = 0; i < 24; i++) d[j * 24 + i] = 255 * this.S.swept((i + .5) * 10 - 120, (j + .5) * 10 - 120, b); this.blow.needsUpdate = true; }
  private map: THREE.WebGLRenderTarget; private lit: THREE.WebGLRenderTarget; private arr: THREE.DataArrayTexture; private scA = new THREE.Scene(); private scB = new THREE.Scene(); private cam = new THREE.Camera(); readonly mu; private sg: THREE.InstancedBufferGeometry; private pg: THREE.InstancedBufferGeometry; private pb: THREE.InstancedInterleavedBuffer; private data = new Float32Array(SPLATS * ST); private made = new Float64Array(SPLATS).fill(1e9); private head = 0; private top = 0; private surgeMesh: THREE.Mesh; private splatMesh: THREE.Mesh; private frame = 0;
  readonly bolts: { a: V3; b: V3; born: number; created: number; k: number }[] = [];
  constructor(private S: Shared, noise: THREE.Data3DTexture) {
    const rt = (n: number, count: number) => new THREE.WebGLRenderTarget(n, n, { count, type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false }); this.map = rt(MAP, 2); this.lit = rt(MAP, 1);
    this.arr = new THREE.DataArrayTexture(new Uint16Array(AN * AN * 4 * SLOTS).fill(0x7bff), AN, AN, SLOTS); this.arr.type = THREE.HalfFloatType; this.arr.format = THREE.RGBAFormat; this.arr.minFilter = this.arr.magFilter = THREE.LinearFilter; this.arr.needsUpdate = true;
    const V4 = (n: number) => Array.from({ length: n }, () => new THREE.Vector4()); this.mu = { uNow: U.uNow, tNoise: U.tNoise, tArr: { value: this.arr }, uA: { value: V4(SLOTS) }, uB: { value: V4(SLOTS) }, uC: { value: V4(SLOTS) }, uWind: { value: this.wind }, uN: { value: 0 }, tBlow: { value: this.blow }, uBlow: { value: 0 } };
    const inst = () => { const g = new THREE.InstancedBufferGeometry(), q = unit(); g.setAttribute('position', q.getAttribute('position')); g.setIndex(q.getIndex()); g.instanceCount = 0; return g; };
    this.sg = inst(); this.surgeMesh = new THREE.Mesh(this.sg, pass(surgeV, surgeF, this.mu, true)); this.pg = inst(); this.pb = new THREE.InstancedInterleavedBuffer(this.data, ST, 1); this.pb.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < 4; i++) this.pg.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(this.pb, 4, i * 4)); this.splatMesh = new THREE.Mesh(this.pg, pass(splatV, splatF, this.mu, true)); for (const m of [this.surgeMesh, this.splatMesh]) { m.frustumCulled = false; this.scA.add(m); }
    const sun = { uSun: { value: new THREE.Vector3(.35, .24, .16) }, uSunDir: { value: new THREE.Vector3(-.8, .52, .3).normalize() } }, m = this.map.textures;
    const lit = new THREE.Mesh(unit(), pass(quadV, litF, { ...sun, tM0: { value: m[0] }, tSkyVis: U.tSkyVis, uSkyVisOn: U.uSkyVisOn, tLights: U.tLights, tGrid: U.tGrid, uBo0: { value: V4(2) }, uBo1: { value: V4(2) } }, false)); lit.frustumCulled = false; this.scB.add(lit);
    this.u = { ...S.u, ...sun, uFrame: U.uFrame, uRes: { value: new THREE.Vector2(1, 1) }, uFogP: { value: new THREE.Vector3(.0032, .035, .62) }, tM0: { value: m[0] }, tM1: { value: m[1] }, tLit: { value: this.lit.texture }, tN3: { value: noise }, uLo: { value: new THREE.Vector3() }, uHi: { value: new THREE.Vector3() }, uEye: { value: new THREE.Vector4(0, 3, .15, .16) }, uPl: { value: new THREE.Vector4(0, -99, 0, 0) }, uCut: { value: new THREE.Vector2(0, 1e4) }, uSteps: { value: 24 } };
    const mk = (part: number) => { const q = new THREE.Mesh(unit(), new THREE.RawShaderMaterial({ ...OVER, ...(part < 2 ? { blending: THREE.NoBlending, transparent: false } : {}), vertexShader: BOXV, fragmentShader: dustF, uniforms: { ...this.u, uCut: { value: new THREE.Vector2(0, 1e4) }, uSteps: { value: 24 } } })); q.frustumCulled = false; const mu = (q.material as THREE.RawShaderMaterial).uniforms;
      q.onBeforeRender = (r, _s, _c, _g, mat) => { const t = r.getRenderTarget(); (this.u.uRes.value as THREE.Vector2).set(t ? t.width : r.domElement.width, t ? t.height : r.domElement.height); const z = part === 2 ? 0 : this.split; (mu.uCut.value as THREE.Vector2).set(part === 1 ? 0 : z, part === 1 ? z : 1e4); mu.uSteps.value = part === 2 ? 7 : z > 0 ? Math.max(9, Math.round(this.steps * (part ? .48 : .56))) : this.steps; (mat as THREE.RawShaderMaterial).uniformsNeedUpdate = true; }; return q; };
    const lo = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false }); this.low = [lo(), lo()]; for (let i = 0; i < 2; i++) this.scL[i].add(mk(i));
    const up = (part: number, order: number, name: string) => { const q = new THREE.Mesh(unit(), new THREE.RawShaderMaterial({ ...OVER, vertexShader: quadV, fragmentShader: upF, uniforms: { tDepth: this.u.tDepth, uHasDepth: this.u.uHasDepth, uRes: this.u.uRes, tLow: { value: this.low[part].texture } } })); q.frustumCulled = false; q.renderOrder = order; q.name = name; q.visible = false; q.layers.set(2); q.onBeforeRender = this.far?.onBeforeRender ?? ((r, _s, _c, _g, mat) => { const t = r.getRenderTarget(); (this.u.uRes.value as THREE.Vector2).set(t ? t.width : r.domElement.width, t ? t.height : r.domElement.height); (mat as THREE.RawShaderMaterial).uniformsNeedUpdate = true; }); return q; };
    this.far = up(0, 7, 'fx2.dust.far'); this.far.userData.dust = this; /* 测速时单独关掉哪一样用 */ this.near = up(1, 21, 'fx2.dust.near'); /* 火花、余烬画在 20：排在它们后面，灰里的火星才会被挡住；雷柱在 29，灰再厚也看得见 */
    this.mirror = mk(2); this.mirror.layers.set(1); this.mirror.renderOrder = 7; this.mirror.visible = false; this.mirror.name = 'fx2.dust.mirror'; // 倒影那趟的相机才看得见第 1 层：那边图小，直接走七步
  }
  /** 烟团、烟柱也画进远处那张低分辨率的（它们本来就糊），倒影里另放一个替身。extra：没有尘、只有它们的时候也要画 */ extra = false;
  join(m: THREE.Mesh) { this.scL[0].add(m); const g = new THREE.Mesh(m.geometry, m.material); g.frustumCulled = false; g.renderOrder = m.renderOrder; g.layers.set(1); g.name = m.name + '.mirror'; g.visible = false; g.onBeforeRender = m.onBeforeRender; g.userData = m.userData; this.S.layer.add(g); this.pairs.push([m, g]); }
  private pairs: [THREE.Mesh, THREE.Mesh][] = [];
  /** 烟团、烟柱这一帧画不画定了以后调：替身跟着，合成那张也要亮着 */ sync(cover: number) { this.extra = false; for (const [m, g] of this.pairs) { g.visible = m.visible && (g.name[4] !== 'p' || g.name[5] !== 'u' || cover < .5 && this.eye < .3); /* 烟团铺满时湿地里只留尘和烟柱，看不出少了什么 */ if (m.visible) this.extra = true; } this.far.visible = this.live || this.extra; }
  skip = false; readonly mirror: THREE.Mesh; private low: THREE.WebGLRenderTarget[]; private scL = [new THREE.Scene(), new THREE.Scene()];
  /** 特效层开画之前（这一帧的深度已经有了）先把尘画进三分之一分辨率的两张 */
  before(r: THREE.WebGLRenderer, cam: THREE.Camera) {
    if (cam !== this.S.ctx.render.camera || !(this.live || this.extra) || this.skip) return; const t = r.getRenderTarget(), w = Math.max(8, Math.round((t ? t.width : r.domElement.width) * .6667)), h = Math.max(8, Math.round((t ? t.height : r.domElement.height) * .6667)), a = r.getClearAlpha(), au = r.autoClear; r.getClearColor(COL); r.setClearColor(0, 0); r.autoClear = true;
    this.scL[0].children[0].visible = this.live; for (let i = 0; i < 2; i++) { if (i && !(this.live && this.split > 0)) break; const l = this.low[i]; if (l.width !== w || l.height !== h) l.setSize(w, h); r.setRenderTarget(l); r.render(this.scL[i], cam); } r.setRenderTarget(t); r.setClearColor(COL, a); r.autoClear = au;
  }
  /** 载入时把几张小图和低分辨率那两趟真画一遍，不留到第一次塌楼才编译 */
  warm(cam: THREE.Camera) { const v = [this.sg.instanceCount, this.pg.instanceCount, this.live, this.split] as const; this.sg.instanceCount = this.pg.instanceCount = 1; this.surgeMesh.visible = this.splatMesh.visible = this.live = true; this.split = 5; (this.u.uLo.value as THREE.Vector3).set(-20, 0, -20); (this.u.uHi.value as THREE.Vector3).set(20, 5, 20); this.paint(); this.before(this.S.ctx.render.renderer, cam); [this.sg.instanceCount, this.pg.instanceCount, this.live, this.split] = v; }
  surge(o: { pos: V3; size: V3; mass: number; born: number; created: number; tint?: V3; yaw?: number; h?: number; field?: Field | null; rho?: number }): Surge {
    // 名额满了：先用没人占的，再挤掉最早的
    const used = new Set(this.surges.map(s => s.slot)); let slot = 0; while (used.has(slot)) slot++; if (slot >= SLOTS) { slot = this.surges[0].slot; this.surges.shift(); }
    if (!sane('尘潮', o.mass) || o.mass < 0) o.mass = 100; const H = o.h ?? Math.max(o.size[1], 9), s: Surge = { box: [o.pos[0], o.pos[2], o.size[0] / 2, o.size[2] / 2, o.yaw ?? 0], field: null, slot, born: o.born, created: o.created, dead: Infinity, u0: 9 + 1.2 * Math.sqrt(o.mass / 100), h0: clamp(.36 * H, 3.2, 13.5), h1: clamp(.10 * H, 1.6, 3.4), rho: o.rho ?? 1.3, tint: o.tint ?? GREY, reach: 64 };
    this.surges.push(s); if (o.field) this.lay(s, o.field); return s;
  }
  /** 到达场算好了：传上显卡 */
  lay(s: Surge, f: Field) { s.field = f; (this.arr.image.data as unknown as Uint16Array).set(f.d, s.slot * AN * AN * 4); this.arr.addLayerUpdate(s.slot); this.arr.needsUpdate = true; }
  splat(o: { pos: V3; r0: number; r1: number; tau: number; h: number; rho: number; life: number; tint: V3; born: number; created: number; vel?: V3; swirl?: number; /** 0 实心一团，1 一圈往外跑的环 */ ring?: number }) {
    if (!sane('贴地尘', ...o.pos, o.r0, o.r1, o.tau, o.h, o.rho, o.life, o.born, o.vel?.[0] ?? 0, o.vel?.[2] ?? 0)) return; // 先找播完很久的，没有就挤掉最早的
    let i = this.head; this.head = (this.head + 1) % SPLATS; const d = this.data, k = i * ST; this.made[i] = o.created; this.top = Math.max(this.top, i + 1);
    d[k] = o.pos[0]; d[k + 1] = o.pos[2]; d[k + 2] = o.r0; d[k + 3] = o.r1; d[k + 4] = Math.max(o.tau, .02); d[k + 5] = o.h; d[k + 6] = o.rho; d[k + 7] = o.life; d[k + 8] = o.tint[0]; d[k + 9] = o.tint[1]; d[k + 10] = o.tint[2]; d[k + 11] = o.born; d[k + 12] = o.vel?.[0] ?? 0; d[k + 13] = o.vel?.[2] ?? 0; d[k + 14] = o.ring ?? 0; this.pb.addUpdateRange(k, ST); this.pb.needsUpdate = true;
  }
  bolt(a: V3, b: V3, k: number, born: number, created: number) { if (this.bolts.length > 7) this.bolts.shift(); this.bolts.push({ a: [...a], b: [...b], born, created, k }); }
  /** 某处的尘潮：尘头过去多久、多高、多浓。只查尘潮，不查小团 */
  private tideAt(s: Surge, x: number, z: number, now: number, o: number[]) {
    o[0] = -9; o[1] = o[2] = 0; const f = s.field; if (!f || now > s.dead) return; const u = x - f.x0 - .5, v = z - f.z0 - .5, i = Math.floor(u), j = Math.floor(v); if (i < 0 || j < 0 || i >= AN - 1 || j >= AN - 1) return; const a = u - i, b = v - j, g = (n: number) => { const c = (j * AN + i) * 4 + n, d = f.d; return (unhalf(d[c]) * (1 - a) + unhalf(d[c + 4]) * a) * (1 - b) + (unhalf(d[c + AN * 4]) * (1 - a) + unhalf(d[c + AN * 4 + 4]) * a) * b; };
    const A = g(0); if (A > 400) return; const D = g(1), up = g(2), nar = g(3), T = now - s.born, age = T - (A + A * A / (2 * L26)) / s.u0; if (age < -1.15 || T > 42) return; o[0] = age;
    o[1] = (s.h1 + (s.h0 - s.h1) * Math.exp(-D * .03)) * (1 + Math.exp(-D * .16) * .55 * Math.exp(-T * .22)) * (1 + up * 1.15 * Math.exp(-Math.max(age - .6, 0) * .5)) * (.85 + .3 * nar) * (1 + .38 * Math.exp(-Math.max(age, 0) * 1.15)) * ss(-1.1, .55, age) * settle(T);
    o[2] = ss(62, 40, D) * s.rho * (.28 + .72 * Math.exp(-D * .012)) * (.11 + .89 * Math.exp(-Math.max(age - .8, 0) * .62)) * ss(42, 14, T);
  }
  private tmp = [0, 0, 0];
  at(x: number, y: number, z: number, now: number) {
    let r = 0; const o = this.tmp; for (const s of this.surges) { this.tideAt(s, x, z, now, o); if (o[2] > 0) r += o[2] * ss(-.1, .5, o[0]) * ss(1.25, .8, y / Math.max(o[1], .1)); }
    const d = this.data; for (let i = 0; i < this.top; i++) { const k = i * ST, q = now - d[k + 11], life = d[k + 7]; if (q < 0 || q > life) continue; const R = d[k + 2] + (d[k + 3] - d[k + 2]) * (1 - Math.exp(-q / d[k + 4])), e = Math.hypot(x - d[k], z - d[k + 1]) / R; if (e < 1.1) r += d[k + 6] * (1 - q / life) * ss(1.1, .6, e) * ss(1.3, .8, y / d[k + 5]); } return r;
  }
  /** 每帧：排好这一刻有哪些来源、外接盒多大、镜头在不在尘里 */
  late(now: number) {
    const lo = this.u.uLo.value as THREE.Vector3, hi = this.u.uHi.value as THREE.Vector3, C = this.S.ctx.render.camera.position; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9, y1 = 0, n = 0, tide = false; const { uA, uB, uC } = this.mu;
    for (const s of this.surges) { const T = now - s.born; if (!s.field || T < 0 || now > s.dead) continue; uA.value[n].set(s.field.x0, s.field.z0, s.born, s.slot); uB.value[n].set(s.u0, s.h0, s.h1, s.rho); uC.value[n].set(s.tint[0], s.tint[1], s.tint[2], s.slot * .137 + s.box[0] * .01); n++; if (T > 42) continue; tide = true;
      const r = Math.min(64, L26 * (Math.sqrt(1 + 2 * s.u0 * (T + 1.2) / L26) - 1) / .68 + Math.hypot(s.box[2], s.box[3])); x0 = Math.min(x0, s.box[0] - r); x1 = Math.max(x1, s.box[0] + r); z0 = Math.min(z0, s.box[1] - r); z1 = Math.max(z1, s.box[1] + r); y1 = Math.max(y1, s.h0 * 1.55 * (1 + 1.15 * .8) * settle(T) * 1.6 + 1.5); }
    const d = this.data; let any = false; for (let i = 0; i < this.top; i++) { const k = i * ST, q = now - d[k + 11], life = d[k + 7]; if (q < 0 || q > life) continue; any = true; const R = (Math.max(d[k + 3], d[k + 2]) * (1 + .03 * q)) * 1.25 + 1 + q * .4, vx = d[k + 12] * .72, vz = d[k + 13] * .72, X = d[k], Z = d[k + 1]; x0 = Math.min(x0, X - R + Math.min(vx, 0)); x1 = Math.max(x1, X + R + Math.max(vx, 0)); z0 = Math.min(z0, Z - R + Math.min(vz, 0)); z1 = Math.max(z1, Z + R + Math.max(vz, 0)); y1 = Math.max(y1, d[k + 5] * (1 + .1 * q) * 1.9 + .6); }
    this.mu.uN.value = n; this.sg.instanceCount = tide ? n : 0; this.surgeMesh.visible = tide; this.pg.instanceCount = any ? this.top : 0; this.splatMesh.visible = any; this.live = tide || any; this.far.visible = this.mirror.visible = this.live; this.near.visible = this.live && this.split > 0; const h = SPAN / 2 - 1; lo.set(Math.max(x0, -h), 0, Math.max(z0, -h)); hi.set(Math.min(x1, h), y1, Math.min(z1, h));
    // 镜头被淹了：远处能见度先十三米，一秒半后二十二米，五秒后四十米；镜头前六米总厚度不过 0.9
    let age = -9, rho = 0, big = false; const o = this.tmp; for (const s of this.surges) { this.tideAt(s, C.x, C.z, now, o); if (o[2] > 0 && C.y < o[1] * 1.5) { const r = o[2] * ss(-.35, .35, o[0]) * ss(1.5, .9, C.y / Math.max(o[1], .1)); if (r > rho) { rho = r; age = o[0]; } } if (s.u0 > 14 && now > s.born - 4 && now < s.born + 14 && Math.hypot(C.x - s.box[0], C.z - s.box[1]) < 70) big = true; /* 尘潮还没到、只有零散扬尘时也算 */ } const small = this.live ? this.at(C.x, C.y, C.z, now) : 0;
    this.eye = Math.max(ss(.04, .35, rho), ss(.05, .5, small)); const vis = big ? 48 + 8 * ss(.3, 1.6, age) + 10 * ss(2, 5, age) /* 大楼（一千八百吨以上）塌得久，站在街上要一直看得见它的影子，不能两三秒整屏是灰 */ : age < -1 ? 24 : 13 + 9 * ss(.3, 1.6, age) + 18 * ss(2, 5, age); /* 不让尘把画面全糊住：最浓时也看得见自己和十来米外 */ this.cap = 3.9 / vis; (this.u.uEye.value as THREE.Vector4).set(this.eye, this.cap * 1.25, .15, .11); const p = this.S.ctx.player?.pos; if (p) (this.u.uPl.value as THREE.Vector4).set(p.x, p.y + 1, p.z, .55 * this.eye);
    const lm = (this.scB.children[0] as THREE.Mesh).material as THREE.RawShaderMaterial; for (let i = 0; i < 2; i++) (lm.uniforms.uBo0.value as THREE.Vector4[])[i].w = 0; let bn = 0; for (let i = this.bolts.length - 1; i >= 0 && bn < 2; i--) { const b = this.bolts[i], k = flash(now - b.born) * b.k; if (k <= .003) continue; (lm.uniforms.uBo0.value as THREE.Vector4[])[bn].set(b.a[0], b.a[1], b.a[2], k); (lm.uniforms.uBo1.value as THREE.Vector4[])[bn].set(b.b[0], b.b[1], b.b[2], 0); bn++; }
  }
  /** 尘潮过去越久越薄，越不用细走 */ thin(now: number) { let k = this.surges.length ? .5 : .75; for (const s of this.surges) if (s.field && now > s.born && now < s.dead) k = Math.max(k, Math.min(1, .5 + .7 * Math.exp(-Math.max(now - s.born - 4, 0) * .35))); return k; }
  /** 外接盒占屏幕多大 */
  area(cam: THREE.PerspectiveCamera) { const lo = this.u.uLo.value as THREE.Vector3, hi = this.u.uHi.value as THREE.Vector3; let x0 = 1, y0 = 1, x1 = -1, y1 = -1; for (let i = 0; i < 8; i++) { V.set(i & 1 ? hi.x : lo.x, i & 2 ? hi.y : lo.y, i & 4 ? hi.z : lo.z).applyMatrix4(cam.matrixWorldInverse); if (V.z > -.2) return 1; V.applyMatrix4(cam.projectionMatrix); x0 = Math.min(x0, V.x); x1 = Math.max(x1, V.x); y0 = Math.min(y0, V.y); y1 = Math.max(y1, V.y); } return Math.max(0, Math.min(x1, 1) - Math.max(x0, -1)) * Math.max(0, Math.min(y1, 1) - Math.max(y0, -1)) / 4; }
  /** 把两张小图画出来。画面渲染之前调一次 */
  paint() {
    this.frame++; const lit = this.live || this.wantLit && this.frame % 4 === 1; if (!lit) return; const r = this.S.ctx.render.renderer, was = r.getRenderTarget(), au = r.autoClear, a = r.getClearAlpha(); r.getClearColor(COL); r.setClearColor(0, 0); r.autoClear = true;
    const G = this.S.ctx.params.has('prof') ? (this.S.ctx.render as unknown as { gpu?: { begin(n: string): void; end(): void } }).gpu : undefined; G?.begin('dustmap');
    r.setRenderTarget(this.map); r.render(this.scA, this.cam); r.setRenderTarget(this.lit); r.render(this.scB, this.cam); r.setRenderTarget(was); G?.end(); r.setClearColor(COL, a); r.autoClear = au;
  }
  cut(now: number) {
    for (let i = this.surges.length - 1; i >= 0; i--) { const s = this.surges[i]; if (s.created > now + 1e-6) this.surges.splice(i, 1); else if (s.dead > now) s.dead = Infinity; } for (let i = this.bolts.length - 1; i >= 0; i--) if (this.bolts[i].created > now + 1e-6) this.bolts.splice(i, 1);
    let hit = false; for (let i = 0; i < this.top; i++) if (this.made[i] > now + 1e-6 && this.data[i * ST + 7] > 0) { this.data[i * ST + 7] = 0; hit = true; } if (hit) { this.pb.addUpdateRange(0, this.top * ST); this.pb.needsUpdate = true; } /* 必须记成一段：清空以后这张图先不画，下一团尘再记一小段，光写“全传”就被顶掉，显卡里还留着上一场的尘，被外接盒切成一堵方墙 */
  }
  probe(now: number): Float32Array { this.late(now); const o: number[] = [], lo = this.u.uLo.value as THREE.Vector3, hi = this.u.uHi.value as THREE.Vector3; o.push(this.sg.instanceCount, this.pg.instanceCount, this.eye, this.cap, lo.x, lo.z, hi.x, hi.y, hi.z); for (let k = 0; k < 24; k++) o.push(this.at(lo.x + (hi.x - lo.x) * (k % 5 + .5) / 5, 1 + k % 3, lo.z + (hi.z - lo.z) * (Math.floor(k / 5) + .5) / 5, now)); return Float32Array.from(o); }
}
const COL = new THREE.Color(), V = new THREE.Vector3();
/** 落雷那几下回闪，时刻和 kinds.ts 的 boltCurve 一样 */
const flash = (t: number) => { if (t < 0 || t > .8) return 0; let k = 0; for (let i = 0; i < 3; i++) { const s = i * .102; if (t >= s) k += (i === 0 ? 1 : i === 1 ? .5 : .28) * Math.exp(-(t - s) / (.016 + .012 * i)); } return Math.min(k, 1.4); };
