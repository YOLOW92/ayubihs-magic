// 全屏处理的着色器和执行器。顺序见 index.ts。
import * as THREE from 'three';
import { HASH, SKY, OCT, OCOLS, OROWS } from './shared';

const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), scene = new THREE.Scene(), quad = new THREE.Mesh(geo); quad.frustumCulled = false; scene.add(quad); scene.matrixWorldAutoUpdate = false;
export class Pass {
  m: THREE.RawShaderMaterial; u: Record<string, THREE.IUniform>;
  constructor(public name: string, frag: string, uniforms: Record<string, THREE.IUniform>, o: Partial<THREE.ShaderMaterialParameters> = {}) {
    this.u = uniforms; this.m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...o, vertexShader: 'in vec3 position; out vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: `precision highp float; precision highp int; precision highp sampler2D; in vec2 vUv; out vec4 o;\n${frag}` }); this.m.name = name;
  }
  run(r: THREE.WebGLRenderer, to: THREE.WebGLRenderTarget | null) { quad.material = this.m; r.setRenderTarget(to); r.render(scene, cam); }
}
/** 不经过 three 的全屏处理：一帧十几趟，走 three 每趟要几十微秒的主线程，这里只剩几个 GL 调用。
 * 用法：Raw.begin(renderer) → 若干 run → Raw.end(renderer)。状态都经过 three 的缓存（renderer.state）改，所以结束时不用整个作废重来；只有 VAO 绕过了它，由 Raw.track 记着、还回去。uniform 写法和 Pass 一样 */
export class Raw {
  private p: WebGLProgram | null = null; private set: { n: string; loc: WebGLUniformLocation; t: number; unit: number; size: number; buf: Float32Array | null }[] = [];
  private static vao: WebGLVertexArrayObject | null = null; private static g: WebGL2RenderingContext;
  constructor(public name: string, private frag: string, public u: Record<string, THREE.IUniform>, private blend = false) { }
  private static back: WebGLVertexArrayObject | null = null; private static cur: WebGLVertexArrayObject | null = null; private static open = false; private static vp = new THREE.Vector4();
  /** 建好画布后调一次。three 每次按行更新贴图都要 getParameter 问三个 UNPACK 值，那是一次和显卡进程的同步往返，场面一乱每帧白等 4 毫秒以上；这里记着自己设过的值直接答 */
  static track(g: WebGL2RenderingContext) {
    const bind = g.bindVertexArray.bind(g), store = g.pixelStorei.bind(g), ask = g.getParameter.bind(g), px = new Map<number, number | boolean>([[g.UNPACK_ROW_LENGTH, 0], [g.UNPACK_SKIP_PIXELS, 0], [g.UNPACK_SKIP_ROWS, 0], [g.UNPACK_IMAGE_HEIGHT, 0], [g.UNPACK_SKIP_IMAGES, 0]]);
    g.bindVertexArray = v => { Raw.cur = v; bind(v); }; g.pixelStorei = (n, v) => { if (px.has(n)) { if (px.get(n) === v) return; px.set(n, v); } store(n, v); }; g.getParameter = n => px.has(n) ? px.get(n) : ask(n);
  }
  static begin(r: THREE.WebGLRenderer) { const g = Raw.g = r.getContext() as WebGL2RenderingContext, s = r.state; Raw.vao ??= g.createVertexArray(); if (!Raw.open) Raw.back = Raw.cur; Raw.open = true; g.bindVertexArray(Raw.vao); s.buffers.depth.setTest(false); s.buffers.depth.setMask(false); s.buffers.stencil.setTest(false); s.buffers.color.setMask(true); s.setCullFace(THREE.CullFaceNone); s.setScissorTest(false); s.setBlending(THREE.NoBlending); }
  static end(_r: THREE.WebGLRenderer) { Raw.open = false; Raw.g.bindVertexArray(Raw.back); }
  build(r: THREE.WebGLRenderer) {
    if (this.p) return;
    const g = r.getContext() as WebGL2RenderingContext, p = g.createProgram()!, sh = (t: number, s: string) => { const x = g.createShader(t)!; g.shaderSource(x, s); g.compileShader(x); g.attachShader(p, x); return x; };
    sh(g.VERTEX_SHADER, '#version 300 es\nout vec2 vUv; void main(){ vec2 q=vec2((gl_VertexID<<1)&2,gl_VertexID&2); vUv=q; gl_Position=vec4(q*2.-1.,0.,1.); }'); const f = sh(g.FRAGMENT_SHADER, `#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D; in vec2 vUv; out vec4 o;\n${this.frag}`);
    g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) console.error(`全屏着色器 ${this.name} 编译失败：${g.getShaderInfoLog(f)} ${g.getProgramInfoLog(p)}`);
    let unit = 0; const n = g.getProgramParameter(p, g.ACTIVE_UNIFORMS) as number; r.state.useProgram(p); for (let i = 0; i < n; i++) { const a = g.getActiveUniform(p, i)!, name = a.name.replace('[0]', ''), loc = g.getUniformLocation(p, a.name)!, tex = a.type === g.SAMPLER_2D; if (tex) g.uniform1i(loc, unit); const w = a.type === g.FLOAT_VEC4 ? 4 : a.type === g.FLOAT_VEC3 ? 3 : 0; this.set.push({ n: name, loc, t: a.type, unit: tex ? unit++ : -1, size: a.size, buf: a.size > 1 ? new Float32Array(a.size * w) : null }); if (!this.u[name]) console.error(`${this.name} 缺 uniform ${name}`); }
    this.p = p;
  }
  /** vp：只画目标的一块（x y 宽 高） */
  run(r: THREE.WebGLRenderer, to: THREE.WebGLRenderTarget | null, vp?: number[]) {
    if (!this.p) this.build(r); const g = Raw.g, P = r.properties, S = r.state; if (to && !(P.get(to) as { __webglFramebuffer?: WebGLFramebuffer }).__webglFramebuffer) { r.initRenderTarget(to); Raw.begin(r); }
    S.bindFramebuffer(g.FRAMEBUFFER, to ? (P.get(to) as { __webglFramebuffer: WebGLFramebuffer }).__webglFramebuffer : null); S.viewport(vp ? Raw.vp.set(vp[0], vp[1], vp[2], vp[3]) : to ? Raw.vp.set(0, 0, to.width, to.height) : Raw.vp.set(0, 0, r.domElement.width, r.domElement.height)); S.useProgram(this.p!); S.setBlending(this.blend ? THREE.NormalBlending : THREE.NoBlending);
    for (const s of this.set) { const v = this.u[s.n].value; switch (s.t) {
      case g.SAMPLER_2D: { const t = v as THREE.Texture & { sourceTexture?: WebGLTexture }; S.bindTexture(g.TEXTURE_2D, t.sourceTexture ?? (P.get(t) as { __webglTexture: WebGLTexture }).__webglTexture, g.TEXTURE0 + s.unit); break; }
      case g.FLOAT: g.uniform1f(s.loc, v); break; case g.INT: g.uniform1i(s.loc, v); break; case g.FLOAT_VEC2: g.uniform2f(s.loc, v.x, v.y); break;
      case g.FLOAT_VEC3: if (s.buf) { for (let i = 0; i < s.size; i++) v[i].toArray(s.buf, i * 3); g.uniform3fv(s.loc, s.buf); } else g.uniform3f(s.loc, v.x, v.y, v.z); break;
      case g.FLOAT_VEC4: if (s.buf) { for (let i = 0; i < s.size; i++) v[i].toArray(s.buf, i * 4); g.uniform4fv(s.loc, s.buf); } else g.uniform4f(s.loc, v.x, v.y, v.z, v.w); break;
      case g.FLOAT_MAT4: g.uniformMatrix4fv(s.loc, false, v.elements); break; } }
    g.drawArrays(g.TRIANGLES, 0, 3);
  }
}

