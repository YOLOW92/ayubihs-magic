// 地面：真实路沿网格 + 世界坐标材质（湿沥青、铺砖、路沿石、标线、导盲砖、积水、路灯在湿地上的高光）
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { BASE, bin, bitmap, json } from './load';
import { NOISE } from './far';
export interface GroundMeta { verts: number; tris: number; R: number; heightStep: number; heightN: number; glow: number; covers: number[][]; signs: number[][]; islands: [number, number][][] }
let H: Int16Array | null = null, HN = 960, HR = 120;
/** 地面高度（米）。范围外返回 0 */
export function groundY(x: number, z: number): number { if (!H) return 0; const i = Math.floor((x + HR) * 4), j = Math.floor((z + HR) * 4); return i < 0 || j < 0 || i >= HN || j >= HN ? 0 : H[j * HN + i] / 1000; }
/** 车灯照在地上的光由灯光模块画；这里只留招牌、店面映在地上的烘焙光 */
function tex(img: TexImageSource & { width: number; height: number }, o: { srgb?: boolean; repeat?: boolean; mips?: boolean; aniso?: number } = {}) {
  const t = new THREE.Texture(img as ImageBitmap); t.colorSpace = o.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = o.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.flipY = false; t.premultiplyAlpha = false;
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
export async function buildGround(ctx: Ctx) {
  const high = ctx.quality.level !== 'low', an = high ? 8 : 4;
  const [buf, hb, meta, mark, field, glow, cover] = await Promise.all([bin('ground.bin'), bin('height.bin'), json<GroundMeta>(BASE + 'ground.json'), bitmap(BASE + 'mark.png'), bitmap(BASE + 'field.png'), bitmap(BASE + 'glow.png'), bitmap(BASE + 'cover.png')]);
  H = new Int16Array(hb); HN = meta.heightN; HR = meta.R; ctx.destruction.setGround?.({ x0: -HR + meta.heightStep / 2, z0: -HR + meta.heightStep / 2, step: meta.heightStep, nx: HN, nz: HN, y: H, scale: 0.001 });
  const uni = { uMark: { value: tex(mark, { aniso: an }) }, uField: { value: tex(field) }, uGlow: { value: tex(glow, { mips: false }) }, uGlowK: { value: meta.glow * 13 } };
  const n = meta.verts, g = new THREE.BufferGeometry(), nz = new Int8Array(buf, n * 12, n * 4), zone = new Float32Array(n); for (let i = 0; i < n; i++) zone[i] = nz[i * 4 + 3] / 127 * 2;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, 0, n * 3), 3)); g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(nz, 4), 3, 0, true)); g.setAttribute('zone', new THREE.BufferAttribute(zone, 1)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, n * 16, meta.tris * 3), 1)); g.computeBoundingSphere();
  const m = onCity(ctx, 'ground', `
in float vZ; in vec3 vWN; uniform sampler2D uMark,uField;
${NOISE}${GLOW}
vec2 rot(vec2 p,float a){ float c=cos(a),s=sin(a); return vec2(c*p.x-s*p.y,s*p.x+c*p.y); }
// 屋檐和电线上偶尔滴下来的水：圈圈涟漪
vec2 drips(vec2 p){ vec2 r=vec2(0.); for(int k=0;k<2;k++){ vec2 q=p*(k==0?.9:1.45)+float(k)*17.3, c=floor(q); float h=mHash(c+3.1), T=5.+h*9., t=fract(uNow/T+h)*T; if(t<1.1&&h>.6){ vec2 o=vec2(mHash(c+floor(uNow/T+h)*7.),mHash(c+11.+floor(uNow/T+h)*3.))*.5+.25, d=fract(q)-o; float l=length(d), R=t*.42; r+=d/max(l,1e-3)*sin((l-R)*88.)*exp(-pow((l-R)*24.,2.))*(1.-t/1.1)*(1.-t/1.1)*.13; } } return r; }
void groundShade(vec3 vW, vec3 gW, float dist, out vec3 oAlb){
  vec2 p=vW.xz, guv=p/240.+.5; vec3 mk=texture(uMark,guv).rgb, fd=texture(uField,guv).rgb, gN, gAlb; float gRo;
  vec3 sd=(mk-.5)*.8; float fw=max(length(fwidth(p))*.7,.004); vec4 t1=texture(tNoise,p*.037),t2=texture(tNoise,p*.23+.37); float n1=clamp((t1.r-.5)*1.5+.5,0.,1.),n2=clamp((t2.g-.5)*1.6+.5,0.,1.),n3=clamp((texture(tNoise,p*1.13).r-.5)*1.5+.5,0.,1.); vec2 nrm; float rough; vec3 alb; float mm=(fd.r*255.-128.)*.2;
  float zk=vZ; float wetK=uWet;
  if(zk<.5){ // —— 车道
    vec2 u1=p/2.5, u2=rot(p,1.1)/3.7+.37; vec4 a1=texture(tAlb,vec3(u1,13.)),a2=texture(tAlb,vec3(u2,13.)); vec3 c1=a1.rgb,c2=a2.rgb,m1=vec3(texture(tNrm,vec3(u1,13.)).rg,a1.a),m2=vec3(texture(tNrm,vec3(u2,13.)).rg,a2.a); float bl=smoothstep(.35,.65,(t1.g*.5+t2.r*.5)); vec3 c=mix(c1,c2,bl),mm3=mix(m1,m2,bl); nrm=mm3.xy*2.-1.; float agg=dot(c,vec3(.33));
    float wear=(fd.g-.5)*2., tone=(fd.b-.5)*2.; float gr=dot(c,vec3(.333)); c=max(c+(gr-.083)*.75,vec3(.012)); nrm*=1.35; alb=c*.62*(1.+tone*.5+wear*.18+min(wear,0.)*.55+(n1-.5)*.34); alb=mix(alb,alb*vec3(.8,.83,.92),.35);
    float seam=1.-smoothstep(.006,.016+fw,abs(sd.b)+n3*.008); alb*=1.-seam*.34*n2*step(-.39,sd.b); nrm*=1.-.35*clamp(wear,0.,1.);
    // 裂缝：细而断续
    if(dist<30.){ float cr=abs(mNoise(p*.8+n3*.12)-.5); cr=(1.-smoothstep(.0,.007+fw*.12,cr))*smoothstep(.55,.72,t1.g)*(1.-smoothstep(8.,30.,dist)); alb*=1.-cr*.6; }
    rough=mix(.5,.62,mm3.z); rough-=wear*.1; rough-=clamp(-wear,0.,1.)*.12;
    // 标线：热熔漆有厚度，车辙里磨掉一些，露出骨料
    float aa=fw*.75+.004; float w=smoothstep(-aa,aa,sd.r), ye=smoothstep(-aa,aa,sd.g); float ag=(agg-.083)/.037; float er=smoothstep(-.3,.3,ag*.45+1.55-clamp(wear,0.,1.)*2.-smoothstep(.45,.9,n2)*1.5-n1*.7); float age=mix(1.,er,mix(.92,.6,smoothstep(6.,40.,dist)));
    vec3 paint=mix(vec3(.60,.60,.575),vec3(.56,.31,.05),ye); paint*=.8+.16*n1-.2*n3-clamp(wear,0.,1.)*.2+.05*ag; paint*=1.+min(wear,0.)*.95; paint*=mix(1.,.72,smoothstep(.5,.85,t1.b)); float pt=max(w,ye)*age; alb=mix(alb,paint,pt); rough=mix(rough,.36,pt); nrm=mix(nrm,nrm*.45,pt);
    // 街渠：靠路沿半米是浇筑混凝土，颜色浅一点
    float gut=smoothstep(-.0215,-.0235,vW.y); alb=mix(alb,vec3(.17,.168,.16)*(.75+.5*n2)*(.8+.4*agg*3.),gut*.55);
  } else if(zk<1.5){ // —— 路沿石：一米一块
    vec3 an=abs(vWN); vec2 q=an.y>.6?p:vec2(p.x+p.y,vW.y*1.); vec4 a1=texture(tAlb,vec3(q,16.)); vec3 c=a1.rgb,mm3=vec3(texture(tNrm,vec3(q,16.)).rg,a1.a); nrm=(mm3.xy*2.-1.)*.5; alb=c*.62*(.75+.5*n2); rough=mix(.45,.6,mm3.z); float base=smoothstep(.08,-.03,vW.y); alb*=1.-.5*base; mm=-9.; alb*=.9+.2*step(.5,fract((p.x+p.y)*.5));
  } else { // —— 人行道
    vec2 q=p/2.; vec4 a1=texture(tAlb,vec3(q,15.)); vec3 c=a1.rgb,mm3=vec3(texture(tNrm,vec3(q,15.)).rg,a1.a); nrm=mm3.xy*2.-1.; vec2 br=floor(p*2.); alb=c*.47*mix(vec3(.93,.9,.84),vec3(1.02,1.,.98),mHash(br))*(.72+.5*n1+.14*(n2-.5)); { float fo=clamp(-(fd.g-.5)*2.,0.,1.); alb*=1.-.75*fo*(.7+.5*n3); } rough=mix(.42,.66,mm3.z);
    // 口香糖印
    vec2 gq=p*2.3,gc=floor(gq); float gh=mHash(gc+9.); float gu=smoothstep(.09,.05,length(fract(gq)-.5-(vec2(mHash(gc),mHash(gc+4.))-.5)*.6)*(1.+gh))*step(.72,gh); alb*=1.-gu*.42;
    // 导盲砖：0.3 米一块，警示砖圆点，引导砖条
    float aa=fw*.7+.003, tk=smoothstep(-aa,aa,sd.g); if(tk>.001){ float warn=smoothstep(-aa,aa,sd.b); vec2 t=p/.3,f=fract(t),e=min(f,1.-f); float jt=smoothstep(.0,.02+fw*2.,min(e.x,e.y)); vec2 d5=fract(f*5.)-.5; float dome=smoothstep(.36,.2,length(d5)); vec2 dg=vec2(dFdx(sd.g),dFdy(sd.g)); float bar=smoothstep(.34,.2,abs(fract((abs(vWN.x)>2.?t.x:t.y)*4.)-.5)); float hgt=mix(bar,dome,warn); float lod=1.-smoothstep(.02,.07,fw);
      vec3 yel=vec3(.52,.335,.035)*(.62+.5*n2-.1*n3)*mix(.86,1.,mHash(floor(t)))*mix(1.,.9+.22*hgt,lod); alb=mix(alb,yel*mix(.55,1.,jt),tk); nrm=mix(nrm,mix(vec2(0.),d5*dome*2.2,warn*lod),tk); rough=mix(rough,.46,tk); mm-=tk*.5; }
  }
  // 贴花（焦痕、裂缝、霜、积灰）先改表面，再按剩下的湿度走
  vec3 nb=normalize(vec3(vWN.x+nrm.x*.85,vWN.y,vWN.z+(zk>.5&&zk<1.5?0.:-nrm.y*.85))); float dw=1.; vec3 em=vec3(0.); vec3 n0=nb; if(uPass<.5) decals(vW,gW,dist*.0011,alb,rough,nb,dw,em); cE=em;
  // —— 湿度：整体潮，低洼处积水
  float rim=smoothstep(-3.2,-.1,mm+(n3-.5)*1.4), pud=smoothstep(-.12,.3,mm+(n3-.5)*.7+(n2-.5)*1.1); float damp=clamp((zk<.5?.8:.66)+.34*rim+(n1-.5)*.4,0.,1.)*wetK*dw; pud=max(pud*wetK*dw,cPud2)*step(.7,vWN.y);
  float film=smoothstep(.3,.75,n1*.55+n2*.3+rim*.35)*dw; alb*=mix(1.,.46,damp); rough=mix(rough,mix(.24,.115,film),damp*.94); nb=normalize(mix(nb,normalize(vWN*.6+n0*.4),damp*(.34+.36*film)*dw));
  vec2 rp=vec2(0.); if(pud>.02&&dist<34.){ rp=drips(p)*(1.-smoothstep(16.,34.,dist)); rp+=(vec2(mNoise(p*7.+uNow*.7),mNoise(p*7.+40.-uNow*.6))-.5)*.012; }
  vec3 np=normalize(vec3(rp.x,1.,rp.y)); gN=normalize(mix(nb,np,pud)); gRo=mix(rough,.03,pud); gAlb=mix(alb,alb*.55+vec3(.004,.0045,.004),pud);
  // 远处法线细节滤掉，补成粗糙度，防闪烁
  float lf=smoothstep(12.,70.,dist); gN=normalize(mix(gN,mix(vWN,np,pud),lf*.75)); gRo=clamp(gRo+lf*.05*(1.-pud),.028,1.);
  cPud=pud; cR=gRo; cN=normalize((viewMatrix*vec4(gN,0.)).xyz); oAlb=gAlb; cE+=gAlb*glowAt(vW); }`, ['in float zone; out float vZ; out vec3 vWN;', 'vZ=zone; vWN=normal;'], 'groundShade(wP,gW,dist,diffuseColor.rgb);', uni);
  const mesh = new THREE.Mesh(g, m); mesh.name = 'ground'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.userData.reflect = false; ctx.render.scene.add(mesh);
  // —— 井盖、雨水篦：贴在路面上的薄片，共用光照函数
  const cv = meta.covers, pos: number[] = [], uv: number[] = [], ix: number[] = [], cy: number[] = [];
  for (const [x, z, yaw, k, a, b] of cv) { const o = pos.length / 3, c = Math.cos(yaw), s = Math.sin(yaw), y = groundY(x, z) + 0.006; for (const [i, j] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) { const lx = i * a, lz = j * b; pos.push(x + lx * c + lz * s, y, z - lx * s + lz * c); uv.push(((k % 2) + (i * 0.49 + 0.5)) / 2, (Math.floor(k / 2) + (j * 0.49 + 0.5)) / 2); cy.push(yaw); } ix.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cg.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); cg.setAttribute('cuv', new THREE.Float32BufferAttribute(uv, 2)); cg.setAttribute('cyaw', new THREE.Float32BufferAttribute(cy, 1)); cg.setIndex(ix);
  const cm = onCity(ctx, 'covers', `in vec2 vCu; in float vYw; uniform sampler2D uCov;${GLOW}`, ['in vec2 cuv; in float cyaw; out vec2 vCu; out float vYw;', 'vCu=cuv; vYw=cyaw;'],
    'vec4 cv=texture(uCov,vCu); if(cv.a<.5) discard; diffuseColor.rgb=vec3(.20,.185,.17)*cv.b*(.6+.6*texture(tNoise,wP.xz*.8).r); cMet=.55; cR=mix(.30,.5,cv.b); vec2 cn=(cv.xy*2.-1.)*.8; float cc=cos(vYw),cs=sin(vYw); vec3 nw=normalize(vec3(cn.x*cc+cn.y*cs,1.,-cn.x*cs+cn.y*cc)); float dw=1.; vec3 em=vec3(0.); if(uPass<.5) decals(wP,gW,dist*.0011,diffuseColor.rgb,cR,nw,dw,em); cN=normalize((viewMatrix*vec4(nw,0.)).xyz); cE=em+diffuseColor.rgb*glowAt(wP);',
    { uCov: { value: tex(cover, { aniso: an }) }, uGlow: uni.uGlow, uGlowK: uni.uGlowK }, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const cmesh = new THREE.Mesh(cg, cm); cmesh.name = 'covers'; cmesh.receiveShadow = true; cmesh.matrixAutoUpdate = false; cmesh.userData.reflect = false; ctx.render.scene.add(cmesh);
  return { mesh, meta, tris: meta.tris + cv.length * 2 };
}
