// 渲染模块内部共用的 uniform 和 GLSL 片段。所有材质引用同一批 uniform 对象，改一处全城生效。
import * as THREE from 'three';

const tex = (d: ArrayBufferView, w: number, h: number, f: THREE.PixelFormat, t: THREE.TextureDataType, i?: THREE.PixelFormatGPU) => { const x = new THREE.DataTexture(d as never, w, h, f, t); if (i) x.internalFormat = i; x.magFilter = x.minFilter = THREE.NearestFilter; x.generateMipmaps = false; x.needsUpdate = true; return x; };
/** 网格：以原点为中心 256x256 米，4 米一格，每格最多 8 盏灯 + 8 个贴花；底部 3 行拼进 192 盏表面灯，共用一个采样器 */
export const GRID = 64, CELL = 4, MAXL = 192, MAXD = 200, DECAL_W = 512;
/** 灯的八面体阴影图集：每盏灯一格 96x96，16 列 12 行；第 0 行给瞬时的灯，其余给常亮的灯 */
export const OCT = 96, OCOLS = 16, OROWS = 12;
const gridBuf = new Uint32Array(GRID * (GRID + 3) * 4); gridBuf.fill(0xffffffff, 0, GRID * GRID * 4);
const decalBuf = new Float32Array(DECAL_W * 6 * 4);
export const lightData = new Float32Array(MAXL * 4 * 3), /** 表面着色用的灯：一盏压成一个 128 位纹素，拼在 tGrid 底部三行 */ lightPack = gridBuf.subarray(GRID * GRID * 4), decalData = decalBuf.subarray(0, DECAL_W * 3 * 4), /** 破坏伤痕记录：拼在 tDecals 底部三行，省一个采样器 */ hitData = decalBuf.subarray(DECAL_W * 3 * 4), gridData = new Uint8Array(gridBuf.buffer, 0, GRID * GRID * 16);
export const lightTex = tex(lightData, MAXL, 3, THREE.RGBAFormat, THREE.FloatType), gridTex = tex(gridBuf, GRID, GRID + 3, THREE.RGBAIntegerFormat, THREE.UnsignedIntType, 'RGBA32UI'), lightTex2 = gridTex, decalTex = tex(decalBuf, DECAL_W, 6, THREE.RGBAFormat, THREE.FloatType);
const blank = tex(new Uint8Array([128, 128, 128, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
const u = <T>(value: T) => ({ value });

/** 可平铺噪声：r 低频云状，g 另一张，b 脊状，a 白噪声 */
function noiseTex() {
  const N = 256, d = new Uint8Array(N * N * 4), rnd = (() => { let a = 1234567; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })();
  const lay = (seed: number, base: number, oct: number, ridge: boolean) => { const o = new Float32Array(N * N); let amp = 1, tot = 0; for (let k = 0; k < oct; k++) { const n = base << k, g = new Float32Array(n * n); for (let i = 0; i < g.length; i++) g[i] = rnd(); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = x / N * n, v = y / N * n, i = u | 0, j = v | 0, a = u - i, b = v - j, s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b), i1 = (i + 1) % n, j1 = (j + 1) % n; let q = (g[j * n + i] * (1 - s) + g[j * n + i1] * s) * (1 - t) + (g[j1 * n + i] * (1 - s) + g[j1 * n + i1] * s) * t; if (ridge) q = 1 - Math.abs(q * 2 - 1); o[y * N + x] += q * amp; } tot += amp; amp *= .55; } let lo = 1e9, hi = -1e9; for (const v of o) { lo = Math.min(lo, v); hi = Math.max(hi, v); } for (let i = 0; i < o.length; i++) o[i] = (o[i] - lo) / (hi - lo); void seed; void tot; return o; };
  const a = lay(1, 4, 6, false), b = lay(2, 6, 5, false), c = lay(3, 5, 5, true); for (let i = 0; i < N * N; i++) { d[i * 4] = a[i] * 255; d[i * 4 + 1] = b[i] * 255; d[i * 4 + 2] = c[i] * 255; d[i * 4 + 3] = rnd() * 255; }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 2; t.needsUpdate = true; return t;
}

export const U = {
  uNow: u(0), uPass: u(0), uFrame: u(0), uWet: u(1), uEmis: u(new THREE.Vector4(8, 6, 7, 3.4)),
  tAlb: u<THREE.Texture | null>(null), tNrm: u<THREE.Texture | null>(null), tHgt: u<THREE.Texture | null>(null), tSign: u<THREE.Texture>(blank), tScreen: u<THREE.Texture>(blank), tRoom: u<THREE.Texture>(blank), tNoise: u<THREE.Texture>(noiseTex()), tDecalA: u<THREE.Texture | null>(null),
  uLay: u(Array.from({ length: 32 }, () => new THREE.Vector4(1, 0, 1, .5))), tPal: u<THREE.Texture>(blank),
  tLights: u(lightTex), tDecals: u(decalTex), tGrid: u(gridTex), tLightVis: u<THREE.Texture>(blank),
  tRefl: u<THREE.Texture | null>(null), uReflMat: u(new THREE.Matrix4()), uReflCam: u(new THREE.Vector4(0, -2, 0, 0)), /** 倒影的淡入淡出，自动画质用 */ uReflK: u(1),
  /* 平铺数组：three 每次换材质不用再把一串 Vector4 摊平 */ uPower: u(new Float32Array(32)), uPowerN: u(0), uDecN: u(0), uFlash: u(new THREE.Vector4(0, 1, 0, 0)), uHeroR: u(0), /** 投影灯的光源半径 */ uDeadN: u(0), uDead: u(new Float32Array(16)),
  tSkyVis: u<THREE.Texture>(blank), uSkyVisOn: u(0), tSky: u<THREE.Texture>(blank), uSkyR: u(new THREE.Vector2(-3, 7.6)),
};
export type Uniforms = typeof U;

export const HASH = /* glsl */`
float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 h33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
`;
/** 天空方向 → 颜色。lod 高就是模糊的天色，给雾用 */
export const SKY = /* glsl */`
uniform sampler2D tSky; uniform vec2 uSkyR; uniform vec4 uFlash;
vec3 skyCol(vec3 d, float lod){ vec2 q=vec2(atan(d.z,d.x)*.15915494+.5, 1.-asin(clamp(d.y,.004,1.))*.63661977); return exp2(uSkyR.x+textureLod(tSky,q,lod).rgb*uSkyR.y)*(1.+uFlash.w*vec3(1.6,1.8,2.2)*(.25+1.1*pow(max(dot(d,uFlash.xyz),0.),4.))); }
`;
/** 天穹可见度：八个高度切片的 (可见度, 偏向 xyz)。P 世界坐标，n 世界法线。贴图左半是现在的；右半是大楼开始往下坐之前的（keep = 1），给跟着整栋落下的件按原来的位置查 */
export const SKYVIS = /* glsl */`
uniform sampler2D tSkyVis; uniform float uSkyVisOn;
float skyVisAt(float keep, vec3 P, vec3 n){ if(uSkyVisOn<.5) return 1.; vec2 q=(P.xz+n.xz*.8)/256.+.5; if(any(greaterThan(abs(q-.5),vec2(.495)))) return 1.; float s=clamp(sqrt(max(P.y+n.y*.6,0.)/48.)*7.,0.,6.999); float i=floor(s); q.x=(q.x+keep)*.5;
 vec4 a=textureLod(tSkyVis,vec2(q.x,(clamp(q.y,.004,.996)+i)/8.),0.), b=textureLod(tSkyVis,vec2(q.x,(clamp(q.y,.004,.996)+i+1.)/8.),0.); vec4 v=mix(a,b,s-i); return clamp(v.x+dot(v.yzw*2.-1.,n)*.75,.03,1.); }
float skyVis(vec3 P, vec3 n){ return skyVisAt(0.,P,n); }
`;
/** 格子灯。tLights（32 位，特效也读）三行：0 pos,range  1 color,束角余弦(-2 点光,-3 由投影灯画)  2 dir,1。
 * tLights2（表面用）一盏一个 uvec4：x = 位置 x、z 各 16 位（-160 到 160 米）；y = 高度 16 位（-8 到 120 米）、作用半径 8 位（0.75 米一档）、光源半径 8 位（1/64 米）；
 *  z = 颜色 9+9+9 位和共用指数 5 位；w = 朝向（八面体 8+8 位）、束角余弦 7 位（127 点光，126 由投影灯画）、常亮 1 位、阴影格号 8 位（255 没有） */
export const LIGHTS_PARS = /* glsl */`
uniform sampler2D tLights; uniform highp usampler2D tGrid;
bool gridCell(vec3 P, out ivec2 c){ c=ivec2(floor((P.xz+${(GRID * CELL / 2).toFixed(1)})/${CELL.toFixed(1)})); return all(greaterThanEqual(c,ivec2(0)))&&all(lessThan(c,ivec2(${GRID}))); }
uvec4 gridSlot(ivec2 c, int t){ uvec4 v=texelFetch(tGrid,c,0); uint w=t==0?v.x:t==1?v.y:t==2?v.z:v.w; return uvec4(w&255u,w>>8u&255u,w>>16u&255u,w>>24u); }
#ifdef SURFACE_LIGHTS
uniform sampler2D tLightVis;
uvec4 lightAt(int id){ return texelFetch(tGrid,ivec2(id&${GRID - 1},${GRID}+(id>>6)),0); }
// 灯到这一点有没有被楼挡住：每盏灯一张八面体距离图（由俯视高度图算出，见 LVIS），存距离的均值和平方均值，一次采样就有软边
float lightVis(float sl, vec3 L, float len, float R, vec2 jit){ // jit：逐像素逐帧的小偏移（图的格子数），交给 TAA 抹平
#ifdef OFF_VISMAP
 return 1.;
#endif
 if(sl>254.) return 1.; vec3 d=-L/len, a=abs(d); vec2 p=d.xz/(a.x+a.y+a.z); if(d.y<0.) p=(1.-abs(p.yx))*vec2(p.x<0.?-1.:1.,p.y<0.?-1.:1.);
 vec2 m=textureLod(tLightVis,(vec2(mod(sl,${OCOLS}.),floor(sl/${OCOLS}.))*${OCT}.+1.+clamp((p*.5+.5)*${OCT - 2}.+jit,-.5,${OCT - 2}.5))/vec2(${OCT * OCOLS}.,${OCT * OROWS}.),0.).rg; float k=(len-1.1-.035*len)/R-m.x; if(k<=0.) return 1.; float v=max(m.y-m.x*m.x,1.5e-4); return smoothstep(.25,.95,v/(v+k*k)); }
#endif
float lightFall(float d2, float R){ float w=d2/(R*R); w=1.-w*w; return w*w/(d2+.12); }
float coneFall(vec3 n, vec3 dir, float c){ float x=-dot(n,dir); if(abs(dir.y)<.5) return x<0.?0.:exp(-(1.-x)*3.4/(1.-c)); /* 平射的车灯：高斯状散开，没有边界。湿路面的高光会把任何边界放大成一道硬弧 */ float q=clamp((x-c)/(1.-c),0.,1.); return q*q*(3.-2.*q); }
#ifdef SURFACE_LIGHTS
/** 表面用：n 是指向灯的单位向量。col 已含距离和束角衰减，不含阴影；ex = 阴影格号, 光源半径, 是否常亮 */
vec3 lightPos(uvec4 c){ return vec3(float(c.x&65535u)*${(320 / 65535).toFixed(9)}-160.,float(c.y&65535u)*.001953125-8.,float(c.x>>16u)*${(320 / 65535).toFixed(9)}-160.); }
float lightRange(uvec4 c){ return float(c.y>>16u&255u)*.75; }
bool lightCol(uvec4 c, vec3 n, float d2, float R, out vec3 col, out vec3 ex){ uint ck=c.w>>16u&127u; if(ck==126u) return false; /* 投影的那盏由 three 的点光画 */ float k=lightFall(d2,R); ex=vec3(float(c.w>>24u),float(c.y>>24u)*.015625,float(c.w>>23u&1u));
 if(ck<126u){ vec2 e=vec2(float(c.w&255u),float(c.w>>8u&255u))/127.5-1.; vec3 d=vec3(e.x,1.-abs(e.x)-abs(e.y),e.y); if(d.y<0.) d.xz=(1.-abs(d.zx))*vec2(d.x<0.?-1.:1.,d.z<0.?-1.:1.); k*=coneFall(n,normalize(d),float(ck)*.008); if(k<=0.) return false; }
 col=vec3(float(c.z&511u),float(c.z>>9u&511u),float(c.z>>18u&511u))*(k*exp2(float(c.z>>27u)-15.)*${(1 / 511).toFixed(9)}); return true; }
#endif
/** 给树叶、特效用：一点处的漫射照度（不含方向） */
vec3 lightFlux(vec3 P){ ivec2 c; vec3 s=vec3(0); if(!gridCell(P,c)) return s; for(int t=0;t<2;t++){ uvec4 q=gridSlot(c,t); for(int k=0;k<4;k++){ if(q[k]==255u) return s; int id=int(q[k]);
#ifdef SURFACE_LIGHTS
 uvec4 c2=lightAt(id); vec3 L=lightPos(c2)-P, col, ex; float R=lightRange(c2), d2=dot(L,L); if(d2>=R*R) continue; float len=sqrt(d2)+1e-4; if(lightCol(c2,L/len,d2,R,col,ex)) s+=col*lightVis(ex.x,L,len,R,vec2(0.));
#else
 vec4 a=texelFetch(tLights,ivec2(id,0),0); vec3 L=a.xyz-P; float d2=dot(L,L); if(d2>=a.w*a.w) continue; float len=sqrt(d2)+1e-4;
 vec4 e=texelFetch(tLights,ivec2(id,1),0); float f=lightFall(d2,a.w); if(e.w>-1.5) f*=coneFall(L/len,texelFetch(tLights,ivec2(id,2),0).xyz,e.w); s+=e.rgb*f;
#endif
 } } return s; }
`;
export const POWER = /* glsl */`
uniform vec4 uPower[8]; uniform int uPowerN;
float powerAt(vec3 P){ float p=1.; for(int i=0;i<uPowerN;i++){ vec4 z=uPower[i]; float d=length(P.xz-z.xy); p=min(p,mix(z.w,1.,smoothstep(z.z*.85,z.z,d))); } return p; }
`;