/** 半分辨率：r = 线性深度（米），g = 环境光遮蔽，ba 备用。GTAO 简化版：2 个切片 x 每侧 3 步，噪声逐帧转，交给 TAA 抹平 */
export const AO = `uniform sampler2D tDepth; uniform vec4 uProj; uniform vec2 uNF,uSize; uniform float uFrame,uOn; ${HASH}
float lz(vec2 p){ float d=textureLod(tDepth,p,0.).r; return uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x)); }
vec3 vp(vec2 p){ float z=lz(p); return vec3((p*2.-1.)*uProj.xy*z,-z); }
void main(){ vec2 px=1./uSize; vec3 P=vp(vUv); float z=-P.z; if(uOn<.5||z>140.){ o=vec4(z,1.,0.,1.); return; }
 vec3 r=vp(vUv+vec2(px.x,0.))-P,l=P-vp(vUv-vec2(px.x,0.)),t=vp(vUv+vec2(0.,px.y))-P,b=P-vp(vUv-vec2(0.,px.y)); vec3 N=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(t.z)<abs(b.z)?t:b)); vec3 V=normalize(-P);
 float R=min(1.6,.12+z*.36) /* 贴近看时收小，不然帽檐、袖口边上全是噪声 */, rp=min(R/(z*uProj.y*2.)*uSize.y,90.); if(rp<1.5){ o=vec4(z,1.,0.,1.); return; } float nz=ign(gl_FragCoord.xy+uFrame*5.588), n2=fract(nz*7.13+.37*uFrame*.618); float vis=0.;
 for(int s=0;s<2;s++){ float f=(float(s)+nz)*1.5707963; vec2 d=vec2(cos(f),sin(f)); vec3 dv=vec3(d,0.); vec3 od=dv-V*dot(dv,V), ax=normalize(cross(dv,V)); vec3 pn=N-ax*dot(N,ax); float pl=length(pn)+1e-5; float cn=clamp(dot(pn,V)/pl,0.,1.); float n=sign(dot(od,pn))*acos(cn); vec2 h=vec2(-1.);
  for(int k=0;k<3;k++){ float q=(float(k)+n2)/3.; vec2 so=d*max(q*q*rp,1.2+float(k))*px; vec3 a=vp(vUv+so)-P, c=vp(vUv-so)-P; float la=dot(a,a),lc=dot(c,c); h.x=max(h.x,mix(dot(a,V)*inversesqrt(la),-1.,clamp(la/(R*R),0.,1.))); h.y=max(h.y,mix(dot(c,V)*inversesqrt(lc),-1.,clamp(lc/(R*R),0.,1.))); }
  float h0=-acos(clamp(h.y,-1.,1.)),h1=acos(clamp(h.x,-1.,1.)); h0=n+max(h0-n,-1.5707963); h1=n+min(h1-n,1.5707963); vis+=pl*.25*((cn+2.*h0*sin(n)-cos(2.*h0-n))+(cn+2.*h1*sin(n)-cos(2.*h1-n))); }
 vis=clamp(vis*.5,.02,1.); o=vec4(z,mix(pow(vis,1.35),1.,smoothstep(90.,140.,z)),0.,1.); }`;

