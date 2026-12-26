// 地面：真实路沿网格 + 世界坐标材质（湿沥青、铺砖、路沿石、标线、导盲砖、积水、路灯在湿地上的高光）
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { mulberry } from '../core/bus';
import { BASE, bin, bitmap, json } from './load';
import { grab, texOf, type Grab } from '../load/tex';
import { NOISE } from './glsl';
import { MIST, MISTC } from './far';
export interface GroundMeta { verts: number; tris: number; R: number; heightStep: number; heightN: number; glow: number; covers: number[][]; /** x y z 颜色 强度 顶替楼的地块名 */ signs: [number, number, number, number, number, number, number, string][]; islands: [number, number][][] }
/** 远处道路遮罩的半宽（米），和 build_far.py 的 FR 一致 */
const FAR = 420;
/** 车站的让位开关，网址带 station=1 才有 */
export type Clear = typeof import('../station/clear') | null;
let H: Int16Array | null = null, HN = 960, HR = 120;
/** 高度表先于其他东西到位，摆放物件要用 */
let hp: Promise<ArrayBuffer> | null = null;
export const loadHeight = () => (hp ??= bin('height.bin').then(b => { H = new Int16Array(b); return b; }));
/** 地面高度（米）。范围外返回 0 */
export function groundY(x: number, z: number): number { if (!H) return 0; const i = Math.floor((x + HR) * 4), j = Math.floor((z + HR) * 4); return i < 0 || j < 0 || i >= HN || j >= HN ? 0 : H[j * HN + i] / 1000; }
/** 高度表做成贴图，给会飞的小东西找落点 */
let hTex: THREE.DataTexture | null = null;
export function heightTexture(): THREE.DataTexture { if (hTex) return hTex; const f = new Float32Array(HN * HN); for (let i = 0; i < f.length; i++) f[i] = H![i] / 1000; hTex = new THREE.DataTexture(f, HN, HN, THREE.RedFormat, THREE.FloatType); hTex.needsUpdate = true; return hTex; }
/** 车灯照在地上的光由灯光模块画；这里只留招牌、店面映在地上的烘焙光 */
function tex(img: Grab, o: { srgb?: boolean; repeat?: boolean; mips?: boolean; aniso?: number } = {}) {
  const t = texOf(img); t.colorSpace = o.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = o.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.flipY = false; t.premultiplyAlpha = false;
  t.generateMipmaps = o.mips !== false; t.minFilter = o.mips === false ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter; t.anisotropy = o.aniso ?? 4; t.needsUpdate = true; return t;
}
type Sh = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string };
/** 借城市材质的光照、反射、贴花，只把"表面长什么样"换成自己的。hook 要给 cR cN cE cAO cSpecAO cPud diffuseColor 赋值 */
function onCity(ctx: Ctx, name: string, pars: string, vert: [string, string], main: string, uni: Record<string, THREE.IUniform>, opt: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const base = ctx.render.cityMaterial('opaque') as THREE.MeshStandardMaterial, m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...opt }); m.name = name; m.customProgramCacheKey = () => 'cityx-' + name;
  m.onBeforeCompile = (q, r) => {
    const s = q as unknown as Sh; s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '/*SURFACE*/'); base.onBeforeCompile(q, r); Object.assign(s.uniforms, uni);
    s.vertexShader = s.vertexShader.replace('void main() {', vert[0] + '\nvoid main() {').replace('#include <project_vertex>', '#include <project_vertex>\n' + vert[1]);
    s.fragmentShader = s.fragmentShader.replace('void main() {', pars + '\nvoid main() {').replace('/*SURFACE*/', `vec3 wP=cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz; vec3 gV=normalize(vNormal), gW=transformNormalByInverseViewMatrix(gV,viewMatrix), Vw=normalize(cameraPosition-wP); float dist=length(vViewPosition); cPud=0.; cPud2=0.; cE=vec3(0.); cMet=0.; cF0=.04; cAO=1.; cSpecAO=1.;\n${main}`);
  };
  return m;
}
const GLOW = /* glsl */`uniform sampler2D uGlow; uniform float uGlowK; vec3 glowAt(vec3 w){ vec3 g=texture(uGlow,w.xz/240.+.5).rgb; return g*g*uGlowK*powerAt(w); }
`;
export async function buildGround(ctx: Ctx, C: Clear = null) {
  const high = ctx.quality.level !== 'low', an = ctx.quality.ultra ? 16 : high ? 6 : 4;
  /* 车站要在这三张图上挖洞，得要位图 */ const get: (u: string) => Promise<Grab> = C ? bitmap : grab; let [buf, hb, meta, mark, field, glow, cover] = await Promise.all([bin('ground.bin'), loadHeight(), json<GroundMeta>(BASE + 'ground.json'), get(BASE + 'mark.png'), get(BASE + 'field.png'), get(BASE + 'glow.png'), grab(BASE + 'cover.png')]);
  void hb; if (C) { [mark, field, glow] = await Promise.all([C.patchMap('mark', mark as ImageBitmap), C.patchMap('field', field as ImageBitmap), C.patchMap('glow', glow as ImageBitmap)]); C.dig(H!); } HN = meta.heightN; HR = meta.R; ctx.destruction.setGround?.({ x0: -HR + meta.heightStep / 2, z0: -HR + meta.heightStep / 2, step: meta.heightStep, nx: HN, nz: HN, y: H!, scale: 0.001 });
  const uni = { uMark: { value: tex(mark, { aniso: an }) }, uField: { value: tex(field) }, uGlow: { value: tex(glow, { mips: false }) }, uGlowK: { value: meta.glow * 13 } };
  const n = meta.verts, nz = new Int8Array(buf, n * 12, n * 4), zone = new Float32Array(n); for (let i = 0; i < n; i++) zone[i] = nz[i * 4 + 3] / 127 * 2; let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, 0, n * 3), 3)); g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(nz, 4), 3, 0, true)); g.setAttribute('zone', new THREE.BufferAttribute(zone, 1)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, n * 16, meta.tris * 3), 1)); g.computeBoundingSphere(); if (C) g = C.hole(g);
  const pars = `
in float vZ; in vec3 vWN; uniform sampler2D uMark,uField;
${NOISE}${GLOW}
#ifdef FARG
${MIST}
#endif
vec2 rot(vec2 p,float a){ float c=cos(a),s=sin(a); return vec2(c*p.x-s*p.y,s*p.x+c*p.y); }
// 屋檐和电线上偶尔滴下来的水：圈圈涟漪
vec2 drips(vec2 p){ vec2 r=vec2(0.); for(int k=0;k<2;k++){ vec2 q=p*(k==0?.9:1.45)+float(k)*17.3, c=floor(q); float h=mHash(c+3.1), T=5.+h*9., t=fract(uNow/T+h)*T; if(t<1.1&&h>.6){ vec2 o=vec2(mHash(c+floor(uNow/T+h)*7.),mHash(c+11.+floor(uNow/T+h)*3.))*.5+.25, d=fract(q)-o; float l=length(d), R=t*.42, u=(l-R)*24.; r+=d/max(l,1e-3)*sin((l-R)*88.)*exp(-u*u)*(1.-t/1.1)*(1.-t/1.1)*.13; } } return r; }
void groundShade(vec3 vW, vec3 gW, float dist, out vec3 oAlb){
  vec2 p=vW.xz, gpx=dFdx(p), gpy=dFdy(p); float gwyx=dFdx(vW.y), gwyy=dFdy(vW.y); vec3 gN, gAlb; float gRo, bord=smoothstep(104.,119.,max(abs(p.x),abs(p.y))), pn=texture(tNoise,p*.0113).r*.6+texture(tNoise,p*.047+.3).g*.4;
#ifdef FARG
  vec3 fm=texture(uFarM,p/${(FAR * 2).toFixed(1)}+.5).rgb, mk=vec3(0.), fd=vec3(.5); vec2 fl=max(abs(p.x),abs(p.y))<299.?textureGrad(uFarL,p/600.+.5,gpx/600.,gpy/600.).rg:vec2(0.); float kd=(fm.r-.5)*12.8;
#else
  vec2 guv=p/240.+.5; vec3 mk=texture(uMark,guv).rgb, fd=mix(texture(uField,guv).rgb,vec3(.5),vec3(0.,bord,bord));
#endif
  vec3 sd=(mk-.5)*.8; float fw=max(length(fwidth(p))*.7,.004); vec4 t1=texture(tNoise,p*.037),t2=texture(tNoise,p*.23+.37); float n1=clamp((t1.r-.5)*1.5+.5,0.,1.),n2=clamp((t2.g-.5)*1.6+.5,0.,1.),n3=clamp((texture(tNoise,p*1.13).r-.5)*1.5+.5,0.,1.); vec2 nrm; float rough; vec3 alb; float mm=mix((fd.r*255.-128.)*.2,(pn-.60)*34.,bord);
  
#ifdef FARG
  float zk=kd>0.?0.:2., wetK=uWet; if(fm.g<.5) zk=3.;
#else
  float zk=vZ, wetK=uWet;
#endif
  if(zk<.5){ // —— 车道
    vec2 u1=p/2.5, u2=rot(p,1.1)/3.7+.37; float bl=smoothstep(.40,.60,(t1.g*.5+t2.r*.5)); vec2 gx=gpx/2.5,gy=gpy/2.5; vec4 a=vec4(0.); vec2 nn=vec2(0.); // 两份错位的贴图互相打散，只在交界处才两份都采
    if(bl<1.){ a=textureGrad(tAlb,vec3(u1,13.),gx,gy)*(1.-bl); nn=textureGrad(tNrm,vec3(u1,13.),gx,gy).rg*(1.-bl); }
    if(bl>0.){ vec2 hx=rot(gx,1.1)*.676,hy=rot(gy,1.1)*.676; a+=textureGrad(tAlb,vec3(u2,13.),hx,hy)*bl; nn+=textureGrad(tNrm,vec3(u2,13.),hx,hy).rg*bl; }
    vec3 c=a.rgb,mm3=vec3(nn,a.a); nrm=mm3.xy*2.-1.; float agg=dot(c,vec3(.33));
    float wear=(fd.g-.5)*2., tone=(fd.b-.5)*2.; float gr=dot(c,vec3(.333)); c=max(c+(gr-.083)*.75,vec3(.012)); nrm*=1.35; alb=c*.62*(1.+tone*.5+wear*.18+min(wear,0.)*.55+(n1-.5)*.34); alb=mix(alb,alb*vec3(.8,.83,.92),.35);
    float seam=1.-smoothstep(.006,.016+fw,abs(sd.b)+n3*.008); alb*=1.-seam*.34*n2*step(-.39,sd.b); nrm*=1.-.35*clamp(wear,0.,1.);
    // 裂缝：细而断续
    if(dist<30.){ float cr=abs(mNoise(p*.8+n3*.12)-.5); cr=(1.-smoothstep(.0,.007+fw*.12,cr))*smoothstep(.55,.72,t1.g)*(1.-smoothstep(8.,30.,dist)); alb*=1.-cr*.6; }
    // 灌缝的沥青胶：蜿蜒的亮黑条；停车处滴的油
    float tar=0.; if(dist<45.){ float tm=smoothstep(.56,.66,textureGrad(tNoise,p*.0091+.61,gpx*.0091,gpy*.0091).r); if(tm>0.){ float tl=min(abs(mNoise(p*.27+n3*.05)-.5),abs(mNoise(p*.27+37.)-.47)); tar=(1.-smoothstep(.006,.011+fw*.25,tl))*tm*(1.-smoothstep(25.,45.,dist)); alb=mix(alb,vec3(.012),tar*.85); nrm*=1.-tar*.8; } }
    if(dist<22.){ vec2 oc=floor(p*1.7), of=fract(p*1.7)-.5; float oh=mHash(oc+71.); if(oh>.93){ float od=length(of-(vec2(mHash(oc+5.),mHash(oc+8.))-.5)*.5)/(.10+.16*fract(oh*31.)); alb*=1.-.55*smoothstep(1.,.55,od+n3*.4)*(1.-smoothstep(14.,22.,dist)); } }
    rough=mix(.5,.62,mm3.z); rough-=wear*.1; rough=mix(rough,.24,tar); rough-=clamp(-wear,0.,1.)*.12;
    // 标线：热熔漆有厚度，车辙里磨掉一些，露出骨料
    float aa=fw*.75+.004; float w=smoothstep(-aa,aa,sd.r), ye=smoothstep(-aa,aa,sd.g);
#ifdef FARG
    w=fl.r; ye=fl.g;
#endif
    float ag=(agg-.083)/.037; float er=smoothstep(-.3,.3,ag*.45+1.55-clamp(wear,0.,1.)*2.-smoothstep(.45,.9,n2)*1.5-n1*.7); float age=mix(1.,er,mix(.92,.6,smoothstep(6.,40.,dist)));
    vec3 paint=mix(vec3(.60,.60,.575),vec3(.56,.31,.05),ye); paint*=.8+.16*n1-.2*n3-clamp(wear,0.,1.)*.2+.05*ag; paint*=1.+min(wear,0.)*.95; paint*=mix(1.,.72,smoothstep(.5,.85,t1.b)); float pt=max(w,ye)*age; alb=mix(alb,paint,pt); rough=mix(rough,.36,pt); nrm=mix(nrm,nrm*.45,pt);
    // 街渠：靠路沿半米是浇筑混凝土，颜色浅一点

#ifdef FARG
    float gut=smoothstep(.7,.4,kd);
#else
    float gut=smoothstep(-.0215,-.0235,vW.y);
#endif
    alb=mix(alb,vec3(.17,.168,.16)*(.75+.5*n2)*(.8+.4*agg*3.),gut*.55);
  } else if(zk<1.5){ // —— 路沿石：一米一块
    vec3 an=abs(vWN); bool top=an.y>.6; vec2 q=top?p:vec2(p.x+p.y,vW.y), qx=top?gpx:vec2(gpx.x+gpx.y,gwyx), qy=top?gpy:vec2(gpy.x+gpy.y,gwyy); vec4 a1=textureGrad(tAlb,vec3(q,16.),qx,qy); vec3 c=a1.rgb,mm3=vec3(textureGrad(tNrm,vec3(q,16.),qx,qy).rg,a1.a); nrm=(mm3.xy*2.-1.)*.5; alb=c*.62*(.75+.5*n2); rough=mix(.45,.6,mm3.z); float base=smoothstep(.08,-.03,vW.y); alb*=1.-.5*base; mm=-9.; alb*=.9+.2*step(.5,fract((p.x+p.y)*.5));
  } else { // —— 人行道
    vec2 q=p/2., qx=gpx*.5, qy=gpy*.5; vec4 a1=textureGrad(tAlb,vec3(q,15.),qx,qy); vec3 c=a1.rgb,mm3=vec3(textureGrad(tNrm,vec3(q,15.),qx,qy).rg,a1.a); nrm=mm3.xy*2.-1.; vec2 br=floor(p*2.); alb=c*.47*mix(vec3(.93,.9,.84),vec3(1.02,1.,.98),mHash(br))*(.72+.5*n1+.14*(n2-.5)); { float fo=clamp(-(fd.g-.5)*2.,0.,1.); alb*=1.-.75*fo*(.7+.5*n3); } rough=mix(.42,.66,mm3.z);
    // 开挖过又补上的一片：砖新旧不一；个别碎角；砖缝里的青苔和水泥灰
    if(dist<48.){ float fd2=1.-smoothstep(30.,48.,dist); vec2 rc=floor(p/vec2(5.5,4.)+.31), rf=p-(rc+.5-.31)*vec2(5.5,4.); float rh=mHash(rc+17.); if(rh>.70){ vec2 hs=vec2(.5+fract(rh*13.)*1.5,.4+fract(rh*29.)*1.1); hs=floor(hs*2.)*.5; vec2 rq=abs(rf-floor(rf*0.)); float in_=step(rq.x,hs.x)*step(rq.y,hs.y); alb=mix(alb,alb*(rh>.86?vec3(1.32,1.29,1.22):vec3(.70,.70,.73)),in_*.8*fd2); }
     float jn=smoothstep(.55,.25,mm3.z)*smoothstep(.45,.7,n1); alb=mix(alb,vec3(.045,.055,.025)*(.6+n3),jn*.5*fd2); float st=smoothstep(.60,.74,textureGrad(tNoise,p*.31+.17,gpx*.31,gpy*.31).r)*smoothstep(.45,.65,n2); alb*=1.-.38*st*fd2; rough+=.08*st; }
    // 口香糖印
    vec2 gq=p*2.3,gc=floor(gq); float gh=mHash(gc+9.); float gu=smoothstep(.09,.05,length(fract(gq)-.5-(vec2(mHash(gc),mHash(gc+4.))-.5)*.6)*(1.+gh))*step(.72,gh); alb*=1.-gu*.42;
    // 导盲砖：0.3 米一块，警示砖圆点，引导砖条
    float aa=fw*.7+.003, tk=smoothstep(-aa,aa,sd.g); if(tk>.001){ float warn=smoothstep(-aa,aa,sd.b); vec2 t=p/.3,f=fract(t),e=min(f,1.-f); float jt=smoothstep(.0,.02+fw*2.,min(e.x,e.y)); vec2 d5=fract(f*5.)-.5; float dome=smoothstep(.36,.2,length(d5)); float bar=smoothstep(.34,.2,abs(fract((abs(vWN.x)>2.?t.x:t.y)*4.)-.5)); float hgt=mix(bar,dome,warn); float lod=1.-smoothstep(.02,.07,fw);
      vec3 yel=vec3(.52,.335,.035)*(.62+.5*n2-.1*n3)*mix(.86,1.,mHash(floor(t)))*mix(1.,.9+.22*hgt,lod); alb=mix(alb,yel*mix(.55,1.,jt),tk); nrm=mix(nrm,mix(vec2(0.),d5*dome*2.2,warn*lod),tk); rough=mix(rough,.46,tk); mm-=tk*.5; }
  }
#ifdef FARG
  if(zk>2.5) alb=mix(vec3(.05,.052,.055),vec3(.11,.108,.10),n1)*(.7+.5*n2); // 地块里面：停车场、后院
  { float ke=smoothstep(.2+fw,.08,abs(kd+.08)); alb=mix(alb,vec3(.15,.148,.14),ke*step(.5,fm.g)*.8); }
#endif
  // 贴花（焦痕、裂缝、霜、积灰）先改表面，再按剩下的湿度走
  vec3 nb=normalize(vec3(vWN.x+nrm.x*.85,vWN.y,vWN.z+(zk>.5&&zk<1.5?0.:-nrm.y*.85))); float dw=1.; vec3 em=vec3(0.); vec3 n0=nb; if(uPass<.5) decals(vW,gW,dist*.0011,alb,rough,nb,dw,em); cE=em;
  // —— 湿度：整体潮，低洼处积水
  float rim=smoothstep(-3.2,-.1,mm+(n3-.5)*1.4), pud=smoothstep(-.12,.3,mm+(n3-.5)*.7+(n2-.5)*1.1); float damp=clamp((zk<.5?.8:.66)+.34*rim+(n1-.5)*.4,0.,1.)*wetK*dw; pud=max(pud*wetK*dw,cPud2)*step(.7,vWN.y);
  float film=smoothstep(.3,.75,n1*.55+n2*.3+rim*.35)*dw; alb*=mix(1.,.46,damp); rough=mix(rough,mix(.24,.115,film),damp*.94); nb=normalize(mix(nb,normalize(vWN*.6+n0*.4),damp*(.34+.36*film)*dw));
  vec2 rp=vec2(0.); if(pud>.02&&dist<34.){ rp=drips(p)*(1.-smoothstep(16.,34.,dist)); rp+=(vec2(mNoise(p*7.+uNow*.7),mNoise(p*7.+40.-uNow*.6))-.5)*.012; }
  vec3 np=normalize(vec3(rp.x,1.,rp.y)); gN=normalize(mix(nb,np,pud)); gRo=mix(rough,.03,pud); gAlb=mix(alb,alb*.55+vec3(.004,.0045,.004),pud);
  // 远处法线细节滤掉，补成粗糙度，防闪烁
  float lf=smoothstep(12.,70.,dist); gN=normalize(mix(gN,mix(vWN,np,pud),lf*.75)); gRo=clamp(gRo+lf*.05*(1.-pud),.028,1.);
  cPud=pud; cR=gRo; cN=normalize((viewMatrix*vec4(gN,0.)).xyz); oAlb=gAlb; 
#ifdef FARG
  cE+=gAlb*vec3(1.,.77,.50)*fm.b*fm.b*5.5*powerAt(vW); cF0=.04;
#else
  cE+=gAlb*glowAt(vW);
#endif
 }`;
  const m = onCity(ctx, 'ground', pars, ['in float zone; out float vZ; out vec3 vWN;', 'vZ=zone; vWN=normal;'], 'groundShade(wP,gW,dist,diffuseColor.rgb);', uni, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 60 } /* 人行道一直铺到楼底下，和一层的地板同高：让地板压在上面，不然屋里的地面一片片闪成湿路面 */);
  const mesh = new THREE.Group(); mesh.name = 'ground'; for (const t of tiles(g, 1000)) { const q = new THREE.Mesh(t, m); q.name = 'ground'; q.receiveShadow = true; q.matrixAutoUpdate = false; q.userData.reflect = false; q.renderOrder = 3; mesh.add(q); } ctx.render.scene.add(mesh);
  const farTris = await buildFarGround(ctx, pars, uni);
  // —— 井盖、雨水篦：贴在路面上的薄片，共用光照函数
  const cv = [...meta.covers, ...moreCovers(meta.covers)].filter(q => !C?.indoor(q[0], q[1])), pos: number[] = [], uv: number[] = [], ix: number[] = [], cy: number[] = [];
  for (const [x, z, yaw, k, a, b] of cv) { const o = pos.length / 3, c = Math.cos(yaw), s = Math.sin(yaw), y = Math.max(...[[0, 0], [a, 0], [-a, 0], [0, b], [0, -b]].map(([p, q]) => groundY(x + p * 0.8, z + q * 0.8))) + 0.007; for (const [i, j] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) { const lx = i * a, lz = j * b; pos.push(x + lx * c + lz * s, y, z - lx * s + lz * c); uv.push(((k % 2) + (i * 0.49 + 0.5)) / 2, (Math.floor(k / 2) + (j * 0.49 + 0.5)) / 2); cy.push(yaw); } ix.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cg.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); cg.setAttribute('cuv', new THREE.Float32BufferAttribute(uv, 2)); cg.setAttribute('cyaw', new THREE.Float32BufferAttribute(cy, 1)); cg.setIndex(ix);
  const cm = onCity(ctx, 'covers', `in vec2 vCu; in float vYw; uniform sampler2D uCov;${GLOW}`, ['in vec2 cuv; in float cyaw; out vec2 vCu; out float vYw;', 'vCu=cuv; vYw=cyaw;'],
    'vec4 cv=texture(uCov,vCu); if(cv.a<.5) discard; diffuseColor.rgb=vec3(.20,.185,.17)*cv.b*(.6+.6*texture(tNoise,wP.xz*.8).r); cMet=.55; cR=mix(.30,.5,cv.b); vec2 cn=(cv.xy*2.-1.)*.8; float cc=cos(vYw),cs=sin(vYw); vec3 nw=normalize(vec3(cn.x*cc+cn.y*cs,1.,-cn.x*cs+cn.y*cc)); float dw=1.; vec3 em=vec3(0.); if(uPass<.5) decals(wP,gW,dist*.0011,diffuseColor.rgb,cR,nw,dw,em); cN=normalize((viewMatrix*vec4(nw,0.)).xyz); cE=em+diffuseColor.rgb*glowAt(wP);',
    { uCov: { value: tex(cover, { aniso: an }) }, uGlow: uni.uGlow, uGlowK: uni.uGlowK }, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -90 });
  const cmesh = new THREE.Mesh(cg, cm); cmesh.name = 'covers'; cmesh.receiveShadow = true; cmesh.matrixAutoUpdate = false; cmesh.userData.reflect = false; cmesh.renderOrder = 4; ctx.render.scene.add(cmesh);
  return { mesh, meta, tris: meta.tris + cv.length * 2 + farTris };
}
/** 路面上还有数不清的小盖子：水阀、煤气阀、电缆手孔。撒在平地上，不压路沿、不挨着大井盖 */
function moreCovers(have: number[][]): number[][] {
  const r = mulberry(33), out: number[][] = []; let n = 0; while (out.length < 230 && n++ < 6000) {
    const x = (r() - 0.5) * 150, z = (r() - 0.5) * 130, y = groundY(x, z), k = r(), walk = y > 0.12, a = walk ? (k < 0.45 ? 0.1 : k < 0.7 ? 0.16 : k < 0.9 ? 0.24 : 0.36) : k < 0.5 ? 0.11 : k < 0.78 ? 0.17 : 0.33, e = a + 0.12; if ([[-e, 0], [e, 0], [0, -e], [0, e]].some(([p, q]) => Math.abs(groundY(x + p, z + q) - y) > 0.012)) continue; if ([...have, ...out].some(c => Math.hypot(c[0] - x, c[1] - z) < 0.5 + a + c[4])) continue;
    const t = walk && k > 0.7 ? 2 : r() < 0.5 ? 0 : 1; out.push([x, z, walk ? Math.floor(r() * 4) * 1.5708 + 0.05 : r() * 6.28, t, a, t === 2 && r() < 0.4 ? a * 1.6 : a]); if (r() < 0.35 && a < 0.2) { const u = r() * 6.28; out.push([x + Math.cos(u) * 0.55, z + Math.sin(u) * 0.55, r() * 6, 1, a, a]); }
  } return out;
}
/** 按平面格把三角形分开，顶点共用，看不见的格子能剔掉 */
function tiles(g: THREE.BufferGeometry, size: number): THREE.BufferGeometry[] {
  const ix = g.index!.array, P = g.getAttribute('position').array, B = new Map<number, number[]>(), S = (v: number) => Math.floor(v / size) + 8;
  for (let i = 0; i < ix.length; i += 3) { const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3, k = S((P[a] + P[b] + P[c]) / 3) * 32 + S((P[a + 2] + P[b + 2] + P[c + 2]) / 3); (B.get(k) ?? B.set(k, []).get(k)!).push(ix[i], ix[i + 1], ix[i + 2]); }
  return [...B.values()].map(l => { const t = new THREE.BufferGeometry(), box = new THREE.Box3(), v = new THREE.Vector3(); for (const [n, a] of Object.entries(g.attributes)) t.setAttribute(n, a); t.setIndex(new THREE.BufferAttribute(new Uint32Array(l), 1)); for (const i of l) box.expandByPoint(v.fromArray(P as unknown as number[], i * 3)); t.boundingBox = box; t.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); return t; });
}
/** 路口网格以外到地平线的地面：同一套湿路面，路形和标线来自 PLATEAU 道路遮罩，坡度是真实地形 */
async function buildFarGround(ctx: Ctx, pars: string, uni: Record<string, THREE.IUniform>): Promise<number> {
  const [buf, info, mask, line] = await Promise.all([bin('farground.bin'), json<{ ground: { verts: number; tris: number } }>(BASE + 'far.json'), grab(BASE + 'farmask.png'), grab(BASE + 'farline.png', true)]);
  const n = info.ground.verts, t = info.ground.tris, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, 0, n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(buf, n * 12, n * 3), 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, n * 24, t * 3), 1)); g.computeBoundingSphere();
  const lt = tex(line, { aniso: 8 }); lt.format = THREE.RGFormat;
  const m = onCity(ctx, 'farground', pars.replace('uniform sampler2D uMark', 'uniform sampler2D uFarM,uFarL,uMark'), ['out float vZ; out vec3 vWN;', 'vZ=0.; vWN=normal;'], 'groundShade(wP,gW,dist,diffuseColor.rgb);', { ...uni, uFarM: { value: tex(mask, { aniso: 4 }) }, uFarL: { value: lt } }); m.defines = { ...m.defines, FARG: 1 };
  // 平面反射只在路口高度上成立，坡起来以后慢慢换成环境反射
  const inner = m.onBeforeCompile; m.onBeforeCompile = (q, r) => { inner(q, r); q.fragmentShader = q.fragmentShader.replace('cRef=pr.a*', 'cRef=(1.-smoothstep(.12,.45,abs(wP.y)))*pr.a*').replace('if(uPass>.5) gl_FragColor.a=', `{ float mi=cityMist(wP,distance(wP,cameraPosition),uNow); gl_FragColor.rgb=mix(gl_FragColor.rgb,${MISTC}*exp(-max(wP.y,0.)/20.)*powerAt(wP),mi); }\n if(uPass>.5) gl_FragColor.a=`); };
  const mesh = new THREE.Mesh(g, m); mesh.name = 'farground'; mesh.matrixAutoUpdate = false; mesh.userData.reflect = false; mesh.renderOrder = 6; ctx.render.scene.add(mesh); return t;
}
