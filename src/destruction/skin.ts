// 在渲染模块的城市材质外面包一层（不改它）：伤痕按离爆心的距离渐变、跨构件连续；离开原位的灯和招牌闪几下就灭。
// 每个实例另存四个纹素：原位位姿、断电时刻、挨过哪几下；每一下的中心、半径、时刻在另一张表里。值都由 uNow 算，倒流自动退回去。
import * as THREE from 'three';
export const HITS = 512;
/** 每一下：0 中心、半径  1 另一端、强度  2 时刻、种类（0 焦 1 霜）、种子 */
export const hitData = new Float32Array(HITS * 3 * 4), hitTex = new THREE.DataTexture(hitData, HITS, 3, THREE.RGBAFormat, THREE.FloatType); hitTex.needsUpdate = true;
type Shader = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string };
const VERT = /* glsl */`
flat out vec4 vScar0; flat out vec4 vHit; out vec3 vRest; out vec3 vLoc; flat out vec4 vBox; uniform highp sampler2D tInst; uniform float uNow;
vec4 instAt(int s,int k){ int w=textureSize(tInst,0).x/4; return texelFetch(tInst,ivec2((s%w)*4+k,s/w),0); }
`, VMAIN = /* glsl */`
{ int s=int(getIndirectIndex(gl_DrawID)); vec4 a=instAt(s,0), q=instAt(s,1); vHit=instAt(s,2); vBox=instAt(s,3); vLoc=position; vBox.w=a.w<1e8?smoothstep(0.,.5,uNow-a.w):0.; vRest=position+2.*cross(q.xyz,cross(q.xyz,position)+q.w*position)+a.xyz;
#ifdef DESTR_SHIFT
  vShift=a.xyz-batchingMatrix[3].xyz; // 楼往下坐时窗里的屋子跟着走
#endif
#ifdef DESTR_LAMP
  // 断电：离开原位的一刻起闪不到半秒就灭
  float age=uNow-a.w; if(age>0.){ float j=fract(sin(float(s)*12.9898)*43758.5453), n=fract(sin(floor(age*21.)*78.233+j*37.)*43758.5453); vC.b*=age<.18+.4*j?step(.45,n):0.; }
#endif
}
`, FRAG = /* glsl */`
uniform highp sampler2D tHits; in vec3 vRest; flat in vec4 vHit;
vec4 scarHere(){
 vec4 s=vScar0; if(vHit.x<0.) return s; vec3 n=texture(tNoise,vRest.xz*.13+vRest.y*vec2(.07,.11)).rgb*.55+texture(tNoise,vRest.zy*.41+vRest.x*vec2(.31,.17)).gbr*.45;
 for(int k=0;k<4;k++){ int id=int(vHit[k]); if(id<0) break; vec4 a=texelFetch(tHits,ivec2(id,0),0), b=texelFetch(tHits,ivec2(id,1),0), c=texelFetch(tHits,ivec2(id,2),0); float age=uNow-c.x; if(age<=0.) continue;
  vec3 u=b.xyz-a.xyz; float t=clamp(dot(vRest-a.xyz,u)/max(dot(u,u),1e-6),0.,1.), d=length(vRest-a.xyz-u*t)/a.w+(n.r-.5)*.5, f=clamp(1.-d,0.,1.);
  if(c.y<.5){ float g=1.-exp(-age*6.); s.r=max(s.r,min(.66,f*(.45+.6*f)*b.w)*g); s.a=max(s.a,min(.42,max(0.,f-.45)*1.1*b.w)*exp(-age*.8)*smoothstep(0.,.1,age)); }
  else { float g=clamp(age/1.6-d*.7,0.,1.); s.g=max(s.g,min(1.,(f*1.5+.1*step(.001,f))*b.w)*g*g*(3.-2.*g)); } }
 return s; }
`;
/** 掉下来的混凝土、砖、抹灰面：沿边崩掉一圈露出骨料，板面裂开，朝上的面落着碎渣。只对离开原位的件，按断电时刻渐入，倒流自动复原。
 *  vLoc 是件自己的坐标，vBox.xyz 是半边长（整层合并画的给 0，只有裂纹） */