/** 反射图 alpha 里的距离转成线性深度，给倒影里的软粒子用 */
export const REFLZ = `uniform sampler2D tRefl; uniform vec4 uProj; void main(){ o=vec4(textureLod(tRefl,vUv,0.).a/length(vec3((vUv*2.-1.)*uProj.xy,1.)),1.,0.,1.); }`;

/** 特效缓冲先灌深度，特效里开 depthTest 也对 */
export const FXDEPTH = `uniform sampler2D tDepth; void main(){ gl_FragDepth=textureLod(tDepth,vUv,0.).r; o=vec4(0.); }`;

export const FOG = `uniform float uFogP2; uniform vec3 uFogP; /* 地面密度,高度衰减,天光系数 */ uniform vec4 uGlowP[4]; uniform vec3 uGlowC[4]; /* 颜色里已乘过可见度 */
// 高度雾透过率和天色散射；光晕用点光源在雾里的解析积分
float fogOD(vec3 ro, vec3 rd, float t){ float k=uFogP.y, y=max(ro.y,0.); float e=rd.y*t*k; float f=abs(e)<1e-3?1.:(1.-exp(-e))/e; return uFogP.x*exp(-y*k)*t*f; }
vec3 glowIn(vec3 ro, vec3 rd, float t){ vec3 s=vec3(0.); for(int i=0;i<4;i++){ vec3 q=ro-uGlowP[i].xyz; float b=dot(rd,q), c2=dot(q,q)-b*b+.3; float h=sqrt(c2); s+=uGlowC[i]*(atan((t+b)/h)-atan(b/h))/h*exp(-c2/(uGlowP[i].w*uGlowP[i].w*.18)); } return s; }`;
/** 合成：遮蔽、雾、光晕、特效层深度感知上采样、扭曲。输出 rgb=HDR，a=反应度（TAA 少信历史） */
export const COMP = `uniform sampler2D tCol,tDepth,tAO,tFx,tNoise; uniform vec2 uNF,uSize,uAOSize,uFxSize; uniform vec4 uProj; uniform mat4 uInvV; uniform float uAOOn,uFxOn,uTime; uniform int uDn; uniform vec4 uDa[8]; uniform vec4 uDb[8]; ${HASH}${SKY}${FOG}
float lz(float d){ return uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x)); }
void main(){ vec2 uv=vUv; float react=0.,soft=0.; float z0=lz(textureLod(tDepth,uv,0.).r);
 if(uDn>0){ vec2 off=vec2(0.); float asp=uSize.x/uSize.y, near=1e6; for(int i=0;i<uDn;i++){ vec4 a=uDa[i],b=uDb[i]; vec2 d=(vUv-a.xy)*vec2(asp,1.); float r=length(d), R=a.z; if(r>R*1.6) continue; vec2 dir=d/max(r,1e-5); float behind=smoothstep(a.w-b.y,a.w+b.y*.2,z0); near=min(near,a.w-b.y);
   if(b.z<.5){ float q=r/R; off-=dir*min(b.x*.74,.8)*R*q*exp(-q*q*1.7)*behind; } // 只拉弯放大，斜率小于 1，背景不会翻过来变成玻璃球
   else if(b.z<1.5){ vec2 p=d/max(R,.03)*.16; float t=uTime; vec2 w=textureLod(tNoise,p*vec2(1.,.55)+vec2(.0,-t*.11),1.5).rg+textureLod(tNoise,p*2.1+vec2(.3,-t*.19),1.5).gr*.6-.78; off+=w*b.x*min(R,.5)*.022*(1.-smoothstep(.3,1.,r/R))*behind; }
   else { float w=R*.16; float q=(r-R)/w; off-=dir*q*exp(-q*q)*2.33*b.x*R*.075*behind; } }
  vec2 o2=off/vec2(asp,1.); float zn=min(near,z0-.01); for(int k=0;k<2;k++) if(lz(textureLod(tDepth,vUv+o2,0.).r)<zn) o2*=k==0?.5:0.; /* 取样点落到前景上就退回来，免得把前景抄进背景 */ vec2 nv=clamp(vUv+o2,vec2(.001),vec2(.999)); react=clamp(length(o2*uSize)*.35,0.,.6); uv=nv; }
 float d=textureLod(tDepth,uv,0.).r, z=lz(d); vec3 c=react>0.?textureLod(tCol,uv,0.).rgb:texelFetch(tCol,ivec2(gl_FragCoord.xy),0).rgb; c=min(c,vec3(400.)); { float a=texelFetch(tCol,ivec2(gl_FragCoord.xy),0).a; if(a>1.5&&a<3.5) react=max(react,a-2.); else if(a>3.5&&a<7.5){ soft=a<5.5?.85:.60; react=max(react,a<5.5?a-4.:a-6.); } } // 大屏换节目时让 TAA 少信历史；4 起是新主角的头发、6 起是她的皮肤和布：遮蔽已经烘好了，发片、领口的深度又碎，屏幕空间这层只留一点，不然全是黑点
 vec3 vd=vec3((uv*2.-1.)*uProj.xy,-1.); float vl=length(vd); vec3 rd=normalize((uInvV*vec4(vd,0.)).xyz), ro=uInvV[3].xyz; bool sky=d>=.9999999; float t=sky?900.:z*vl;
 if(uAOOn>.5&&!sky){ vec2 q=uv*uAOSize-.5, f=fract(q); ivec2 b=ivec2(floor(q)); vec4 w=vec4((1.-f.x)*(1.-f.y),f.x*(1.-f.y),(1.-f.x)*f.y,f.x*f.y); float s=0.,ws=1e-4; for(int i=0;i<4;i++){ vec2 a=texelFetch(tAO,clamp(b+ivec2(i&1,i>>1),ivec2(0),ivec2(uAOSize)-1),0).rg; float k=w[i]*exp(-abs(a.r-z)/(z*.02+.02))+1e-5; s+=a.g*k; ws+=k; } float ao=s/ws; float l=dot(c,vec3(.3,.6,.1)); c*=mix(ao,1.,max(soft,smoothstep(1.5,8.,l))); }
 // 雾：远处融进天色，西边偏暖
 vec3 hd=normalize(vec3(rd.x,max(rd.y,.0)*.6+.05,rd.z)); vec3 fz=skyCol(vec3(.2,.9,.1),8.), fh=skyCol(hd,7.); float lf=dot(fh,vec3(.3,.6,.1)); fh*=min(1.,1.6/max(lf,1e-3)); vec3 fc=mix(fz,fh,.45)*uFogP.z; float od=fogOD(ro,rd,max(0.,t-uFogP2)*smoothstep(uFogP2*.5,uFogP2*2.5,t)); float tr=exp(-od); if(sky) tr=mix(1.,tr,smoothstep(.16,.0,rd.y)*.85); c=c*tr+fc*(1.-tr); c+=glowIn(ro,rd,min(t,160.))*uFogP.x*.03;
 if(uFxOn>.5){ vec2 q=uv*uFxSize-.5; ivec2 b=ivec2(floor(q)); vec2 e2=.7/uFxSize, e3=vec2(e2.x,-e2.y); vec4 f0=textureLod(tFx,uv,0.), fx=(textureLod(tFx,uv+e2,0.)+textureLod(tFx,uv-e2,0.)+textureLod(tFx,uv+e3,0.)+textureLod(tFx,uv-e3,0.))*.25; /* 步进的抖动图案三格一轮，四次取样刚好抹平，烟火面上才没有纱窗纹；比四周亮一截的火星照旧用原来那点 */ fx=mix(fx,f0,smoothstep(1.5,2.6,(f0.g+.02)/(fx.g+.02))); float lo=1e9,hi=0.,be=1e9; ivec2 bi=b; for(int i=0;i<4;i++){ ivec2 p=clamp(b+ivec2(i&1,i>>1),ivec2(0),ivec2(uFxSize)-1); float a=textureLod(tAO,(vec2(p)+.5)/uFxSize,0.).r; lo=min(lo,a); hi=max(hi,a); float e=abs(a-z); if(e<be){ be=e; bi=p; } } if(hi-lo>z*.06) fx=texelFetch(tFx,bi,0); fx=max(fx,vec4(0.)); fx.a=min(fx.a,1.); c=c*(1.-fx.a)+fx.rgb; react=max(react,clamp(fx.a*.6+dot(fx.rgb,vec3(.15)),0.,.7)); }
 o=vec4(max(c,vec3(0.)),react); }`;

