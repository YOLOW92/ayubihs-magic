// 远景天际线：真实楼体 + 程序化立面。窗格用解析积分抗锯齿，远处自然化成平均亮度，不闪
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { BASE, bin, json } from './load';
import { powerGLSL, sharedUniforms } from './power';
import { patchStandard } from '../render/material';
import { NOISE } from './glsl';
interface Meta { chunks: { n: number; i: number; off: number; ioff: number }[]; scale: number; uvScale: number; beacons: [number, number, number][] }
// 贴着街面流动的薄雾，远处才看得出。远地面也用它
export const MIST = /* glsl */`
float cityMist(vec3 w, float dist, float now){ vec2 q=w.xz*.0085+vec2(now*.030,-now*.013); float n=mNoise(q)*.6+mNoise(q*2.9+vec2(9.,now*.02))*.4; return clamp((dist-90.)/380.,0.,1.)*exp(-max(w.y,0.)/(9.+34.*n))*smoothstep(.34,.80,n)*.8; }`;
/** 雾的颜色：天光加街灯映上来的一点暖 */
export const MISTC = 'vec3(.42,.47,.56)+vec3(.30,.19,.10)';
export function farMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 }); m.name = 'skyline';
  m.onBeforeCompile = s => {
    patchStandard(s as never); Object.assign(s.uniforms, sharedUniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec2 fuv; attribute vec4 fat; varying vec2 vF; varying vec3 vW; flat varying vec4 vA; varying vec3 vWN;`).replace('#include <project_vertex>', '#include <project_vertex>\nvF=fuv; vA=fat; vW=(modelMatrix*vec4(transformed,1.)).xyz; vWN=normal;');
    s.fragmentShader = s.fragmentShader.replace('void main() {', `varying vec2 vF; varying vec3 vW; flat varying vec4 vA; varying vec3 vWN; vec3 fEm; float fRo, fMe; uniform sampler2D tNoise;
${powerGLSL}${NOISE}${MIST}
float pulse(float x,float a,float b,float w){ w=max(w,1e-4); float p=x-.5*w,q=x+.5*w,d=b-a; return clamp(((floor(q)-floor(p))*d+clamp(fract(q)-a,0.,d)-clamp(fract(p)-a,0.,d))/w,0.,1.); }
vec3 warm(float k){ return mix(vec3(1.,.66,.37),vec3(.86,.94,1.),k); }
vec4 tn(vec2 p){ return texture(tNoise,p); }
// 屋里的模糊影子：柜子、人高的隔断、灯管。t 是窗内高度 0..1，x 沿墙（格）
float inner(float x,float t,float h,float sd){ float s1=tn(vec2(x*.31+h*3.,sd*7.)).r, tube=smoothstep(.70,.80,t)*smoothstep(.95,.86,t)*smoothstep(.15,.3,abs(fract(x*1.5+h*3.)-.5)); return .30+.34*t+1.25*tube-.30*smoothstep(.07,-.07,t-.05-.34*s1*step(.25,h)); }
vec3 facade(){
  int st=int(vA.x+.5); float sd=vA.y/255., street=vA.z/255., H=vA.w, h1=fract(sd*7.13),h2=fract(sd*13.7),h3=fract(sd*29.3), pw=powerAt(vW); fMe=0.; fEm=vec3(0.); fRo=.7;
  if(st==6){ float n=tn(vW.xz*.021).r*.6+tn(vW.xz*.11).g*.4; fRo=.5; return mix(vec3(.10,.105,.11),vec3(.21,.21,.2),h1)*(.5+.75*n); }
  if(st==7) return vec3(.16,.16,.155)*(.55+.7*tn(vec2(vW.x+vW.z,vW.y)*.05).r);
  if(st==8){ fRo=.12; fMe=.0; return h1<.4?vec3(.42,.43,.43):h1<.65?vec3(.05,.052,.06):h1<.8?vec3(.22,.23,.24):h1<.9?vec3(.03,.05,.12):vec3(.25,.03,.025); }
  if(st==9){ fEm=(sd>.5?vec3(1.,.97,.9)*16.:vec3(1.,.8,.55)*11.)*(sd>.5?1.:pw); return vec3(.3); }
  if(st==10){ fEm=vec3(3.2,.10,.06); return vec3(.1,.01,.01); }
  if(st==11){ fRo=.25; return vec3(.02,.021,.022); }
  vec2 fw=fwidth(vF), id=floor(vF); float side=floor(dot(vWN.xz,vec2(31.3,17.7))); id.x+=side; float far=smoothstep(.35,1.1,max(fw.x,fw.y)), ht=vF.y*3.4;
  // 墙色：东京常见的灰白、米、褐、深灰
  vec3 wall=h1<.34?vec3(.42,.41,.385):h1<.55?vec3(.36,.31,.245):h1<.72?vec3(.215,.165,.13):h1<.86?vec3(.25,.265,.28):vec3(.1,.105,.115); wall*=.72+.5*h2;
  float a,b,c,d,lit;
  if(st==0){ a=.035;b=.965;c=.2;d=.97;lit=.42; wall=mix(vec3(.05,.06,.07),vec3(.2,.21,.215),h2); }
  else if(st==1){ a=.07;b=.93;c=.3;d=.84;lit=.45; }
  else if(st==2){ a=.2;b=.8;c=.28;d=.78;lit=.36; }
  else if(st==3){ a=.06;b=.94;c=.36;d=.9;lit=.34; }
  else if(st==4){ a=.08;b=.92;c=.2;d=.75;lit=.3; }
  else { a=.16;b=.86;c=.28;d=.82;lit=.42; }
  c+=(h3-.5)*.12; d-=(fract(sd*41.7)-.5)*.10; a+=max(0.,fract(sd*53.1)-.5)*.14*step(.5,float(st)); b=1.-a; lit*=.6+.8*fract(sd*67.3); // 每栋的窗下墙、窗间墙、亮灯比例都不同
  float dirt=tn(vec2(vF.x*.13+sd*40.,vF.y*.021)).r, tc=clamp(.08+h3*.95,0.,1.);
  if(vF.y<1.){ // 一层：四到八米一间店，四成拉着卷帘或黑着
    float bm=st==0?1.6:st==1?4.8:st==2?2.9:st==3?3.4:st==4?6.:2.6, sx=vF.x*bm/(4.6+2.6*h2), un=floor(sx)+side, q=fract(sx), k=mHash(vec2(un+3.,sd*173.)), k2=mHash(vec2(un+31.,sd*71.)), y=max(vF.y,0.)*3.8, fx=max(fwidth(sx),1e-3), fy=max(fwidth(y),1e-3);
    float pier=pulse(sx,.045,.955,fx), gl=pier*smoothstep(-fy,fy,y-.12)*smoothstep(fy,-fy,y-2.75), fas=pier*smoothstep(-fy,fy,y-2.95)*smoothstep(fy,-fy,y-3.6), open=step(.42,k)*step(.3,street+h2);
    float shelf=tn(vec2(sx*2.3,floor(y*2.4)*.173+k)).g, lv=.35+.9*k2*k2; vec3 lc=warm(fract(k*9.7)), in_=lc*mix(.10+.34*smoothstep(0.,1.6,y)+.55*smoothstep(2.35,2.5,y),.45,far)*(1.-(1.-far)*smoothstep(1.9,1.7,y)*(.35+.9*(.6-shelf)))*lv; in_*=1.-.45*smoothstep(.06,.0,abs(fract(sx*3.)-.5)-.0)*(1.-far)*.6;
    float hue=fract(k2*7.7); vec3 sc=hue<.3?vec3(1.,.93,.82):hue<.45?vec3(.95,.16,.08):hue<.6?vec3(.1,.34,.9):hue<.75?vec3(1.,.6,.1):hue<.87?vec3(.12,.6,.3):vec3(.16,.14,.12); float ink=smoothstep(.47,.60,tn(vec2(sx*1.1+k*5.,y*.16)).b)*smoothstep(3.04,3.12,y)*smoothstep(3.52,3.44,y)*smoothstep(.1,.16,q)*smoothstep(.9,.84,q)*(1.-far); sc=mix(sc,hue<.3?vec3(.35,.04,.03):vec3(1.,.95,.86),ink);
    vec3 col=wall*(.55+.5*dirt); float cor=.8+.2*step(.5,fract(y*9.)); col=mix(col,mix(vec3(.16,.165,.17)*cor,vec3(.012,.014,.016),open),gl); col=mix(col,sc*.35,fas*open); fRo=mix(.75,mix(.5,.1,open),gl);
    fEm=(in_*gl*open+sc*fas*open*step(.25,k2)*.55)*pw*2.; fEm+=col*vec3(1.,.72,.45)*street*.3*pw*2.; return col*(vF.y<0.?.5:1.); }
  if(st==4){ float band=step(.62,mHash(vec2(id.y,sd*91.))); d=mix(c+.001,d,band); }
  float win=pulse(vF.x,a,b,fw.x)*pulse(vF.y,c,d,fw.y);
  // 分层开灯：写字楼一层一层亮，住宅一户一户亮
  float fl=mHash(vec2(id.y+3.,sd*211.)), bay=st==0||st==1?floor(vF.x/4.):id.x, r=mHash(vec2(bay+sd*97.,id.y*1.7+sd*31.)), one=mHash(id+sd*53.);
  float on=st==3||st==5?step(1.-lit,r):step(1.-lit,mix(fl,r,.45)*1.12); on*=.35+.65*one;
  float k=st==3?one*.5:clamp(tc+(r-.5)*.35,0.,1.), inside=.5;
  if(far<.98&&uPass<.5){ vec2 q=fract(vF); float t=clamp((q.y-c)/(d-c),0.,1.); inside=inner(vF.x,t,r,sd)*(.7+.6*one); float bl=one>.62?smoothstep(.0,.03,t-(1.-(one-.62)*2.2)):0.; inside=mix(mix(inside,.36,bl*.9),.5,far);
    // 竖向分格和窗框，近处才看得见
    win*=mix(pulse(vF.x*2.,.03,.97,fw.x*2.),1.,far*.5); }
  on=mix(on,lit*.5,far); vec3 col=mix(wall*(.70+.5*dirt)*(1.-.3*(1.-far)*(1.-pulse(vF.x,.012,.988,fw.x))),vec3(.018,.022,.026),win); fRo=mix(.82,.12,win);
  if(st==3){ float slab=pulse(vF.y,.0,.33,fw.y); col*=mix(1.,.62,(1.-slab)*(1.-win)); }           // 阳台下的暗
  else col*=1.-.22*pulse(vF.y,d,min(d+.1,1.),fw.y)*(1.-win);
  fEm=warm(k)*on*win*inside*.62*pw;
  // 临街低层的招牌和街灯映上来的光
  if(street>.5&&ht<26.&&(st==5||st==2||st==1&&H<30.)){ float bm=st==1?4.8:st==2?2.9:2.6; vec2 sg=vec2(vF.x*bm/2.6+sd*9.,vF.y*.62), si=floor(sg),sf=fract(sg); float tall=step(.5,mHash(vec2(si.x,sd*61.))), has=step(tall>.5?.72:.9,mHash(vec2(si.x+sd*177.,tall>.5?floor(si.y/3.):si.y+.5))); if(has>.5){ float m1=smoothstep(.0,.04,sf.x-.1)*smoothstep(.0,.04,(tall>.5?.46:.86)-sf.x)*smoothstep(.0,.04,sf.y-.08)*smoothstep(.0,.04,.92-sf.y), hue=mHash(si+4.7); vec3 sc=hue<.3?vec3(1.,.93,.82):hue<.5?vec3(1.,.2,.1):hue<.65?vec3(.1,.38,1.):hue<.8?vec3(1.,.66,.1):vec3(.15,.8,.4);
    float txt=smoothstep(.45,.58,tn(vec2(sf.x*.62,sf.y*(tall>.5?.5:.8))+si*.17).b); sc=mix(sc,hue<.3?vec3(.5,.04,.03):vec3(1.,.96,.88),txt*.85); fEm=mix(fEm,sc*.55*pw,m1*(1.-far)); fEm+=sc*far*.09*pw; } }
  fEm+=wall*vec3(1.,.72,.45)*street*.24*exp(-ht/7.)*pw;
  fEm*=2.4; return col; }
void main() {`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb=facade();')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=fRo;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=fMe;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=fEm;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
 { float ds=distance(vW,cameraPosition), mi=cityMist(vW,ds,uNow); gl_FragColor=vec4(mix(gl_FragColor.rgb,${MISTC}*exp(-vW.y/20.)*powerAt(vW),mi),uPass>.5?ds:1.); }`);
  };
  m.customProgramCacheKey = () => 'skyline'; return m;
}
export interface Far { group: THREE.Group; tris: number; material: THREE.MeshStandardMaterial }
export async function buildFar(ctx: Ctx): Promise<Far> {
  const [buf, meta] = await Promise.all([bin('far.bin.gz'), json<Meta>(BASE + 'far.json')]); const group = new THREE.Group(), material = farMaterial(); let tris = 0; group.name = 'far';
  // 顶点合成一份，三角形按绕路口的方位分成十四瓣：人总在中间，镜头只看得见其中四五瓣，剩下的整瓣剔掉
  const N = meta.chunks.reduce((s, c) => s + c.n, 0), SEC = 14, sec: number[][] = Array.from({ length: SEC }, () => []), pos = new Float32Array(N * 3), uv = new Float32Array(N * 2), at = new Uint8Array(N * 4), nor = new Int8Array(N * 4); let o = 0;
  for (const c of meta.chunks) {
    const n = c.n, p = new Int16Array(buf, c.off, n * 3), u = new Int16Array(buf, c.off + n * 6, n * 2), a = new Uint8Array(buf, c.off + n * 10, n * 4), r = new Int8Array(buf, c.off + n * 14, n * 3), d = new Int32Array(buf, c.ioff, c.i), idx = new Uint32Array(c.i);
    for (let i = 0, k = o; i < n; i++, k++) { for (let q = 0; q < 3; q++) { pos[k * 3 + q] = p[q * n + i] * meta.scale; nor[k * 4 + q] = r[q * n + i]; } uv[k * 2] = u[i] * meta.uvScale; uv[k * 2 + 1] = u[n + i] * meta.uvScale; for (let q = 0; q < 4; q++) at[k * 4 + q] = a[q * n + i]; }
    for (let i = 0, v = o; i < c.i; i++) idx[i] = v += d[i];
    for (let i = 0; i < c.i; i += 3) { let x = 0, z = 0; for (let q = 0; q < 3; q++) { x += pos[idx[i + q] * 3]; z += pos[idx[i + q] * 3 + 2]; } sec[Math.min(SEC - 1, Math.floor((Math.atan2(z, x) / 6.28319 + 0.5) * SEC))].push(idx[i], idx[i + 1], idx[i + 2]); } o += n; tris += c.i / 3;
  }
  const A = { position: new THREE.BufferAttribute(pos, 3), normal: new THREE.BufferAttribute(nor, 4, true), fuv: new THREE.BufferAttribute(uv, 2), fat: new THREE.BufferAttribute(at, 4) }, v = new THREE.Vector3();
  for (const l of sec) { if (!l.length) continue; const g = new THREE.BufferGeometry(), box = new THREE.Box3(); for (const [k, a] of Object.entries(A)) g.setAttribute(k, a); g.setIndex(new THREE.BufferAttribute(new Uint32Array(l), 1)); for (const i of l) box.expandByPoint(v.fromArray(pos, i * 3)); g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); const m = new THREE.Mesh(g, material); m.name = 'far'; m.matrixAutoUpdate = false; m.renderOrder = 5; group.add(m); }
  if (meta.beacons?.length) group.add(beacons(meta.beacons));
  ctx.render.scene.add(group); return { group, tris, material };
}
/** 高楼的航空障碍灯：慢慢明灭的红点 */
function beacons(list: [number, number, number][]): THREE.Points {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3)); g.computeBoundingSphere();
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uNow: sharedUniforms.uNow }, vertexShader: `uniform float uNow; varying float b; void main(){ vec4 v=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*v; float h=fract(floor(position.x*.05)*.37+floor(position.z*.05)*.61); b=.25+.75*pow(.5+.5*sin(uNow*2.1+h*6.28),2.); float s=1500./-v.z; b*=min(1.,s*.5); gl_PointSize=clamp(s,2.5,9.); }`, fragmentShader: 'varying float b; void main(){ float d=length(gl_PointCoord-.5)*2.; float k=exp(-d*d*5.)*smoothstep(1.,.8,d); gl_FragColor=vec4(vec3(14.,.7,.3)*b*k,1.); }' });
  const p = new THREE.Points(g, m); p.name = 'beacons'; p.matrixAutoUpdate = false; return p;
}
