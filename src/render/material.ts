// 城市统一材质 + 给所有 MeshStandardMaterial 打的公共补丁。
//
// 【顶点属性】uv=米；uv1=(层号, 种子)；color=(环境光遮蔽, 脏污, 自发光, 露天)。没有 uv1/color 也能用（按 0 层、无遮蔽处理）。
// 【每实例伤痕】不用改材质，直接写实例颜色，默认白=完好：
//     batched.setColorAt(id, new THREE.Vector4(1-焦黑, 1-霜, 1-积灰, 1-余热))   四项都是 0..1；余热会在裂纹里发暗红光
//     instanced.setColorAt(i, new THREE.Color(1-焦黑, 1-霜, 1-积灰))            InstancedMesh 没有余热
//   伤痕按噪声阈值长出来，所以数值从 0 平滑推到 1 就是"蔓延"的动画，倒流时推回去即可。
// 【种子】floor(seed*8) 选 layers.json 里该层 palette 的第几个底色，桶内小数 (fract(seed*8)-0.5) 决定贴图错位；整面墙想让砖缝对齐就都用桶中心 (i+.5)/8。
// 【自发光】贴图颜色 × 底色 × color.b × 供电。1 = 灯箱；室内墙面烘好的灯光 0.05 到 0.35。
// 【玻璃】cityMaterial('glass') 也是不透明绘制（便宜、能进反射）：层号 29 = 从外面看进去有假室内，按世界坐标分间，从屋里往外看是透的（看背面，见 cThru）；其他层号 = 普通深色玻璃（车窗用）。
// 【窗后分间跟着楼走】知道构件原位的模块（破坏）在 begin_vertex 后面写一句 vShift=原位中心-batchingMatrix[3].xyz; 楼往下坐时窗里的屋子就不会滑，默认 0。
// 【坍塌断电】收到 collapse 事件后，附近构件上烘的灯光和窗里的灯自己闪几下灭掉（vDead）。
// 【自己的 MeshStandardMaterial】自动带格子灯、天穹遮蔽、贴花以外的全部光照；如果你自己写了 onBeforeCompile，在里面先调一次 patchStandard(shader)。
import { on as flag } from '../core/flags';
import { FROST_AT } from '../fx/v2/frost_glsl';
import * as THREE from 'three';
import { U, HASH, SKYVIS, LIGHTS_PARS, POWER, MAXD } from './shared';