/** 时间抗锯齿 + 上采样到输出分辨率。没有逐物体速度：用深度重投影 + 方差裁剪 + 深度不符就丢历史 */
export const TAA = `uniform sampler2D tCur,tHist,tDepth; uniform vec2 uSize,uOut,uJit,uNF; uniform mat4 uInvVP,uPrevVP; uniform float uReset,uExp,uGain; uniform vec4 uMvA,uMvB; /* 人物圆柱：脚底位置、半径；位移、高度 */
float lz(float d){ return uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x)); }
vec3 enc(vec3 c){ c*=uExp; c/=1.+max(c.r,max(c.g,c.b)); return vec3(dot(c,vec3(.25,.5,.25)),c.r*.5-c.b*.5,dot(c,vec3(-.25,.5,-.25))); }
vec3 dec(vec3 y){ vec3 c=max(vec3(y.x+y.y-y.z,y.x+y.z,y.x-y.y-y.z),0.); c/=max(1.-max(c.r,max(c.g,c.b)),.0025); return c/uExp; }
vec4 cr(sampler2D t, vec2 uv){ vec2 s=uOut,p=uv*s,c=floor(p-.5)+.5,f=p-c; vec2 w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f); vec2 w12=w1+w2; vec2 a=(c-1.)/s,b=(c+w2/w12)/s,d=(c+2.)/s; vec4 r=textureLod(t,vec2(b.x,a.y),0.)*w12.x*w0.y+textureLod(t,vec2(a.x,b.y),0.)*w0.x*w12.y+textureLod(t,b,0.)*w12.x*w12.y+textureLod(t,vec2(d.x,b.y),0.)*w3.x*w12.y+textureLod(t,vec2(b.x,d.y),0.)*w12.x*w3.y; float w=w12.x*w0.y+w0.x*w12.y+w12.x*w12.y+w3.x*w12.y+w12.x*w3.y; return r/w; }
void main(){ vec2 x=vUv*uSize; ivec2 i0=ivec2(floor(x+uJit)), mx=ivec2(uSize)-1; vec3 m1=vec3(0.),m2=vec3(0.),cs=vec3(0.),lo=vec3(9.),hi=vec3(-9.); float ws=0.,wm=0.,react=0.,dn=2.; ivec2 dp=i0;
 for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ ivec2 p=clamp(i0+ivec2(i,j),ivec2(0),mx); vec4 s=texelFetch(tCur,p,0); vec3 c=enc(s.rgb); vec2 e=(vec2(i0+ivec2(i,j))+.5-uJit)-x; float w=exp(-2.29*dot(e,e)); cs+=c*w; ws+=w; wm=max(wm,w); m1+=c; m2+=c*c; lo=min(lo,c); hi=max(hi,c); react=max(react,s.a*step(abs(float(i))+abs(float(j)),1.5)); if(i==0||j==0){ float d=texelFetch(tDepth,p,0).r; if(d<dn){ dn=d; dp=p; } } }
 vec3 cur=cs/ws; float z=lz(dn); vec2 duv=(vec2(dp)+.5-uJit)/uSize; vec4 wp=uInvVP*vec4(duv*2.-1.,dn*2.-1.,1.); wp/=wp.w; vec4 pp=uPrevVP*wp; vec2 huv=vUv+(pp.xy/pp.w*.5+.5)-duv;
 // 人物圆柱里的像素有两个可能的来处：跟着人走，或者是贴身的墙和碎块没动。两处历史都看一眼，取颜色和深度更像现在的那个
 { vec3 m=wp.xyz-uMvA.xyz; if(uMvA.w>0.&&m.y>.07&&m.y<uMvB.w&&dot(m.xz,m.xz)<uMvA.w*uMvA.w){ vec4 pm=uPrevVP*vec4(wp.xyz-uMvB.xyz,1.); vec2 hm=vUv+(pm.xy/pm.w*.5+.5)-duv; vec4 a=textureLod(tHist,huv,0.),b=textureLod(tHist,hm,0.); if(length(enc(max(b.rgb,0.))-cur)+3.*abs(b.a-pm.w)/pm.w+.012<length(enc(max(a.rgb,0.))-cur)+3.*abs(a.a-pp.w)/pp.w){ huv=hm; pp=pm; } } }

 if(uReset>.5||any(lessThan(huv,vec2(0.)))||any(greaterThan(huv,vec2(1.)))){ o=vec4(dec(cur),z); return; }
 vec4 h=cr(tHist,huv); float zp=textureLod(tHist,huv,0.).a; if(uGain>.5){ /* 落雷那几帧亮度一跳几十倍：历史不丢，按附近的亮度比例换算过来再用，边缘不会一下全是锯齿 */ vec2 e=2./uOut; vec3 hm=max((textureLod(tHist,huv+vec2(e.x,0.),0.).rgb+textureLod(tHist,huv-vec2(e.x,0.),0.).rgb+textureLod(tHist,huv+vec2(0.,e.y),0.).rgb+textureLod(tHist,huv-vec2(0.,e.y),0.).rgb)*.25,1e-4), cm=max(dec(m1/9.),1e-4); float rt=clamp(dot(cm,vec3(.25,.5,.25))/dot(hm,vec3(.25,.5,.25)),.004,300.); h.rgb*=mix(1.,rt,smoothstep(.35,.8,abs(log2(rt)))); /* 差得不多就不换算：每帧都按邻域比例修会越修越锐，出网点 */ } vec3 hy=enc(max(h.rgb,vec3(0.))); m1/=9.; m2/=9.; vec3 sg=sqrt(max(m2-m1*m1,0.)); float mv=length((huv-vUv)*uOut); float g=mix(1.5,1.,clamp(mv*.05,0.,1.)); g=mix(g,.75,react); vec3 a=max(lo,m1-sg*g),b=min(hi,m1+sg*g); a=min(a,cur); b=max(b,cur);
 vec3 ct=(a+b)*.5,ex=(b-a)*.5+1e-4; vec3 dv=hy-ct; vec3 q=abs(dv/ex); float mxq=max(q.x,max(q.y,q.z)); vec3 cl=mxq>1.?ct+dv/mxq:hy;
 float al=mix(.055,.12,clamp(mv*.08,0.,1.))*mix(1.,clamp(wm*1.4,.35,1.),step(1.02,uOut.x/uSize.x)); al=max(al,react*.45); float rej=smoothstep(.06,.25,abs(zp-pp.w)/max(pp.w,.1)); al=mix(al,.45,rej*step(z,400.)); al=mix(al,min(al*2.5,.5),smoothstep(1.,4.,mxq)*.5);
 vec3 y=mix(cl,cur,al); o=vec4(dec(y),z); }`;

