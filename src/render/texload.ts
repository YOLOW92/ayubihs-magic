// 贴图加载：下载的是小体积的 AVIF/PNG，加载时在显卡上压成 BC7 / BC5 / BC4（省 4 到 8 倍显存），所以下载小、显存也省。
// 没有 BPTC/RGTC 扩展的机器退回未压缩格式。
import * as THREE from 'three';
import { pool } from '../load/pool';

const VS = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0.,1.); }`;
const COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; uniform sampler2D s; uniform int lod; uniform int mode; uniform ivec2 org;
vec3 toS(vec3 c){ return mix(c*12.92, 1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055, step(.0031308,c)); }
vec4 px(ivec2 p){ ivec2 z=textureSize(s,lod); vec4 c=texelFetch(s,min(p,z-1),lod); if(mode==1) c.rgb=toS(c.rgb); return c; }`;
// 合成源图：左半反照率 + 右半 B 通道粗糙度 → sRGB8_A8；右半 rg → 法线
const PREP = `${COMMON}
out vec4 o; vec3 toL(vec3 c){ return mix(c/12.92, pow((c+.055)/1.055,vec3(2.4)), step(.04045,c)); }
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); if(mode==0){ o=vec4(toL(texelFetch(s,p,0).rgb), texelFetch(s,p+org,0).b); } else if(mode==3){ o=vec4(texelFetch(s,p+org,0).rrr,1.); } else if(mode==4){ o=vec4(toL(texelFetch(s,p,0).rgb),1.); } else if(mode==6){ o=vec4(texelFetch(s,p+org,0).rgb,1.); } else if(mode==5){ o=vec4(texelFetch(s,p,0).rgb,1.); } else o=vec4(texelFetch(s,p+org,0).rg,0.,1.); }`;
// BC7 mode 6：单分区 RGBA，7 位端点 + 1 位 p-bit，4 位索引。主轴用协方差幂迭代，再做一次最小二乘修正
const BC7 = `${COMMON}
out uvec4 o; uvec4 b;
void put(uint v,int pos,int n){ int w=pos>>5,f=pos&31; b[w]|=v<<uint(f); if(f+n>32) b[w+1]|=v>>uint(32-f); }
void quant(vec4 e, out uvec4 q, out uint p, out vec4 r){ float best=1e9; for(uint k=0u;k<2u;k++){ vec4 t=clamp(floor((e*255.-float(k))*.5+.5),0.,127.); vec4 v=(t*2.+float(k))/255.; vec4 d=v-e; float er=dot(d,d); if(er<best){ best=er; q=uvec4(t); p=k; r=v; } } }
void main(){ b=uvec4(0u); ivec2 bp=(ivec2(gl_FragCoord.xy)-org)*4; vec4 c[16]; vec4 m=vec4(0); for(int i=0;i<16;i++){ c[i]=px(bp+ivec2(i&3,i>>2)); m+=c[i]; } m/=16.;
 vec4 r0=vec4(0),r1=vec4(0),r2=vec4(0),r3=vec4(0),lo=vec4(1),hi=vec4(0); for(int i=0;i<16;i++){ vec4 d=c[i]-m; r0+=d*d.x; r1+=d*d.y; r2+=d*d.z; r3+=d*d.w; lo=min(lo,c[i]); hi=max(hi,c[i]); }
 vec4 a=hi-lo+1e-4; for(int k=0;k<5;k++){ a=vec4(dot(r0,a),dot(r1,a),dot(r2,a),dot(r3,a)); float l=max(max(abs(a.x),abs(a.y)),max(abs(a.z),abs(a.w))); if(l<1e-9){ a=vec4(.5); break; } a/=l; } a=normalize(a);
 float t0=1e9,t1=-1e9; for(int i=0;i<16;i++){ float t=dot(c[i]-m,a); t0=min(t0,t); t1=max(t1,t); } vec4 e0=clamp(m+a*t0,0.,1.), e1=clamp(m+a*t1,0.,1.);
 uvec4 q0,q1; uint p0,p1; vec4 v0,v1; int ix[16];
 for(int pass=0;pass<2;pass++){ quant(e0,q0,p0,v0); quant(e1,q1,p1,v1); vec4 d=v1-v0; float dd=max(dot(d,d),1e-9); float aa=0.,ab=0.,bb=0.; vec4 ax=vec4(0),bx=vec4(0);
  for(int i=0;i<16;i++){ float t=clamp(dot(c[i]-v0,d)/dd,0.,1.); ix[i]=int(t*15.+.5); float w=float(ix[i])/15.; aa+=(1.-w)*(1.-w); ab+=w*(1.-w); bb+=w*w; ax+=c[i]*(1.-w); bx+=c[i]*w; }
  if(pass==0){ float det=aa*bb-ab*ab; if(abs(det)>1e-4){ e0=clamp((ax*bb-bx*ab)/det,0.,1.); e1=clamp((bx*aa-ax*ab)/det,0.,1.); } } }
 if(ix[0]>7){ uvec4 q=q0; q0=q1; q1=q; uint p=p0; p0=p1; p1=p; for(int i=0;i<16;i++) ix[i]=15-ix[i]; }
 put(64u,0,7); put(q0.r,7,7); put(q1.r,14,7); put(q0.g,21,7); put(q1.g,28,7); put(q0.b,35,7); put(q1.b,42,7); put(q0.a,49,7); put(q1.a,56,7); put(p0,63,1); put(p1,64,1); put(uint(ix[0]),65,3); for(int i=1;i<16;i++) put(uint(ix[i]),64+i*4,4); o=b; }`;
