// 地面：真实路沿网格 + 世界坐标材质（湿沥青、铺砖、路沿石、标线、导盲砖、积水、路灯在湿地上的高光）
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { BASE, bin, bitmap, json } from './load';
import { powerGLSL, powerUniforms } from './power';
import { mistGLSL } from './far';
export interface GroundMeta { verts: number; tris: number; R: number; heightStep: number; heightN: number; glow: number; covers: number[][]; islands: [number, number][][] }
let H: Int16Array | null = null, HN = 960, HR = 120;
/** 地面高度（米）。范围外返回 0 */
export function groundY(x: number, z: number): number { if (!H) return 0; const i = Math.floor((x + HR) * 4), j = Math.floor((z + HR) * 4); return i < 0 || j < 0 || i >= HN || j >= HN ? 0 : H[j * HN + i] / 1000; }
export const LAMPS = 16;
export const groundUniforms = {
  uLamp: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4(0, -100, 0, 0)) }, uLampC: { value: Array.from({ length: LAMPS }, () => new THREE.Color(0, 0, 0)) },
  /** 车灯：xz 位置、yaw、强度 */
  uCar: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
  uGlowK: { value: 1 }, uGlow: { value: null as THREE.Texture | null }, uWet: { value: 1 },
};
function tex(img: TexImageSource & { width: number; height: number }, o: { srgb?: boolean; repeat?: boolean; mips?: boolean; aniso?: number } = {}) {
  const t = new THREE.Texture(img as ImageBitmap); t.colorSpace = o.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = o.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.flipY = false; t.premultiplyAlpha = false;
  t.generateMipmaps = o.mips !== false; t.minFilter = o.mips === false ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter; t.anisotropy = o.aniso ?? 4; t.needsUpdate = true; return t;
}
/** 左右拼的材质图拆成两张可平铺的 */
async function pair(name: string, aniso: number): Promise<[THREE.Texture, THREE.Texture]> {
  const b = await bitmap(`${import.meta.env.BASE_URL}assets/mat/${name}.avif`), h = b.height, [l, r] = await Promise.all([createImageBitmap(b, 0, 0, h, h, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), createImageBitmap(b, h, 0, h, h, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })]);
  b.close(); return [tex(l, { srgb: true, repeat: true, aniso }), tex(r, { repeat: true, aniso })];
}
const COMMON = /* glsl */`
${powerGLSL}${mistGLSL}
uniform vec4 uLamp[${LAMPS}]; uniform vec3 uLampC[${LAMPS}]; uniform vec4 uCar[6]; uniform sampler2D uGlow; uniform float uGlowK;
// 路灯和车灯：漫反射 + 湿面拉长的高光
void streetLights(vec3 w, vec3 n, vec3 v, float ro, float f0, vec3 alb, inout vec3 outc){
  float pw=cityPower(w.xz); vec2 guv=w.xz/240.+.5; vec3 g=texture2D(uGlow,guv).rgb; outc+=alb*g*g*uGlowK*3.4*pw;
  float a=ro*ro, a2=max(a*a,2e-4);
  for(int i=0;i<${LAMPS};i++){ vec4 L=uLamp[i]; if(L.w<=0.) continue; vec3 l=L.xyz-w; float d2=dot(l,l); if(d2>2600.) continue; float d=sqrt(d2); l/=d; float nl=max(dot(n,l),0.); float fall=max(1.-d2/2600.,0.); fall*=fall; float down=smoothstep(.02,.5,l.y);
    vec3 e=uLampC[i]*L.w*fall/d2*pw; vec3 h=normalize(l+v); float nh=max(dot(n,h),0.), q=nh*nh*(a2-1.)+1.; float D=a2/(3.14159*q*q); float F=f0+(1.-f0)*pow(1.-max(dot(l,h),0.),5.);
    outc+=e*nl*(alb*.318*down+min(D*F*.25/max(max(dot(n,v),.12)*max(nl,.12),.04),60.)*.5); }
  for(int i=0;i<6;i++){ vec4 c=uCar[i]; if(c.w<=0.) continue; vec2 d=w.xz-c.xy, f=vec2(sin(c.z),cos(c.z)); float x=dot(d,f), y=dot(d,vec2(-f.y,f.x)); if(x<.1||x>28.) continue; float wd=.75+x*.24; float b=exp(-pow(abs(y)/wd,2.6)*1.4)*smoothstep(.1,2.4,x)*exp(-x*.13); outc+=alb*vec3(1.,.93,.82)*b*c.w*1.6; }
}`;
export async function buildGround(ctx: Ctx) {
  const high = ctx.quality.level !== 'low', an = high ? 8 : 4;
  const [buf, hb, meta, mark, field, glow, cover, A, B, C] = await Promise.all([bin('ground.bin'), bin('height.bin'), json<GroundMeta>(BASE + 'ground.json'), bitmap(BASE + 'mark.png'), bitmap(BASE + 'field.png'), bitmap(BASE + 'glow.png'), bitmap(BASE + 'cover.png'), pair('asphalt', an), pair('paving', an), pair('kerb_granite', an)]);
  H = new Int16Array(hb); HN = meta.heightN; HR = meta.R; ctx.destruction.setGround?.({ x0: -HR + meta.heightStep / 2, z0: -HR + meta.heightStep / 2, step: meta.heightStep, nx: HN, nz: HN, y: H, scale: 0.001 });
  groundUniforms.uGlow.value = tex(glow, { mips: false }); groundUniforms.uGlowK.value = meta.glow;
  const n = meta.verts, g = new THREE.BufferGeometry(), nz = new Int8Array(buf, n * 12, n * 4), zone = new Float32Array(n); for (let i = 0; i < n; i++) zone[i] = nz[i * 4 + 3] / 127 * 2;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, 0, n * 3), 3)); g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(nz, 4), 3, 0, true)); g.setAttribute('zone', new THREE.BufferAttribute(zone, 1)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, n * 16, meta.tris * 3), 1)); g.computeBoundingSphere();
  const uni = { ...powerUniforms, ...groundUniforms, uMark: { value: tex(mark, { aniso: an }) }, uField: { value: tex(field) }, aC: { value: A[0] }, aN: { value: A[1] }, pC: { value: B[0] }, pN: { value: B[1] }, kC: { value: C[0] }, kN: { value: C[1] } };
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 }); m.name = 'ground';
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uni);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float zone; varying float vZ; varying vec3 vW; varying vec3 vWN;').replace('#include <project_vertex>', '#include <project_vertex>\nvZ=zone; vW=(modelMatrix*vec4(transformed,1.)).xyz; vWN=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying float vZ; varying vec3 vW; varying vec3 vWN; uniform sampler2D uMark,uField,aC,aN,pC,pN,kC,kN; uniform float uWet;
${COMMON}
vec3 gAlb,gN,gEm; float gRo;
vec2 rot(vec2 p,float a){ float c=cos(a),s=sin(a); return vec2(c*p.x-s*p.y,s*p.x+c*p.y); }
// 屋檐和电线上偶尔滴下来的水：圈圈涟漪
vec2 drips(vec2 p){ vec2 r=vec2(0.); for(int k=0;k<2;k++){ vec2 q=p*(k==0?.9:1.45)+float(k)*17.3, c=floor(q); float h=mHash(c+3.1), T=2.6+h*7., t=fract(uNow/T+h)*T; if(t<1.1&&h>.35){ vec2 o=vec2(mHash(c+floor(uNow/T+h)*7.),mHash(c+11.+floor(uNow/T+h)*3.))*.5+.25, d=fract(q)-o; float l=length(d), R=t*.42; r+=d/max(l,1e-3)*sin((l-R)*62.)*exp(-pow((l-R)*13.,2.))*(1.-t/1.1)*.34; } } return r; }
void groundShade(){
  vec2 p=vW.xz, guv=p/240.+.5; float dist=distance(vW,cameraPosition); vec3 mk=texture2D(uMark,guv).rgb, fd=texture2D(uField,guv).rgb; vec3 T=normalize(cross(vec3(0,0,1),vWN)+1e-5);
  vec3 sd=(mk-.5)*.8; float fw=max(length(fwidth(p))*.7,.004); float n1=mNoise(p*.21),n2=mNoise(p*1.3+5.),n3=mNoise(p*6.5); vec2 nrm; float rough; vec3 alb; float mm=(fd.r*255.-128.)*.2;
  float zk=vZ; float wetK=uWet;
  if(zk<.5){ // —— 车道
    vec2 u1=p/2.5, u2=rot(p,1.1)/3.7+.37; vec3 c1=texture2D(aC,u1).rgb,c2=texture2D(aC,u2).rgb,m1=texture2D(aN,u1).rgb,m2=texture2D(aN,u2).rgb; float bl=smoothstep(.35,.65,mNoise(p*.45+2.)); vec3 c=mix(c1,c2,bl),mm3=mix(m1,m2,bl); nrm=mm3.xy*2.-1.; float agg=dot(c,vec3(.33));
    float wear=(fd.g-.5)*2., tone=(fd.b-.5)*2.; alb=c*.62*(1.+tone*.42+wear*.16+(n1-.5)*.3); alb=mix(alb,alb*vec3(.8,.83,.92),.35);
    float seam=1.-smoothstep(.012,.03+fw,abs(sd.b)); alb*=1.-seam*.55*step(-.39,sd.b); nrm*=1.-.35*clamp(wear,0.,1.);
    // 裂缝：细而断续
    float cr=abs(mNoise(p*.8+n3*.12)-.5); cr=(1.-smoothstep(.0,.007+fw*.12,cr))*smoothstep(.55,.75,mNoise(p*.13+31.))*(1.-smoothstep(8.,30.,dist)); alb*=1.-cr*.6;
    rough=mix(.5,.62,mm3.z); rough-=wear*.1; rough-=clamp(-wear,0.,1.)*.12;
    // 标线：热熔漆有厚度，车辙里磨掉一些，露出骨料
    float aa=fw*.75+.004; float w=smoothstep(-aa,aa,sd.r), ye=smoothstep(-aa,aa,sd.g); float ag=(agg-.083)/.037; float er=smoothstep(-.3,.3,ag*.42+1.75-clamp(wear,0.,1.)*1.9-smoothstep(.45,.95,n2)*1.5-n1*.7); float age=mix(1.,er,mix(.92,.6,smoothstep(6.,40.,dist)));
    vec3 paint=mix(vec3(.60,.60,.575),vec3(.56,.31,.05),ye); paint*=.86+.12*n1-.1*n3-clamp(wear,0.,1.)*.14+.05*ag; float pt=max(w,ye)*age; alb=mix(alb,paint,pt); rough=mix(rough,.36,pt); nrm=mix(nrm,nrm*.45,pt);
    // 街渠：靠路沿半米是浇筑混凝土，颜色浅一点
    float gut=smoothstep(-.0215,-.0235,vW.y); alb=mix(alb,vec3(.17,.168,.16)*(.75+.5*n2)*(.8+.4*agg*3.),gut*.55);
  } else if(zk<1.5){ // —— 路沿石：一米一块
    vec3 an=abs(vWN); vec2 q=an.y>.6?p:vec2(p.x+p.y,vW.y*1.); vec3 c=texture2D(kC,q).rgb,mm3=texture2D(kN,q).rgb; nrm=(mm3.xy*2.-1.)*.5; alb=c*.62*(.75+.5*n2); rough=mix(.45,.6,mm3.z); float base=smoothstep(.08,-.03,vW.y); alb*=1.-.5*base; mm=-9.; alb*=.9+.2*step(.5,fract((p.x+p.y)*.5));
  } else { // —— 人行道
    vec2 q=p/2.; vec3 c=texture2D(pC,q).rgb,mm3=texture2D(pN,q).rgb; nrm=mm3.xy*2.-1.; vec2 br=floor(p*2.); alb=c*.47*mix(vec3(.93,.9,.84),vec3(1.02,1.,.98),mHash(br))*(.72+.5*n1+.14*(n2-.5)); rough=mix(.42,.66,mm3.z);
    // 口香糖印
    vec2 gq=p*2.3,gc=floor(gq); float gh=mHash(gc+9.); float gu=smoothstep(.09,.05,length(fract(gq)-.5-(vec2(mHash(gc),mHash(gc+4.))-.5)*.6)*(1.+gh))*step(.72,gh); alb*=1.-gu*.42;
    // 导盲砖：0.3 米一块，警示砖圆点，引导砖条
    float aa=fw*.7+.003, tk=smoothstep(-aa,aa,sd.g); if(tk>.001){ float warn=smoothstep(-aa,aa,sd.b); vec2 t=p/.3,f=fract(t),e=min(f,1.-f); float jt=smoothstep(.0,.02+fw*2.,min(e.x,e.y)); vec2 d5=fract(f*5.)-.5; float dome=smoothstep(.36,.2,length(d5)); vec2 dg=vec2(dFdx(sd.g),dFdy(sd.g)); float bar=smoothstep(.34,.2,abs(fract((abs(vWN.x)>2.?t.x:t.y)*4.)-.5)); float hgt=mix(bar,dome,warn); float lod=1.-smoothstep(.02,.07,fw);
      vec3 yel=vec3(.52,.335,.035)*(.62+.5*n2-.1*n3)*mix(.86,1.,mHash(floor(t)))*mix(1.,.9+.22*hgt,lod); alb=mix(alb,yel*mix(.55,1.,jt),tk); nrm=mix(nrm,mix(vec2(0.),d5*dome*2.2,warn*lod),tk); rough=mix(rough,.46,tk); mm-=tk*.5; }
  }
  // —— 湿度：整体潮，低洼处积水
  float rim=smoothstep(-3.2,-.1,mm+(n3-.5)*1.4), pud=smoothstep(-.12,.3,mm+(n3-.5)*.7+(n2-.5)*1.1); float damp=clamp(.5+.5*rim+(n1-.5)*.35,0.,1.)*wetK; pud*=wetK*step(.7,vWN.y);
  alb*=mix(1.,.5,damp); rough=mix(rough,zk<.5?.27:.24,damp*.75);
  vec3 N=normalize(vWN); vec2 sl=nrm*mix(.85,.45,damp); vec3 nb=normalize(vec3(N.x+sl.x,N.y,N.z+(zk>.5&&zk<1.5?0.:-sl.y)));
  vec2 rp=vec2(0.); if(pud>.02&&dist<34.){ rp=drips(p)*(1.-smoothstep(16.,34.,dist)); rp+=(vec2(mNoise(p*7.+uNow*.7),mNoise(p*7.+40.-uNow*.6))-.5)*.012; }
  vec3 np=normalize(vec3(rp.x,1.,rp.y)); gN=normalize(mix(nb,np,pud)); gRo=mix(rough,.035,pud); gAlb=mix(alb,alb*.55+vec3(.004,.0045,.004),pud);
  // 远处法线细节滤掉，补成粗糙度，防闪烁
  float lf=smoothstep(12.,70.,dist); gN=normalize(mix(gN,mix(N,np,pud),lf*.75)); gRo=clamp(gRo+lf*.05*(1.-pud),.03,1.);
  gEm=vec3(0.); streetLights(vW,gN,normalize(cameraPosition-vW),max(gRo,.05),.03,gAlb,gEm); }`)
      .replace('#include <color_fragment>', 'groundShade(); diffuseColor.rgb=gAlb;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRo;')
      .replace('#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(gN,0.)).xyz);').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=gEm;');
  };
  const mesh = new THREE.Mesh(g, m); mesh.name = 'ground'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; ctx.render.scene.add(mesh);
  // —— 井盖、雨水篦：贴在路面上的薄片，共用光照函数
  const cv = meta.covers, pos: number[] = [], uv: number[] = [], ix: number[] = [], cy: number[] = [];
  for (const [x, z, yaw, k, a, b] of cv) { const o = pos.length / 3, c = Math.cos(yaw), s = Math.sin(yaw), y = groundY(x, z) + 0.006; for (const [i, j] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) { const lx = i * a, lz = j * b; pos.push(x + lx * c + lz * s, y, z - lx * s + lz * c); uv.push(((k % 2) + (i * 0.49 + 0.5)) / 2, (Math.floor(k / 2) + (j * 0.49 + 0.5)) / 2); cy.push(yaw); } ix.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cg.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); cg.setAttribute('cuv', new THREE.Float32BufferAttribute(uv, 2)); cg.setAttribute('cyaw', new THREE.Float32BufferAttribute(cy, 1)); cg.setIndex(ix);
  const cm = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, alphaTest: 0.5 }); cm.name = 'covers'; const cu = { ...powerUniforms, ...groundUniforms, uCov: { value: tex(cover, { aniso: an }) } };
  cm.onBeforeCompile = s => {
    Object.assign(s.uniforms, cu); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 cuv; attribute float cyaw; varying vec2 vC; varying float vY; varying vec3 vW;').replace('#include <project_vertex>', '#include <project_vertex>\nvC=cuv; vY=cyaw; vW=transformed;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vC; varying float vY; varying vec3 vW; uniform sampler2D uCov; vec3 gN;\n${COMMON}`)
      .replace('#include <color_fragment>', 'vec4 cv=texture2D(uCov,vC); diffuseColor=vec4(vec3(.26,.24,.22)*cv.b*(.6+.6*mNoise(vW.xz*5.)),cv.a); vec2 cn=(cv.xy*2.-1.)*.8; float cc=cos(vY),cs=sin(vY); gN=normalize(vec3(cn.x*cc+cn.y*cs,1.,-cn.x*cs+cn.y*cc));')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.32,.5,cv.b);').replace('#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(gN,0.)).xyz);')
      .replace('#include <emissivemap_fragment>', 'streetLights(vW,gN,normalize(cameraPosition-vW),.35,.3,diffuseColor.rgb,totalEmissiveRadiance);');
  };
  const cmesh = new THREE.Mesh(cg, cm); cmesh.name = 'covers'; cmesh.matrixAutoUpdate = false; ctx.render.scene.add(cmesh);
  return { mesh, meta, tris: meta.tris + cv.length * 2 };
}