/** 泛光下采样（第一级做去闪烁加权）和上采样 */
export const DOWN = `uniform sampler2D tSrc; uniform vec2 uPx; uniform float uFirst; vec3 s(vec2 d){ return min(textureLod(tSrc,vUv+d*uPx,0.).rgb,vec3(120.)); } float k(vec3 c){ return uFirst>.5?1./(1.+max(c.r,max(c.g,c.b))*.35):1.; }
void main(){ vec3 a=s(vec2(-2,-2)),b=s(vec2(0,-2)),c=s(vec2(2,-2)),d=s(vec2(-2,0)),e=s(vec2(0)),f=s(vec2(2,0)),g=s(vec2(-2,2)),h=s(vec2(0,2)),i=s(vec2(2,2)),j=s(vec2(-1,-1)),l=s(vec2(1,-1)),m=s(vec2(-1,1)),n=s(vec2(1,1));
 vec3 q0=(j+l+m+n)*.25,q1=(a+b+d+e)*.25,q2=(b+c+e+f)*.25,q3=(d+e+g+h)*.25,q4=(e+f+h+i)*.25; float w0=k(q0)*.5,w1=k(q1)*.125,w2=k(q2)*.125,w3=k(q3)*.125,w4=k(q4)*.125; o=vec4((q0*w0+q1*w1+q2*w2+q3*w3+q4*w4)/(w0+w1+w2+w3+w4),1.); }`;
