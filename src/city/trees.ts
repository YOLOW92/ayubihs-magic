// 广场和行道树：榉树。枝干递归生成，叶子是一根根真叶枝的贴图（assets-src/skyline/build_leaf.py）。
// 撞、断、倒由物理件 tree_s/m/l 负责，这里跟着它的位姿画；摇、掉叶、着火、结霜按事件求值（treelife.ts），全是 now 的函数。
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { mulberry } from '../core/bus';
import { BASE } from './load';
import { grab, texOf } from '../load/tex';
import { groundY } from './ground';
import { sharedUniforms } from './power';
import { patchStandard } from '../render/material';
import { createLife, type Tree } from './treelife';
/** 顶点：b = (柔软程度, 遮蔽, 颜色随机数)；木头的 b.z 是断面（1 = 新茬）；叶子的 b.z 为负是常绿的灌木 */
interface Geo { p: number[]; n: number[]; b: number[]; i: number[]; u: number[]; t: number[] }
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), geo = (): Geo => ({ p: [], n: [], b: [], i: [], u: [], t: [] });
/** 标准树高 8 米，在 0.5 米处断。和 build_tree_asset.py 一致 */
export const TREE_H = 8; const CUT = 0.5, SIDES = 18;
/** 断口的锯齿：树墩和上半截共用，合着的时候严丝合缝 */
const jag = (() => { const r = mulberry(11); return Array.from({ length: SIDES }, (_, k) => CUT + (r() - 0.35) * 0.1 + 0.05 * Math.sin(k * 0.7)); })(), core = (() => { const r = mulberry(12); return Array.from({ length: SIDES }, () => (r() - 0.35) * 0.26); })();
const flare = (t: number, y: number) => 1 + Math.max(0, 1 - y / 0.42) ** 2 * (0.42 + 0.3 * Math.max(0, Math.sin(t * 5 + 0.6)));
const mk = (G: Geo) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(G.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(G.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(G.u, 2)); g.setAttribute('tb', new THREE.Float32BufferAttribute(G.b, 3)); if (G.t.length) g.setAttribute('tt', new THREE.Float32BufferAttribute(G.t, 3)); g.setIndex(G.i); return g; };
/** 树干。dir = 1 是树墩（断口朝上），-1 是断口以上到分杈（断口朝下，顶上收圆，埋在分枝中间） */
function butt(W: Geo, rad: number, dir: 1 | -1, lean: [number, number] = [0, 0], far = false) {
  const ys = dir > 0 ? [-0.06, 0.05, 0.14, 0.28, CUT] : far ? [CUT, 1.4, 2.5, 2.86, 3.0] : [CUT, 0.75, 1.1, 1.6, 2.1, 2.5, 2.74, 2.9, 3.0], o = W.p.length / 3; let at = 0;
  ys.forEach((y, k) => { const edge = y === CUT; for (let s = 0; s <= SIDES; s++) { const q = s % SIDES, t = q / SIDES * 6.2832, yy = edge ? jag[q] : y, R = rad * (1.14 - 0.1 * yy) * flare(t, yy) * (1 + 0.035 * Math.sin(t * 3 + yy * 2.2) + 0.07 * Math.max(0, (yy - 1.8)) * Math.sin(t * 6 + 1)) * (yy > 2.8 ? Math.max(0.05, 1 - ((yy - 2.72) / 0.29) ** 2) : 1), k2 = Math.max(0, yy - 0.6) ** 1.6; W.p.push(Math.cos(t) * R + lean[0] * k2, yy, Math.sin(t) * R + lean[1] * k2); W.n.push(Math.cos(t), 0.12, Math.sin(t)); W.b.push(0, 0.5 + 0.5 * Math.min(1, Math.max(0, yy) * 2.2), 0); W.u.push(s / SIDES * 2, yy * 0.95); } if (k < ys.length - 1) for (let s = 0; s < SIDES; s++) { const a = o + k * (SIDES + 1) + s, b = a + SIDES + 1; W.i.push(a, b, a + 1, a + 1, b, b + 1); } at = o + (dir > 0 ? ys.length - 1 : 0) * (SIDES + 1); });
  // 断面：外圈是树皮下的边，内圈参差的木刺
  const c0 = W.p.length / 3, P = W.p.slice(at * 3, (at + SIDES) * 3); for (const [f, h] of [[1, 0], [0.62, 0.7], [0.3, 1]] as const) for (let s = 0; s < SIDES; s++) { const x = P[s * 3] * f, z = P[s * 3 + 2] * f; W.p.push(x, P[s * 3 + 1] + core[(s * 7) % SIDES] * h * (dir > 0 ? 1 : 0.8), z); W.n.push(x * 2, dir * 0.8, z * 2); W.b.push(0, f === 1 ? 1 : 0.7, 1); W.u.push(x * 3, z * 3); }
  for (let k = 0; k < 2; k++) for (let s = 0; s < SIDES; s++) { const a = c0 + k * SIDES + s, b = c0 + k * SIDES + (s + 1) % SIDES, c = a + SIDES, d = b + SIDES; if (dir > 0) W.i.push(a, c, b, b, c, d); else W.i.push(a, b, c, b, d, c); }
  const m = W.p.length / 3; W.p.push(0, CUT + 0.03, 0); W.n.push(0, dir, 0); W.b.push(0, 0.7, 1); W.u.push(0, 0); for (let s = 0; s < SIDES; s++) { const a = c0 + 2 * SIDES + s, b = c0 + 2 * SIDES + (s + 1) % SIDES; if (dir > 0) W.i.push(a, m, b); else W.i.push(a, b, m); }
}
interface Card { p: THREE.Vector3; d: THREE.Vector3; s: THREE.Vector3; size: number; k: number; flex: number; tint: number; droop: number }
function proto(seed: number) {
  const r = mulberry(seed), W = geo(), F = geo(), cards: Card[] = [], RAD = 0.165;
  const tube = (G: Geo, pts: THREE.Vector3[], rad: number[], sides: number, bend: number[]) => {
    const o = G.p.length / 3, a = v(0.31, 0.1, 0.94), b = v(0, 0, 0), d = v(0, 0, 0); let len = 0;
    // 平行移动标架，管子不会扭成麻花
    pts.forEach((p, k) => { d.copy(pts[Math.min(k + 1, pts.length - 1)]).sub(pts[Math.max(k - 1, 0)]).normalize(); a.addScaledVector(d, -a.dot(d)).normalize(); b.crossVectors(d, a); if (k) len += p.distanceTo(pts[k - 1]); for (let s = 0; s <= sides; s++) { const t = s / sides * 6.2832, x = Math.cos(t), y = Math.sin(t), nx = a.x * x + b.x * y, ny = a.y * x + b.y * y, nz = a.z * x + b.z * y, R = rad[k] * (1 + (sides > 8 ? 0.05 * Math.sin(t * 3 + k * 1.7) : 0)); G.p.push(p.x + nx * R, p.y + ny * R, p.z + nz * R); G.n.push(nx, ny, nz); G.b.push(bend[k], 1, 0); G.u.push(s / sides * (sides > 7 ? 2 : 1), len * 0.95); } });
    for (let k = 0; k < pts.length - 1; k++) for (let s = 0; s < sides; s++) { const q = o + k * (sides + 1) + s, n = q + sides + 1; G.i.push(q, q + 1, n, q + 1, n + 1, n); }
  };
  const leafAt = (at: THREE.Vector3, dir: THREE.Vector3, flex: number, size: number) => { const f = v(r() - 0.5, r() * 0.5 - 0.1, r() - 0.5).normalize().lerp(dir, 0.42).normalize(), s = v(r() - 0.5, r() * 0.3 - 0.15, r() - 0.5).cross(f).normalize(); cards.push({ p: at.clone(), d: f, s, size, k: Math.floor(r() * 4), flex, tint: r(), droop: 0.1 + r() * 0.22 }); };
  const grow = (p: THREE.Vector3, d: THREE.Vector3, len: number, rad: number, dep: number, bend: number) => {
    const seg = dep === 1 ? 6 : dep === 2 ? 4 : 2, pts = [p.clone()], rs = [rad], bs = [bend], q = p.clone(), e = d.clone(); const kids: [THREE.Vector3, THREE.Vector3, number, number, number][] = [];
    for (let k = 1; k <= seg; k++) { e.add(v((r() - 0.5) * 0.24, dep === 1 ? 0.045 : dep > 1 ? 0.02 : 0.02, (r() - 0.5) * 0.24)).normalize(); q.addScaledVector(e, len / seg); pts.push(q.clone()); rs.push(rad * (1 - 0.62 * k / seg)); bs.push(bend + (dep + 1) * 0.04 * k / seg); if (dep === 1 ? k > 1 : true) kids.push([q.clone(), e.clone(), rs[k], bs[k], k / seg]); }
    pts.unshift(dep === 1 ? v(p.x * 0.35, p.y - 0.4, p.z * 0.35) : p.clone().addScaledVector(d, -rad * 1.8)); rs.unshift(rad * (dep === 1 ? 0.7 : 0.85)); bs.unshift(bend); rs[1] *= dep === 1 ? 1.12 : 1.05; // 分枝的第一截往回埋进父枝
    tube(W, pts, rs, [9, 8, 4, 3][dep], bs); if (dep < 3) { const h = (_: unknown, k: number) => (dep === 1 ? k % 2 === 0 : k === 0) || k === pts.length - 1; tube(F, pts.filter(h), rs.filter(h), [4, 4, 3][dep], bs.filter(h)); }
    for (const [at, dir, rr, bb, f] of kids) {
      const n = dep === 1 ? (r() < 0.6 ? 2 : 1) : dep === 2 ? 1 : 0, base = r() * 6.28;
      for (let j = 0; j < n; j++) { const t = base + j * 6.2832 / n + (r() - 0.5) * 0.7, spread = 0.5 + r() * 0.5, s = v(Math.cos(t), 0, Math.sin(t)); s.addScaledVector(dir, -s.dot(dir)).normalize(); grow(at, dir.clone().multiplyScalar(Math.cos(spread)).addScaledVector(s, Math.sin(spread)).normalize(), (dep === 1 ? 1.75 * (1.15 - f * 0.4) : 0.62) * (0.75 + r() * 0.42), rr * (dep === 1 ? 0.5 : 0.45), dep + 1, bb); }
      if (dep === 1 && f > 0.6) leafAt(at, dir, bb + 0.06, 0.62 + r() * 0.3); if (dep >= 2) for (let j = 0; j < (dep === 2 ? 2 : f === 1 ? 2 : 1); j++) leafAt(at, dir, bb + 0.08, 0.56 + r() * 0.4);
    }
  };
  const lean: [number, number] = [(r() - 0.5) * 0.1, (r() - 0.5) * 0.1]; butt(W, RAD, -1, lean); butt(F, RAD, -1, lean, true);
  const b0 = r() * 6.28; for (let j = 0; j < 6; j++) { const t = b0 + j * 1.0472 + (r() - 0.5) * 0.6, sp = 0.26 + r() * 0.38, y = 2.5 + r() * 0.3, k2 = (y - 0.6) ** 1.6, d = v(Math.cos(t) * Math.sin(sp), Math.cos(sp), Math.sin(t) * Math.sin(sp)); grow(v(lean[0] * k2 + Math.cos(t) * 0.05, y, lean[1] * k2 + Math.sin(t) * 0.05), d, 4.1 * (0.75 + r() * 0.42), RAD * (0.5 + r() * 0.14), 1, 0); }
  // 树冠中心和半径，用来估每枝叶子埋得多深
  const c = v(0, 0, 0); for (const k of cards) c.addScaledVector(k.p, 1 / cards.length); let R = 0; for (const k of cards) R = Math.max(R, k.p.distanceTo(c)); const q = v(0, 0, 0), nn = v(0, 0, 0), out = v(0, 0, 0);
  const emit = (G: Geo, k: Card, size: number, rows: number) => {
    const o = G.p.length / 3, u0 = (k.k % 2) / 2, v0 = Math.floor(k.k / 2) / 2; nn.crossVectors(k.s, k.d).normalize(); const deep = Math.min(1, k.p.distanceTo(c) / R), ao = 0.34 + 0.66 * deep * deep * (0.8 + 0.2 * Math.min(1, Math.max(0, (k.p.y - c.y) / R + 0.6)));
    const cols = rows > 1 ? [-0.5, 0, 0.5] : [-0.5, 0.5], w = cols.length; for (let j = 0; j <= rows; j++) for (const a of cols) { const t = j / rows; q.copy(k.p).addScaledVector(k.s, a * size).addScaledVector(k.d, t * size * (1 - k.droop * 0.25 * t)); q.y -= k.droop * size * t * t; q.addScaledVector(nn, -Math.abs(a) * size * (0.2 + 0.5 * k.droop)); out.copy(q).sub(c).normalize().multiplyScalar(0.75).addScaledVector(nn, out.dot(nn) < 0 ? -0.6 : 0.6).normalize(); G.p.push(q.x, q.y, q.z); G.n.push(out.x, out.y, out.z); G.t.push(k.s.x, k.s.y, k.s.z); G.b.push(k.flex + t * 0.05, ao * (0.8 + 0.2 * t), k.tint); G.u.push(u0 + (a + 0.5) / 2, v0 + (1 - t) / 2); }
    for (let j = 0; j < rows; j++) for (let i = 0; i < w - 1; i++) { const b = o + j * w + i; G.i.push(b, b + 1, b + w + 1, b, b + w + 1, b + w); }
  };
  const L = geo(), S = geo(); for (const k of cards) emit(L, k, k.size, 2); // 远处：三分之一的枝，各放大一点，单片
  cards.forEach((k, i) => { if (i % 3 === 0) emit(S, k, k.size * 1.62, 1); }); return { wood: mk(W), leaf: mk(L), woodL: mk(F), leafL: mk(S), cards: cards.map(k => k.p.clone().addScaledVector(k.d, k.size * 0.5)), centre: c };
}
const TV = /* glsl */`
uniform float uNow; attribute vec3 tb; attribute vec4 iA,iB,iC; varying vec3 vW,vTB; varying vec4 vTS; varying vec3 vTO;
vec3 treeLocal(vec3 p){ vec3 o=instanceMatrix[3].xyz; float t=uNow*1.15+o.x*.31+o.z*.23, g=(.55+.45*sin(uNow*.23+o.x*.05))*iA.z, h=clamp(p.y/8.,0.,1.2), b=tb.x*tb.x;
 vec2 d=vec2(sin(t),cos(t*.83+1.))*(b*1.1+h*h*.035)*g+iA.xy*(h*h*.6+b*5.); p.xz+=d; p.y-=dot(d,d)*.09;
 return p; }
vec3 treeWorld(vec3 w,vec3 p){ if(iC.w>-100.&&tb.x>.02){ float lim=iC.w+.05+.35*fract(p.x*3.7+p.z*5.3)*step(.1,tb.x); if(w.y<lim) w.y=lim+(w.y-lim)*.04; } return w; }`;
/** 顶点段：先按树的坐标摇，再放到世界里；倒在地上时枝叶被地面压扁 */
function vert(s: { vertexShader: string }, leaf: boolean, lit: boolean) {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + TV + (leaf && lit ? 'attribute vec3 tt; varying vec3 vTT;' : ''))
    .replace('#include <begin_vertex>', `vec3 transformed=treeLocal(position); vTB=tb; vTO=position; { float al=uNow-iB.w; vec3 q=position-iB.xyz; q.y*=q.y>0.?.6:1.25; vTS=vec4(iC.x,al*.85-length(q),iC.z,iC.y); }
 ${leaf ? '{ vec3 o=instanceMatrix[3].xyz; float a=(.012+.05*iA.w)*iA.z, f=uNow*(4.6+iA.w*6.)+position.x*5.+position.z*4.+position.y*3.+o.x; transformed+=vec3(sin(f),sin(f*1.3+1.)*.6,cos(f*.9))*a; }' : ''}${leaf && lit ? 'vTT=normalize((viewMatrix*instanceMatrix*vec4(tt,0.)).xyz);' : ''}`)
    .replace('#include <project_vertex>', 'vW=treeWorld((instanceMatrix*vec4(transformed,1.)).xyz,position); vec4 mvPosition=viewMatrix*vec4(vW,1.); gl_Position=projectionMatrix*mvPosition;')
    .replace('#include <worldpos_vertex>', 'vec4 worldPosition=vec4(vW,1.);');
}
/** 叶子在不在：掉了的、烧掉的丢开。每片叶子一个编号，枝梗的编号是 1，不掉 */
const GONE = /* glsl */`
 vec4 lfN=texture(uLeafN,vMapUv); float rid=lfN.b; { float lo=smoothstep(.007,.016,length(fwidth(vMapUv))); rid=rid>.985?1.:mix(rid,fract(vTB.z*7.31+floor(vMapUv.x*9.)*.37+floor(vMapUv.y*9.)*.61),lo*.8); } float bAge=vTS.y-fract(rid*5.7)*1.1;
 if(rid<vTS.x) discard; if(bAge>.75&&rid<.985&&fract(rid*13.7)>.10) discard;`;