const WRECK = /* glsl */`
in vec3 vLoc; flat in vec4 vBox;
vec2 crackAt(vec2 p){ vec2 n=floor(p), f=fract(p), mr=vec2(0.); float md=8.; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j), r=g+h33(vec3(n+g,5.)).xy-f; float d=dot(r,r); if(d<md){ md=d; mr=r; } } float m2=8.; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j), r=g+h33(vec3(n+g,5.)).xy-f; vec2 q=r-mr; if(dot(q,q)>1e-4) m2=min(m2,dot(.5*(mr+r),normalize(q))); } return vec2(m2,h33(vec3(n+floor(f+mr),9.)).x); }
void wreck(int li, float fr, vec3 gW, vec3 P, inout vec3 al, inout vec3 nw, inout float ro, inout vec3 em, inout float met){
 vec2 gx=dFdx(vM), gy=dFdy(vM); if(vBox.w<.01||!(li<8||li==22||li==24)) return; float k=vBox.w, px=max(length(gx),length(gy));
 vec4 a1=textureGrad(tNoise,vM*.62+fr*3.,gx*.62,gy*.62), a2=textureGrad(tNoise,vM*.17+fr*5.,gx*.17,gy*.17), a3=textureGrad(tNoise,vM*2.7+fr,gx*2.7,gy*2.7);
 // 到件边缘多远：三个方向里居中的那个（最小的是自己所在的面）
 float chip=0., lip=0.; if(vBox.x>0.){ vec3 e=vBox.xyz-abs(vLoc); float mn=min(e.x,min(e.y,e.z)), mx=max(e.x,max(e.y,e.z)), md=e.x+e.y+e.z-mn-mx, w=max(0.,a1.r*.55+a2.g*.75-.50)*.62+.018+.03*a3.r; chip=smoothstep(w+.006+px,w-.006-px,md); lip=smoothstep(w+.05,w,md)*(1.-chip); }
 chip=max(chip,smoothstep(.735,.75,a1.g*.55+a2.r*.5)*step(.0,k)); // 板面中间也有剥落的坑
 vec2 cu=vM*1.05+(a1.rg-.5)*.55+fr*7.; vec2 c=crackAt(cu); float cw=(.0035+.012*a2.b*a2.b)*1.4, cr=smoothstep(cw+px*1.2,cw*.3,c.x)*smoothstep(.30,.55,a2.b*.6+c.y*.45); c=crackAt(cu*2.9+3.7); cr=max(cr,smoothstep(.02+px*3.,.004,c.x)*smoothstep(.55,.75,a2.r*.7+c.y*.4)*.8);
 vec2 u=vM*uLay[2].x+fr; vec3 bc=textureGrad(tAlb,vec3(u,2.),gx*uLay[2].x,gy*uLay[2].x).rgb*vec3(1.05,1.02,.97); float bh=textureGrad(tHgt,vec3(u,2.),gx*uLay[2].x,gy*uLay[2].x).r; vec2 bn=textureGrad(tNrm,vec3(u,2.),gx*uLay[2].x,gy*uLay[2].x).rg*2.-1.;
 chip*=k; cr*=k; al=mix(al,bc*(.55+.8*bh),chip); al*=1.-.35*lip*k; al*=1.-.93*cr; ro=mix(ro,.95,max(chip,cr)); met*=1.-chip; em*=1.-max(chip,cr);
 vec3 T=normalize(abs(gW.y)>.8?cross(gW,vec3(1.,0.,0.)):cross(vec3(0.,1.,0.),gW)), B=cross(gW,T); nw=normalize(nw+(T*bn.x+B*bn.y)*chip*1.1);
 // 朝上的面：碎渣和灰，一颗颗的，低处厚
 float up=smoothstep(.35,.8,gW.y)*k; if(up>.01){ vec2 q=P.xz*9.+a1.rg; vec3 h=h33(vec3(floor(q),2.)); vec2 d=fract(q)-.5-(h.xy-.5)*.55; float r=.10+.26*h.z*h.z, g=smoothstep(r,r*.7,length(d*vec2(1.,.7+.6*h.x)))*step(.42,a1.b*.6+a2.r*.5+(h.y-.5)*.3)*smoothstep(.05,.02,px); float ds=smoothstep(.38,.72,a1.b*.45+a2.r*.4+a3.g*.25);
  al=mix(al,vec3(.30,.285,.26)*(.75+.5*a3.r),up*ds*.55); al=mix(al,vec3(.33,.32,.30)*(.5+.8*h.x),up*g); nw=normalize(nw+(T*0.+vec3(d.x,0.,d.y)/max(r,.05))*g*up*.9); ro=mix(ro,.96,up*max(g,ds)); }
}
`;
const ROOM = /* glsl */`
uniform vec4 uRoomA[6], uRoomB[6]; uniform int uRoomN;
// 还立着、还有电的楼里面：掉下来的碎块、断口本来没有烘好的灯光，会黑成剪影，这里补上一点屋里的散射光。靠外墙两米内渐弱
float inRoom(vec3 p){ float s=0.; for(int i=0;i<uRoomN;i++){ vec4 a=uRoomA[i], b=uRoomB[i]; vec2 d=p.xz-a.xy, q=abs(vec2(d.x*a.z-d.y*a.w,d.x*a.w+d.y*a.z)); float e=min(b.x-q.x,b.y-q.y); if(e<=-.4||p.y>b.z||p.y<.1) continue; s=max(s,smoothstep(-.4,2.2,e)*b.w); } return s; }
`;
/** 附近还亮着灯的楼：中心和朝向、半宽半深、多高、亮度。view.ts 每帧填 */
export const rooms = { A: Array.from({ length: 6 }, () => new THREE.Vector4()), B: Array.from({ length: 6 }, () => new THREE.Vector4()), n: { value: 0 } };
/** 渲染那边如果改了 vScar 的写法，这里对不上就退回原来的每件一个数，并打一条警告 */
export function wrap(base: THREE.Material, lamp: boolean): { mat: THREE.Material; use(t: THREE.Texture): void } {
  const m = (base as THREE.MeshStandardMaterial).clone(), u = { value: null as THREE.Texture | null }; m.name = base.name;
  m.onBeforeCompile = (s, r) => {
    base.onBeforeCompile(s, r); const sh = s as unknown as Shader; s.uniforms.tInst = u; s.uniforms.tHits = { value: hitTex }; const V0 = 'flat out vec4 vScar;', F0 = 'flat in vec4 vScar;', okV = sh.vertexShader.includes(V0) && sh.vertexShader.includes('#include <begin_vertex>'), okF = sh.fragmentShader.includes(F0) && /void main\(\)\s*\{/.test(sh.fragmentShader) && sh.fragmentShader.includes('sampler2D') && sh.fragmentShader.includes('tNoise');
    if (!okV || !okF) { console.warn('破坏：城市材质的写法变了，伤痕渐变没接上'); return; }
    let v = sh.vertexShader.replace(V0, 'vec4 vScar;' + VERT.replace('uniform float uNow;', sh.vertexShader.includes('uniform float uNow') ? '' : 'uniform float uNow;')); if (lamp) v = '#define DESTR_LAMP\n' + v; if (/out vec3 vShift;/.test(v)) v = '#define DESTR_SHIFT\n' + v; sh.vertexShader = v.replace('#include <begin_vertex>', `#include <begin_vertex>\n vScar0=vScar;\n${VMAIN}`);
    sh.fragmentShader = sh.fragmentShader.replace(F0, 'flat in vec4 vScar0; vec4 vScar;').replace(/void main\(\)\s*\{/, FRAG + (lamp ? ROOM : '') + 'void main() {\n vScar=scarHere();'); if (lamp) { const S0 = ' // 伤痕\n', M0 = 'void main() {'; if (sh.fragmentShader.includes(S0)) sh.fragmentShader = sh.fragmentShader.replace(S0, ' wreck(li,fr,gW,wP,al,nw,ro,cE,cMet);\n' + S0).replace(M0, WRECK + M0); else { console.warn('破坏：城市材质的写法变了，断口和裂纹没接上'); } s.uniforms.uRoomA = { value: rooms.A }; s.uniforms.uRoomB = { value: rooms.B }; s.uniforms.uRoomN = rooms.n; const E0 = 'totalEmissiveRadiance=cE;'; if (sh.fragmentShader.includes(E0)) sh.fragmentShader = sh.fragmentShader.replace(E0, 'totalEmissiveRadiance=cE+diffuseColor.rgb*(inRoom(wP)*(1.-min(vC.b*5.,1.))*powerAt(wP));'); else console.warn('破坏：城市材质的写法变了，屋里的散射光没接上'); }
  }; m.customProgramCacheKey = () => base.customProgramCacheKey() + '-destr'; return { mat: m, use(t) { u.value = t; } };
}
