// 远景天际线：真实楼体 + 程序化立面。窗格用解析积分抗锯齿，远处自然化成平均亮度，不闪
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { BASE, bin, json } from './load';
import { powerGLSL, sharedUniforms } from './power';
import { patchStandard } from '../render/material';
interface Meta { chunks: { n: number; i: number; off: number; ioff: number }[]; scale: number; uvScale: number; terrain: { n: number; R: number; h: number[] }; beacons: [number, number, number][] }
export const NOISE = /* glsl */`
float mHash(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
float mNoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mHash(i),mHash(i+vec2(1,0)),f.x),mix(mHash(i+vec2(0,1)),mHash(i+vec2(1,1)),f.x),f.y); }
`;
// 贴着街面流动的薄雾，远处才看得出
const MIST = /* glsl */`
float cityMist(vec3 w, float dist, float now){ vec2 q=w.xz*.0062+vec2(now*.013,-now*.006); float n=mNoise(q)*.6+mNoise(q*2.7+9.)*.4; return clamp((dist-90.)/520.,0.,1.)*exp(-max(w.y,0.)/(16.+30.*n))*smoothstep(.36,.86,n)*.55; }`;
export function farMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 }); m.name = 'skyline';
  m.onBeforeCompile = s => {
    patchStandard(s as never); Object.assign(s.uniforms, sharedUniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec2 fuv; attribute vec4 fat; varying vec2 vF; varying vec3 vW; flat varying vec4 vA; varying vec3 vWN;`).replace('#include <project_vertex>', '#include <project_vertex>\nvF=fuv; vA=fat; vW=(modelMatrix*vec4(transformed,1.)).xyz; vWN=normal;');
    s.fragmentShader = s.fragmentShader.replace('void main() {', `varying vec2 vF; varying vec3 vW; flat varying vec4 vA; varying vec3 vWN; vec3 fEm; float fRo, fMe;
${powerGLSL}${NOISE}${MIST}
float pulse(float x,float a,float b,float w){ w=max(w,1e-4); float p=x-.5*w,q=x+.5*w,d=b-a; return clamp(((floor(q)-floor(p))*d+clamp(fract(q)-a,0.,d)-clamp(fract(p)-a,0.,d))/w,0.,1.); }
vec3 warm(float k){ return mix(vec3(1.,.63,.33),vec3(.86,.94,1.),k); }
vec3 facade(){
  int st=int(vA.x+.5); float sd=vA.y/255., street=vA.z/255., H=vA.w; vec2 fw=fwidth(vF); vec2 id=floor(vF); float far=smoothstep(.35,1.1,max(fw.x,fw.y));
  float h1=fract(sd*7.13),h2=fract(sd*13.7),h3=fract(sd*29.3); float pw=powerAt(vW); fMe=0.; fEm=vec3(0.);
  float ht=vF.y*3.4; vec3 wall;
  if(st==6){ float n=mNoise(vW.xz*.9)*.5+mNoise(vW.xz*.17)*.5; fRo=.5; return mix(vec3(.10,.105,.11),vec3(.21,.21,.2),h1)*(.55+.6*n); }
  if(st==7){ fRo=.7; float n=mNoise(vW.xz*.4+vW.y); return vec3(.16,.16,.155)*(.6+.6*n); }
  // 墙色：东京常见的灰白、米、褐、深灰
  wall=h1<.34?vec3(.42,.41,.385):h1<.55?vec3(.36,.31,.245):h1<.72?vec3(.215,.165,.13):h1<.86?vec3(.25,.265,.28):vec3(.1,.105,.115); wall*=.72+.5*h2;
  float a,b,c,d,lit; vec3 lc; float gl=.05;
  if(st==0){ a=.035;b=.965;c=.2;d=.97;lit=.42; wall=mix(vec3(.05,.06,.07),vec3(.2,.21,.215),h2); }
  else if(st==1){ a=.07;b=.93;c=.3;d=.84;lit=.45; }
  else if(st==2){ a=.2;b=.8;c=.28;d=.78;lit=.36; }
  else if(st==3){ a=.06;b=.94;c=.36;d=.9;lit=.34; }
  else if(st==4){ a=.08;b=.92;c=.2;d=.75;lit=.3; }
  else { a=.16;b=.86;c=.28;d=.82;lit=.42; }
  if(st==4){ float band=step(.62,mHash(vec2(id.y,sd*91.))); d=mix(c+.001,d,band); }
  float wx=pulse(vF.x,a,b,fw.x), wy=pulse(vF.y,c,d,fw.y), win=wx*wy;
  if(vF.y<1.){ win=pulse(vF.x,.05,.95,fw.x)*pulse(vF.y,.04,.8,fw.y); lit=.75; }
  // 分层开灯：写字楼一层一层亮，住宅一户一户亮
  float fl=mHash(vec2(id.y+3.,sd*211.)), bay=st==0||st==1?floor(vF.x/4.):id.x, r=mHash(vec2(bay+sd*97.,id.y*1.7+sd*31.));
  float on=st==3||st==5?step(1.-lit,r):step(1.-lit,mix(fl,r,.45)*1.12); on*=mix(.35,1.,mHash(id+sd*53.)); on=mix(on,lit*.62,far);
  float k=st==3?mHash(id+17.+sd)*.55:clamp(.35+h3*.5+(fl-.5)*.5,0.,1.); lc=warm(k);
  vec2 q=fract(vF); float t=(q.y-c)/(d-c), inside=.62;
  if(far<.98){ float h0=mHash(id*1.3+sd*7.), bx=floor(q.x*7.)+id.x*7.; // 天花灯管、隔断和柜子的剪影、拉了一半的帘子
    float tube=smoothstep(.72,.78,t)*smoothstep(.93,.87,t)*step(.25,fract(q.x*2.+h0*3.)); float stuff=step(t,.12+.42*mHash(vec2(bx,id.y+sd*13.))*step(.3,h0)); inside=.34+.3*t+1.7*tube-.26*stuff;
    float bl=h0>.62?smoothstep(.0,.02,t-(1.-(h0-.62)*2.2)):0.; inside=mix(inside,.40+.05*sin(q.x*70.),bl*.9); inside*=.7+.6*mHash(id+91.); inside=mix(inside,.55,far); }
  // 竖向分格和窗框，近处才看得见
  float mull=(st==0||st==1||st==4)?pulse(vF.x*2.,.03,.97,fw.x*2.):pulse(vF.x*2.,.05,.95,fw.x*2.); win*=mix(mull,1.,far*.5);
  vec3 gc=vec3(.018,.022,.026); vec3 col=mix(wall,gc,win); fRo=mix(.82,.12,win);
  float grime=.78+.34*mNoise(vec2(vF.x*1.7+sd*40.,vF.y*.35)); col*=mix(grime,1.,win);
  if(st==3){ float slab=pulse(vF.y,.0,.33,fw.y); col*=mix(1.,.62,(1.-slab)*(1.-win)); }           // 阳台下的暗
  else col*=1.-.22*pulse(vF.y,d,min(d+.1,1.),fw.y)*(1.-win);
  fEm=lc*on*win*inside*(vF.y<1.?1.5:.62)*pw;
  // 临街低层的招牌和街灯映上来的光
  if(street>.5&&ht<26.&&(st==5||st==2||st==1&&H<30.)){ float bm=st==0?1.6:st==1?4.8:st==2?2.9:st==4?6.:2.6; vec2 sg=vec2(vF.x*bm/2.6+sd*9.,vF.y*.62); vec2 si=floor(sg),sf=fract(sg); float tall=step(.5,mHash(vec2(si.x,sd*61.))); float has=step(tall>.5?.72:.9,mHash(vec2(si.x+sd*177.,tall>.5?floor(si.y/3.):si.y+.5))); float m1=smoothstep(.0,.04,sf.x-.1)*smoothstep(.0,.04,(tall>.5?.46:.86)-sf.x)*smoothstep(.0,.04,sf.y-.08)*smoothstep(.0,.04,.92-sf.y); float hue=mHash(si+4.7); vec3 sc=hue<.3?vec3(1.,.93,.82):hue<.5?vec3(1.,.2,.1):hue<.65?vec3(.1,.38,1.):hue<.8?vec3(1.,.66,.1):vec3(.15,.8,.4);
    float txt=smoothstep(.42,.55,mNoise(vec2(sf.x*7.,sf.y*(tall>.5?6.:9.))+si*7.)); vec3 ink=hue<.3?vec3(.5,.04,.03):vec3(1.,.96,.88); sc=mix(sc,ink,txt*.85); fEm=mix(fEm,sc*.62*pw,has*m1*(1.-far)); fEm+=sc*has*far*.09*pw; }
  fEm+=wall*vec3(1.,.72,.45)*street*.24*exp(-ht/7.)*pw;
  fEm*=2.7; return col; }
void main() {`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb=facade();')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=fRo;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=fMe;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=fEm;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
 { float ds=distance(vW,cameraPosition), mi=cityMist(vW,ds,uNow); gl_FragColor=vec4(mix(gl_FragColor.rgb,vec3(.42,.47,.56)+vec3(.30,.19,.10)*exp(-vW.y/20.)*powerAt(vW),mi),uPass>.5?ds:1.); }`);
  };
  m.customProgramCacheKey = () => 'skyline'; return m;
}
export interface Far { group: THREE.Group; tris: number; material: THREE.MeshStandardMaterial }
export async function buildFar(ctx: Ctx): Promise<Far> {
  const [buf, meta] = await Promise.all([bin('far.bin.gz'), json<Meta>(BASE + 'far.json')]); const group = new THREE.Group(), material = farMaterial(); let tris = 0; group.name = 'far';
  for (const c of meta.chunks) {
    const n = c.n, p = new Int16Array(buf, c.off, n * 3), u = new Int16Array(buf, c.off + n * 6, n * 2), a = new Uint8Array(buf, c.off + n * 10, n * 4), r = new Int8Array(buf, c.off + n * 14, n * 3), d = new Int32Array(buf, c.ioff, c.i);
    const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), at = new Uint8Array(n * 4), nor = new Int8Array(n * 4), idx = new Uint32Array(c.i);
    for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { pos[i * 3 + k] = p[k * n + i] * meta.scale; nor[i * 4 + k] = r[k * n + i]; } uv[i * 2] = u[i] * meta.uvScale; uv[i * 2 + 1] = u[n + i] * meta.uvScale; for (let k = 0; k < 4; k++) at[i * 4 + k] = a[k * n + i]; }
    for (let i = 0, v = 0; i < c.i; i++) idx[i] = v += d[i];
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('fuv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('fat', new THREE.BufferAttribute(at, 4)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material); m.name = 'far'; m.matrixAutoUpdate = false; group.add(m); tris += c.i / 3;
  }
  // 地形：路口外慢慢升起来的坡
  const T = meta.terrain, N = T.n + 1, tp: number[] = [], ti: number[] = []; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = (i / T.n * 2 - 1) * T.R, z = (j / T.n * 2 - 1) * T.R; tp.push(x, T.h[j * N + i] - (Math.max(Math.abs(x), Math.abs(z)) < 130 ? 1.2 : 0.06), z); }
  for (let j = 0; j < T.n; j++) for (let i = 0; i < T.n; i++) { const a = j * N + i; ti.push(a, a + N, a + 1, a + 1, a + N, a + N + 1); }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3)); tg.setIndex(ti); tg.computeVertexNormals();
  const n = tp.length / 3, at = new Uint8Array(n * 4); for (let i = 0; i < n; i++) at.set([6, 20, 0, 0], i * 4); tg.setAttribute('fat', new THREE.BufferAttribute(at, 4)); tg.setAttribute('fuv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  const tm = new THREE.Mesh(tg, material); tm.name = 'terrain'; tm.matrixAutoUpdate = false; group.add(tm); tris += ti.length / 3;
  if (meta.beacons?.length) group.add(beacons(meta.beacons));
  ctx.render.scene.add(group); return { group, tris, material };
}
/** 高楼的航空障碍灯：慢慢明灭的红点 */
function beacons(list: [number, number, number][]): THREE.Points {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3)); g.computeBoundingSphere();
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uNow: sharedUniforms.uNow }, vertexShader: `uniform float uNow; varying float b; void main(){ vec4 v=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*v; float h=fract(floor(position.x*.05)*.37+floor(position.z*.05)*.61); b=.25+.75*pow(.5+.5*sin(uNow*2.1+h*6.28),2.); float s=1500./-v.z; b*=min(1.,s*.5); gl_PointSize=clamp(s,2.5,9.); }`, fragmentShader: 'varying float b; void main(){ float d=length(gl_PointCoord-.5)*2.; float k=exp(-d*d*5.)*smoothstep(1.,.8,d); gl_FragColor=vec4(vec3(14.,.7,.3)*b*k,1.); }' });
  const p = new THREE.Points(g, m); p.name = 'beacons'; p.matrixAutoUpdate = false; return p;
}