export async function buildTrees(ctx: Ctx, list: [number, number, number][], shrubs: { pos: V3; s: number }[]) {
  const load = async (f: string, srgb: boolean, rep = false) => { const t = texOf(await grab(BASE + f)); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.flipY = false; t.premultiplyAlpha = false; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t; };
  const [map, nrm, bark] = await Promise.all([load('leaf_c.webp', true), load('leaf_n.webp', false), load('bark.webp', true, true)]), uni = { uNow: sharedUniforms.uNow, uLeafN: { value: nrm }, uBark: { value: bark } };
  const wood = new THREE.MeshStandardMaterial({ roughness: 0.75 }), leaf = new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.55, envMapIntensity: 0.55 }); wood.name = 'bark'; leaf.name = 'leaves';
  const VAR = 'varying vec3 vW,vTB,vTO; varying vec4 vTS; uniform sampler2D uLeafN,uBark;', EDGE = '{ vec3 fx=dFdx(vViewPosition), fy=dFdy(vViewPosition), fc=cross(fx,fy); float ed=abs(dot(fc,vViewPosition))/max(length(fc)*length(vViewPosition),1e-9); diffuseColor.a*=smoothstep(.02,.15,ed); }' /* 正好侧对镜头的叶枝收掉，不然是一条硬边的薄片 */, COVER = 'diffuseColor.a*=1.+max(0.,length(fwidth(vMapUv))*2048./3.-1.)*.3; if(diffuseColor.a<.4) discard;';
  wood.customProgramCacheKey = () => 'tree-wood'; leaf.customProgramCacheKey = () => 'tree-leaf';
  wood.onBeforeCompile = s => {
    patchStandard(s as never); Object.assign(s.uniforms, uni); vert(s, false, true);
    s.fragmentShader = s.fragmentShader.replace('void main() {', VAR + ' uniform sampler2D tNoise; varying vec2 vBU; float bRo=.7; vec3 bN=vec3(0.),bEm=vec3(0.);\nvoid main() {')
      .replace('#include <color_fragment>', `vec4 bk=texture(uBark,vBU); vec4 b2=texture(tNoise,vec2(vBU.x*.5,vBU.y*.09)); float ww=smoothstep(.44,.64,texture(tNoise,vec2(vBU.x*.34+.1,vBU.y*.03)).r+.12*b2.r)*.85, mo=smoothstep(.5,.68,texture(tNoise,vBU*vec2(1.6,.7)).g)*smoothstep(1.7,.1,vTO.y)*(1.-vTB.z);
 vec3 bc=mix(vec3(.17,.155,.135),bk.rgb,smoothstep(40.,14.,length(vViewPosition)))*.92*mix(1.,.5,ww)*vTB.y; bc=mix(bc,vec3(.05,.07,.025),mo*.6); bRo=mix(.86,.36,ww); float hh=bk.a;
 if(vTB.z>.5){ float gr=texture(tNoise,vec2(atan(vTO.x,vTO.z)*1.6,length(vTO.xz)*.7)).r, st=texture(tNoise,vTO.xz*vec2(9.,2.)).g; bc=mix(vec3(.40,.27,.15),vec3(.24,.14,.07),gr)*(.55+.7*st)*vTB.y; bRo=.7; hh=gr; }
 float ch=clamp(vTS.y*.5,0.,1.)*step(vTS.y,900.); ch*=smoothstep(.0,.45,ch+.35*b2.g-.12); if(ch>0.){ float cr=texture(tNoise,vBU*vec2(3.,2.2)).b, ho=exp(-max(vTS.y-1.,0.)*.16); bc=mix(bc,vec3(.012,.011,.010)*(1.+3.*cr*cr),ch); diffuseColor.rgb=bc; bEm=vec3(3.2,.62,.07)*ch*ho*smoothstep(.72,.95,cr+.22*sin(uNow*3.+vTO.y*9.)*.3)*(.6+.4*b2.r); bRo=mix(bRo,.9,ch); }
 float fz=vTS.z; if(fz>0.){ float fs=smoothstep(1.-fz,1.25-fz,bk.a*.5+b2.g*.6+.15); bc=mix(bc,vec3(.62,.68,.74),fs*.8); bRo=mix(bRo,.5,fs); }
 diffuseColor.rgb=bc; { vec3 p=-vViewPosition,a=dFdx(p),b=dFdy(p); bN=vec3(dFdx(hh),dFdy(hh),0.); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=bRo;')
      .replace('#include <normal_fragment_maps>', '{ vec3 p=-vViewPosition,a=dFdx(p),b=dFdy(p); vec3 r1=cross(b,normal),r2=cross(normal,a); float dt=dot(a,r1); vec3 g=sign(dt)*(bN.x*r1+bN.y*r2); normal=normalize(abs(dt)*normal-g*.012*smoothstep(18.,5.,length(p))); }')
      .replace('#include <opaque_fragment>', 'outgoingLight+=bEm+(uPass<.5?diffuseColor.rgb*vec3(.13,.155,.20):vec3(0.));\n#include <opaque_fragment>\n gl_FragColor.a=uPass>.5?distance(cameraPosition,vW):1.;');
    s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec2 vBU;\nvoid main() {\n vBU=uv;');
  };
  leaf.onBeforeCompile = s => {
    patchStandard(s as never); Object.assign(s.uniforms, uni); vert(s, true, true);
    s.fragmentShader = s.fragmentShader.replace('void main() {', VAR + ' uniform sampler2D tNoise; varying vec3 vTT; vec3 lEm=vec3(0.); float lRo=.55;\nvoid main() {')
      .replace('#include <color_fragment>', `${GONE} { vec3 c=diffuseColor.rgb; c*=vTB.z<0.?mix(vec3(.30,.55,.42),vec3(.44,.66,.40),-vTB.z):mix(vec3(.80,.92,.82),vec3(1.18,1.02,.80),vTB.z)*1.06; float wt=smoothstep(.3,.7,texture(tNoise,vW.xz*.7+vW.y*.4).r); c*=mix(1.,.82,wt); lRo=mix(.78,.55,wt);
 float hot=smoothstep(-.9,-.1,bAge)*step(bAge,900.); if(hot>0.){ c=mix(c,vec3(.030,.018,.010),hot); if(rid<.985) lEm=vec3(5.5,1.35,.16)*smoothstep(-.35,.05,bAge)*smoothstep(1.5,.2,bAge)*(.45+.55*sin(uNow*23.+rid*90.)*.5+.3); }
 if(vTS.z>0.){ float fs=smoothstep(1.-vTS.z,1.35-vTS.z,rid*.35+lfN.g*.4+.35*texture(tNoise,vMapUv*6.).g); c=mix(c,vec3(.66,.72,.78),fs*.82); lRo=mix(lRo,.45,fs); } diffuseColor.rgb=c; }`)
      .replace('#include <alphatest_fragment>', EDGE + COVER).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=lRo;')
      // 叶面朝向：树冠的大圆 + 叶枝贴图里每片叶子自己的朝向，正反面都朝着看的人
      .replace('#include <normal_fragment_maps>', '{ vec3 n0=normalize(vNormal), T=normalize(vTT-n0*dot(vTT,n0)), B=cross(n0,T); vec2 q=lfN.rg*2.-1.; normal=normalize(n0+(T*q.x+B*q.y)*.9); vec3 vv=normalize(vViewPosition); float f=dot(normal,vv); if(f<.12) normal=normalize(normal+vv*(.12-f)*1.4); }')
      // 透光：天光和背后的灯穿过叶片，偏黄绿
      .replace('#include <opaque_fragment>', `{ vec3 tr=diffuseColor.rgb*vec3(1.25,1.2,.55); outgoingLight*=mix(.55,1.,vTB.y); if(uPass<.5) outgoingLight+=tr*(lightFlux(vW)*.07+vec3(.62,.72,.86)*(.25+.75*vTB.y)*(vTB.z<0.?.35:1.)); outgoingLight+=lEm; }\n#include <opaque_fragment>\n gl_FragColor.a=uPass>.5?distance(cameraPosition,vW):1.;`);
  };
  /** 阴影也要跟着摇、跟着倒、跟着掉叶子 */
  const depth = (M: typeof THREE.MeshDepthMaterial | typeof THREE.MeshDistanceMaterial, isLeaf: boolean) => { const m = new M(isLeaf ? { map, alphaTest: 0.4 } : {}); m.side = THREE.DoubleSide; m.customProgramCacheKey = () => `tree-d${isLeaf}${M.name}`; m.onBeforeCompile = s => { Object.assign(s.uniforms, uni); vert(s, isLeaf, false); s.fragmentShader = s.fragmentShader.replace('void main() {', VAR + ' uniform float uNow;\nvoid main() {'); if (isLeaf) s.fragmentShader = s.fragmentShader.replace('#include <alphatest_fragment>', `${GONE}\n${COVER}`); }; return m; };
  const dm = { w: depth(THREE.MeshDepthMaterial, false), l: depth(THREE.MeshDepthMaterial, true), wp: depth(THREE.MeshDistanceMaterial, false), lp: depth(THREE.MeshDistanceMaterial, true) };
  const P = [proto(3), proto(19), proto(42)], grp = new THREE.Group(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = v(0, 1, 0), trees: Tree[] = []; let tris = 0; grp.name = 'trees';
  const N = list.length, sg = geo(); butt(sg, 0.165, 1); const ids = await Promise.all(list.map(([x, z, h]) => { const s = h / TREE_H; return ctx.destruction.spawn(s < 0.92 ? 'tree_s' : s < 1.08 ? 'tree_m' : 'tree_l', [x, groundY(x, z), z], x * 7 + z); }));
  list.forEach(([x, z, h], i) => { const p = i % 3; trees.push({ id: ids[i], proto: p, s: h / TREE_H, home: v(x, groundY(x, z), z), hq: new THREE.Quaternion().setFromAxisAngle(Y, x * 7 + z), cards: P[p].cards, centre: P[p].centre }); });
  /** 一种形状一个实例网格。near = 近处的细模，far = 远处和阴影用的简模 */
  const sets = P.map((p, k) => { const mine = trees.filter(t => t.proto === k), n = mine.length, at = (g: THREE.BufferGeometry, w: number, name: string) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * w), w); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    const make = (gw: THREE.BufferGeometry, gl: THREE.BufferGeometry, far: boolean) => { const attr = [at(gw, 4, 'iA'), at(gw, 4, 'iB'), at(gw, 4, 'iC')]; gl.setAttribute('iA', attr[0]); gl.setAttribute('iB', attr[1]); gl.setAttribute('iC', attr[2]); const im = [new THREE.InstancedMesh(gw, wood, n), new THREE.InstancedMesh(gl, leaf, n)]; im[1].instanceMatrix = im[0].instanceMatrix; im[0].instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.forEach((m, j) => { m.name = m.material === wood ? 'bark' : 'leaves'; m.frustumCulled = false; m.castShadow = far; m.receiveShadow = true; m.userData.reflect = far; m.customDepthMaterial = j ? dm.l : dm.w; m.customDistanceMaterial = j ? dm.lp : dm.wp; grp.add(m); }); return { im, attr, n: 0 }; };
    return { mine, near: make(p.wood, p.leaf, false), far: make(p.woodL, p.leafL, true) }; });
  const stump = new THREE.InstancedMesh(mk(sg), wood, N); for (const n of ['iA', 'iB', 'iC']) stump.geometry.setAttribute(n, new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4)); trees.forEach((t, i) => { stump.setMatrixAt(i, M.compose(t.home, t.hq, Q.identity() && v(t.s, t.s, t.s))); stump.geometry.getAttribute('iB').setW(i, 1e9); stump.geometry.getAttribute('iC').setW(i, -1e3); }); stump.name = 'stumps'; stump.receiveShadow = true; stump.userData.reflect = false; stump.customDepthMaterial = dm.w; stump.customDistanceMaterial = dm.wp; stump.computeBoundingSphere(); grp.add(stump);
  pits(ctx, list); const life = createLife(ctx, trees, sets, stump, ctx.render.scene);
  for (const s of sets) tris += (s.far.im[0].geometry.index!.count + s.far.im[1].geometry.index!.count) / 3 * s.mine.length;
  if (shrubs.length) { // 绿篱：同一套叶枝，矮矮一丛
    const G = geo(), r = mulberry(77), O = v(0, 0, 0);
    for (let j = 0; j < 22; j++) { const a = r() * 6.28, y = r() * 0.3, d = v(Math.cos(a) * 0.75, 0.3 + r() * 0.9, Math.sin(a) * 0.75).normalize(), side = v(-Math.sin(a), 0, Math.cos(a)), k = Math.floor(r() * 4), o = G.p.length / 3, cx = (r() - 0.5) * 0.6, cz = (r() - 0.5) * 0.6, w = 0.44 + r() * 0.16, tint = r(); for (const [s, t] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) { G.p.push(cx + side.x * s * w + d.x * t * w, y + d.y * t * w - 0.04, cz + side.z * s * w + d.z * t * w); O.set(d.x * 0.6, 0.85, d.z * 0.6).normalize(); G.n.push(O.x, O.y, O.z); G.t.push(side.x, side.y, side.z); G.b.push(0.05 + 0.2 * t, 0.3 + 0.7 * (y / 0.3 * 0.4 + t * 0.6), -0.02 - tint); G.u.push((k % 2) / 2 + (s + 0.5) / 2, Math.floor(k / 2) / 2 + (1 - t) / 2); } G.i.push(o, o + 1, o + 2, o, o + 2, o + 3); }
    const g = mk(G), n = shrubs.length, A = new Float32Array(n * 4), B = new Float32Array(n * 4), C = new Float32Array(n * 4); for (let i = 0; i < n; i++) { A[i * 4 + 2] = 0.35; B[i * 4 + 3] = 1e9; C[i * 4 + 3] = -1e3; } g.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(B, 4)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(C, 4));
    const im = new THREE.InstancedMesh(g, leaf, n); shrubs.forEach((s, i) => im.setMatrixAt(i, M.compose(v(...s.pos), Q.setFromAxisAngle(Y, i * 2.4), v(s.s, s.s * 0.9, s.s)))); im.name = 'shrubs'; im.userData.reflect = false; im.receiveShadow = true; im.computeBoundingSphere(); grp.add(im); tris += 44 * n; life.shrubs(im, shrubs);
  }
  ctx.render.scene.add(grp); return { group: grp, tris, life };
}
/** 树穴：一圈花岗岩边、铸铁护树板（放射条缝），中间露土 */
function pits(ctx: Ctx, list: [number, number, number][]) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], uv1: number[] = [], col: number[] = [], ix: number[] = [];
  const quad = (q: V3[], n: V3, lay: number, seed: number, ao: number, g: number) => { const o = pos.length / 3; q.forEach(p => { pos.push(...p); nor.push(...n); uv.push(n[1] ? p[0] : p[0] + p[2], n[1] ? p[2] : -p[1]); uv1.push(lay, seed); col.push(ao, g, 0, 1); }); const a = q[0], b = q[1], c = q[2], y = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), y2 = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), y3 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), f = y * n[0] + y2 * n[1] + y3 * n[2] > 0; ix.push(...(f ? [o, o + 1, o + 2, o, o + 2, o + 3] : [o, o + 2, o + 1, o, o + 3, o + 2])); };
  for (const [x, z] of list) {
    const y = groundY(x, z), a = x * 7 + z, c = Math.cos(a - Math.floor(a / 1.5708) * 1.5708 > 0.4 ? 0.12 : 0.06), s = Math.sqrt(1 - c * c), W = (u: number, h: number, v: number): V3 => [x + u * c + v * s, y + h, z - u * s + v * c], N = (u: number, v: number): V3 => [u * c + v * s, 0, -u * s + v * c];
    if (y < 0.1) continue; quad([W(-0.62, 0.012, 0.62), W(0.62, 0.012, 0.62), W(0.62, 0.012, -0.62), W(-0.62, 0.012, -0.62)], [0, 1, 0], 30, 0.3, 0.75, 0.3);
    for (const [du, dv] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { // 围边四条
      const R = (p: number, q: number, h: number) => W(du ? du * q : p, h, dv ? dv * q : p); quad([R(-0.76, 0.76, 0.035), R(0.76, 0.76, 0.035), R(0.62, 0.62, 0.035), R(-0.62, 0.62, 0.035)], [0, 1, 0], 16, 0.4, 1, 0.3); quad([R(-0.76, 0.76, -0.02), R(0.76, 0.76, -0.02), R(0.76, 0.76, 0.035), R(-0.76, 0.76, 0.035)], N(du, dv), 16, 0.4, 0.8, 0.5);
      for (let k = -5; k <= 5; k++) { const p = k * 0.104, i0 = Math.max(0.24, Math.abs(p) * 1.0 + 0.02); if (i0 < 0.56) quad([R(p - 0.034, 0.6, 0.03), R(p + 0.034, 0.6, 0.03), R(p + 0.034, i0, 0.03), R(p - 0.034, i0, 0.03)], [0, 1, 0], 11, 0.2, 0.9, 0.6); }
      quad([R(-0.25, 0.25, 0.031), R(0.25, 0.25, 0.031), R(0.2, 0.2, 0.031), R(-0.2, 0.2, 0.031)], [0, 1, 0], 11, 0.2, 0.9, 0.6); quad([R(-0.62, 0.62, 0.031), R(0.62, 0.62, 0.031), R(0.55, 0.55, 0.031), R(-0.55, 0.55, 0.031)], [0, 1, 0], 11, 0.2, 0.9, 0.6);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(ix); g.computeBoundingSphere();
  const m = new THREE.Mesh(g, ctx.render.cityMaterial('opaque')); m.name = 'pits'; m.receiveShadow = true; m.matrixAutoUpdate = false; m.userData.reflect = false; m.renderOrder = 4; ctx.render.scene.add(m);
}