export const UP = `uniform sampler2D tSrc; uniform vec2 uPx; uniform float uMix; vec3 s(float x,float y){ return textureLod(tSrc,vUv+vec2(x,y)*uPx,0.).rgb; } void main(){ o=vec4((s(-1.,-1.)+s(1.,-1.)+s(-1.,1.)+s(1.,1.)+2.*(s(0.,-1.)+s(0.,1.)+s(-1.,0.)+s(1.,0.))+4.*s(0.,0.))/16.,uMix); }`;
/** 自动曝光：r = 曝光倍数。对数平均，中间权重高，上下限和速度都有限制 */
export const EXPO = `uniform sampler2D tSrc,tPrev; uniform vec4 uP; /* 目标灰,下限,上限,dt */ uniform float uReset; void main(){ float s=0.,w=0.; for(int y=0;y<8;y++) for(int x=0;x<12;x++){ vec2 p=(vec2(x,y)+.5)/vec2(12.,8.); vec2 q=p-vec2(.5,.45); float k=exp(-dot(q,q)*3.); s+=log2(max(dot(textureLod(tSrc,p,0.).rgb,vec3(.2126,.7152,.0722)),.004))*k; w+=k; } float e=clamp(uP.x/exp2(s/w),uP.y,uP.z), p=texelFetch(tPrev,ivec2(0),0).r; if(uReset>.5||!(p>0.)) p=e; float sp=e<p?2.2:.55; o=vec4(exp2(mix(log2(p),log2(e),1.-exp(-uP.w*sp))),0.,0.,1.); }`;
/** 最后一步：锐化、泛光、曝光、AgX、调色、暗角、颗粒、抖动 */
export const FINAL = `uniform sampler2D tSrc,tBloom,tExp; uniform vec2 uOut; uniform float uTime,uSharp,uBloom,uGrain,uKick; ${HASH}
vec3 agx(vec3 v){ const mat3 M=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104); v=M*max(v,1e-10); v=clamp((log2(v)+12.47393)/(4.026069+12.47393),0.,1.); vec3 x2=v*v,x4=x2*x2; v=15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232;
 float l=dot(v,vec3(.2126,.7152,.0722)); v=pow(max(v,0.),vec3(1.22,1.2,1.17)); v=l+(v-l)*1.0; float l2=dot(v,vec3(.2126,.7152,.0722)); v=l2+(v-l2)*1.32;
 const mat3 I=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116); v=I*v; return pow(max(v,0.),vec3(2.2)); }
void main(){ float ex=texelFetch(tExp,ivec2(0),0).r*(1.+uKick); ivec2 p=ivec2(gl_FragCoord.xy),mx=ivec2(uOut)-1; 
#define T(x,y) texelFetch(tSrc,clamp(p+ivec2(x,y),ivec2(0),mx),0).rgb
 vec3 c=T(0,0),n=T(0,1),s=T(0,-1),e=T(1,0),w=T(-1,0); vec3 K=vec3(.3,.6,.1); float lc=dot(c,K)*ex; 
 float ln=dot(n,K)*ex,ls=dot(s,K)*ex,le=dot(e,K)*ex,lw=dot(w,K)*ex; lc/=1.+lc; ln/=1.+ln; ls/=1.+ls; le/=1.+le; lw/=1.+lw; float mn=min(lc,min(min(ln,ls),min(le,lw))),mxl=max(lc,max(max(ln,ls),max(le,lw))); float a=sqrt(clamp(min(mn,1.-mxl)/max(mxl,1e-4),0.,1.))*uSharp; float sh=lc+(lc*4.-ln-ls-le-lw)*a*.25; sh=clamp(sh,mn,mxl+.02); c*=clamp((sh/(1.-min(sh,.98)))/max(lc/(1.-min(lc,.98)),1e-4),.5,2.);
 vec3 b=textureLod(tBloom,vUv,0.).rgb; c=mix(c,b,uBloom); vec2 q=vUv-.5; float r2=dot(q*vec2(uOut.x/uOut.y,1.)*.8,q*vec2(uOut.x/uOut.y,1.)*.8); c*=ex*(1.-.42*smoothstep(.12,.95,r2)); 
 c*=vec3(1.07,1.,.90); c=agx(c); vec3 g=c; float l=dot(c,vec3(.2126,.7152,.0722)); c*=mix(vec3(.955,.985,1.05),vec3(1.02,1.,.975),smoothstep(.02,.45,l)); 
 c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c)); float gr=h21(gl_FragCoord.xy+fract(uTime)*vec2(311.,173.))+h21(gl_FragCoord.xy*1.37+fract(uTime*1.7)*vec2(97.,257.))-1.; c+=gr*(uGrain*(1.-.6*l)+1./255.); o=vec4(c,1.); }`;