// BC5 / BC4：每通道两个 8 位端点 + 3 位索引
const BC5 = `${COMMON}
out uvec4 o; uvec2 enc(float v[16]){ float lo=1.,hi=0.; for(int i=0;i<16;i++){ lo=min(lo,v[i]); hi=max(hi,v[i]); } uint a=uint(hi*255.+.5),c=uint(lo*255.+.5); uvec2 r=uvec2(a|(c<<8),0u); if(a==c) return r; float h=float(a)/255.,l=float(c)/255.; int pos=16;
 for(int i=0;i<16;i++){ int t=int(clamp((h-v[i])/(h-l),0.,1.)*7.+.5); uint k=t==0?0u:(t==7?1u:uint(t+1)); int w=pos>>5,f=pos&31; r[w]|=k<<uint(f); if(f>29) r[w+1]|=k>>uint(32-f); pos+=3; } return r; }
void main(){ ivec2 bp=(ivec2(gl_FragCoord.xy)-org)*4; float x[16],y[16]; for(int i=0;i<16;i++){ vec4 c=px(bp+ivec2(i&3,i>>2)); x[i]=c.r; y[i]=c.g; } o=uvec4(enc(x),enc(y)); }`;

export type Kind = 'bc7srgb' | 'bc7' | 'bc5' | 'bc4';
export class Baker {
  gl: WebGL2RenderingContext; bptc: { COMPRESSED_RGBA_BPTC_UNORM_EXT: number; COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT: number } | null; rgtc: unknown; /** 极高画质时 2：斜着看的墙和地更清楚 */ fine = 1; aniso: { TEXTURE_MAX_ANISOTROPY_EXT: number } | null; bytes = 0;
  private prog = new Map<string, { p: WebGLProgram; u: (n: string) => WebGLUniformLocation | null }>(); private fbo: WebGLFramebuffer; private vao: WebGLVertexArrayObject; private rt = new Map<number, WebGLTexture>(); private buf = new Uint32Array(0);
  private two = false; /** BC7、BC5/BC4 能不能用在数组贴图上 */ private bstack = true; private stack = true; private pbo: WebGLBuffer; /** 网址加 ?cpubc 走老路（读回处理器再传），核对用 */ direct = !new URLSearchParams(location.search).has('cpubc');
  constructor(private r: THREE.WebGLRenderer) {
    const g = this.gl = r.getContext() as WebGL2RenderingContext; this.bptc = g.getExtension('EXT_texture_compression_bptc') as never; this.rgtc = g.getExtension('EXT_texture_compression_rgtc'); if (new URLSearchParams(location.search).has('nobc')) this.bptc = this.rgtc = null; // 测试退路用
    this.aniso = g.getExtension('EXT_texture_filter_anisotropic') as never;
    g.getExtension('EXT_color_buffer_float'); this.fbo = g.createFramebuffer()!; this.vao = g.createVertexArray()!; this.pbo = g.createBuffer()!;
    { /* 两通道的画布能不能按两通道拷出来：问一次就要停下来等一次显卡进程，趁现在它闲着先问好 */
      const t = g.createTexture()!; g.bindTexture(g.TEXTURE_2D, t); g.texStorage2D(g.TEXTURE_2D, 1, g.RG32UI, 4, 4); g.bindFramebuffer(g.FRAMEBUFFER, this.fbo); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0); this.two = g.getParameter(g.IMPLEMENTATION_COLOR_READ_FORMAT) === g.RG_INTEGER && g.getParameter(g.IMPLEMENTATION_COLOR_READ_TYPE) === g.UNSIGNED_INT; g.bindFramebuffer(g.FRAMEBUFFER, null); g.bindTexture(g.TEXTURE_2D, null); g.deleteTexture(t);
      const probeArr = (fmt: number) => { const a = g.createTexture()!; for (let i = 0; i < 8 && g.getError(); i++); g.bindTexture(g.TEXTURE_2D_ARRAY, a); g.texStorage3D(g.TEXTURE_2D_ARRAY, 1, fmt, 4, 4, 1); g.compressedTexSubImage3D(g.TEXTURE_2D_ARRAY, 0, 0, 0, 0, 4, 4, 1, fmt, new Uint8Array(16)); const ok = !g.getError(); g.bindTexture(g.TEXTURE_2D_ARRAY, null); g.deleteTexture(a); return ok; };
      if (this.bptc) this.bstack = probeArr(0x8e8d);
      if (this.rgtc) this.stack = probeArr(0x8dbd); /* Firefox 或部分 Windows 驱动不许压缩格式用在数组贴图上，不试出来地面和墙就全是空的 */
      const okFmt: [number, number] | null = this.bptc ? [this.bstack ? g.TEXTURE_2D_ARRAY : g.TEXTURE_2D, 0x8e8d] : this.rgtc ? [this.stack ? g.TEXTURE_2D_ARRAY : g.TEXTURE_2D, 0x8dbd] : null;
      if (this.direct && okFmt) { /* 实测一次 PBO 回读直传压缩贴图，ANGLE/D3D11 若报错则自动退回 CPU 回读 */
        const [T, fmt] = okFmt, rt = g.createTexture()!, dst = g.createTexture()!; for (let i = 0; i < 8 && g.getError(); i++);
        g.bindTexture(g.TEXTURE_2D, rt); g.texStorage2D(g.TEXTURE_2D, 1, g.RGBA32UI, 1, 1); g.bindFramebuffer(g.FRAMEBUFFER, this.fbo); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, rt, 0);
        g.bindBuffer(g.PIXEL_PACK_BUFFER, this.pbo); g.bufferData(g.PIXEL_PACK_BUFFER, 16, g.STREAM_COPY); g.readPixels(0, 0, 1, 1, g.RGBA_INTEGER, g.UNSIGNED_INT, 0); g.bindBuffer(g.PIXEL_PACK_BUFFER, null);
        g.bindBuffer(g.PIXEL_UNPACK_BUFFER, this.pbo); g.bindTexture(T, dst);
        if (T === g.TEXTURE_2D_ARRAY) { g.texStorage3D(T, 1, fmt, 4, 4, 1); g.compressedTexSubImage3D(T, 0, 0, 0, 0, 4, 4, 1, fmt, 16, 0); } else { g.texStorage2D(T, 1, fmt, 4, 4); g.compressedTexSubImage2D(T, 0, 0, 0, 4, 4, fmt, 16, 0); }
        if (g.getError()) this.direct = false;
        g.bindBuffer(g.PIXEL_UNPACK_BUFFER, null); g.bindTexture(T, null); g.bindTexture(g.TEXTURE_2D, null); g.bindFramebuffer(g.FRAMEBUFFER, null); g.deleteTexture(rt); g.deleteTexture(dst);
      }
    }
    this.start('prep', PREP); if (this.bptc) this.start('bc7', BC7); if (this.rgtc) this.start('bc5', BC5);
  }
  /** 先交出去编，用的时候才问结果：一问就得停下来等 */
  private early = new Map<string, WebGLProgram>();
  start(name: string, fs: string) { const g = this.gl, p = g.createProgram()!; for (const [t, s] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, fs]] as [number, string][]) { const sh = g.createShader(t)!; g.shaderSource(sh, s); g.compileShader(sh); g.attachShader(p, sh); } g.linkProgram(p); this.early.set(name, p); return p; }
  private use(name: string, fs: string) {
    const g = this.gl; let e = this.prog.get(name);
    if (!e) { const p = this.early.get(name) ?? this.start(name, fs); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(name + ' ' + g.getAttachedShaders(p)!.map(s => g.getShaderInfoLog(s)).join(' ')); const c = new Map<string, WebGLUniformLocation | null>(); e = { p, u: n => { if (!c.has(n)) c.set(n, g.getUniformLocation(p, n)); return c.get(n)!; } }; this.prog.set(name, e); }
    g.useProgram(e.p); g.uniform1i(e.u('s'), 0); return e;
  }
  /** 直接动 GL 之前调用，之后调 end() 还给 three */
  begin() { const g = this.gl; g.bindVertexArray(this.vao); for (const c of [g.BLEND, g.DEPTH_TEST, g.CULL_FACE, g.SCISSOR_TEST, g.STENCIL_TEST]) g.disable(c); g.colorMask(true, true, true, true); g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); g.pixelStorei(g.UNPACK_COLORSPACE_CONVERSION_WEBGL, g.NONE); g.pixelStorei(g.UNPACK_ALIGNMENT, 1); g.bindBuffer(g.PIXEL_PACK_BUFFER, null); g.bindBuffer(g.PIXEL_UNPACK_BUFFER, null); g.activeTexture(g.TEXTURE0); }
  end() { this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null); this.gl.bindVertexArray(null); this.r.resetState(); }
  temp(img: Img | null, w: number, h: number, fmt: number, mips: boolean) {
    const g = this.gl, t = g.createTexture()!; g.bindTexture(g.TEXTURE_2D, t); g.texStorage2D(g.TEXTURE_2D, mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, fmt, w, h);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, mips ? g.LINEAR_MIPMAP_LINEAR : g.NEAREST); if (img?.data) g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, img.data); else if (img) g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, g.RGBA, g.UNSIGNED_BYTE, img as ImageBitmap); return t;
  }
  /** 建一张数组贴图或二维贴图的空壳 */
  alloc(kind: Kind, w: number, h: number, layers: number, wrap = true) {
    const g = this.gl, T = layers ? g.TEXTURE_2D_ARRAY : g.TEXTURE_2D, t = g.createTexture()!, n = Math.floor(Math.log2(Math.max(w, h))) + 1, ok = kind === 'bc7' || kind === 'bc7srgb' ? !!this.bptc && (!layers || this.bstack) : !!this.rgtc && (!layers || this.stack);
    const f = ok ? { bc7srgb: 0x8e8d, bc7: 0x8e8c, bc5: 0x8dbd, bc4: 0x8dbb }[kind] : { bc7srgb: g.SRGB8_ALPHA8, bc7: g.RGBA8, bc5: g.RGBA8, bc4: g.RGBA8 }[kind];
    g.bindTexture(T, t); if (layers) g.texStorage3D(T, n, f, w, h, layers); else g.texStorage2D(T, n, f, w, h);
    g.texParameteri(T, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR); g.texParameteri(T, g.TEXTURE_MAG_FILTER, g.LINEAR); g.texParameteri(T, g.TEXTURE_WRAP_S, wrap ? g.REPEAT : g.CLAMP_TO_EDGE); g.texParameteri(T, g.TEXTURE_WRAP_T, wrap ? g.REPEAT : g.CLAMP_TO_EDGE);
    if (this.aniso) g.texParameterf(T, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, (kind === 'bc7srgb' ? 8 : kind === 'bc5' ? 4 : 2) * this.fine);
    this.bytes += w * h * Math.max(layers, 1) * 1.33 * (ok ? (kind === 'bc4' ? .5 : 1) : 4); return { t, n, f, ok, w, h, layers, kind, T };
  }
  /** 把一张带 mip 的源贴图压进目标的某一层。所有 mip 画进同一块画布，只回读一次 */
  encode(src: WebGLTexture, dst: ReturnType<Baker['alloc']>, layer: number, srgb: boolean) {
    const g = this.gl; g.bindFramebuffer(g.FRAMEBUFFER, this.fbo);
    if (!dst.ok) { for (let l = 0; l < dst.n; l++) { const w = Math.max(1, dst.w >> l), h = Math.max(1, dst.h >> l); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, src, l); g.bindTexture(dst.T, dst.t); if (dst.layers) g.copyTexSubImage3D(dst.T, l, 0, 0, layer, 0, 0, w, h); else g.copyTexSubImage2D(dst.T, l, 0, 0, 0, 0, w, h); } return; }
    const e = this.use(dst.kind.slice(0, 3) === 'bc7' ? 'bc7' : 'bc5', dst.kind.slice(0, 3) === 'bc7' ? BC7 : BC5), bw = Math.max(1, dst.w >> 2);
    let CH = 0; for (let l = 0; l < dst.n; l++) CH += Math.max(1, Math.ceil((dst.h >> l) / 4));
    // 压好的块不经过处理器：从画布拷进显存里的缓冲，再从那儿装进贴图。一格 128 位正好是一块；BC4 一块只有 64 位，用两通道的画布
    const half = dst.kind === 'bc4', key = (bw * 65536 + CH) * (half ? -1 : 1); let rt = this.rt.get(key); if (!rt) { rt = g.createTexture()!; g.bindTexture(g.TEXTURE_2D, rt); g.texStorage2D(g.TEXTURE_2D, 1, half ? g.RG32UI : g.RGBA32UI, bw, CH); this.rt.set(key, rt); }
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, rt, 0); g.bindTexture(g.TEXTURE_2D, src); g.uniform1i(e.u('mode'), srgb ? 1 : 0);
    let y = 0; const at: number[] = []; for (let l = 0; l < dst.n; l++) { const w = Math.max(1, Math.ceil((dst.w >> l) / 4)), h = Math.max(1, Math.ceil((dst.h >> l) / 4)); at.push(y); g.viewport(0, y, w, h); g.uniform1i(e.u('lod'), l); g.uniform2i(e.u('org'), 0, y); g.drawArrays(g.TRIANGLES, 0, 3); y += h; }
    const fmt = half ? g.RG_INTEGER : g.RGBA_INTEGER, bs = half ? 8 : 16; if (this.direct && (!half || this.two)) {
      let n = 0; const off: number[] = []; for (let l = 0; l < dst.n; l++) { off.push(n); n += Math.max(1, Math.ceil((dst.w >> l) / 4)) * Math.max(1, Math.ceil((dst.h >> l) / 4)) * bs; } g.bindBuffer(g.PIXEL_PACK_BUFFER, this.pbo); g.bufferData(g.PIXEL_PACK_BUFFER, n, g.STREAM_COPY); for (let l = 0; l < dst.n; l++) g.readPixels(0, at[l], Math.max(1, Math.ceil((dst.w >> l) / 4)), Math.max(1, Math.ceil((dst.h >> l) / 4)), fmt, g.UNSIGNED_INT, off[l]); g.bindBuffer(g.PIXEL_PACK_BUFFER, null);
      g.bindBuffer(g.PIXEL_UNPACK_BUFFER, this.pbo); g.bindTexture(dst.T, dst.t); for (let l = 0; l < dst.n; l++) { const fw = Math.max(1, dst.w >> l), fh = Math.max(1, dst.h >> l), z = Math.max(1, Math.ceil(fw / 4)) * Math.max(1, Math.ceil(fh / 4)) * bs; if (dst.layers) g.compressedTexSubImage3D(dst.T, l, 0, 0, layer, fw, fh, 1, dst.f, z, off[l]); else g.compressedTexSubImage2D(dst.T, l, 0, 0, fw, fh, dst.f, z, off[l]); } g.bindBuffer(g.PIXEL_UNPACK_BUFFER, null); return;
    }
    if (this.buf.length < bw * y * 4) this.buf = new Uint32Array(bw * y * 4); g.readPixels(0, 0, bw, y, g.RGBA_INTEGER, g.UNSIGNED_INT, this.buf); g.bindTexture(dst.T, dst.t);
    for (let l = 0; l < dst.n; l++) {
      const fw = Math.max(1, dst.w >> l), fh = Math.max(1, dst.h >> l), w = Math.max(1, Math.ceil(fw / 4)), h = Math.max(1, Math.ceil(fh / 4)), k = half ? 2 : 4, o = new Uint32Array(w * h * k);
      for (let r = 0; r < h; r++) { const s = ((at[l] + r) * bw) * 4; if (half) for (let x = 0; x < w; x++) { o[(r * w + x) * 2] = this.buf[s + x * 4]; o[(r * w + x) * 2 + 1] = this.buf[s + x * 4 + 1]; } else o.set(this.buf.subarray(s, s + w * 4), r * w * 4); }
      const b = new Uint8Array(o.buffer); if (dst.layers) g.compressedTexSubImage3D(dst.T, l, 0, 0, layer, fw, fh, 1, dst.f, b); else g.compressedTexSubImage2D(dst.T, l, 0, 0, fw, fh, dst.f, b);
    }
  }
  /** 从源图的一部分生成带 mip 的中间贴图 */
  prep(img: WebGLTexture, w: number, h: number, mode: number, ox: number, oy: number) {
    const g = this.gl, t = this.temp(null, w, h, mode === 0 || mode === 4 ? g.SRGB8_ALPHA8 : g.RGBA8, true), e = this.use('prep', PREP); g.bindFramebuffer(g.FRAMEBUFFER, this.fbo); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0);
    g.bindTexture(g.TEXTURE_2D, img); g.uniform1i(e.u('mode'), mode); g.uniform1i(e.u('lod'), 0); g.uniform2i(e.u('org'), ox, oy); g.viewport(0, 0, w, h); g.drawArrays(g.TRIANGLES, 0, 3); g.bindTexture(g.TEXTURE_2D, t); g.generateMipmap(g.TEXTURE_2D); return t;
  }
  free(...t: WebGLTexture[]) { for (const x of t) this.gl.deleteTexture(x); }
  wrapTex(d: { t: WebGLTexture; layers: number }) { const x = new THREE.ExternalTexture(d.t) as THREE.ExternalTexture & { isDataArrayTexture?: boolean }; if (d.layers) x.isDataArrayTexture = true; return x; }
  /** 整张二维图（招牌、大屏、室内、天空） */
  flat(img: Img, kind: Kind, srgb: boolean, wrap = false) { this.begin(); const g = this.gl, s = this.temp(img, img.width, img.height, g.RGBA8, false), p = this.prep(s, img.width, img.height, srgb ? 4 : 5, 0, 0), d = this.alloc(kind, img.width, img.height, 0, wrap); this.encode(p, d, 0, srgb); this.free(s, p); this.end(); return this.wrapTex(d); }
}
/** 载入线程解好的像素；线程不肯接（有半透明、出错）就退回位图 */
export interface Img { width: number; height: number; data?: Uint8Array; close(): void }
export async function pixels(url: string): Promise<Img | null> { try { const p = await pool().run<'px'>({ k: 'px', url }); return p.bitmap ?? { width: p.w, height: p.h, data: p.data, close() {} }; } catch { return image(url); } }
export async function image(url: string): Promise<ImageBitmap | null> { try { const r = await fetch(url); if (!r.ok) return null; return await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); } catch { return null; } }