/** 调试：?off=LIGHTS,PLANAR,VISMAP,DECAL,BREAK,HERO,SUN,ALL 关掉着色器里的某一段，量它花多少 */
const OFFS = (new URLSearchParams(location.search).get('off') ?? '').split(',').filter(Boolean), OFF = OFFS.map(k => `#define OFF_${k}\n`).join('');
// 背光面不采阴影贴图
// 投影灯没亮、像素在作用范围外、背光面：整段高光漫射都跳过。倒影里不算余晖（太弱看不出），落雷时才算
const LIGHTS_BEGIN = THREE.ShaderChunk.lights_fragment_begin.replaceAll('directLight.visible && receiveShadow', 'LVIS && receiveShadow').replaceAll('RE_Direct( directLight', 'if(LVIS) RE_Direct( directLight').replace(/([ \t]*)(getPointLightInfo|getSpotLightInfo|getSunLightInfo|getDirectionalLightInfo)\(([^;]*)\);/g, (m, _t, f) => `${m}\n#undef LVIS\n#define LVIS ( directLight.visible && dot( geometryNormal, directLight.direction ) > 0.0${f === 'getPointLightInfo' || f === 'getSpotLightInfo' ? ' && dot( directLight.color, vec3( 1.0 ) ) > 0.03' /* 作用半径边上弱到看不见的，不去采五下影子 */ + (OFFS.includes('HERO') ? ' && false' : '') : ' && (uPass<.5||uFlash.w>.02)' + (OFFS.includes('SUN') ? ' && false' : '')} )`)
  // 投影灯是火球，不是点：高光按半径/距离放宽，湿地上才是一大片暖光，也和格子灯那条路接得上
  .replace(/if\(LVIS\) RE_Direct\( directLight[^;]*;/, m => `float hr=material.roughness; material.roughness=min(1.,sqrt(hr*hr+uHeroR*.5/(length(pointLight.position-geometryPosition)+.3))); ${m} material.roughness=hr;`);
// 玻璃不采太阳的阴影（几乎没有漫射），但投影灯的要采，不然楼背后的爆炸会在正面玻璃上闪高光
const GLASS_LIGHTS = LIGHTS_BEGIN.replace(/LVIS && receiveShadow([^;]*?)getPointShadow/g, 'LVIS && HERO$1getPointShadow').replaceAll('LVIS && receiveShadow', 'false && receiveShadow').replaceAll('LVIS && HERO', 'LVIS && receiveShadow');
const WP = 'vec3 wP=cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz;';
// 格子灯自己算高光（GGX + Karis 的近似几何项 + 菲涅尔），比 three 的通用版省一半
const CLUSTER = /* glsl */`
#ifndef OFF_LIGHTS
{ ivec2 gc; if(uPass<.5&&gridCell(wP,gc)){ vec3 Nw=transformNormalByInverseViewMatrix(normal,viewMatrix), Vv=normalize(cameraPosition-wP), F0=material.specularColorBlended, dC=material.diffuseContribution*.31831, sD=vec3(0.), sS=vec3(0.); float r0=material.roughness, a0=r0*r0; bool shiny=r0<.72||F0.g>.1;
 float eye=dot(vViewPosition,vViewPosition), tier=1.; vec2 sj=(vec2(ign(gl_FragCoord.xy+uFrame*5.588),ign(gl_FragCoord.yx+uFrame*3.17+17.))-.5)*1.4; for(int t=0;t<2;t++){ if(t==1){ if(eye>1700.) break; tier=smoothstep(1700.,700.,eye); } /* 四十米外只算本格最亮的四盏 */ uvec4 q=gridSlot(gc,t); bool fin=false; for(int k=0;k<4;k++){ if(q[k]==255u){ fin=true; break; } uvec4 lc=lightAt(int(q[k])); vec3 L=lightPos(lc)-wP; float R=lightRange(lc), d2=dot(L,L), nl=dot(Nw,L); if(nl<=0.||d2>=R*R) continue; // 一盏灯只读一次贴图，照不到的马上筛掉
  vec3 col,ex; float len=sqrt(d2); L/=len; nl/=len; if(!lightCol(lc,L,d2,R,col,ex)||cLit<.5&&ex.z>.5) continue; float mc=max(col.r,max(col.g,col.b))*nl*(shiny?16.:1.); if(mc<.002) continue; nl*=smoothstep(.002,.008,mc); /* 太弱的不算；慢慢淡掉，湿路面的高光会把硬切放大成一道弧 */ float lv=lightVis(ex.x,L*len,len,R,sj)*tier; if(lv<=.01) continue;
  col*=nl*lv; sD+=col; if(shiny){ float a1=min(1.,a0+ex.y*.5/(len+.3)), a2=a1*a1; /* 光源不是点：高光按半径/距离放宽 */ vec3 H=normalize(L+Vv); float nh=max(dot(Nw,H),0.), lh=max(dot(L,H),.0), d=(nh*a2-nh)*nh+1.; float sp=a2/(12.566*d*d*max(.1,lh*lh)*(sqrt(a1)+.5)); sS+=col*sp*(F0+(1.-F0)*exp2(-9.28*lh)); } } if(fin) break; }
 reflectedLight.directDiffuse+=sD*dC; reflectedLight.directSpecular+=sS; } }
#endif
`;
const COMMON_PARS = `${OFF}#define SURFACE_LIGHTS\nuniform float uPass; uniform float uNow; uniform float uFrame; uniform vec4 uFlash; uniform float uHeroR; float cLit=1.; /* 0 = 自己就是灯箱，不吃常亮灯 */\n${HASH}${SKYVIS}${LIGHTS_PARS}`;
type Shader = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string; defines?: Record<string, unknown> };
/** 阴影采样：噪声逐帧转，交给 TAA 抹平；火光是横着宽的一团，半影以水平方向为主，竖直方向收窄免得地面自己挡自己 */
const SHADOW_PARS = THREE.ShaderChunk.shadowmap_pars_fragment.replaceAll('interleavedGradientNoise( gl_FragCoord.xy )', 'interleavedGradientNoise( gl_FragCoord.xy + uFrame * 5.588 )').replace('vec3 tangent = absDir.x > absDir.z ?', 'vec3 tangent = absDir.y < 0.97 ?').replace('bitangent * offset.y )', 'bitangent * offset.y * 0.3 )');
/** 坏法线、零长切线偶尔会算出 NaN：画面上只是一个点，可倒影图一生成 mip 就糊成一大片白光，所以在出口拦掉 */
const NANFIX = '\n { uvec3 nb=floatBitsToUint(gl_FragColor.rgb)&uvec3(0x7f800000u); if(nb.r==0x7f800000u||nb.g==0x7f800000u||nb.b==0x7f800000u) gl_FragColor.rgb=vec3(0.); } /* 看位不看比较：驱动会把 !(x<a) 改写成 x>=a */ \n';
/** 普通 PBR 材质的公共补丁：格子灯 + 天穹遮蔽 + 落雷环境光 */
export function patchStandard(s: Shader) {
  Object.assign(s.uniforms, U);
  s.fragmentShader = s.fragmentShader.replace('#include <shadowmap_pars_fragment>', SHADOW_PARS).replace('#include <common>', `#include <common>\n${COMMON_PARS}`)
    .replace('#include <lights_fragment_begin>', `${WP}\n${LIGHTS_BEGIN}\n${CLUSTER}`)
    .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n{ float sv=skyVis(wP,transformNormalByInverseViewMatrix(normal,viewMatrix))*(1.+uFlash.w*1.1); reflectedLight.indirectDiffuse*=sv; reflectedLight.indirectSpecular*=sv; }`)
    .replace('#include <opaque_fragment>', '#include <opaque_fragment>' + NANFIX);
}
export function installStandardPatch() { (THREE.MeshStandardMaterial.prototype as unknown as { onBeforeCompile: (s: Shader) => void }).onBeforeCompile = function patchStandardDefault(s) { patchStandard(s); }; }

const VERT_PARS = /* glsl */`
#include <common>
attribute vec2 uv1; varying vec2 vM; flat out vec2 vLS; varying vec4 vC; flat out vec4 vScar; 
#ifdef CITY_GLASS
flat out vec4 vPiece;
#else
uniform highp sampler2D tPal; flat out vec3 vPal;
#endif
flat out float vDead; flat out vec3 vShift; uniform vec4 uDead[4]; uniform int uDeadN; uniform float uNow;
`;
const VERT_COL = /* glsl */`
vM=uv; vLS=vec2(floor(uv1.x+.5),clamp(uv1.y,0.,.9999)); vC=vec4(1.,0.,0.,1.); vScar=vec4(0.);
#ifndef CITY_GLASS
 vPal=texelFetch(tPal,ivec2(int(floor(vLS.y*8.)),int(vLS.x)&31),0).rgb;
#endif
#if defined(USE_COLOR_ALPHA)
 vC=color;
#elif defined(USE_COLOR)
 if(dot(color,vec3(1.))>0.) vC.rgb=color;
#endif
#ifdef USE_INSTANCING_COLOR
 vScar.rgb=1.-instanceColor.rgb;
#endif
#ifdef USE_BATCHING_COLOR
 vScar=1.-getBatchingColor(getIndirectIndex(gl_DrawID));
#endif
vShift=vec3(0.);
`;
const VERT_LATE = /* glsl */`
#include <project_vertex>
vDead=1.;
#ifdef CITY_GLASS
// 构件中心的世界坐标，w=1 表示有：窗后分间按构件对齐，隔墙不会落在一块玻璃中间
#ifdef USE_BATCHING
 vPiece=vec4((modelMatrix*vec4(batchingMatrix[3].xyz,1.)).xyz+vShift,1.);
#elif defined(USE_INSTANCING)
 vPiece=vec4((modelMatrix*vec4(instanceMatrix[3].xyz,1.)).xyz+vShift,1.);
#else
 vPiece=vec4(0.);
#endif
if(max(abs(position.x),abs(position.z))>2.7) vPiece.w=0.; // 一整条的长窗照旧按世界坐标分间
#endif
// 塌楼时屋里先断电：离坍塌点近的闪几下就灭。按 now 求值
if(uDeadN>0){ vec4 q4=vec4(position,1.);
#ifdef USE_BATCHING
 q4=vec4(batchingMatrix[3].xyz,1.);
#elif defined(USE_INSTANCING)
 q4=vec4(instanceMatrix[3].xyz,1.);
#endif
 vec3 q=(modelMatrix*q4).xyz; float hi=0.;
#if defined(USE_BATCHING)||defined(USE_INSTANCING)
 hi=step(6.,q.y)*6.; // 楼往下坐时上半截歪出去、墙角的窗离楼心远，圈往外放一点，不然掉着掉着又亮了
#endif
 for(int i=0;i<uDeadN;i++){ vec4 d=uDead[i]; float a=uNow-d.w; if(a>0.&&distance(q.xz,d.xy)<d.z+hi&&(q.y>1.6||position.y>2.6||vScar.b+vScar.r>.05)) vDead=min(vDead,a>.7?0.:step(.45+a*.5,fract(sin(floor(uNow*17.)*12.9898+floor(q.x*.4)*7.1+floor(q.y*.31)*3.3)*43758.5453))*.8); } }
`;
const FRAG_PARS = /* glsl */`
#include <common>
${COMMON_PARS}${POWER}
precision highp sampler2DArray;
varying vec2 vM; flat in vec2 vLS; varying vec4 vC; flat in vec4 vScar; 
#ifdef CITY_GLASS
flat in vec4 vPiece;
#else
flat in vec3 vPal;
#endif
flat in float vDead; flat in vec3 vShift;
uniform sampler2DArray tAlb,tNrm,tHgt,tDecalA; uniform sampler2D tSign,tScreen,tRoom,tNoise,tDecals,tRefl; uniform vec4 uLay[32]; uniform float uWet; uniform int uDecN; uniform vec4 uEmis; uniform mat4 uReflMat; uniform vec4 uReflCam; uniform float uReflK;
vec3 cN,cE; float cReact=0., cThru=0., cBack=0.; /* 从屋里看窗：能透多少；1 + 玻璃上盖住多少，0 = 不是背面 */ float cF0,cR,cMet,cAO,cSpecAO,cPud,cPud2;
// 近处才看得到的水珠：xy 法线偏移，z 覆盖
vec3 drops(vec2 p, float dens){ vec2 i=floor(p); vec3 h=h33(vec3(i,7.)); vec2 d=fract(p)-.5-(h.xy-.5)*.5; float r=.09+.25*h.z*h.z, l=length(d*vec2(1.,.85))/r, m=step(1.-dens,fract(h.z*17.))*smoothstep(1.,.72,l); return vec3(d/r*m,m); }
mat3 frameOf(vec3 p, vec3 N, vec2 uv){ vec3 a=dFdx(p),b=dFdy(p); vec2 c=dFdx(uv),d=dFdy(uv); vec3 q1=cross(b,N),q0=cross(N,a); vec3 T=q1*c.x+q0*d.x, B=q1*c.y+q0*d.y; float m=max(dot(T,T),dot(B,B)); float s=m==0.?0.:inversesqrt(m); return mat3(T*s,B*s,N); }
// 平面反射：在微表面上抽几个法线，按反射距离投回镜像图，粗糙处自然被拉长
vec4 planar(vec3 P, vec3 N, vec3 V, float rough){
 vec3 R0=reflect(-V,vec3(0.,1.,0.)); vec4 q=uReflMat*vec4(P-R0*(P.y/max(R0.y,.05)),1.); vec2 uv0=q.xy/q.w; float base=q.w; float zr=textureLod(tRefl,clamp(uv0,.002,.998),2.+rough*4.).a; float D=clamp(zr-base,.3,90.);
 float a=rough*rough; vec3 T=normalize(cross(N,vec3(.0,.0,1.))+vec3(1e-4,0.,0.)),B=cross(N,T); vec4 s=vec4(0.); float ph=ign(gl_FragCoord.xy+uFrame*5.588)*6.2831853, j=fract(ign(gl_FragCoord.yx+uFrame*3.17+17.)); int n=rough<.08?2:3;
 float lod=clamp(log2(1.+a*D/(base+D)*uReflCam.w*.55),0.,6.);
 for(int i=0;i<n;i++){ float x=(float(i)+j)/float(n), t=a*sqrt(x/max(1.-x*.92,.05)), f=ph+float(i)*2.3999632; vec3 H=normalize(N+(T*cos(f)+B*sin(f))*t); vec3 R=reflect(-V,H); if(R.y<.015) R.y=.015; vec4 p=uReflMat*vec4(P+R*D,1.); vec2 uv=p.xy/p.w; vec2 e=smoothstep(vec2(0.),vec2(.04),uv)*smoothstep(vec2(0.),vec2(.04),1.-uv); float w=e.x*e.y; vec3 c=textureLod(tRefl,clamp(uv,.002,.998),lod).rgb; s+=vec4(min(c,vec3(60.)),1.)*w; }
 return s.a>.01?vec4(s.rgb/s.a,min(s.a/float(n),1.)):vec4(0.); }
`;
// 贴花：和灯同一张网格。在着色前改反照率、粗糙度、法线，所以焦痕、霜、裂缝都正常受光
const DECALS = /* glsl */`
float decE=1., decGl=0.; vec2 decPc=vec2(0.); /* decE：盖在自发光面上的霜压暗招牌；decGl、decPc：玻璃，在这块玻璃里的位置（0 中间，1 边上） */
/** 窗上的冰花：每格一朵，六根主枝，枝上斜着排满小刺。m 是米 */
float fern(vec2 m, float px){ float s=0.; m+=(textureLod(tNoise,m*.45,3.6).rg-.5)*.42; /* 揉弯：枝是弧的，不是贴纸雪花 */ for(int n=0;n<2;n++){ vec2 p=n==0?m*2.9:mat2(.8,.6,-.6,.8)*m*4.6+17.3, c0=floor(p-.5); float w0=px*(n==0?2.9:4.6); for(int j=0;j<2;j++) for(int i=0;i<2;i++){ vec2 c=c0+vec2(i,j); vec3 h=fract(sin(vec3(dot(c,vec2(127.1,311.7)),dot(c,vec2(269.5,183.3)),dot(c,vec2(419.2,371.9))))*43758.5453); vec2 q=p-c-.15-.7*h.xy; float a=atan(q.y,q.x)*.95492966+h.z*6., l=length(q), k=abs(fract(a)-.5)*1.0471976, u=l*cos(k), v=l*sin(k); /* u 沿枝，v 离枝 */
  float lh=fract(sin(floor(a)*4.7+h.z*91.)*437.5), L=lh<.34?.07:mix(.36,.65,lh), stem=smoothstep(.017*(1.-u/L)+.002+w0,.001,v)*step(u,L), bp=abs(fract((u-v*.75)*21.)-.5)/21., barb=smoothstep(.017+w0,.002,bp)*smoothstep((L-u)*.30+.012,(L-u)*.16,v+.05*fract(lh*13.+floor(u*21.)*.37))*step(u,L); s=max(s,max(stem*.9,barb*.62*(1.-.5*v/L))); } } return s; }
void decals(vec3 P, vec3 gn, float px, inout vec3 al, inout float ro, inout vec3 nw, inout float wet, inout vec3 em){
 ivec2 c; if(!gridCell(P,c)) return; for(int t=2;t<4;t++){ if(t==3&&px>.05) return; /* 四十五米外每格只看最大的四张 */ uvec4 q=gridSlot(c,t); for(int k=0;k<4;k++){ if(q[k]==255u) return; int id=int(q[k]);
  vec4 a=texelFetch(tDecals,ivec2(id,0),0); vec3 d=P-a.xyz; if(dot(d,d)>a.w*a.w*1.25+a.w*.4+.16) continue; /* 圆盘半径 r、厚 r/2+0.4 的外接球 */ vec4 b=texelFetch(tDecals,ivec2(id,1),0); float fc=dot(gn,b.xyz); if(fc<.25) continue; vec4 e=texelFetch(tDecals,ivec2(id,2),0);
  float kd=floor(b.w), h=dot(d,b.xyz); vec3 T=normalize(abs(b.y)>.9?vec3(1.,0.,0.)-b.xyz*b.x:cross(vec3(0.,1.,0.),b.xyz)),B=cross(b.xyz,T); vec2 g=vec2(dot(d,T),dot(d,B))/a.w; float r=length(g); if(r>=1.) continue; float cs=cos(e.z*6.2831853),sn=sin(e.z*6.2831853); vec2 g2=mat2(cs,sn,-sn,cs)*g;
  float age=e.y>0.?clamp((uNow-e.x)/e.y,0.,1.):1.; age=1.-(1.-age)*(1.-age); vec3 m=textureLod(tDecalA,vec3(g2*.5+.5,kd),max(0.,log2(px*256./a.w))).rgb; float f=smoothstep(.25,.6,fc)*smoothstep(a.w*.5+.4,a.w*.25,abs(h));
  if(kd<.5){ float s=smoothstep(1.-age,1.62-age,m.r+(m.g-.5)*.35)*f; /* 烟熏的边是渐淡的，不是剪纸 */ al=mix(al,vec3(.012,.011,.010)*(1.+m.g*2.),s*.93); al=mix(al,vec3(.16,.15,.14),m.b*f*.5*(1.-s)*age); ro=mix(ro,.92,s*.8); wet*=1.-s*.75; em+=vec3(3.,.55,.08)*smoothstep(.75,1.,m.r)*smoothstep(.62,.8,m.g)*exp(-(uNow-e.x)*.7)*f*3.; }
  else if(kd<1.5){ vec2 M=g*a.w+b.xy*7.; vec3 z0=textureLod(tNoise,M*.23,max(0.,log2(px*59.))).rgb, z1=mix((textureLod(tNoise,M*.61,max(0.,log2(px*156.))).rgb+textureLod(tNoise,mat2(.8,.6,-.6,.8)*M*.43+.4,max(0.,log2(px*110.))).rgb-1.)*.95+.5,textureLod(tNoise,M*2.3,max(0.,log2(px*590.))).rgb,.45*smoothstep(.016,.004,px)), z2=textureLod(tNoise,mat2(.6,.8,-.8,.6)*M*.071,max(0.,log2(px*18.))).rgb; /* 两层转开叠，看不出重复 */ f*=smoothstep(1.,.80,r+(z0.r-.5)*.30+(z1.r-.5)*.10); /* 按米取样：贴花多大，霜的颗粒都一样细 */
   if(decGl>.5){ /* 玻璃：冰花从四角往中间长 */ float e=dot(decPc,decPc)*.5, k=fern(M,px*3.1), s=smoothstep(1.02-age*1.02,1.30-age*1.02,m.r*.75+e*.55+(k-.4)*.30+(z0.r-.5)*.25)*f; float th=clamp(.50+.38*k+.30*smoothstep(.2,.9,e)+(z0.b-.5)*.35,0.,1.)*s; al=mix(al,vec3(.76,.84,.92)*(.60+.62*k+.2*z1.b),min(1.,th*1.35)); ro=mix(ro,.55,s); nw=normalize(nw+(T*(z1.r-.5)+B*(z1.g-.5)+(k-.5)*.25*T)*s*.7); wet*=1.-th; }
   else { float fl=gn.y>.6?1.:0., s=smoothstep(1.-age,1.13-age,m.r+(z0.b-.5)*.22+(z1.r-.5)*.10)*f, rim=smoothstep(.0,.05,s)*smoothstep(1.,.25,s); /* 前沿那一圈最白、长着细晶须 */ float th=clamp(mix(.50,.34,fl)+.85*(z0.r-.42)+1.1*(z2.r-.45)+.45*(z1.b-.5)+.62*m.r+rim*.45,.0,1.); float cv=s*mix(mix(.64,.97,th),mix(.26,.94,th),fl); vec3 wc=mix(vec3(.56,.65,.74),vec3(.86,.90,.94),th)*(.86+.28*z1.g); al=mix(al,wc,cv); ro=mix(ro,mix(.72,mix(.30,.70,th),fl),cv); nw=normalize(nw+(T*(z1.r-.5)+B*(z1.g-.5))*s*1.1+(T*(z0.r-.5)+B*(z0.g-.5))*s*.35); wet*=1.-s; decE*=1.-.80*cv; float gl=fract(dot(floor(M*62.),vec2(.7548777,.5698403))+z1.b); em+=vec3(.7,.85,1.)*step(.985,gl)*s*th*smoothstep(.02,.004,px)*.10; } }
  else if(kd<2.5){ float s=smoothstep(1.-age,1.05-age,m.r)*f; float cr=smoothstep(.15,.6,m.b)*s, pl=s*(1.-cr); al=mix(al,vec3(.15,.145,.135)*(.75+.5*m.g),pl*m.r*.55); al=mix(al,vec3(.006),cr*.96); ro=mix(ro,.9,max(cr,pl*.7)); nw=normalize(nw+vec3(m.g-.5,0.,fract(m.g*7.3)-.5)*pl*.45); wet*=1.-max(cr,pl*m.r*.9); }
  else if(kd<3.5){ float s=smoothstep(1.-age,1.5-age,m.r)*f; s*=.45+.55*smoothstep(.30,.62,m.g*.6+m.r*.5); /* 边缘和中间都有薄厚 */ vec3 dc=mix(vec3(.33,.31,.28),vec3(.15,.143,.13),clamp(wet,0.,1.)*.8); /* 落在湿地上的灰吸了水，发暗，不是一片雪 */ al=mix(al,dc*(.8+.4*m.g),s*.85); ro=mix(ro,.92,s); wet*=1.-s*.7; }
  else if(kd>4.5){ /* 树枝状焦痕：几层放射的枝，越往外分得越细，坐标先揉皱 */ vec2 q=g2+(textureLod(tNoise,g2*.42+e.z,max(0.,log2(px*108./a.w))).rg-.5)*.30*smoothstep(0.,.35,r)+(textureLod(tNoise,g2*1.9+e.z*3.,max(0.,log2(px*486./a.w))).rg-.5)*.075; float qr=length(q), an=atan(q.y,q.x)*.15915494+.5, s=smoothstep(.10,.02,qr+(m.g-.5)*.06), hot=s; for(int l=0;l<3;l++){ float n=floor(5.*exp2(float(l))+.5), x=an*n+float(l)*.37, id=floor(x), h=fract(sin(id*12.9898+float(l)*7.1+e.z*61.)*43758.5453), r0=l==0?0.:l==1?.16:.34, r1=mix(.40,.98,h)*(l==0?.9:l==1?.95:1.), d=abs(fract(x)-.5)/n*6.2831853*qr*a.w, w=(l==0?.060:l==1?.036:.022)*(1.-.65*smoothstep(r0,r1,qr))+px*.5; float c=smoothstep(w,w*.35,d)*step(r0,qr)*smoothstep(r1,r1-.04,qr)*step(.18,h+float(2-l)*.3); s=max(s,c); hot=max(hot,c*smoothstep(w*.7,0.,d)); s=max(s,.35*smoothstep(w*4.,w,d)*step(r0,qr)*smoothstep(r1,r1-.1,qr)); }
   float gw=smoothstep(age*1.05,age*1.05-.08,qr); s*=gw*f; float t=uNow-e.x; al=mix(al,vec3(.014,.012,.011),s*.92); ro=mix(ro,.93,s*.8); wet*=1.-s*.7; em+=vec3(6.,1.25,.18)*hot*gw*f*exp(-t*1.55)*(1.-smoothstep(1.8,3.,t)); }
  else { float s=smoothstep(1.-age,1.08-age,m.r)*f; wet=max(wet,s); cPud2=max(cPud2,s*smoothstep(.5,.8,m.r)); } } } }
`;
/** fx2=1：霜先从接缝和棱边长（特效模块的 frostAt） */
const FX2 = flag('fx2');
const DECALS_ON = !FX2 ? DECALS : DECALS.replace('void decals(', FROST_AT + 'void decals(').replace('smoothstep(1.-age,1.13-age,m.r+(z0.b-.5)*.22+(z1.r-.5)*.10)*f, rim=', 'smoothstep(1.-age,1.24-age,m.r*.62+.16+(z0.b-.5)*.30+(z1.r-.5)*.16+frostAt(gn,nw,al))*f, rim=').replace('float cv=s*mix(mix(.64,.97,th),mix(.26,.94,th),fl);', 'th=mix(th,clamp(th*1.25-.42+.60*frostAt(gn,nw,al)+.10,0.,1.),fl); float cv=s*mix(mix(.52,.97,th),mix(.08,.93,th*sqrt(th)),fl); ro=mix(ro,.10,s*fl*(1.-th)); if(fl>.5&&px<.0075){ float k=fern(M*.62,px*2.4)*smoothstep(.0075,.004,px)*s; cv=min(.96,cv+k*.55*(1.-th*.6)); th=min(1.,th+k*.45); nw=normalize(nw+T*(k-.4)*.18*s); } /* 近处看得见冻住的水长出来的枝晶 */');
/** 面的法线（视空间）。几何没有 normal 属性、或材质开了 flatShading 时，three 按平面着色编，不声明 vNormal：照它的办法用位置的偏导算，本来就朝着镜头，不用再按正反面翻 */
const GEO_N = /* glsl */`
#ifdef FLAT_SHADED
#define GEO_N normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)))
#else
#define GEO_N normalize(vNormal)
#endif
`;
const SURF = /* glsl */`
#ifdef OFF_ALL
 gl_FragColor=vec4(.1); return;
#endif
vec3 wP=cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz; float fD=gl_FrontFacing?1.:-1.; vec3 gV=GEO_N
#if defined(DOUBLE_SIDED) && !defined(FLAT_SHADED)
 *fD
#endif
; vec3 gW=transformNormalByInverseViewMatrix(gV,viewMatrix); vec3 Vw=normalize(cameraPosition-wP); float dist=length(vViewPosition); cPud=0.; cPud2=0.; cE=vec3(0.); cMet=0.;
{
 int li=int(vLS.x); vec4 LP=uLay[li&31]; float bk=floor(vLS.y*8.), fr=vLS.y*8.-bk-.5; vec3 pal=vPal; float pw=powerAt(wP);
 vec2 uv=vM*LP.x+fr*vec2(7.37,3.61); vec3 al; vec2 nm; float ro,hh; mat3 F=frameOf(-vViewPosition,gV,vM); float px=dist*.0011;
 vec4 n1=texture(tNoise,vM*vec2(.11,.07)+fr*3.1), n2=texture(tNoise,vM*vec2(.83,.045)+fr*5.3+bk*.17);
 if(li==27){ vec3 c=texture(tSign,vM).rgb; al=c*.6; nm=vec2(0.); ro=.55; hh=.5; cLit=0.; float fk=1.; if(vLS.y>.97){ float h=h11(vLS.y*917.+floor(wP.x*.2)*3.1+floor(wP.z*.2)*7.7), T=5.+7.*h, u=uNow/T+h*9., a=fract(u)*T, d=.1+.3*h11(floor(u)+h*31.); fk=a<d?step(.55,h11(floor(uNow*24.)+h*77.))*.8:1.; } /* 灯管接触不良：每 5 到 12 秒闪一阵 */ cE=c*vC.b*uEmis.x*pw*fk; cMet=0.; }
 else if(li==28){ // 大屏：两条节目之间横推；近看有 LED 点阵
  /* 每块屏各走各的：多久换一条、从哪条开始、按什么顺序放都由自己的种子定，长短也不齐；八条放完才换顺序，前后两条不会一样 */ float sd=vLS.y*731.7, r1=h11(sd+.3), r2=h11(sd+7.1), u=uNow/mix(7.,12.,r1)+r2*37., tt=u+.32*sin(u*1.7+r1*6.28), id=floor(tt), f=smoothstep(.90,1.,fract(tt)); vec2 p=clamp(vM,0.,1.); float x=p.x+f; float cid=id+step(1.,x); x=fract(x); float cy=floor(cid/8.), ci=mod(mod(cid,8.)*(1.+2.*floor(h11(sd+cy*3.7)*4.))+2.*floor(h11(sd+cy*5.3)*4.)+floor(r2*8.),8.); cLit=0.; cReact=max(smoothstep(.88,.92,fract(tt)),1.-smoothstep(.0,.03,fract(tt)))*.95; vec2 cell=vec2(mod(ci,2.),floor(ci*.5)); vec2 z=(vec2(x,p.y)-.5)*(1.-.05*fract(tt))+.5; vec2 s=(cell+clamp(z,.004,.996))*vec2(.5,.25);
  vec3 c=textureGrad(tScreen,s,dFdx(vM)*vec2(.5,.25),dFdy(vM)*vec2(.5,.25)).rgb; vec2 led=vM*vec2(960.,480.); float fw=max(length(dFdx(led)),length(dFdy(led))); vec2 lq=abs(fract(led)-.5); float dot_=mix(smoothstep(.5,.22,max(lq.x,lq.y))*1.7,1.,smoothstep(.25,.7,fw)); al=vec3(.02); nm=vec2(0.); ro=.6; hh=.5; cE=c*c*(3.-2.*c)*uEmis.y*max(vC.b,.0)*pw*dot_+vec3(.01,.011,.013); if(pw<.999&&pw>.01) cE*=step(.5,h21(floor(vec2(vM.y*40.,uNow*20.)))); }
 else {
  // 打破平铺：各向同性的层用噪声在两份（第二份旋转错位）之间切换，只有交界处才采两次
  float k=0.;
#ifndef OFF_BREAK
  if(li==13||li==1||li==2||li==17||li==30) k=smoothstep(.485,.515,n1.g);
#endif
  vec2 gx=dFdx(vM)*LP.x,gy=dFdy(vM)*LP.x; vec4 a=vec4(0.); nm=vec2(0.); hh=0.;
  if(k<1.){ a=textureGrad(tAlb,vec3(uv,vLS.x),gx,gy)*(1.-k); nm=(textureGrad(tNrm,vec3(uv,vLS.x),gx,gy).rg*2.-1.)*(1.-k); hh=textureGrad(tHgt,vec3(uv,vLS.x),gx,gy).r*(1.-k); }
  if(k>0.){ mat2 M=mat2(.8,.6,-.6,.8); vec2 u2=M*uv*.93+vec2(.37,.71); gx=M*gx*.93; gy=M*gy*.93; a+=textureGrad(tAlb,vec3(u2,vLS.x),gx,gy)*k; vec2 m2=textureGrad(tNrm,vec3(u2,vLS.x),gx,gy).rg*2.-1.; nm+=vec2(m2.x*.8-m2.y*.6,m2.x*.6+m2.y*.8)*k; hh+=textureGrad(tHgt,vec3(u2,vLS.x),gx,gy).r*k; }
  al=a.rgb*pal*(1.+fr*.18); ro=clamp(a.a*LP.z,.04,1.); cMet=LP.y; al*=.82+.36*n1.r; cE=al*vC.b*uEmis.z*(li==31&&abs(fr+.25)<.1?1.:pw); /* 种子小数落在四分之一处 = 自带电瓶（车灯），停电不灭 */
  if(li==21){ ro=.055+.10*vC.g*n1.r; cMet=0.; nm*=.35; } /* 车漆：清漆层决定高光，底色只管漫射 */
  if(li==19&&fr>.47){ // 垃圾袋的薄膜（种子小数 .985）：奶白半透，贴着东西的地方（COLOR_0.g）透出里面的纸、纸箱、瓶子；细碎的皱
   vec2 q1=texture(tNoise,vM*1.9+bk*.31).rg, q3=texture(tNoise,vM*2.6+bk*.17+.37).rg; vec4 q2=texture(tNoise,vM*vec2(5.3,2.1)); vec3 c=mix(vec3(.33,.23,.14),vec3(.56,.55,.52),smoothstep(.46,.55,q1.r)); c=mix(c,q3.r>.5?vec3(.13,.21,.33):vec3(.36,.13,.10),smoothstep(.56,.60,q3.g)); c=mix(c,vec3(.06,.065,.07),smoothstep(.42,.37,q1.g));
   al=mix(vec3(.50,.52,.53)*(.75+.35*pal)*(.8+.4*n1.r),c,smoothstep(.10,.72,vC.g+(q3.r-.5)*.5)*.66); nm=(q2.rg-.5)*.9; ro=.17+.16*q2.b; } }
 float por=LP.w, ex=vC.a*uWet;
 // 脏污：流挂 + 角落积灰
 float dg=li==19&&fr>.47?.12:vC.g; if(dg>.003){ float m=smoothstep(1.02-dg*.75,1.35-dg*.45,n2.r*.62+n1.b*.45+(1.-vC.r)*.35); al=mix(al,al*vec3(.34,.31,.27),m*.85); ro=mix(ro,.85,m*.5); }
 vec3 nv=normalize(F[0]*nm.x-F[1]*nm.y+gV*sqrt(max(1.-dot(nm,nm),.04))); vec3 nw=transformNormalByInverseViewMatrix(nv,viewMatrix);
 // 伤痕
 float ch=vScar.r,fs=vScar.g,du=vScar.b,ht=vScar.a; vec4 n3=vec4(.5); if(ch+fs+du+ht>.003) n3=textureGrad(tNoise,vM*.45+fr,dFdx(vM)*.45,dFdy(vM)*.45);
 if(ch>.003){ float m=smoothstep(1.-ch*1.15,1.25-ch*1.15,n3.r*.6+n1.g*.4); al=mix(al,vec3(.013,.012,.011)*(1.+n3.b*2.),m*.95); ro=mix(ro,.9,m); cMet*=1.-m; cE*=1.-m; ex*=1.-m*.7; }
 // 雨后：朝上的面全湿，墙面顺着流挂湿，多孔材料变深，平地低处积水
 float up=gW.y, wet=ex*smoothstep(-.1,.55,up)+ex*(1.-smoothstep(0.,.5,abs(up)))*smoothstep(.5,.78,n2.g+.18*(1.-por))*.8; wet=min(wet,1.);
 vec3 em=vec3(0.); 
#ifndef OFF_DECAL
 if(uDecN>0&&uPass<.5) decals(wP,gW,px,al,ro,nw,wet,em); cE=cE*decE+em;
#endif

 if(up>.965&&abs(wP.y)<.6&&uPass<.5){ float p=texture(tNoise,wP.xz*.021+.13).r*.62+texture(tNoise,wP.xz*.083).g*.38; cPud=smoothstep(.535,.60,p-(hh-.5)*.10-(1.-vC.r)*-.08)*ex*step(.5,vC.a)*wet; cPud=max(cPud,cPud2); }
 if(fs>.003){ float m=smoothstep(1.-fs*1.2,1.3-fs*1.2,n3.g*.5+n1.r*.3+max(up,0.)*.2); vec4 n4=texture(tNoise,vM*2.3); al=mix(al,vec3(.70,.80,.88)*(.8+.4*n4.b),m*(.45+.5*n4.r)); ro=mix(ro,.32+.4*n4.g,m); nw=normalize(nw+(n4.rgb-.5)*m*.45); wet*=1.-m; cPud*=1.-m; cMet*=1.-m; cE*=1.-m*.6; }
 if(du>.003){ float m=smoothstep(1.02-du,1.5-du,.35+max(up,0.)*.55+n3.r*.35); al=mix(al,vec3(.36,.335,.30)*(.8+.4*n3.g),m*.9); ro=mix(ro,.96,m); wet*=1.-m*.8; cPud*=1.-m; cMet*=1.-m; }
 if(li!=27&&li!=28&&li!=31) cE*=1.-min((ch+du)*4.,1.); cE*=vDead; // 烘在构件上的室内灯光：塌下来（带灰带焦）就灭；招牌灯管看供电和坍塌
 if(ht>.003){ float c=smoothstep(.62,.93,n3.b); cE+=vec3(6.,1.1,.12)*ht*ht*(c+.08)*(.7+.3*sin(uNow*3.+n1.r*40.)); }
 // 墙脚：溅起的泥水，发黑返潮
 if(abs(up)<.4&&wP.y<1.1&&li!=27&&li!=28){ float m=smoothstep(.75,.0,wP.y-.12-n1.b*.35-n2.r*.25)*vC.a; al*=1.-.5*m; wet=max(wet,m*.7); }
 if(li==14){ float m=smoothstep(.50,.80,n1.b*.55+texture(tNoise,vM*.37).g*.6-(hh-.5)*.25); al=mix(al*(.55+.35*n1.g),vec3(.045),m*.85); }
 al*=mix(1.,.36,wet*por); ro=mix(ro,min(ro,mix(.12,.36,ro)*(.65+.7*n1.g)),wet*.92);
 if(por<.2&&ex>.3&&dist<9.&&uPass<.5&&li!=27&&li!=28){ float fa=smoothstep(9.,5.,dist)*ex; vec3 d1=drops(vM*105.,.5),d2=drops(vM*62.+3.7,.3); vec3 d=(d1+d2)*fa; nw=normalize(nw+transformNormalByInverseViewMatrix(normalize(F[0]*d.x+F[1]*d.y+gV*.001),viewMatrix)*length(d.xy)*.45); ro=mix(ro,.05,min(d.z,1.)); }
 if(cPud>.001){ vec2 w1=texture(tNoise,wP.xz*.9+uNow*vec2(.021,.013)).rg-texture(tNoise,wP.xz*.9+vec2(.02,.0)+uNow*vec2(.021,.013)).rg; nw=normalize(mix(nw,vec3(w1.x*.05,1.,w1.y*.05),cPud)); al*=1.-.35*cPud; ro=mix(ro,.028,cPud); }
 cR=ro; cAO=vC.r*mix(1.,.72+.28*smoothstep(.0,.45,hh),.8); cSpecAO=mix(cAO,1.,cPud*.6); cN=normalize((viewMatrix*vec4(nw,0.)).xyz); diffuseColor.rgb=al;
}
`;
const GLASS = /* glsl */`
#define SEE_THRU
vec3 wP=cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz; vec3 gV=GEO_N; if(dot(gV,vViewPosition)<0.) gV=-gV; vec3 gW=transformNormalByInverseViewMatrix(gV,viewMatrix); vec3 Vw=normalize(cameraPosition-wP); float dist=length(vViewPosition); cPud=0.; cPud2=0.; cE=vec3(0.); cMet=0.; cF0=.05; cAO=vC.r; cSpecAO=vC.r;
{
 int li=int(vLS.x); bool bk=li==29&&!gl_FrontFacing; float pw=powerAt(wP); vec3 T=normalize(vec3(-gW.z,0.,gW.x)+vec3(1e-5,0.,0.)); vec4 n1=texture(tNoise,vM*vec2(.9,.12)+vLS.y*3.), n0=texture(tNoise,vec2(dot(wP,T),wP.y)*.013+vLS.y);
 vec3 tint=vec3(.012,.016,.017); float F0w=1.; vec3 inside=vec3(0.);
 if(li==29&&!bk&&abs(gW.y)<.5){
  // 分间：有构件中心就按中心归房间，同一块玻璃里不会出现隔墙；一层店面三格连成一大间，后墙贴图镜像接续
  vec3 wR=wP+vShift, pc=vPiece.w>.5?vPiece.xyz:wR; float s=dot(wR,T), y=wR.y-.15, yc=pc.y-.15; float fl=yc<3.8?0.:1.+floor((yc-3.8)/3.2), y0=fl<.5?0.:3.8+(fl-1.)*3.2, Hh=fl<.5?3.8:3.2; float side=floor(dot(pc,gW)*.2+.5), nt=fl<.5?3.:1., Wd=4.2*nt; float sh=h21(vec2(fl,side))*Wd; float rm=floor((dot(pc,T)+sh)/Wd), ux=clamp((s+sh)/Wd-rm,.004,.996);
  vec3 rnd=h33(vec3(rm,fl,side+3.)); vec3 rd=vec3(-dot(Vw,T),-Vw.y,dot(Vw,gW)); rd.z=max(rd.z,.06); // 房间坐标：x 沿墙，y 上，z 往里
  vec2 p=vec2(ux*2.-1.,clamp((y-y0)/Hh*2.-1.,-.99,.99)); vec3 r=vec3(rd.x/(Wd*.5),rd.y/(Hh*.5),rd.z/3.8); // 归一化盒子 x,y∈[-1,1] z∈[0,1]
  vec2 sg=vec2(r.x<0.?-1.:1.,r.y<0.?-1.:1.); vec3 t3=vec3((sg-p)/(sg*max(abs(r.xy),1e-4)),1./r.z); // 符号和下限同源，视平线上才不会跑飞成一条亮线
  float t=min(t3.x,min(t3.y,t3.z)); vec3 hp=vec3(p,0.)+r*t; float pz=1./(1.+hp.z*1.0); float ft=(hp.x*.5+.5)*nt, fk=min(floor(ft),nt-1.), fu=ft-fk; if(mod(fk,2.)>.5) fu=1.-fu; vec2 q=clamp(vec2(fu*2.-1.,hp.y)*pz*.5+.5,.004,.996); if(fl<.5&&t3.x<=min(t3.y,t3.z)) q=vec2(.26+.48*hp.z,hp.y*.25+.5); q.y=1.-q.y; // 店铺侧墙也贴后墙的货架； 透视投回房间正视图（后墙占一半）
  float fix_=step(.004,vC.b), fh=h21(vec2(fl*3.1+7.,side*1.7)); float id=fix_>.5?floor(vC.b*16.):fl<.5?floor(rnd.x*4.):4.+floor((rnd.y*17.-floor(rnd.y*17.)<.45?fh:rnd.x)*11.999); /* 同层多半是同一家 */ vec2 cell=vec2(mod(id,4.),floor(id*.25)); vec2 lq=(cell+q)*.25; float lod=log2(max(dist*.0011/4.2*512.,1.)); vec3 room=textureLod(tRoom,lq,lod).rgb; room*=1.+(texture(tNoise,q*7.+id*.13).a+texture(tNoise,q*3.1).b-1.)*.30*smoothstep(4.5,1.2,dist);
  // 从街上仰看大多只看到天花和墙顶：天花压暗、只留灯管亮，墙从下往上渐暗，免得整排窗像白纸板
  { float lm=dot(room,vec3(.3,.6,.1)); if(t3.y<=min(t3.x,t3.z)&&r.y>0.) room*=mix(.30,1.35,smoothstep(.86,1.,lm)); else room*=mix(1.05,.55,smoothstep(-.2,1.,hp.y)); room*=mix(1.,.72,hp.z*.6); }
  float lit=fix_>.5?1.:step(1.-(fl<.5?.86:mix(.16,.74,fract(fh*5.7))),rnd.y); lit*=pw>.995?1.:step(rnd.z*.9+.05,pw)*step(.35,h21(vec2(floor(uNow*14.),rm))); vec3 warm=mix(vec3(1.05,.93,.78),vec3(.92,.98,1.06),step(.45,fract(rnd.z*7.3))); { { vec3 Bw=(vec4(frameOf(-vViewPosition,gV,vM)[1],0.)*viewMatrix).xyz; float tilt=1.-abs(normalize(Bw+vec3(0.,1e-5,0.)).y); lit*=1.-smoothstep(.0008,.012,tilt-.004*h21(vec2(rm,floor(uNow*18.)))); } } /* 楼一歪，屋里的灯闪几下就灭 */ lit*=vDead; float lv=fix_>.5?.62:fract(rnd.z*13.7); inside=room*warm*uEmis.w*lit*mix(.34,1.2,lv)+room*.03;
  if(fl>.5&&fract(rnd.x*13.3)>.35){ float bi=floor(ux*8.), hh=h21(vec2(rm*7.+bi,fl+side*3.)); float top=hh>.42?.05+.26*fract(hh*9.7):.0; float in_=step((y-y0)/Hh-.28,top)*step(.08,fract(ux*8.)+hh*.3)*lit; inside=mix(inside,inside*.10+vec3(.012,.013,.016)*(1.+fract(hh*5.)*3.),in_*.9); } // 贴着窗台堆的柜子、纸箱、文件，逆光只见剪影
  float bl=fract(rnd.y*31.7); if(fl>.5&&bl>.56){ // 帘子：百叶（透光条）或布帘（竖褶），只放下一部分
   float yy=1.-(y-y0)/Hh, u=ux; float isB, sl; vec3 cur; if(bl>.76){ isB=step(yy,.24+.5*fract(rnd.x*9.1)); float c=fract(yy*Hh*20.); float aa=clamp(dist*.0011*20.*3.,0.,1.); sl=mix(.55+.45*smoothstep(.15,.45,abs(c-.5)),.8,aa); cur=vec3(.60,.61,.60); } else { float e=.16+.2*fract(rnd.x*7.7); isB=step(min(u,1.-u),e); sl=.72+.28*sin(u*170.+sin(yy*5.)*1.5); cur=mix(vec3(.62,.56,.47),vec3(.42,.46,.5),fract(rnd.x*5.)); }
   inside=mix(inside,cur*sl*(warm*uEmis.w*.20*lit*(.5+lv)+.035),isB*.92); }
  tint=vec3(.004,.005,.005); cF0=.13;
 }
 // 玻璃本身：每块板角度略有差，雨痕稍糊，表面一层薄灰
 vec3 wob=(h33(vec3(floor(vM*.5),vLS.y*91.))-.5)*.008+(n0.rgb-.5)*.012; float smear=smoothstep(.55,.9,n1.r)*vC.a; vec3 nw=normalize(gW+wob+(n1.gbr-.5)*.03*smear); cR=mix(.045,.16,smear); if(dist<8.&&vC.a>.3&&uPass<.5){ vec3 d=drops(vM*88.,.5)+drops(vM*47.+1.3,.28); d*=smoothstep(8.,4.,dist); nw=normalize(nw+(T*d.x-vec3(0.,1.,0.)*d.y)*.5); inside*=1.+d.y*.9; } cN=normalize((viewMatrix*vec4(nw,0.)).xyz); float dg=vC.g*.5;
 float ch=vScar.r,fs=vScar.g,du=vScar.b; vec4 n3=texture(tNoise,vM*.6+vLS.y); float cov=clamp(du*1.2*n3.r+fs*(.4+.8*n3.b)+ch*n3.g*1.3,0.,1.); vec3 cc=(vec3(.36,.33,.30)*du+vec3(.75,.84,.92)*fs+vec3(.015)*ch)/max(du+fs+ch,1e-3);
 diffuseColor.rgb=mix(tint+dg*.03,cc,cov); cR=mix(cR,.75,cov); cE=inside*(1.-cov)*(1.-.35*pow(1.-max(dot(Vw,gW),0.),4.)); cF0=mix(cF0,.04,cov);
 // 站在屋里看窗（29 层的背面）：近处直接看得见街，和旁边打破了的那扇是同一片景；斜看才有反光，落了灰、霜、焦的地方不透。二十来米外（从破口看到对面那排窗、从窗框缝里漏出来的一线）收成普通深色玻璃，免得漏天光
 if(bk&&uPass<.5){ cBack=1.+cov; cThru=1.-clamp(max(0.,.85*pow(1.-max(dot(Vw,gW),0.),5.)-.05)+smoothstep(.12,.55,cov)+smoothstep(16.,24.,dist),0.,1.); cF0=min(.35,cF0/max(1.-cThru,.15)); }
 // 车窗（31 层、COLOR_0.b = 透过率）：抖动透明，看得见座椅和方向盘；斜着看、脏了才不透。噪点交给 TAA 抹平，反射按留下的比例补回来
 if(li==31&&vC.b>.02){ if(uPass>.5) discard; /* 倒影里不画，店里的灯才照得进湿地 */ float op=clamp((vC.b>.9?max(0.,.85*pow(1.-max(dot(Vw,gW),0.),5.)-.05)/* 店面大玻璃：正着看全透，斜看才有反光，省得一片网点 */:(1.-vC.b)+.85*pow(1.-max(dot(Vw,gW),0.),3.))+smoothstep(.12,.55,cov),0.,1.); if(ign(gl_FragCoord.xy+uFrame*5.588)>op) discard; cF0=min(.35,cF0/op); }
}
`;
// 玻璃上的贴花：焦黑、霜、灰把玻璃盖住，屋里的光跟着挡掉。放在表面着色之后，街区自己的窗材质也一起生效
const GLASSDEC = /* glsl */`
if(uDecN>0&&uPass<.5){ float w=1.,ro=cR; vec3 em=vec3(0.), al=diffuseColor.rgb, nw=transformNormalByInverseViewMatrix(cN,viewMatrix); decGl=1.;
#ifdef CITY_GLASS
 if(vPiece.w>.5){ vec3 q=wP-vPiece.xyz; decPc=vec2(clamp(length(q-gW*dot(q,gW)-vec3(0.,q.y,0.))/.95,0.,1.),clamp(abs(q.y)/.66,0.,1.)); }
#endif
 decals(wP,cBack>0.?-gW:gW/* 从屋里看，盖在外面那一面上 */,length(vViewPosition)*.0011,al,ro,nw,w,em); float cv=min(1.,(1.-w)*1.3); if(cv>.004){ diffuseColor.rgb=al; cR=ro; cE=cE*(1.-cv*.97)+em; cF0=mix(cF0,.04,cv); cThru*=1.-cv; if(cBack>0.) cBack=max(cBack,1.+cv); cN=normalize((viewMatrix*vec4(nw,0.)).xyz); } }
#ifdef SEE_THRU
 if(cThru>0.&&ign(gl_FragCoord.xy+uFrame*5.588)>=1.-cThru) discard; if(cBack>1.3) cN=-cN; /* 放在贴花后面，外面结的霜、糊的焦在屋里也挡光，而且是外头的光透进来照亮的。街区自己的窗没有这一段，照样能提前剔除 */
#endif
`;
const AFTER = /* glsl */`
{ float sv=skyVis(wP,transformNormalByInverseViewMatrix(normal,viewMatrix))*(1.+uFlash.w*1.1); reflectedLight.indirectDiffuse*=sv*cAO; reflectedLight.indirectSpecular*=mix(sv,1.,cRef)*cSpecAO; }
`;
const REFL = /* glsl */`
float cRef=0.;
#ifndef OFF_PLANAR
 if(uPass<.5&&uReflCam.w>1.&&gW.y>.93&&abs(wP.y)<.5&&material.roughness<.62){ vec4 pr=planar(wP,normalize(mix(vec3(0.,1.,0.),transformNormalByInverseViewMatrix(normal,viewMatrix),.55)),Vw,material.roughness); cRef=pr.a*uReflK*(1.-smoothstep(.45,.62,material.roughness)); radiance=mix(radiance,pr.rgb,cRef); }
#endif
`;
/** 调试：?dbg=vis|n|rough|ao|alb|ind|dir|spec|scar|em 看中间量。写在着色器里而不是 defines 里，别的模块克隆的材质也生效 */
const DBG = { vis: 'vec3(skyVis(wP,nW))', n: 'nW*.5+.5', rough: 'vec3(cR)', ao: 'vec3(cAO)', alb: 'diffuseColor.rgb', ind: 'reflectedLight.indirectDiffuse', spec: 'totalSpecular', dir: 'reflectedLight.directDiffuse', scar: 'vScar.rgb', em: 'cE' } as Record<string, string>, dbg = new URLSearchParams(location.search).get('dbg');
function patchCity(s: Shader, glass: boolean) {
  Object.assign(s.uniforms, U);
  s.vertexShader = s.vertexShader.replace('#include <common>', VERT_PARS).replace('#include <color_pars_vertex>', '').replace('#include <color_vertex>', VERT_COL).replace('#include <project_vertex>', VERT_LATE); if (dbg) s.fragmentShader = `#define DBG ${DBG[dbg] ?? 'vec3(1.)'}\n` + s.fragmentShader; if (glass) { s.vertexShader = '#define CITY_GLASS\n' + s.vertexShader; s.fragmentShader = '#define CITY_GLASS\n' + s.fragmentShader; }
  s.fragmentShader = s.fragmentShader.replace('#include <common>', FRAG_PARS.replace('uniform vec4 uLay[32];', `const vec4 uLay[32]=vec4[32](${U.uLay.value.map(v => `vec4(${v.toArray().map(x => x.toFixed(5)).join(',')})`).join(',')});`) /* 层表写死进着色器：每换一次材质少传 32 个 vec4 */ + DECALS_ON).replace('#include <color_pars_fragment>', '').replace('#include <color_fragment>', '')
    .replace('#include <shadowmap_pars_fragment>', SHADOW_PARS).replace('#include <map_fragment>', GEO_N + (glass ? GLASS : SURF)).replace('#include <roughnessmap_fragment>', (glass ? GLASSDEC : '') + 'float roughnessFactor=cR;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=cMet;')
    .replace('#include <normal_fragment_maps>', 'normal=cN;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance=cE;')
    .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${glass ? 'material.specularColor=vec3(cF0); material.specularColorBlended=vec3(cF0);' : ''}`).replace('#include <lights_fragment_begin>', `${glass ? GLASS_LIGHTS : LIGHTS_BEGIN}\n${CLUSTER}`).replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${glass ? 'float cRef=0.;' : REFL}`)
    .replace('#include <aomap_fragment>', AFTER)
    .replace('#include <opaque_fragment>', '#include <opaque_fragment>' + NANFIX + ' if(uPass>.5) gl_FragColor.a=length(cameraPosition-wP); else gl_FragColor.a=cReact>0.?2.+cReact:1.;\n#ifdef DBG\n if(uPass<.5){ vec3 nW=transformNormalByInverseViewMatrix(normal,viewMatrix); gl_FragColor.rgb=DBG; }\n#endif\n');
}
export function makeCityMaterial(kind: 'opaque' | 'glass') {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: kind === 'glass' ? THREE.DoubleSide : THREE.FrontSide }); m.name = 'city-' + kind; m.envMapIntensity = 1;
  m.onBeforeCompile = s => patchCity(s as never, kind === 'glass'); m.customProgramCacheKey = () => 'city-' + kind; m.blending = THREE.NoBlending; return m;
}
void MAXD;
