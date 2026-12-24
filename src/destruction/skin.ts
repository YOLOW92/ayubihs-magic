// 在渲染模块的城市材质外面包一层（不改它）：伤痕按离爆心的距离渐变、跨构件连续；离开原位的灯和招牌闪几下就灭。
// 每个实例另存四个纹素：原位位姿、断电时刻、挨过哪几下；每一下的中心、半径、时刻在另一张表里。值都由 uNow 算，倒流自动退回去。
import * as THREE from 'three';
export const HITS = 512;
/** 每一下：0 中心、半径  1 另一端、强度  2 时刻、种类（0 焦 1 霜）、种子 */
export const hitData = new Float32Array(HITS * 3 * 4), hitTex = new THREE.DataTexture(hitData, HITS, 3, THREE.RGBAFormat, THREE.FloatType); hitTex.needsUpdate = true;
type Shader = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string };
const VERT = /* glsl */`
flat out vec4 vScar0; flat out vec4 vHit; out vec3 vRest; uniform highp sampler2D tInst; uniform float uNow;
vec4 instAt(int s,int k){ int w=textureSize(tInst,0).x/4; return texelFetch(tInst,ivec2((s%w)*4+k,s/w),0); }
`, VMAIN = /* glsl */`
{ int s=int(getIndirectIndex(gl_DrawID)); vec4 a=instAt(s,0), q=instAt(s,1); vHit=instAt(s,2); vRest=position+2.*cross(q.xyz,cross(q.xyz,position)+q.w*position)+a.xyz;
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
    sh.fragmentShader = sh.fragmentShader.replace(F0, 'flat in vec4 vScar0; vec4 vScar;').replace(/void main\(\)\s*\{/, FRAG + (lamp ? ROOM : '') + 'void main() {\n vScar=scarHere();'); if (lamp) { s.uniforms.uRoomA = { value: rooms.A }; s.uniforms.uRoomB = { value: rooms.B }; s.uniforms.uRoomN = rooms.n; const E0 = 'totalEmissiveRadiance=cE;'; if (sh.fragmentShader.includes(E0)) sh.fragmentShader = sh.fragmentShader.replace(E0, 'totalEmissiveRadiance=cE+diffuseColor.rgb*(inRoom(wP)*(1.-min(vC.b*5.,1.))*powerAt(wP));'); else console.warn('破坏：城市材质的写法变了，屋里的散射光没接上'); }
  }; m.customProgramCacheKey = () => base.customProgramCacheKey() + '-destr'; return { mat: m, use(t) { u.value = t; } };
}
