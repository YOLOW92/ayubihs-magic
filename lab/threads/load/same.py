#!/usr/bin/env python3
"""画面和贴图一不一样：same.py <输出目录> <名=打包目录> …。真画（软件显卡也行，慢），同一机位、抖动相位和游戏时刻都对齐后各存一张原图，并把场景里每张贴图每一级从显存读回来算校验和。第一份是标准。
同一份可以写两遍，看本来就有的起伏（物件编号、时间抖动）。"""
import sys,json,http.server,threading,os,time,fcntl
from playwright.sync_api import sync_playwright
PUB=os.environ.get('PUB','/content/public'); CH={'executable_path':'/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {'channel':'chromium'}
O=sys.argv[1]; A=[a.split('=',1) for a in sys.argv[2:]]; os.makedirs(O,exist_ok=True); cur='.'
if not os.environ.get('SOFT'): gq=open('/tmp/gpuq.lock','a'); fcntl.flock(gq,fcntl.LOCK_EX); L=[open(f'/tmp/gpu{i}.lock','a') for i in (0,1)]; [fcntl.flock(f,fcntl.LOCK_EX) for f in L]; fcntl.flock(gq,fcntl.LOCK_UN)
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
    def translate_path(s,q):
        s.directory=os.path.abspath(cur); f=super().translate_path(q); alt=PUB+f[len(s.directory):]; return f if os.path.exists(f) or not os.path.exists(alt) else alt
    def end_headers(s): s.send_header('Cross-Origin-Opener-Policy','same-origin'); s.send_header('Cross-Origin-Embedder-Policy','require-corp'); super().end_headers()
H.extensions_map.update({'.js':'text/javascript','.wasm':'application/wasm','.json':'application/json'})
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),H); threading.Thread(target=s.serve_forever,daemon=True).start()
HASH=r"""()=>{const r=__game.ctx.render.renderer,g=r.getContext(),P=r.properties,T=new Map(),seen=new Set(),sf=['','isData','isArray'];const add=(k,x)=>{if(!x||!x.isTexture||x.isRenderTargetTexture||x.isCubeTexture||x.isDepthTexture)return;const t=x.sourceTexture||P.get(x).__webglTexture;if(t&&!seen.has(t)){seen.add(t);let n=k,i=2;while(T.has(n))n=k+'~'+i++;T.set(n,[t,x])}};
 for(const S of [__game.ctx.render.scene,__game.ctx.render.fxScene])S.traverse(o=>{for(const m of [].concat(o.material||[])){const u=(P.get(m)||{}).uniforms||m.uniforms||{};for(const k of Object.keys(u).sort())add((m.name||m.type)+'/'+k,u[k]&&u[k].value)}});
 const mk=arr=>{const p=g.createProgram();for(const [t,s] of [[g.VERTEX_SHADER,`#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`],[g.FRAGMENT_SHADER,`#version 300 es
precision highp float;precision highp int;precision highp sampler2D;precision highp sampler2DArray;uniform ${arr?'sampler2DArray':'sampler2D'} s;uniform int l,y;uniform ivec2 o0;out uvec4 o;void main(){ivec2 q=ivec2(gl_FragCoord.xy)+o0;o=floatBitsToUint(texelFetch(s,${arr?'ivec3(q,y)':'q'},l));}`]]){const h=g.createShader(t);g.shaderSource(h,s);g.compileShader(h);g.attachShader(p,h)}g.linkProgram(p);return p},sz=(arr)=>{const p=g.createProgram();for(const [t,s] of [[g.VERTEX_SHADER,`#version 300 es
void main(){gl_Position=vec4(0.,0.,0.,1.);gl_PointSize=1.;}`],[g.FRAGMENT_SHADER,`#version 300 es
precision highp float;precision highp int;precision highp sampler2D;precision highp sampler2DArray;uniform ${arr?'sampler2DArray':'sampler2D'} s;out uvec4 o;void main(){o=uvec4(${arr?'textureSize(s,0)':'textureSize(s,0),1'},1);}`]]){const h=g.createShader(t);g.shaderSource(h,s);g.compileShader(h);g.attachShader(p,h)}g.linkProgram(p);return p};
 const p=[mk(0),mk(1)],z=[sz(0),sz(1)],fb=g.createFramebuffer(),rt=g.createTexture();g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,rt);g.texStorage2D(g.TEXTURE_2D,1,g.RGBA32UI,2048,2048);g.bindFramebuffer(g.FRAMEBUFFER,fb);g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,rt,0);for(const c of [g.BLEND,g.DEPTH_TEST,g.SCISSOR_TEST,g.CULL_FACE,g.STENCIL_TEST])g.disable(c);g.colorMask(true,true,true,true);g.bindVertexArray(g.createVertexArray());g.bindBuffer(g.PIXEL_PACK_BUFFER,null);const sm=g.createSampler();g.samplerParameteri(sm,g.TEXTURE_MIN_FILTER,g.NEAREST_MIPMAP_NEAREST);g.samplerParameteri(sm,g.TEXTURE_MAG_FILTER,g.NEAREST);g.bindSampler(0,sm);const buf=new Uint32Array(2048*2048*4),out={};while(g.getError());
 for(const [k,[t,x]] of T){const arr=x.isDataArrayTexture||x.isCompressedArrayTexture?1:0,B=arr?g.TEXTURE_2D_ARRAY:g.TEXTURE_2D;g.bindTexture(B,t);if(g.getError()){out[k]='绑不上';continue}g.useProgram(z[arr]);g.viewport(0,0,1,1);g.drawArrays(g.POINTS,0,1);const q=new Uint32Array(4);g.readPixels(0,0,1,1,g.RGBA_INTEGER,g.UNSIGNED_INT,q);const [W,Hh,N]=q;if(g.getError()||!W||W*Hh<16384){out[k]='小图或读不了 '+W+'x'+Hh;continue}
  const mip=g.getTexParameter(B,g.TEXTURE_MIN_FILTER)>=g.NEAREST_MIPMAP_NEAREST,L=mip?Math.max(1,Math.floor(Math.log2(Math.max(W,Hh)))-1):1;let h=0,non=0;g.useProgram(p[arr]);const U=n=>g.getUniformLocation(p[arr],n);
  for(let l=0;l<L;l++)for(let y=0;y<N;y++){const w=Math.max(1,W>>l),e=Math.max(1,Hh>>l);for(let b=0;b<e;b+=2048)for(let a=0;a<w;a+=2048){const cw=Math.min(2048,w-a),ch=Math.min(2048,e-b);g.viewport(0,0,cw,ch);g.uniform1i(U('l'),l);g.uniform1i(U('y'),y);g.uniform2i(U('o0'),a,b);g.drawArrays(g.TRIANGLES,0,3);g.readPixels(0,0,cw,ch,g.RGBA_INTEGER,g.UNSIGNED_INT,buf);for(let i=0,n=cw*ch*4;i<n;i++){h=(Math.imul(h,31)+buf[i])|0;if(buf[i])non++}}}
  out[k]=[W,Hh,N,L,(h>>>0).toString(16),non].join(' ')}
 g.bindSampler(0,null);return out}"""
