// 在渲染模块的城市材质外面包一层（不改它）：伤痕按离爆心的距离渐变、跨构件连续；离开原位的灯和招牌闪几下就灭。
// 每个实例另存四个纹素：原位位姿、断电时刻、挨过哪几下；每一下的中心、半径、时刻在另一张表里。值都由 uNow 算，倒流自动退回去。
import * as THREE from 'three';
import { RUIN, VERT as RUINV, vmain } from './ruin/glsl';
import { on as ruinOn } from './ruin/load';
import { DECAL_W, hitData, decalTex } from '../render/shared';
export const HITS = DECAL_W;
/** 每一下：0 中心、半径  1 另一端、强度  2 时刻、种类（0 焦 1 霜）、种子（拼在 tDecals 的第 3..5 行，省一个片段采样器） */
export { hitData }; export const hitTex = decalTex;
/** 车身的坑：一辆车一行，最多四个 */
export const DENTS = 64; export const dentData = new Float32Array(DENTS * 16), dentTex = new THREE.DataTexture(dentData, 4, DENTS, THREE.RGBAFormat, THREE.FloatType); dentTex.needsUpdate = true;
type Shader = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string };
const VERT = /* glsl */`
flat out vec4 vScar0; flat out vec4 vHit; out vec3 vRest; out vec3 vLoc; flat out vec4 vBox; flat out float vRide; uniform highp sampler2D tInst, tDents; uniform float uNow; uniform vec4 uSwayA[4], uSwayB[4];
vec4 instAt(int s,int k){ int w=textureSize(tInst,0).x/4; return texelFetch(tInst,ivec2((s%w)*4+k,s/w),0); }
`, VMAIN = /* glsl */`
{ int s=int(getIndirectIndex(gl_DrawID)); vec4 a=instAt(s,0), q=instAt(s,1); vHit=instAt(s,2); vBox=instAt(s,3); vRide=q.w<0.?1.:0.; vLoc=position; float dent=vBox.w; vec3 dp=vBox.xyz; if(dent>0.) vBox=vec4(0.); bool solo=vBox.x==0.; if(vBox.x<0.) vBox=vec4(0.); vBox.w=a.w<1e8?smoothstep(0.,.5,uNow-a.w):0.; if(!solo&&distance(a.xyz,batchingMatrix[3].xyz)<.02) vBox.w=0.; /* 只是停了电、还在原位的件（大楼整层灭灯）不算砸烂 */ vRest=position+2.*cross(q.xyz,cross(q.xyz,position)+q.w*position)+a.xyz;
  if(dent>0.){ // 车被砸瘪：挨砸的那几点附近的面朝车身中间塌进去，边上皱起来
   // dp.x 是这辆车在坑表里的行号，dp.y 有几个坑；每个坑：原位坐标加深度
   vec3 c=a.xyz, sum=vec3(0.); if(dent>1.5) c.y+=.55; for(int k=0;k<4;k++){ if(k>=int(dp.y+.5)) break; vec4 D=texelFetch(tDents,ivec2(k,int(dp.x)),0); vec3 u=normalize(c-D.xyz+vec3(0.,-.01,0.)); float d=length((vRest-D.xyz)*(1.-.35*abs(u))), f=max(0.,1.-d/(.95+.8*D.w)); f=f*f*(3.-2.*f); float w=sin(vRest.x*9.1+vRest.z*5.3)*sin(vRest.z*8.3-vRest.y*7.7), low=smoothstep(.12,.55,vRest.y-(c.y-.62));
    vec3 off=u*D.w*f*(.86+.30*w)*low+vec3(w,0.,sin(vRest.x*7.+vRest.y*11.))*.055*D.w*f*(1.-f)*4.*low; sum+=off*(1.-min(.75,length(sum)*1.2)); } transformed+=sum+2.*cross(-q.xyz,cross(-q.xyz,sum)+q.w*sum); }
  // 地震：还立着的楼整个晃，越高晃得越大。A 中心xz、开始、楼顶摆幅 | B 半径、楼高、快慢、多久
  for(int k=0;k<4;k++){ vec4 A=uSwayA[k],B=uSwayB[k]; float t=uNow-A.z; if(t<=0.||t>B.w||a.w<uNow||distance(vRest.xz,A.xy)>B.x) continue; float h=clamp(vRest.y/B.y,0.,1.2); vec3 o=vec3(sin(t*B.z),0.,.7*sin(t*B.z*1.23+1.))*(A.w*h*(.35+.65*h)*smoothstep(0.,.2,t)*smoothstep(B.w,B.w*.5,t)); transformed+=o+2.*cross(-q.xyz,cross(-q.xyz,o)+q.w*o); }
#ifdef DESTR_SHIFT
  vShift=a.xyz-batchingMatrix[3].xyz; // 楼往下坐时窗里的屋子跟着走
#endif
#ifdef DESTR_LAMP
  // 断电：离开原位的一刻起闪不到半秒就灭
  float age=uNow-a.w; if(age>0.){ float j=fract(sin(float(s)*12.9898)*43758.5453), n=fract(sin(floor(age*21.)*78.233+j*37.)*43758.5453); vC.b*=age<.18+.4*j?step(.45,n):0.; }
#endif
}
`, FRAG = /* glsl */`
in vec3 vRest; flat in vec4 vHit; flat in float vRide; // vRide：跟着整栋往下坐的件（view.ts 的 riding）
vec4 scarHere(){
 vec4 s=vScar0; if(vHit.x<0.) return s; vec3 n=texture(tNoise,vRest.xz*.13+vRest.y*vec2(.07,.11)).rgb*.55+texture(tNoise,vRest.zy*.41+vRest.x*vec2(.31,.17)).gbr*.45;
 for(int k=0;k<4;k++){ int id=int(vHit[k]); if(id<0) break; vec4 a=texelFetch(tDecals,ivec2(id,3),0), b=texelFetch(tDecals,ivec2(id,4),0), c=texelFetch(tDecals,ivec2(id,5),0); float age=uNow-c.x; if(age<=0.) continue;
  vec3 u=b.xyz-a.xyz; float t=clamp(dot(vRest-a.xyz,u)/max(dot(u,u),1e-6),0.,1.), d=length(vRest-a.xyz-u*t)/a.w+(n.r-.5)*.5, f=clamp(1.-d,0.,1.);
  if(c.y<.5){ float g=1.-exp(-age*6.); s.r=max(s.r,min(.66,f*(.45+.6*f)*b.w)*g); s.a=max(s.a,min(.42,max(0.,f-.45)*1.1*b.w)*exp(-age*.8)*smoothstep(0.,.1,age)); }
  else { float g=clamp(age*(1.+c.w)/1.6-d*.7,0.,1.); s.g=max(s.g,min(1.,(f*1.5+.1*step(.001,f))*b.w)*g*g*(3.-2.*g)); } }
 return s; }
`;
/** 掉下来的混凝土、砖、抹灰面：沿边崩掉一圈露出骨料，板面裂开，朝上的面落着碎渣。只对离开原位的件，按断电时刻渐入，倒流自动复原。
 *  vLoc 是件自己的坐标，vBox.xyz 是半边长（整层合并画的给 0，只有裂纹） */