/** 天穹遮蔽：俯视高度图 → 8 个高度切片，每格 12 个方位扫地平线 */
export const VIS = `uniform sampler2D tTop; uniform float uTopY,uRange; float H(vec2 p){ return uTopY-textureLod(tTop,vec2(p.x/256.+.5,.5-p.y/256.),0.).r*uRange; }
void main(){ float sl=floor(vUv.y*8.); vec2 P=(vec2(vUv.x,fract(vUv.y*8.))-.5)*256.; float h=sl/7.; h=h*h*48.+.3; vec4 s=vec4(0.); for(int i=0;i<12;i++){ float a=(float(i)+.5)*.5235988; vec2 d=vec2(cos(a),sin(a)); float m=0.; float t=1.; for(int k=0;k<9;k++){ float dh=H(P+d*t)-h; m=max(m,dh/t); t*=1.62; } float sn=m/sqrt(1.+m*m); float op=1.-sn*sn; s+=vec4(op,d.x*op,0.,d.y*op); } s/=12.; float up=H(P)-h; if(up>1.2) s.x*=.25; o=vec4(s.x,.5+s.y,.5+(s.x-.5)*.25,.5+s.w); }`;

/** 每盏灯的八面体距离图：从灯往每个方向走，碰到楼（俯视高度图围出的实心体）就记下距离。r = 距离/作用半径，g = 平方。
 * 高架桥、横臂这类悬空的东西靠仰视图 tLow 知道底面高度，灯在桥下照样能照出去 */