CAMS={'open':[[-15.6,2.6,-12.4],[-36,6.5,-30],60],'asphalt':[[0,1.1,3],[1.5,0,1],45],'far':[[10,30,60],[-20,8,-60],60],'car':[[4.2,1.5,.4],[6.6,.8,-2.4],50]}
R={}
with sync_playwright() as p:
    for i,(n,d) in enumerate(A):
        cur=d; b=p.chromium.launch(**CH,headless=True,ignore_default_args=['--disable-gpu'],args=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu',*(['--use-angle=swiftshader','--enable-unsafe-swiftshader'] if os.environ.get('SOFT') else ['--use-gl=angle','--use-angle=gl-egl']),'--mute-audio']); g=b.new_page(viewport={'width':960,'height':540}); log=[]; g.on('console',lambda m:log.append(m.text[:200]) if m.type in('error','warning') else None); t=time.time()
        g.goto(f'http://127.0.0.1:{s.server_address[1]}/index.html?test=1&cold=1&seed=7&q=high&scale=1',wait_until='commit'); g.wait_for_function('window.__game&&window.__game.ready',timeout=560000,polling=300); g.evaluate("()=>{__game.stepMode(true);for(const e of document.querySelectorAll('body>*'))if(!e.contains(__game.ctx.render.renderer.domElement))e.style.display='none'}")
        for k,(a,l,f) in CAMS.items(): g.evaluate("""async([a,l,f])=>{__game.cam={pos:a,look:l,fov:f};const R=__game.ctx.render,P=R.renderer.properties;let u=null;R.scene.traverse(o=>{for(const m of [].concat(o.material||[])){const q=(P.get(m)||{}).uniforms;if(q&&q.uFrame&&!u)u=q.uFrame}});for(let i=0;i<140&&u.value!==40;i++)await __game.step(1,0);__game.ctx.time.now=100;__game.ctx.time.frame=0;await __game.step(24)}""",[a,l,f]); open(f'{O}/{n}-{k}.png','wb').write(__import__('base64').b64decode(g.evaluate("async()=>{const c=__game.ctx.render.renderer.domElement,p=__game.step(1);const u=c.toDataURL('image/png');await p;return u}").split(',')[1]))
        R[n]={'hash':g.evaluate(HASH),'log':log[:8]}; print(n,round(time.time()-t),'秒',len(R[n]['hash']),'张贴图',log[:4],flush=True); b.close()
from PIL import Image,ImageChops
import math
z=A[0][0]
for n,_ in A[1:]:
    a,b=R[z]['hash'],R[n]['hash']; bad=[k for k in a if a[k]!=b.get(k)]; print(f'{n} 对 {z}：贴图 {len(a)} 张里 {len(a)-len(bad)} 张一样，不一样',[(k,a[k],b.get(k)) for k in bad][:12],'多出来',[k for k in b if k not in a][:6])
    for k in CAMS:
        x,y=Image.open(f'{O}/{z}-{k}.png').convert('RGB'),Image.open(f'{O}/{n}-{k}.png').convert('RGB'); h=ImageChops.difference(x,y).histogram(); N=x.size[0]*x.size[1]*3; mse=sum((i%256)**2*c for i,c in enumerate(h))/N; big=sum(c for i,c in enumerate(h) if i%256>16)/N; print(f'  {k}: 峰值信噪比 {99 if mse==0 else 10*math.log10(65025/mse):.1f} 差超过 16 级的占 {big*100:.3f}%')
json.dump(R,open(O+'/same.json','w'),ensure_ascii=False,indent=1)