const WRECK = /* glsl */`
in vec3 vLoc; flat in vec4 vBox; uniform float uDetail;
vec2 crackAt(vec2 p){ vec2 n=floor(p), f=fract(p), mr=vec2(0.); float md=8.; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j), r=g+h33(vec3(n+g,5.)).xy-f; float d=dot(r,r); if(d<md){ md=d; mr=r; } } float m2=8.; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j), r=g+h33(vec3(n+g,5.)).xy-f; vec2 q=r-mr; if(dot(q,q)>1e-4) m2=min(m2,dot(.5*(mr+r),normalize(q))); } return vec2(m2,h33(vec3(n+floor(f+mr),9.)).x); }
/** 散着的小石子：每格一颗，多边形轮廓，向光面亮、背面和底下暗 */
void grains(vec2 q, float dens, float px, float k, inout vec3 al, inout vec3 nw){
 if(px>.6) return; vec2 c=floor(q); for(int j=0;j<=1;j++) for(int i=0;i<=1;i++){ vec2 g=c+vec2(i,j)-step(fract(q),vec2(.5)); vec3 h=h33(vec3(g,2.7)); if(h.x>dens) continue; vec2 d=q-g-.5-(h.yz-.5)*.7; float r=.13+.27*fract(h.z*7.3)*fract(h.y*5.1), a=h.y*6.28, l=max(max(abs(d.x*cos(a)+d.y*sin(a)),abs(d.y*cos(a)-d.x*sin(a))*1.25),abs(d.x*cos(a+.8)+d.y*sin(a+.8))*1.1)/r;
  float m=smoothstep(1.,1.-max(.12,px/r),l)*k, sh=smoothstep(1.5,1.,l)*(1.-m)*k; al*=1.-.55*sh; vec3 t=vec3(.33,.32,.30)*(.45+.9*fract(h.x*91.)); al=mix(al,t,m); vec2 e=vec2(cos(a),sin(a)); float s=dot(d,e)>0.?1.:-1.; nw=normalize(mix(nw,normalize(nw+vec3(e.x*s,0.,e.y*s)*.55),m)); } }
void wreck(int li, float fr, vec3 gW, vec3 P, inout vec3 al, inout vec3 nw, inout float ro, inout vec3 em, inout float met){
 vec2 gx=dFdx(vM), gy=dFdy(vM); if(uDetail<.5||vBox.w<.01||!(li<8||li==17||li==22||li==23||li==24)) return; float k=vBox.w, hard=li==17||li==23||li==24?0.:1.;
 if(li==2){ al=mix(al,vec3(dot(al,vec3(.36)))*vec3(1.42,1.36,1.27),.75*k); } // 断面：新露出来的水泥是灰白的，不是土黄
 float px=max(length(gx),length(gy));
 vec4 a1=textureGrad(tNoise,vM*.62+fr*3.,gx*.62,gy*.62), a2=textureGrad(tNoise,vM*.17+fr*5.,gx*.17,gy*.17), a3=textureGrad(tNoise,vM*2.7+fr,gx*2.7,gy*2.7);
 // 到件边缘多远：三个方向里居中的那个（最小的是自己所在的面）
 float chip=0., lip=0.; if(vBox.x>0.){ vec3 e=vBox.xyz-abs(vLoc); float mn=min(e.x,min(e.y,e.z)), mx=max(e.x,max(e.y,e.z)), md=e.x+e.y+e.z-mn-mx, w=max(0.,a1.r*.55+a2.g*.75-.50)*.62+.018+.03*a3.r; chip=smoothstep(w+.006+px,w-.006-px,md); lip=smoothstep(w+.05,w,md)*(1.-chip); }
 chip=max(chip,smoothstep(.745,.76,a1.g*.55+a2.r*.5)*hard); // 板面中间也有剥落的坑
 vec2 cu=vM*1.05+(a1.rg-.5)*.55+fr*7.; vec2 c=crackAt(cu); float cw=.0022+.0085*a2.b*a2.b, cr=smoothstep(cw+px*1.2,cw*.3,c.x)*smoothstep(.36,.62,a2.b*.6+c.y*.45)*hard; c=crackAt(cu*2.9+3.7); cr=max(cr,smoothstep(.014+px*3.,.003,c.x)*smoothstep(.60,.80,a2.r*.7+c.y*.4)*.7*hard);
 if(li==24){ vec2 q=vM*2., c0=floor(q), f=abs(fract(q)-.5); vec3 h=h33(vec3(c0,fr*31.+3.)); float w=px*2., gap=step(mix(.985,.66,step(.5,h33(vec3(floor(c0/3.),fr*17.+9.)).x)),h.x)*k; al*=1.-.30*smoothstep(.47-w,.49,max(f.x,f.y))*k; al*=mix(1.,.80+.3*h.y,k); al=mix(al,vec3(.050,.047,.043),gap*smoothstep(.485,.47-w,max(f.x,f.y))); em*=1.-gap; } /* 矿棉吊顶：掉了几块板，露出黑洞洞的龙骨格 */
 vec2 u=vM*uLay[2].x+fr; vec3 bc=textureGrad(tAlb,vec3(u,2.),gx*uLay[2].x,gy*uLay[2].x).rgb*vec3(1.05,1.02,.97); float bh=textureGrad(tHgt,vec3(u,2.),gx*uLay[2].x,gy*uLay[2].x).r; vec2 bn=textureGrad(tNrm,vec3(u,2.),gx*uLay[2].x,gy*uLay[2].x).rg*2.-1.;
 chip*=k; cr*=k; al=mix(al,bc*(.55+.8*bh),chip); al*=1.-.35*lip*k; al*=1.-.93*cr; ro=mix(ro,.95,max(chip,cr)); met*=1.-chip; em*=1.-max(chip,cr);
 vec3 T=normalize(abs(gW.y)>.8?cross(gW,vec3(1.,0.,0.)):cross(vec3(0.,1.,0.),gW)), B=cross(gW,T); nw=normalize(nw+(T*bn.x+B*bn.y)*chip*1.1);
 // 一两米内看：水泥的细砂粒和气孔。贴图本身一米只有几百个点，贴近了会糊
 float fine=smoothstep(.006,.0015,px)*k*hard; if(fine>.01){ vec4 a4=textureGrad(tNoise,vM*9.+fr*2.,gx*9.,gy*9.), a5=textureGrad(tNoise,vM*31.+a4.xy*.3,gx*31.,gy*31.); float pit=smoothstep(.70,.78,a4.g*.7+a5.r*.3); al*=1.+fine*((a4.r-.5)*.34+(a5.g-.5)*.42-.55*pit); nw=normalize(nw+(T*(a4.g-.5+(a5.r-.5)*.8)+B*(a4.b-.5+(a5.b-.5)*.8))*.55*fine); ro=mix(ro,1.,.5*pit*fine); }
 // 朝上的面：灰铺底，上面散着碎渣，大小两档，成片聚着
 float up=smoothstep(.35,.8,gW.y)*k; if(up>.01){ float ds=smoothstep(.34,.70,a1.b*.45+a2.r*.4+a3.g*.25); al=mix(al,vec3(.265,.25,.225)*(.5+.85*a3.r)*(.7+.6*a2.g),up*(.38+.45*ds)); /* 灰有厚有薄、有水渍，匀匀一层看着像白纸板 */ ro=mix(ro,.96,up*.8);
  grains(P.xz*6.5+a1.rg*.8,.46+.28*ds,px*6.5,up,al,nw); grains(P.xz*19.+a1.gb*.6,.40+.42*ds,px*19.,up,al,nw); }
}
`;
/** 头顶有多少天光是查俯视图得来的，只认高度：整栋往下坐时屋面低于图上的高度、歪过来的外墙站到了檐口底下，都会突然发黑。跟着大块走的件按它原来的位置、楼还站着时的图查 */
const SKY0 = 'skyVis(wP,', SKY1 = 'skyVisAt(vRide,vRide>.5?vRest:wP,';
const ROOM = /* glsl */`
uniform vec4 uRoomA[6], uRoomB[6]; uniform int uRoomN;
// 还立着、还有电的楼里面：掉下来的碎块、断口本来没有烘好的灯光，会黑成剪影，这里补上一点屋里的散射光。靠外墙两米内渐弱
float inRoom(vec3 p){ float s=0.; for(int i=0;i<uRoomN;i++){ vec4 a=uRoomA[i], b=uRoomB[i]; vec2 d=p.xz-a.xy, q=abs(vec2(d.x*a.z-d.y*a.w,d.x*a.w+d.y*a.z)); float e=min(b.x-q.x,b.y-q.y); if(e<=-.4||p.y>b.z||p.y<.1) continue; s=max(s,smoothstep(-.4,2.2,e)*b.w); } return s; }
`;
/** 断口、裂纹、碎石的细节开关（量显卡花多少用；0 关） */ export const detail = { value: 1 };
/** 附近还亮着灯的楼：中心和朝向、半宽半深、多高、亮度。view.ts 每帧填 */
export const rooms = { A: Array.from({ length: 6 }, () => new THREE.Vector4()), B: Array.from({ length: 6 }, () => new THREE.Vector4()), n: { value: 0 } };
/** 让一栋楼晃起来（法术模块的地裂用）：只挪画面，不动物理；全由 now 求值，倒流自动倒放。同时最多四栋，多了顶掉最早的 */
const swayA = Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 1e9, 0)), swayB = Array.from({ length: 4 }, () => new THREE.Vector4(0, 1, 0, 0));
export function sway(x: number, z: number, radius: number, height: number, t0: number, amp: number, dur: number, freq: number) { let k = 0; for (let i = 1; i < 4; i++) if ((swayA[i].z > 1e8 ? -1 : swayA[i].z) < (swayA[k].z > 1e8 ? -1 : swayA[k].z)) k = i; swayA[k].set(x, z, t0, amp); swayB[k].set(radius, height, freq, dur); }
/** 倒流松手、重置：晚于 now 的不算 */
export function swayCut(now: number) { for (const a of swayA) if (a.z > now) a.z = 1e9; }
/** 渲染模块如果改了 vScar 的写法，这里对不上就退回原来的每件一个数，并打一条警告 */
export function wrap(base: THREE.Material, lamp: boolean): { mat: THREE.Material; use(t: THREE.Texture): void } {
  const m = (base as THREE.MeshStandardMaterial).clone(), u = { value: null as THREE.Texture | null }; m.name = base.name;
  m.onBeforeCompile = (s, r) => {
    base.onBeforeCompile(s, r); const sh = s as unknown as Shader; s.uniforms.tInst = u; s.uniforms.tDents = { value: dentTex }; s.uniforms.uSwayA = { value: swayA }; s.uniforms.uSwayB = { value: swayB }; const V0 = 'flat out vec4 vScar;', F0 = 'flat in vec4 vScar;', okV = sh.vertexShader.includes(V0) && sh.vertexShader.includes('#include <begin_vertex>'), okF = sh.fragmentShader.includes(F0) && /void main\(\)\s*\{/.test(sh.fragmentShader) && sh.fragmentShader.includes('sampler2D') && sh.fragmentShader.includes('tNoise');
    if (!okV || !okF) { console.warn('破坏：城市材质的写法变了，伤痕渐变没接上'); return; }
    let v = sh.vertexShader.replace(V0, 'vec4 vScar;' + (ruinOn ? RUINV : '') + VERT.replace('uniform float uNow;', sh.vertexShader.includes('uniform float uNow') ? '' : 'uniform float uNow;')); if (lamp) v = '#define DESTR_LAMP\n' + v; if (/out vec3 vShift;/.test(v)) v = '#define DESTR_SHIFT\n' + v; sh.vertexShader = v.replace('#include <begin_vertex>', `#include <begin_vertex>\n vScar0=vScar;\n${ruinOn ? vmain(VMAIN) : VMAIN}`);
    sh.fragmentShader = sh.fragmentShader.replace(F0, 'flat in vec4 vScar0; vec4 vScar;').replace(/void main\(\)\s*\{/, FRAG + (lamp ? ROOM : '') + 'void main() {\n vScar=scarHere();').replaceAll(SKY0, SKY1); if (lamp) { const S0 = ' // 伤痕\n', M0 = 'void main() {'; if (sh.fragmentShader.includes(S0)) sh.fragmentShader = sh.fragmentShader.replace(S0, ' wreck(li,fr,gW,wP,al,nw,ro,cE,cMet);\n' + S0).replace(M0, (ruinOn ? RUIN : WRECK) + M0); else { console.warn('破坏：城市材质的写法变了，断口和裂纹没接上'); } s.uniforms.uDetail = detail; s.uniforms.uRoomA = { value: rooms.A }; s.uniforms.uRoomB = { value: rooms.B }; s.uniforms.uRoomN = rooms.n; const E0 = 'totalEmissiveRadiance=cE;'; if (sh.fragmentShader.includes(E0)) sh.fragmentShader = sh.fragmentShader.replace(E0, 'totalEmissiveRadiance=cE+diffuseColor.rgb*(inRoom(wP)*(1.-min(vC.b*5.,1.))*powerAt(wP));'); else console.warn('破坏：城市材质的写法变了，屋里的散射光没接上'); }
  }; m.customProgramCacheKey = () => base.customProgramCacheKey() + '-destr' + (ruinOn ? '-ruin' : ''); return { mat: m, use(t) { u.value = t; } };
}
/** 碎石堆的面：在城市材质上把"一片起伏的泥"改成一颗颗石头。每颗有自己的明暗和朝向，缝里发黑 */
export function pileMaterial(base: THREE.Material) {
  const m = (base as THREE.MeshStandardMaterial).clone(); m.name = base.name; const F = /* glsl */`
uniform float uDetail;
vec4 cobble(vec2 p){ vec2 n=floor(p), f=fract(p), mr=vec2(0.), mc=vec2(0.); float md=8.; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j), r=g+h33(vec3(n+g,8.)).xy-f; float d=dot(r,r); if(d<md){ md=d; mr=r; mc=n+g; } } float m2=8.; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j), r=g+h33(vec3(n+g,8.)).xy-f; vec2 q=r-mr; if(dot(q,q)>1e-4) m2=min(m2,dot(.5*(mr+r),normalize(q))); } return vec4(-mr,m2,h33(vec3(mc,4.)).x); }
void stones(vec3 P, float px, inout vec3 al, inout vec3 nw, inout float ro){ if(uDetail<.5) return;
 // 从小到大叠：细渣、拳头大、枕头大。大的盖住小的，边缘有一圈黑缝，顶面鼓起
 vec4 z=texture(tNoise,P.xz*.19), y=texture(tNoise,P.xz*1.3); vec2 w=(y.rg-.5)*.22; al*=.62; for(int k=0;k<3;k++){ float s=k==0?15.:k==1?5.6:2.1; float q=px*s; if(q>.6) continue; vec4 c=cobble((P.xz+w*(k==2?1.:.4))*s+float(k)*17.3); vec3 h=h33(vec3(c.w*97.,float(k)+.5,3.)); float on=k==0?1.:step(k==1?.40:.62,h.y*.6+(k==1?z.g:z.r)*.55), sz=k==0?.03:.03+.16*h.x*h.x;
  float m=smoothstep(sz,sz+.05+q,c.z)*on*smoothstep(.6,.3,q), gap=smoothstep(sz-.07,sz,c.z)*on; if(k>0) al*=mix(1.,.45,gap*(1.-m)*smoothstep(.6,.3,q)); vec3 t=mix(vec3(.30,.29,.27),vec3(.42,.36,.30),step(.86,h.x))*(.45+.95*h.z)*(.8+.4*y.b);
  al=mix(al,t,m*(k==0?.6:.94)); vec2 dome=c.xy*(k==0?.7:1.5)+(h.xy-.5)*.8; nw=normalize(mix(nw,normalize(nw+vec3(dome.x,0.,dome.y)),m*.85)); } ro=mix(ro,.95,.8); }
`; m.onBeforeCompile = (s, r) => { base.onBeforeCompile(s, r); s.uniforms.uDetail = detail; const sh = s as unknown as Shader, S0 = ' // 伤痕\n'; if (!sh.fragmentShader.includes(S0)) { console.warn('破坏：城市材质的写法变了，碎石堆的石头没接上'); return; } const D0 = 'decals(wP,gW,px,al,ro,nw,wet,em);'; /* 灰的贴花铺上来会把石头糊成一片泥，留住大半石头本色 */ sh.fragmentShader = sh.fragmentShader.replace(S0, ' if(li==2) stones(wP,px,al,nw,ro);\n' + S0).replace(D0, `{ vec3 a0=al; ${D0} al=mix(al,a0*.95,.68); }`).replace(/void main\(\)\s*\{/, F + 'void main() {'); }; m.customProgramCacheKey = () => base.customProgramCacheKey() + '-pile'; return m;
}