export interface CityTextures { albedo: THREE.Texture; normal: THREE.Texture; height: THREE.Texture; signage: THREE.Texture | null; screen: THREE.Texture | null; interior: THREE.Texture | null }
export interface LayerInfo { name: string; file: string; metres: number; mat: string; metal: number; rough: number; palette: string[]; cells?: { id: number; kind: string; aspect: number; u0: number; v0: number; u1: number; v1: number }[] }
/** 全城材质：32 层。layers.json 决定顺序。调用时就开始下载解码，返回的函数拿到显卡后再压缩上传 */
export function loadCity(info: Promise<LayerInfo[]>, size = 1024) {
  const base = 'assets/mat/', src = info.then(layers => ({ N: layers.length, ims: layers.map(l => l.name === 'signage' || l.name === 'screen' || l.name === 'window_interior' ? Promise.resolve(null) : pixels(`${base}${l.file}.avif`)), hi: pixels(base + 'height.avif'), atl: ['signage', 'screen', 'window_interior'].map(n => pixels(base + n + '.avif').then(i => i ?? image(base + n + '.png'))) /* 解不了 AVIF 的退回 PNG */ }));
  return async (b: Baker, mark: (n: string) => void = () => {}): Promise<CityTextures> => {
  const g = b.gl, { N, ims, hi, atl } = await src; b.begin(); const A = b.alloc('bc7srgb', size, size, N), M = b.alloc('bc5', size, size, N), H = b.alloc('bc4', 512, 512, N); b.end();
  for (let i = 0; i < N; i++) { const im = await ims[i]; if (!im) continue; b.begin(); const s = b.temp(im, im.width, im.height, g.RGBA8, false), a = b.prep(s, im.height, im.height, 0, im.height, 0), n = b.prep(s, im.height, im.height, 1, im.height, 0); b.encode(a, A, i, true); b.encode(n, M, i, false); b.free(s, a, n); b.end(); im.close(); }
  mark('层'); const h = await hi; if (h) { b.begin(); const s = b.temp(h, h.width, h.height, g.RGBA8, false); for (let i = 0; i < N; i++) { const t = b.prep(s, 512, 512, 3, i % 8 * 512, (i >> 3) * 512); b.encode(t, H, i, false); b.free(t); } b.free(s); b.end(); h.close(); }
  mark('32 层'); const at: (THREE.Texture | null)[] = []; for (const p of atl) { const im = await p; at.push(im ? b.flat(im, 'bc7srgb', true) : null); im?.close(); }
  mark('图集'); return { albedo: b.wrapTex(A), normal: b.wrapTex(M), height: b.wrapTex(H), signage: at[0], screen: at[1], interior: at[2] };
};
}