export const LVIS = `uniform sampler2D tTop,tLow; uniform float uTopY,uRange; uniform vec4 uP[${OCOLS}];
bool roofed=false; float roofY=0.,lampY=0.;
bool solid(vec3 p){ vec2 q=vec2(p.x/256.+.5,.5-p.z/256.); if(any(greaterThan(abs(q-.5),vec2(.498)))) return false; float H=uTopY-textureLod(tTop,q,0.).r*uRange; if(roofed&&abs(H-roofY)<1.2) return p.y<lampY-5.; if(p.y>H-.25||H<.5) return false; float lo=textureLod(tLow,vec2(q.x,1.-q.y),0.).r*uRange-1.; return lo<4.6||lo>190.||p.y>lo; }
/** 八面体图上这一格第 r 条线的方向 */
vec3 way(ivec2 px, int r){ vec2 p=(vec2(px.x%${OCT},px.y%${OCT})+.5-1.+vec2(r==0?-.5:r==1?1.5:r==2?-1.5:.5,r==0?-1.5:r==1?-.5:r==2?.5:1.5))/${OCT - 2}.*2.-1.;
 if(abs(p.x)>1.) p=vec2(sign(p.x)*(2.-abs(p.x)),-p.y); if(abs(p.y)>1.) p=vec2(-p.x,sign(p.y)*(2.-abs(p.y)));
 vec3 d=vec3(p.x,1.-abs(p.x)-abs(p.y),p.y); if(d.y<0.) d.xz=(1.-abs(d.zx))*vec2(d.x<0.?-1.:1.,d.z<0.?-1.:1.); return normalize(d); }
void main(){ ivec2 px=ivec2(gl_FragCoord.xy); int col=px.x/${OCT}; vec4 L=uP[col]; if(L.w<=0.){ o=vec4(1.); return; }
 // 灯常常贴着墙、嵌在招牌里：先往空的那边挪一点
 vec3 a=vec3(0.); int nf=0; for(int i=0;i<8;i++){ float t=float(i)*.7853982; vec3 e=vec3(cos(t),0.,sin(t)); if(!solid(L.xyz+e*.9)){ a+=e; nf++; } }
 // 四周全是实心、头顶不远就是屋面：站台雨棚、大雨篷底下的灯。高度图只知道顶面，把棚下当成了实心，光走两米半就断；同一片屋面底下按空的算，往下五米才算地板
 if(nf==0){ float h=uTopY-textureLod(tTop,vec2(L.x/256.+.5,.5-L.z/256.),0.).r*uRange; if(h>2.&&h>L.y&&h-L.y<2.2){ roofed=true; roofY=h; lampY=L.y; } }
 vec3 s=L.xyz+(dot(a,a)>.05&&dot(a,a)<50.?normalize(a)*.7:vec3(0.));
 // 一格射四条错开的线再平均：高度图是方格，一条线的话影子边上全是台阶。四条线、走步、撞到以后的三次折半都摊在一个循环里：套着写，显卡驱动会整个展开，编译要好几秒
 int r=0,rf=0; float t=.2,tp=t,m1=0.,m2=0.; bool fr=false; vec3 d=way(px,0);
 for(int i=0;i<280;i++){ float c=rf>0?(tp+t)*.5:t, h=L.w; vec3 q=s+d*c; bool end=rf==0&&(t>=L.w||q.y<-.5||q.y>90.);
  if(!end){ bool b=solid(q); if(rf>0){ if(b) t=c; else tp=c; rf++; if(rf>3){ h=t; end=true; } } else if(b&&(fr||t>2.5)) rf=1; else { if(!b) fr=true; tp=t; t+=max(.42,t*.075); } }
  if(end){ h/=L.w; m1+=h; m2+=h*h; r++; if(r>3) break; d=way(px,r); t=.2+.1*float(r); tp=t; fr=false; rf=0; } }
 float k=1./float(max(r,1)); o=vec4(m1*k,m2*k,0.,1.); }`;
