// 大招留在场上的实体：冰柱（长出来、站住、同一刻炸碎飞散）、陨石坑（翻起的土圈和烧裂的坑底）、烧红的陨石碎块。
// 都是一次写入、按 uNow 求值；倒流时自动倒放，松手后晚于现在的写入作废。加载时就建好，运行中不建材质。
import { addRise, CR, Pits } from './pit';
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { Ring } from '../fx/ribbon';
import { patchStandard } from '../render';
import { U } from '../render/shared';

type S = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string };
const swap = (s: string, ...p: [string, string][]) => { for (const [a, b] of p) { if (!s.includes(a)) console.warn('法术：着色器里找不到 ' + a); s = s.replace(a, b); } return s; };
const inst = (g: THREE.BufferGeometry, r: Ring, k: string) => { const q = new THREE.InstancedBufferGeometry(); for (const [n, a] of Object.entries(g.attributes)) q.setAttribute(n, a); if (g.index) q.setIndex(g.index); r.attrs(q, k); q.instanceCount = r.n; return q; };
/** 掰断的晶体：不等边的六棱柱，分六节好让它弯、鼓、断头不齐；法线在着色器里按面算 */
function shardGeo() {
  const P: number[] = [], R = [1, .74, .95, .62, 1.05, .80], Y = [-.2, 0, .24, .46, .66, .84], K = [1.02, 1, .93, .80, .60, .34], ring = (j: number) => R.map((r, i): V3 => { const a = i * Math.PI / 3 + .25 * Math.sin(i * 2.3 + j * .5), k = K[j] * (1 + .13 * Math.sin(i * 4.1 + j * 2.7)); return [Math.cos(a) * r * k + .10 * Y[j], Y[j] + (j ? .05 * Math.sin(i * 3.3 + j * 1.9) : 0), Math.sin(a) * r * k]; }), Q = Y.map((_, j) => ring(j)), tip: V3 = [.22, 1, .05];
  const tri = (p: V3, q: V3, r: V3) => P.push(...p, ...r, ...q); for (let i = 0; i < 6; i++) { const n = (i + 1) % 6; for (let j = 0; j < 5; j++) { tri(Q[j][i], Q[j][n], Q[j + 1][n]); tri(Q[j][i], Q[j + 1][n], Q[j + 1][i]); } tri(Q[5][i], Q[5][n], tip); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); return g;
}
/** 有棱有角的石头 */
function rockGeo() {
  const g = new THREE.IcosahedronGeometry(1, 4), p = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3(), c: THREE.Vector3[] = []; let s = 77; const R = () => (s = s * 16807 % 2147483647) / 2147483647; for (let i = 0; i < 13; i++) c.push(new THREE.Vector3(R() - .5, R() - .5, R() - .5).normalize()); const d = c.map(() => .58 + .34 * R());
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); let r = 1; for (let k = 0; k < c.length; k++) { const q = v.dot(c[k]); if (q > .05) r = Math.min(r, d[k] / q); } r += Math.sin(v.x * 9 + v.y * 5) * Math.sin(v.z * 8 + v.y * 3) * .045 + Math.sin(v.x * 23 + v.z * 17) * Math.sin(v.y * 21 - v.z * 9) * .022 + Math.sin(v.x * 71 + v.y * 53 + v.z * 61) * .009; p.setXYZ(i, v.x * r, v.y * r, v.z * r); } g.computeVertexNormals(); return g;
}
/** 冰瀑：一片挂在墙上的冰，底边一根长一根短地垂成冰凌。炸开时同一批三角形换个摆法：每两列两行的八个三角形拼成一块有厚度的碎冰（一块三棱板，或两块尖茬）。c 是这一块在冰帘上的位置和编号，e 是碎冰自己的坐标 */
const CX = 20, CU = 6;
function curtainGeo() {
  const P: number[] = [], C: number[] = [], E: number[] = [], A: V3[] = [[-.5, -.36, -.5], [.52, -.20, -.5], [-.06, .5, -.5], [-.40, -.27, .5], [.38, -.17, .5], [-.03, .36, .5]], B: V3[] = [[-.5, -.30, -.2], [.5, -.24, .1], [.10, .5, -.3], [.02, -.04, .6]];
  const slab = [0, 2, 1, 3, 4, 5, 0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4, 2, 0, 3, 2, 3, 5].map(i => A[i]), chip = [0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3].map(i => B[i]);
  for (let j = 0; j < CU; j++) for (let i = 0; i < CX; i++) { const bi = i >> 1, bj = j >> 1, k = bj * 32 + bi, one = (bi * 7 + bj * 5) % 5 < 2, n = (j & 1) * 2 + (i & 1), x0 = i / CX - .5, x1 = (i + 1) / CX - .5, u0 = j / CU, u1 = (j + 1) / CU, id = one ? k : k + 200 * (1 + (j & 1)); let q = 0;
    for (const [x, u] of [[x0, u0], [x0, u1], [x1, u1], [x0, u0], [x1, u1], [x1, u0]]) { P.push(x, u, 0); C.push((bi * 2 + 1) / CX - .5, one ? (bj * 2 + 1) / CU : (j + .5) / CU, id); E.push(...(one ? slab[n * 6 + q] : chip[(i & 1) * 6 + q])); q++; } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => +(i % 3 === 2)), 3)); g.setAttribute('c', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('e', new THREE.Float32BufferAttribute(E, 3)); return g;
}
const ARC = 72, RAD = 20; // 坑的网格：半径 1 = 土圈脊线，外沿 CR
function craterGeo() {
  const P: number[] = [], I: number[] = []; for (let j = 0; j <= RAD; j++) for (let i = 0; i <= ARC; i++) { const r = CR * (j / RAD) ** .85, a = i / ARC * Math.PI * 2; P.push(Math.cos(a) * r, 0, Math.sin(a) * r); } for (let j = 0; j < RAD; j++) for (let i = 0; i < ARC; i++) { const a = j * (ARC + 1) + i, b = a + ARC + 1; I.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(I); return g;
}
const N3 = /* glsl */`
vec4 nz(vec2 p){ return textureLod(tNoise,p,0.); }`;

/** 冰的样子：冰柱和冰瀑共用。vI 是冰里的坐标（y 从根 0 到尖 1） */
function ice(s: S) {
  s.fragmentShader = swap(s.fragmentShader, ['#include <common>', `#include <common>\nvarying vec3 vI; varying float vS; uniform sampler2D tNoise,tSky; uniform vec2 uSkyR;\nvec3 skyAt(vec3 d,float l){ return exp2(uSkyR.x+textureLod(tSky,vec2(atan(d.z,d.x)*.15915494+.5,1.-asin(clamp(d.y,.004,1.))*.63661977),l).rgb*uSkyR.y); }`],
    // 里面有裂隙和气泡：深处偏青、尖上发白、根上带霜
    ['#include <color_fragment>', `#include <color_fragment>\n vec4 n=texture2D(tNoise,vI.xy*vec2(.16,.10)+vI.z*.09), m=texture2D(tNoise,vI.zy*vec2(.55,.21)+vS); float fr=clamp(smoothstep(.42,.02,vI.y+n.r*.35-.18)+smoothstep(.62,1.05,vI.y+m.g*.25)*.35+smoothstep(.55,.80,m.r*.6+n.g*.5)*.6,0.,1.); /* 炸碎的（vS 是负的）断面起了一层白霜，斑驳着，天暗下来也看得出是冰 */ if(vS<-.5) fr=max(fr,clamp(.30+.75*smoothstep(.30,.70,n.g*.55+m.r*.45)+.35*smoothstep(.72,.9,m.b),0.,1.)); diffuseColor.rgb=vec3(.76,.83,.88)*mix(.05,.95,fr);`],
    ['#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n roughnessFactor=mix(.05,.6,fr);`],
    ['#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n normal=normalize(normal+(vec3(m.r,n.g,m.b)-.5)*.28);`],
    // 透过去看到的：折射方向上的天，或者脚下的雪；里面三层深浅不同的裂隙随视线错开，看得出厚度
    ['#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n { vec3 V=normalize(vViewPosition), Vw=transformNormalByInverseViewMatrix(V,viewMatrix), Nw=transformNormalByInverseViewMatrix(normal,viewMatrix), Q=refract(-Vw,Nw,.763); vec3 z=skyAt(vec3(.1,1.,.1),7.), thru=mix(z*vec3(.36,.42,.46),mix(skyAt(normalize(vec3(Q.x,abs(Q.y)+.25,Q.z)),5.),z,.4)*.62,smoothstep(-.35,.45,Q.y)); float fl=0.; for(int i=1;i<4;i++){ vec3 p=vI-Q*(.10*float(i)); vec4 c=texture2D(tNoise,p.xy*vec2(.21,.13)*(1.+.4*float(i))+p.z*.17); fl+=smoothstep(.80,.985,c.b)*(1.1-.25*float(i)); thru*=.80+.42*c.r; } float nv=abs(dot(V,normal)); thru*=mix(vec3(1.),vec3(.62,.86,.95),nv*.8); totalEmissiveRadiance+=(thru*(.55+.45*nv)+z*vec3(.30,.36,.40)*min(fl,1.2))*(1.-fr*.85)*(.35+.65*smoothstep(-.1,.5,vI.y)); }`]);
}

export class Relics {
  private now = { value: 0 }; ice = new Ring(1920, 16, 3); private rock = new Ring(170, 12, 3); private pit = new Ring(4, 8, 3); private sheet = new Ring(190, 12, 3); private meshes: [THREE.Mesh, Ring][] = [];
  constructor(ctx: Ctx) {
    const u = { uNow: this.now, tNoise: U.tNoise }, mat = (o: THREE.MeshStandardMaterialParameters, name: string, f: (s: S) => void) => { const m = new THREE.MeshStandardMaterial(o); m.name = name; m.onBeforeCompile = s => { patchStandard(s as never); Object.assign(s.uniforms, u); f(s as never); }; m.customProgramCacheKey = () => name; return m; }, add = (g: THREE.BufferGeometry, r: Ring, k: string, m: THREE.Material, n: string) => { const o = new THREE.Mesh(inst(g, r, k), m); o.name = n; o.frustumCulled = false; o.visible = false; o.receiveShadow = true; o.layers.set(2); o.userData.reflect = false; ctx.render.scene.add(o); this.meshes.push([o, r]); };
    // 冰柱。d0 根部,长出时刻 | d1 朝向,粗 | d2 长,自转,种子,炸碎时刻 | d3 炸飞初速,脚下高度
    add(shardGeo(), this.ice, 'd', mat({ color: 0xffffff, roughness: .13, metalness: 0, flatShading: true }, 'spell.ice', s => {
      s.vertexShader = swap(s.vertexShader, ['#include <common>', `#include <common>\nattribute vec4 d0,d1,d2,d3; uniform float uNow; varying vec3 vI; varying float vS;
mat3 rot(vec3 a,float t){ float c=cos(t),s=sin(t),k=1.-c; return mat3(a.x*a.x*k+c,a.y*a.x*k+a.z*s,a.z*a.x*k-a.y*s,a.x*a.y*k-a.z*s,a.y*a.y*k+c,a.z*a.y*k+a.x*s,a.x*a.z*k+a.y*s,a.y*a.z*k-a.x*s,a.z*a.z*k+c); }`],
        ['#include <beginnormal_vertex>', `float t=uNow-d0.w, b=uNow-d2.w, k=t<0.?0.:1.-exp(-t*11.)*cos(t*19.); vec3 Y=normalize(d1.xyz), X=normalize(abs(Y.y)<.9?cross(vec3(0.,1.,0.),Y):cross(vec3(1.,0.,0.),Y)), Z=cross(X,Y); float cr=cos(d2.y),sr=sin(d2.y); mat3 M=mat3(X*cr+Z*sr,Y,Z*cr-X*sr); vec3 at=d0.xyz; float sc=1.; /* 棱面各歪各的，不像车出来的 */
 if(b>0.){ vec3 v=d3.xyz; float TL=(v.y+sqrt(max(v.y*v.y+19.6*max(at.y-d3.w,0.),0.)))/9.8, T=min(b,TL); at+=v*T-vec3(0.,4.9*T*T,0.); float slide=min(b-T,.35); at.xz+=v.xz*slide*.35; at.y=max(at.y,d3.w+.02); M=rot(normalize(vec3(sin(d2.z*90.),.3,cos(d2.z*90.))),T*(3.+9.*fract(d2.z*17.)))*M; sc=.40*(1.-smoothstep(5.,9.,b))*max(smoothstep(1.2,4.,distance(at,cameraPosition)),smoothstep(TL-.12,TL,b)); }
 vec3 objectNormal=M*normalize(normal/vec3(d1.w,d2.x,d1.w));`], ['#include <begin_vertex>', `float seg=b>0.?.42:1.; vec3 q=position; { float s1=fract(d2.z*13.7), cut=.50+.5*s1+(position.x*cos(d2.z*50.)+position.z*sin(d2.z*50.))*.35; if(s1<.55) q.y=min(q.y,cut); /* 一半是断头的 */ q.xz+=vec2(sin(q.y*2.6+d2.z*40.),cos(q.y*2.1+d2.z*71.))*.22*q.y; q.xz*=1.+.12*sin(q.y*9.+d2.z*60.+position.x*3.); } q.y=(q.y-(b>0.?.45:0.))*seg; vec3 transformed=at+M*(q*vec3(d1.w,d2.x*k,d1.w)*sc*vec3(mix(.35,1.,min(k,1.)),1.,mix(.35,1.,min(k,1.)))); if(t<=0.||sc<=.001) transformed=vec3(0.,-999.,0.); vI=vec3(position.x+d2.z*7.,position.y,position.z-d2.z*3.); vS=b>0.?-1.-d2.z:d2.z;`]);
      ice(s);
    }), 'spell.ice');
    // 冰瀑。d0 挂点（上沿正中）,长出时刻 | d1 墙的朝外方向 xz,宽,垂多长 | d2 种子,炸碎时刻,炸飞多快,脚下高度
    add(curtainGeo(), this.sheet, 'd', mat({ color: 0xffffff, roughness: .13, metalness: 0, flatShading: true, side: THREE.DoubleSide }, 'spell.sheet', s => {
      s.vertexShader = swap(s.vertexShader, ['#include <common>', `#include <common>\nattribute vec3 c,e; attribute vec4 d0,d1,d2; uniform float uNow; varying vec3 vI; varying float vS;
float hs(float n){ return fract(sin(n*12.9898+d2.x*78.233)*43758.5453); }
vec3 sheet(vec2 q,float k){ float ix=floor((q.x+.5)*${CX}.+.5), od=mod(ix,2.), g=floor(ix*.5), big=hs(floor(ix/5.)+90.); float L=d1.w*(.22+.30*hs(floor(ix/7.)+40.)+od*(.10+.55*hs(g+7.)*(.45+.55*big)))*k; float u=q.y, edge=smoothstep(.5,.40,abs(q.x)); L*=mix(.45,1.,edge);
 float th=(.05+.10*hs(g+21.)+od*(.10+.20*hs(g+33.)))*sin(min(u*2.6+.35,1.57+u*1.2))*min(1.,k*1.4)+.03*sin(q.x*31.+u*9.+d2.x*50.); vec3 N=vec3(d1.x,0.,d1.y), T=vec3(d1.y,0.,-d1.x); return d0.xyz+T*(q.x*d1.z*(1.-.06*u)+.05*sin(u*7.+ix))+vec3(0.,-u*L+.10*hs(ix+60.)*(1.-u),0.)+N*max(th,.015); }
mat3 rot(vec3 a,float t){ float c=cos(t),s=sin(t),k=1.-c; return mat3(a.x*a.x*k+c,a.y*a.x*k+a.z*s,a.z*a.x*k-a.y*s,a.x*a.y*k-a.z*s,a.y*a.y*k+c,a.z*a.y*k+a.x*s,a.x*a.z*k+a.y*s,a.y*a.z*k-a.x*s,a.z*a.z*k+c); }`],
        ['#include <begin_vertex>', `float t=uNow-d0.w, b=uNow-d2.y, k=t<0.?0.:1.-exp(-t*4.2); vec3 transformed=sheet(position.xy,k); vI=vec3(position.x*3.+d2.x*7.,position.y*1.05+.02,d2.x*3.);
 if(b>0.){ vec3 o=sheet(c.xy,k); float r1=hs(c.z+1.),r2=hs(c.z+2.),r3=hs(c.z+3.); vec3 N=vec3(d1.x,0.,d1.y), T=vec3(d1.y,0.,-d1.x), v=N*d2.z*(.35+r1*r1)+T*(r2-.5)*d2.z*.9+vec3(0.,(r3-.25)*d2.z*.55,0.); float H=max(o.y-d2.w,.05), TL=(v.y+sqrt(v.y*v.y+19.6*H))/9.8, TT=min(b,TL); vec3 at=o+v*TT-vec3(0.,4.9*TT*TT,0.); at.xz+=v.xz*min(b-TT,.3)*.3; mat3 M=rot(normalize(vec3(r1-.5,r2-.5,r3-.5)+1e-3),min(TT,9.)*(4.+11.*r2)); /* 最长七十几厘米；落地前一刻放平，擦着镜头飞的收没，不糊脸 */ vec3 S=vec3(.18+.56*r1*r1,.18+.56*r2*r2,.05+.12*r3), f=e*S; float lie=smoothstep(TL-.12,TL,b), a=r2*40., ca=cos(a), sa=sin(a);
 vec3 g=mix(M*f,vec3(ca*f.x-sa*f.y,f.z+S.z*.4,sa*f.x+ca*f.y),lie)*(1.-smoothstep(4.+3.*r1,7.+3.*r1,b))*mix(smoothstep(1.2,4.5,distance(at,cameraPosition)),1.,lie); transformed=mix(transformed,at+g,smoothstep(0.,.05,b)); transformed.y=max(transformed.y,d2.w+.015+.02*r3); vI=vec3(f.x*5.+d2.x*7.+c.z,.55+.45*e.y,f.z*9.+f.y*4.+c.z*.3); }
 if(t<=0.) transformed=vec3(0.,-999.,0.); vS=b>0.?-1.-d2.x:d2.x;`]); ice(s);
    }), 'spell.sheet');
    // 陨石碎块。d0 位置,出现时刻 | d1 朝向(欧拉),大小 | d2 种子,热度,-,-
    add(rockGeo(), this.rock, 'd', mat({ color: 0xffffff, roughness: .93 }, 'spell.rock', s => {
      s.vertexShader = swap(s.vertexShader, ['#include <common>', `#include <common>\nattribute vec4 d0,d1,d2; uniform float uNow; varying vec3 vO,vN0; varying vec2 vH;\nmat3 eul(vec3 e){ vec3 c=cos(e),s=sin(e); return mat3(c.y*c.z,s.x*s.y*c.z+c.x*s.z,-c.x*s.y*c.z+s.x*s.z,-c.y*s.z,-s.x*s.y*s.z+c.x*c.z,c.x*s.y*s.z+s.x*c.z,s.y,-s.x*c.y,c.x*c.y); }`],
        ['#include <beginnormal_vertex>', 'mat3 M=eul(d1.xyz); vec3 objectNormal=M*normal;'], ['#include <begin_vertex>', 'float t=uNow-d0.w; vec3 transformed=t<0.?vec3(0.,-999.,0.):d0.xyz+M*position*d1.w*(vec3(1.)+vec3(.22,.16,.22)*vec3(sin(d2.x*50.),sin(d2.x*70.),sin(d2.x*90.))); vO=position*d1.w+d2.x*5.; vN0=position; vH=vec2(d2.y*exp(-max(t,0.)*.10),d2.x);']);
      s.fragmentShader = swap(s.fragmentShader, ['#include <common>', '#include <common>\nvarying vec3 vO,vN0; varying vec2 vH; uniform sampler2D tNoise; uniform highp sampler2DArray tAlb;\nvec3 tw(){ vec3 w=pow(abs(normalize(vN0)),vec3(8.)); return w/(w.x+w.y+w.z); } vec4 tri(vec3 p){ vec3 w=tw(); return texture2D(tNoise,p.yz)*w.x+texture2D(tNoise,p.zx)*w.y+texture2D(tNoise,p.xy)*w.z; }\nvec3 trA(vec3 p,float l){ vec3 w=tw(); return texture(tAlb,vec3(p.yz,l)).rgb*w.x+texture(tAlb,vec3(p.zx,l)).rgb*w.y+texture(tAlb,vec3(p.xy,l)).rgb*w.z; }'],
        ['#include <color_fragment>', '#include <color_fragment>\n vec4 n0=tri(vO*.17), n9=tri(vO*.71+.3); diffuseColor.rgb=trA(vO*.9,2.)*mix(.75,mix(.10,.28,n0.r),step(.05,vH.y+vH.x*0.+step(.001,vH.x)))*(.6+.8*n9.g);'],
        ['#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n { float cr=max(smoothstep(.80,.97,n0.b+(n9.b-.5)*.15),smoothstep(.86,.99,n9.b)*.7), h=clamp(cr*(.75+.5*n9.r)+smoothstep(.62,.85,n0.r)*.35,0.,1.2)*vH.x; totalEmissiveRadiance+=vec3(1.,.20+.30*h,.025+.20*h*h)*h*h*26.; }']);
    }), 'spell.rock');
    // 坑。d0 中心,出现时刻 | d1 半径,种子,土圈高,-
    add(craterGeo(), this.pit, 'd', mat({ color: 0xffffff, roughness: .95 }, 'spell.pit', s => {
      s.vertexShader = swap(s.vertexShader, ['#include <common>', `#include <common>\nattribute vec4 d0,d1; uniform float uNow; uniform sampler2D tNoise; varying vec3 vP; varying float vA; ${N3}
float hgt(vec2 p){ float r=length(p); vec2 q=p*d1.x; vec4 a=nz(q*.031+d1.y), b=nz(q*.13+d1.y*3.), e=nz(q*.34); float w=r+(a.r-.5)*.42; float rim=exp(-pow((w-1.)/(w<1.?.30:.24),2.)), out_=smoothstep(${CR.toFixed(1)},1.15,r); float lumps=(b.r-.35)*.55+(e.g-.5)*.26; return (rim*(.70+.9*(a.g-.35))+lumps*smoothstep(.15,.9,r)*(.35+rim)+.05)*out_-(1.-out_)*.35; }`],
        ['#include <beginnormal_vertex>', `float t=uNow-d0.w, k=t<0.?0.:1.-exp(-t*9.), H=d1.z*k; vec2 xz=position.xz; float h0=hgt(xz), e=.035; vec3 objectNormal=normalize(vec3(-(hgt(xz+vec2(e,0.))-h0)/e*H/d1.x,1.,-(hgt(xz+vec2(0.,e))-h0)/e*H/d1.x));`],
        ['#include <begin_vertex>', `vec3 transformed=t<0.?vec3(0.,-999.,0.):d0.xyz+vec3(xz.x*d1.x,h0*H,xz.y*d1.x); vP=vec3(xz*d1.x,length(xz)); vA=t;`]);
      s.fragmentShader = swap(s.fragmentShader, ['#include <common>', '#include <common>\nvarying vec3 vP; varying float vA; uniform sampler2D tNoise; uniform highp sampler2DArray tAlb,tNrm;'],
        // 外沿咬碎，直接露出原来的路面；里面越往中心越黑，坑底有一张慢慢凉下来的裂网
        ['#include <color_fragment>', `#include <color_fragment>\n vec4 n0=texture2D(tNoise,vP.xy*.047), n1=texture2D(tNoise,vP.xy*.21+.4), n2=texture2D(tNoise,vP.xy*.93); if(vP.z+(n0.r-.5)*.55+(n1.g-.5)*.35>1.62) discard; float ch=smoothstep(1.25,.45,vP.z+(n1.r-.5)*.3); vec2 su=vP.xy*.5, bu=mat2(.8,.6,-.6,.8)*vP.xy*.62; float br=smoothstep(.46,.56,n1.g*.6+n0.g*.5); vec3 dirt=mix(texture(tAlb,vec3(su,30.)).rgb*.72,texture(tAlb,vec3(bu,2.)).rgb*.40,br); diffuseColor.rgb=mix(dirt*(.7+.5*n0.r),vec3(.016,.014,.013)*(.6+n2.r),ch*.90);`],
        ['#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n { vec2 g=mix(texture(tNrm,vec3(su,30.)).rg,texture(tNrm,vec3(bu,2.)).rg,br)*2.-1.; normal=normalize(normal+(viewMatrix*vec4(g.x,0.,-g.y,0.)).xyz*1.5); }`],
        ['#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n { float cr=smoothstep(.60,.84,n0.b*.55+n1.b*.50+(n2.r-.5)*.12), cold=exp(-vA*.085), h=cr*smoothstep(.95,.1,vP.z)*cold*1.15; h=max(h,exp(-vA*1.3)*smoothstep(.9,.0,vP.z)*(.5+.6*n1.r)); totalEmissiveRadiance+=vec3(1.,.20+.28*h,.022+.2*h*h)*h*h*24.; }`]);
    }), 'spell.pit');
    addRise(ctx, this.pits);
    ctx.bus.on('rewind', e => { if (!e.active) this.cut(ctx.time.now); }); ctx.bus.on('reset', () => this.cut(-1e9));
  }
  private pits = new Pits(() => this.now.value, 4, 170);
  private cut(now: number) { for (const [, r] of this.meshes) r.purge(now); this.pits.cut(now); }
  /** 每帧一次 */
  at(now: number) { this.now.value = now; for (const [m, r] of this.meshes) m.visible = r.live(now); }
  spike(p: V3, dir: V3, len: number, wide: number, grow: number, burst: number, fly: V3, ground: number, seed: number, made: number) { this.ice.push([p[0], p[1], p[2], 0, dir[0], dir[1], dir[2], wide, len, seed * 47, seed, burst, fly[0], fly[1], fly[2], ground], grow, burst + 9.2, made); }
  /** 一块现成的冰，从 at 那一刻飞出去（冻过的东西挨炸时迸出来的大块） */
  chunk(p: V3, size: number, fly: V3, ground: number, seed: number, at: number, made: number) { this.ice.push([p[0], p[1], p[2], 0, Math.sin(seed * 31), .6, Math.cos(seed * 47), size * 1.3, size * 6.5, seed * 47, seed, at, fly[0], fly[1], fly[2], ground], at - .001, at + 9.2, made); }
  /** 挂在墙上的一片冰瀑：p 上沿正中，n 朝外 */
  curtain(p: V3, n: V3, wide: number, long: number, grow: number, burst: number, fly: number, ground: number, seed: number, made: number) { this.sheet.push([p[0], p[1], p[2], 0, n[0], n[2], wide, long, seed, burst, fly, ground], grow, burst + 10.2, made); }
  boulder(p: V3, size: number, seed: number, heat: number, birth: number, made: number) { this.rock.push([p[0], p[1], p[2], 0, seed * 21, seed * 37, seed * 53, size, seed, heat, 0, 0], birth, 1e9, made); this.pits.rock(p, size, birth); }
  /** p 是没有旧坑时的地面。又砸在旧土圈上时要退回去，不然新坑浮在半空 */
  crater(p: V3, r: number, high: number, seed: number, birth: number, made: number) { p = [p[0], this.pits.base(p[0], p[1], p[2]), p[2]]; this.pits.add(p[0], p[1], p[2], r, seed, high, birth); this.pit.push([p[0], p[1], p[2], 0, r, seed, high, 0], birth, 1e9, made); }
}
let one: Relics | null = null;
export const relics = (ctx: Ctx) => one ??= new Relics(ctx);
