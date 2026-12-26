// 人偶表面：漆面玻璃钢、布、皮、金属、纤维内壁、断口、手机屏。每个顶点带"这一片是什么"（zone），表面做法和颜色在顶点段查表。
// 每个人偶四个纹素（看 look.ts）：T0 配色行+配方行*256、种子、室内、漆面号；T1 焦：起始时刻、现量、原量，霜的起始时刻；T2 霜：现量、原量，灰：起始时刻、现量；T3 焦的中心（人偶坐标）和半径
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { patchStandard } from '../render/material';
import { POWER, U } from '../render/shared';
import type { Pack } from './load';
import { INST, SLOTS } from './types';
import { VEIL } from '../character/veil';

type Sh = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string };
/** 漆面：sRGB 颜色和粗糙度。前三档哑光肤色 45%，暖白半光 30%，浅灰 15%，黑亮 7%，珠光白 3% */
export const PAINTS: [number, number, number, number, number][] = [[212, 180, 156, 0.42, 0.18], [196, 158, 130, 0.44, 0.33], [170, 128, 100, 0.43, 0.45], [226, 219, 206, 0.24, 0.75], [178, 178, 176, 0.34, 0.9], [22, 22, 24, 0.09, 0.97], [236, 233, 228, 0.13, 1]];
const lin = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const VERT = (surf0: number) => /* glsl */`
attribute vec4 zone; uniform sampler2D tInst,tPal2; uniform float uNow; varying vec3 vP,vPN; varying vec2 vU2,vZA; flat varying vec4 vCol,vSu,vHurt,vBurn; uniform vec2 uVeil[6]; flat varying float vThin;
void dummyVert(){ int id=int(getIndirectIndex(gl_DrawID)), d=id/${SLOTS}; vThin=1.; for(int k=0;k<6;k++) if(int(uVeil[k].x+.5)==d+1) vThin=uVeil[k].y; /* 挡在镜头和主角之间的淡成网点，谁、几成由 character/veil.ts 算 */ int y=d/${INST}, x=(d%${INST})*4; vec4 a=texelFetch(tInst,ivec2(x,y),0), b=texelFetch(tInst,ivec2(x+1,y),0), c=texelFetch(tInst,ivec2(x+2,y),0); vBurn=texelFetch(tInst,ivec2(x+3,y),0);
 int zn=int(zone.x+.5), row=int(mod(a.x,256.)), rec=int(a.x/256.); vec4 q=texelFetch(tPal2,ivec2(zn,row),0); vCol=vec4(pow(max(q.rgb,vec3(1e-4)),vec3(2.2)),q.a); vSu=vec4(floor(texelFetch(tPal2,ivec2(zn,${surf0}+rec),0).r*255.+.5),float(zn),a.y,a.z);
 if(zn==0){ int k=int(a.w+.5); vec4 P[7]=vec4[7](${PAINTS.map(p => `vec4(${lin(p[0]).toFixed(4)},${lin(p[1]).toFixed(4)},${lin(p[2]).toFixed(4)},${p[3].toFixed(2)})`).join(',')}); vCol=P[k]; }
 /* 起始时刻可以在将来：霜一路爬过来才轮到它 */ vHurt=vec4(mix(b.z,b.y,smoothstep(0.,1.1,uNow-b.x)), mix(c.y,c.x,smoothstep(0.,1.6,uNow-b.w)), c.w*smoothstep(0.,5.,uNow-c.z), b.x); vP=position; vPN=normal; vU2=uv*4.; vZA=vec2(zone.y/255.,zone.z/255.); }
`;
const FRAG = (tile: number[]) => /* glsl */`
const float WTILE[8]=float[8](${Array.from({ length: 8 }, (_, i) => (tile[i] || 0.5).toFixed(4)).join(',')});
precision highp sampler2DArray; uniform sampler2D tNoise; uniform sampler2DArray tWeave; varying vec3 vP,vPN; varying vec2 vU2,vZA; flat varying vec4 vCol,vSu,vHurt,vBurn; flat varying float vThin; ${POWER}
float mRo,mMe,mWet,mAO; vec3 mEm,mNm,mAl;
/** 人偶坐标里的三向贴噪声：散了、倒了花纹都跟着走 */
vec4 tri(vec3 p,vec3 n,float k){ vec3 w=abs(n); w*=w; w/=w.x+w.y+w.z; return texture(tNoise,p.zy*k)*w.x+texture(tNoise,p.xz*k)*w.y+texture(tNoise,p.xy*k)*w.z; }
vec3 beads(vec2 p,float dens){ vec2 i=floor(p); vec3 h=h33(vec3(i,11.)); vec2 d=fract(p)-.5-(h.xy-.5)*.5; float r=.09+.25*h.z*h.z, l=length(d*vec2(1.,.85))/r, m=step(1.-dens,fract(h.z*17.))*smoothstep(1.,.72,l); return vec3(d/r*m,m); }
void dummySurf(){
 int su=int(vSu.x+.5), zn=int(vSu.y+.5); float dist=length(vViewPosition), seed=vSu.z, near=smoothstep(10.,5.,dist); vec3 al=vCol.rgb, wP=cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz, nW=transformNormalByInverseViewMatrix(normalize(vNormal),viewMatrix); vec3 pn=normalize(vPN); mRo=vCol.a; mMe=0.; mEm=vec3(0.); mNm=vec3(0.,0.,1.); mAO=vZA.x; mWet=0.;
 if((dist<.95||vThin<.99)&&uPass<.5&&ign(gl_FragCoord.xy+uFrame*5.588)>min(vThin,smoothstep(.4,.95,dist))) discard; /* 镜头从人偶身上穿过去时化开，不糊一屏 */
 vec4 n1=tri(vP+seed*7.,pn,1.7), n2=tri(vP+seed*3.,pn,5.3); float out_=1.-vSu.w, up=clamp(nW.y*.5+.5,0.,1.), sho=smoothstep(.35,.95,nW.y); bool cloth=su>=1&&su<=5;
 if(cloth){ vec4 w=texture(tWeave,vec3(vU2/WTILE[su],float(su))); float fa=smoothstep(14.,4.,dist); mNm=vec3((w.rg*2.-1.)*(su==5?.9:.65)*fa,1.); al*=mix(1.,.72+.5*w.b,fa*.8); al*=.86+.28*n1.r; mAO*=mix(1.,.8+.2*w.b,fa);
  float hw=su==5?0.:su==4?.35:1.; mWet=out_*clamp(sho*1.1+smoothstep(.62,.4,n1.g+(vP.y-.9)*.12)*.35*up+smoothstep(.35,.1,vP.y)*.5,0.,1.); al*=mix(1.,.52,mWet*hw); mRo=mix(mRo,mRo-.17,mWet); if(su==4||su==5){ mRo=mix(.42,.3,mWet); } }
 else if(su==0||su==6){ // 玻璃钢喷漆：淡淡的橘皮、磕掉漆的白点、浮灰
  mNm=near>0.?vec3((texture(tWeave,vec3(vU2/WTILE[6],6.)).rg*2.-1.)*.14*near,1.):vec3(0.,0.,1.); al*=.95+.1*n1.r; mRo=clamp(mRo+(n2.r-.5)*.10,.04,1.); if(zn==0){ float ch=smoothstep(.80,.86,n2.b*.6+n1.b*.35+vZA.y*.12+seed*.05); al=mix(al,vec3(.62,.60,.55),ch*.85); mRo=mix(mRo,.7,ch); al=mix(al,al*vec3(.80,.77,.72),smoothstep(.55,.8,n1.g)*.35); }
  mWet=out_*sho; if(near>0.&&out_>.5&&nW.y>-.1){ vec3 b=beads(vU2*70.,.26*up+.05)*near; mNm.xy+=b.xy*.4; mRo=mix(mRo,.05,b.z); } }
 else if(su==7){ vec4 w=texture(tWeave,vec3(vU2/WTILE[7],7.)); mNm=vec3((w.rg*2.-1.)*.9,1.); al*=.55+.8*w.b; al*=.8+.4*n1.r; mRo=.88; mAO*=.62; }
 else if(su==8){ al*=vP.y<.03?.24+.14*n1.r:.42+.2*n1.r; mMe=.9; /* 底座是磨花了的深色钢盘，亮了像地上贴的白纸 */ mRo=clamp(max(mRo,.3)+(texture(tNoise,vec2(vU2.x*.3,vU2.y*40.)).r-.5)*.16,.12,.6); }
 else if(su==9){ vec2 q=vU2; float g=floor(q.y*4.)+floor(q.x*2.)*7.; vec3 c=mix(vec3(.30,.42,.62),vec3(.85,.72,.55),fract(sin(g*12.9+seed*78.)*43.)); c=mix(c,vec3(.9),step(.82,fract(q.y*9.))*.6); al=vec3(.02); mRo=.12; mEm=c*1.6; }
 // 插接缝：1 到 1.5 毫米一道暗线。远处小于一个像素时按比例淡掉
 if(vZA.y>.5&&!cloth){ float px=dist*.0011, d=(1.-vZA.y)*.03, l=smoothstep(.0011+px*.5,.0004,d)*min(1.,.0015/px); al*=1.-.8*l; mRo=mix(mRo,.8,l); }
 // 焦：以挨炸点为心，从那一侧往里烧
 float bu=vHurt.x; if(bu>.003){ vec4 n3=tri(vP,pn,3.1); vec3 q=vP-vBurn.xyz; float side=dot(pn,-normalize(q+1e-4))*.5+.5, d=length(q)/max(vBurn.w,.05), m=smoothstep(1.25,.25,d-bu*.55+(n3.r-.5)*.9-side*.35)*min(1.,bu*1.6); float hot=exp(-max(uNow-vHurt.w-.4,0.)*.8)*smoothstep(.0,.4,uNow-vHurt.w); al=mix(al,vec3(.013,.012,.011)*(1.+2.*n3.b),m*.95); mRo=mix(mRo,cloth?.95:.6+.3*n3.g,m); if(!cloth){ mNm.xy+=(vec2(n3.g,n3.b)-.5)*m*near*1.2; } float e=m*(1.-m)*4.; mEm=mix(mEm,vec3(0.),m)+vec3(2.2,.36,.03)*hot*smoothstep(.45,1.,e)*smoothstep(.72,.95,tri(vP,pn,13.).b); mWet*=1.-m; mMe*=1.-m; }
 float fr=vHurt.y; if(fr>.003){ vec4 n3=tri(vP,pn,2.3), n4=tri(vP,pn,11.); float m=smoothstep(1.-fr*1.2,1.32-fr*1.2,n3.g*.55+n1.r*.3+up*.22); al=mix(al,vec3(.68,.78,.86)*(.75+.5*n4.b),m*(.5+.45*n4.r)); mRo=mix(mRo,.34+.4*n4.g,m); mNm.xy+=(n4.rg-.5)*m*.9; mWet*=1.-m; mMe*=1.-m; mEm*=1.-m*.6; }
 float du=vHurt.z; if(du>.003){ float m=smoothstep(1.02-du,1.5-du,.3+sho*.6+n1.r*.35); al=mix(al,vec3(.36,.335,.30)*(.8+.4*n2.g),m*.9); mRo=mix(mRo,.96,m); mWet*=1.-m; }
 if(vSu.w>.5) mEm+=al*vec3(1.25,1.02,.78)*1.1*(.35+.65*up)*powerAt(wP);
 mAl=al*mix(.55,1.,mAO);
}
`;
export function createMaterials(ctx: Ctx, pack: Pack, inst: THREE.DataTexture) {
  void ctx; const uni = { tInst: { value: inst }, tPal2: { value: pack.pal }, tWeave: { value: pack.weave }, uVeil: VEIL, uPower: U.uPower, uPowerN: U.uPowerN };
  const make = (clear: boolean) => {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0, side: clear ? THREE.DoubleSide : THREE.FrontSide }); m.name = clear ? 'dummy-clear' : 'dummy'; m.customProgramCacheKey = () => m.name + pack.surf0;
    m.onBeforeCompile = q => {
      const s = q as unknown as Sh; patchStandard(s as never); Object.assign(s.uniforms, uni);
      s.vertexShader = s.vertexShader.replace('void main() {', VERT(pack.surf0) + 'void main() {').replace('#include <begin_vertex>', '#include <begin_vertex>\n dummyVert();');
      s.fragmentShader = s.fragmentShader.replace('void main() {', FRAG(pack.file.tile ?? [1, .15, .45, .57, .13, 1, .5, .5]) + 'void main() {').replace('#include <color_fragment>', clear ? `dummySurf(); diffuseColor.rgb=mAl; { vec3 gv=normalize(vNormal); float f=1.-abs(dot(gv,normalize(vViewPosition))); float rib=smoothstep(.96,1.,abs(fract(vU2.x*2.6667+.5)*2.-1.)), op=clamp(.13+.55*f*f*f+rib*.12+.5*max(vHurt.x,vHurt.y)+.3*vHurt.z,0.,1.); if(uPass<.5){ if(ign(gl_FragCoord.xy+uFrame*5.588)>op) discard; } else if(ign(gl_FragCoord.xy)>.35) discard; diffuseColor.rgb=mix(vec3(.55,.60,.62),diffuseColor.rgb,min(1.,vHurt.x+vHurt.y+vHurt.z)); mRo=mix(.08,mRo,min(1.,vHurt.x+vHurt.y)); }` : 'dummySurf(); diffuseColor.rgb=mAl;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(mRo,.04,1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=mMe;')
        // 织纹、水珠的法线：按 uv 的屏幕导数搭切线
        .replace('#include <normal_fragment_maps>', '{ vec3 a=dFdx(-vViewPosition),b=dFdy(-vViewPosition); vec2 c=dFdx(vU2),d=dFdy(vU2); vec3 q1=cross(b,normal),q0=cross(normal,a), T=q1*c.x+q0*d.x, B=q1*c.y+q0*d.y; float k=max(dot(T,T),dot(B,B)); k=k==0.?0.:inversesqrt(k); normal=normalize(T*k*mNm.x+B*k*mNm.y+normal*mNm.z); }')
        .replace('#include <opaque_fragment>', 'reflectedLight.indirectDiffuse*=1.; outgoingLight=outgoingLight*mix(.7,1.,mAO)+mEm;\n#include <opaque_fragment>\n { vec3 wq=cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz; gl_FragColor.a=uPass>.5?distance(cameraPosition,wq):1.; }');
    }; return m;
  }; return { solid: make(false), clear: make(true) };
}
