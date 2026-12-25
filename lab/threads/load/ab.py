#!/usr/bin/env python3
"""载入前后对比：ab.py <目录> <输出目录>。目录里放 spec.json 和几份打包；拿到显卡的锁以后才读 spec.json，排队期间可以改。
spec：{"runs":[{"n":"现在","d":"dist/a","iso":0,"q":"","args":[],"cores":"0-15"},…],"reps":3,"soft":0,"nop":0,"q":"test=1&warm=1&seed=7&q=high","first":1}；某一份写 "extra":1，最后一遍多截一张固定机位的图、算贴图校验和
每遍：墙上几秒到能玩、各阶段、各线程占核秒、控制台有没有 WebGL 错误。first=1 载完马上打断一栋楼的底柱，记五秒里每一帧隔多久（真人第一次塌楼看到的）。hash=1 把材质和特效贴图从显存里读回来算校验和。"""
import sys,json,time,fcntl,os,http.server,threading,statistics as st
from collections import defaultdict
from playwright.sync_api import sync_playwright
PUB=os.environ.get('PUB','/content/public'); CH={'executable_path':'/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {'channel':'chromium'}
R,O=sys.argv[1:3]; os.makedirs(O,exist_ok=True); NOP=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'nop.js')).read(); soft=bool(os.environ.get('SOFT'))
if not soft: gq=open('/tmp/gpuq.lock','a'); fcntl.flock(gq,fcntl.LOCK_EX); L=[open(f'/tmp/gpu{i}.lock','a') for i in (0,1)]; [fcntl.flock(f,fcntl.LOCK_EX) for f in L]; fcntl.flock(gq,fcntl.LOCK_UN)
S=json.load(open(os.path.join(R,'spec.json'))); cur={}; T0=time.time()
class H(http.server.SimpleHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(s,*a): pass
    def translate_path(s,q):
        s.directory=os.path.abspath(os.path.join(R,cur['d'])); f=super().translate_path(q); alt=PUB+f[len(s.directory):]; return f if os.path.exists(f) or not os.path.exists(alt) else alt
    def end_headers(s):
        if cur.get('iso'): s.send_header('Cross-Origin-Opener-Policy','same-origin'); s.send_header('Cross-Origin-Embedder-Policy','require-corp')
        s.send_header('Cache-Control','no-store'); super().end_headers()
H.extensions_map.update({'.js':'text/javascript','.wasm':'application/wasm','.glb':'model/gltf-binary','.json':'application/json'})
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),H); srv.daemon_threads=True; threading.Thread(target=srv.serve_forever,daemon=True).start()
def mine(): # 只算自己开出来的浏览器：sim 上同时有好几个人的
    kid=defaultdict(list)
    for d in os.listdir('/proc'):
        if d.isdigit():
            try: kid[open(f'/proc/{d}/stat').read().rsplit(')',1)[1].split()[1]].append(d)
            except (FileNotFoundError,ProcessLookupError): pass
    q=[str(os.getpid())]; o=[]
    while q: k=kid[q.pop()]; o+=k; q+=k
    return o
def threads():
    o={}
    for d in mine():
        try:
            if 'chrome' not in open(f'/proc/{d}/comm').read(): continue
            a=open(f'/proc/{d}/cmdline').read(); k='页面' if '--type=renderer' in a else '显卡进程' if '--type=gpu-process' in a else '网络' if 'network' in a else '浏览器'
            for t in os.listdir(f'/proc/{d}/task'):
                n=open(f'/proc/{d}/task/{t}/comm').read().strip(); n=''.join(c for c in n if not c.isdigit()); r,w=open(f'/proc/{d}/task/{t}/schedstat').read().split()[:2]; o[k,d,t]=(f"{k}/{'主' if n=='chrome' else n}",int(r)/1e9,int(w)/1e9)
        except (FileNotFoundError,ProcessLookupError,PermissionError,ValueError): pass
    return o
class Watch(threading.Thread): # 线程会中途退出（载入线程、解码线程），所以每 0.1 秒看一眼，记住每条线程最后一次的数
    def __init__(s): super().__init__(daemon=True); s.seen={}; s.on=True
    def run(s):
        while s.on: s.seen.update(threads()); time.sleep(.1)
    def sum(s):
        o=defaultdict(lambda:[0,0]); [(o[n].__setitem__(0,o[n][0]+r),o[n].__setitem__(1,o[n][1]+w)) for n,r,w in s.seen.values()]; return {k:[round(v[0],2),round(v[1],2)] for k,v in sorted(o.items(),key=lambda x:-x[1][0]) if v[0]>.05}
FIRST=r"""()=>new Promise(ok=>{const g=__game,v=__destr.view,n=v.insts.find(i=>i&&i.nP>200&&!i.fixed&&i.L.json.pieces.some(p=>i.L.json.protos[p.p].kind==='column')),J=n.L.json,D=[];let last=performance.now(),t0=last,k=0;
 const f=t=>{const a=performance.now();D.push(+(a-last).toFixed(1));last=a;if(++k===10)J.pieces.forEach((p,i)=>{if(J.protos[p.p].kind==='column'&&p.floor===0)g.ctx.destruction.damage({shape:'sphere',pos:[...v.rest.subarray((n.base+i)*7,(n.base+i)*7+3)],radius:.7,amount:30,kind:'blast',impulse:4})});if(a-t0<6000)requestAnimationFrame(f);else{const s=__game.stats().destruction;ok({d:D.slice(10),物理最慢一步:s.work_max,画面晚:s.delay_ms,动:s.active})}};requestAnimationFrame(f)})"""
HASH=r"""()=>{const r=__game.ctx.render.renderer,g=r.getContext(),P=r.properties,T=new Map(),seen=new Set();const add=(k,x)=>{const t=x&&x.isTexture&&(x.sourceTexture||P.get(x).__webglTexture);if(t&&!seen.has(t)){seen.add(t);T.set(k,[t,x])}};
 for(const S of [__game.ctx.render.scene,__game.ctx.render.fxScene])S.traverse(o=>{for(const m of [].concat(o.material||[])){const u=(P.get(m)||{}).uniforms||m.uniforms||{};for(const k of ['tAlb','tNrm','tHgt','tSign','tScreen','tRoom','tSky','tDecalA','tA','tB','tM'])if(u[k]&&!T.has(k))add(k,u[k].value)}});
 const prog=arr=>{const p=g.createProgram();for(const [t,s] of [[g.VERTEX_SHADER,`#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`],[g.FRAGMENT_SHADER,`#version 300 es
precision highp float;precision highp int;precision highp sampler2D;precision highp sampler2DArray;uniform ${arr?'sampler2DArray':'sampler2D'} s;uniform int l,y;out uvec4 o;void main(){vec4 c=texelFetch(s,${arr?'ivec3(gl_FragCoord.xy,y)':'ivec2(gl_FragCoord.xy)'},l);o=floatBitsToUint(c);}`]]){const h=g.createShader(t);g.shaderSource(h,s);g.compileShader(h);g.attachShader(p,h)}g.linkProgram(p);return p};
 const pa=prog(1),p2=prog(0),fb=g.createFramebuffer(),rt=g.createTexture();g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,rt);g.texStorage2D(g.TEXTURE_2D,1,g.RGBA32UI,4096,4096);g.bindFramebuffer(g.FRAMEBUFFER,fb);g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,rt,0);for(const c of [g.BLEND,g.DEPTH_TEST,g.SCISSOR_TEST,g.CULL_FACE,g.STENCIL_TEST])g.disable(c);g.colorMask(true,true,true,true);const vao=g.createVertexArray();g.bindVertexArray(vao);g.bindBuffer(g.PIXEL_PACK_BUFFER,null);const sm=g.createSampler();g.samplerParameteri(sm,g.TEXTURE_MIN_FILTER,g.NEAREST_MIPMAP_NEAREST);g.samplerParameteri(sm,g.TEXTURE_MAG_FILTER,g.NEAREST);g.bindSampler(0,sm);
 const out={};for(const [k,[t,x]] of T){while(g.getError());const arr=!!(x.isDataArrayTexture||x.isCompressedArrayTexture),B=arr?g.TEXTURE_2D_ARRAY:g.TEXTURE_2D;g.bindTexture(B,t);const p=arr?pa:p2;g.useProgram(p);const im=x.image||{},W={tAlb:1024,tNrm:1024,tHgt:512,tSign:4096,tScreen:2048,tRoom:2048,tSky:8192,tDecalA:512}[k]||im.width,Hh={tSign:4096,tScreen:2048,tRoom:2048,tSky:2048}[k]||(arr&&im.height)||W,N=arr?({tAlb:32,tNrm:32,tHgt:32,tDecalA:5}[k]||im.depth||1):1;let h=2166136261,non=0;const L=k==='tM'?1:Math.floor(Math.log2(Math.max(W,Hh)))-1;
  for(let l=0;l<L;l++)for(let y=0;y<N;y++){const w=Math.min(4096,Math.max(1,W>>l)),e=Math.min(4096,Math.max(1,Hh>>l));g.viewport(0,0,w,e);g.uniform1i(g.getUniformLocation(p,'l'),l);g.uniform1i(g.getUniformLocation(p,'y'),y);g.drawArrays(g.TRIANGLES,0,3);const q=new Uint32Array(w*e*4);g.readPixels(0,0,w,e,g.RGBA_INTEGER,g.UNSIGNED_INT,q);for(let i=0;i<q.length;i++){h=Math.imul(h^q[i],16777619);if(q[i])non++}}out[k]=[(h>>>0).toString(16),W,Hh,N,L,non,g.getError()]}
 g.bindSampler(0,null);return out}"""
res=[]
with sync_playwright() as p:
    for rep in range(S.get('reps',3)):
        for run in (S['runs'] if rep%2==0 else S['runs'][::-1]):
            if time.time()-T0>S.get('total',420 if not soft else 1e9): print('到时限，剩下的不跑了',flush=True); break # 真显卡一次独占不许超过八分钟
            cur=run
            exe=CH # 限核：连浏览器带它的全部子进程都绑住（直接绑本进程没用，浏览器是 playwright 的 node 起的）
            if run.get('cores'): real=CH.get('executable_path') or p.chromium.executable_path; w_=os.path.abspath(O)+'/chrome-'+run['cores']; open(w_,'w').write(f'#!/bin/sh\nexec taskset -c {run["cores"]} {real} "$@"\n'); os.chmod(w_,0o755); exe={'executable_path':w_}
            b=p.chromium.launch(**exe,headless=True,ignore_default_args=['--disable-gpu'],args=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu',*(['--use-angle=swiftshader','--enable-unsafe-swiftshader'] if soft else ['--use-gl=angle','--use-angle=gl-egl']),'--mute-audio','--autoplay-policy=no-user-gesture-required',*run.get('args',[])]); g=b.new_page(viewport=dict(zip(('width','height'),S.get('size',[1920,1080])))); log=[]; g.on('console',lambda m:log.append(m.text[:240]) if m.type in('error','warning') or m.text.startswith('@载入') else None); g.on('pageerror',lambda e:log.append('ERR '+str(e)[:240]))
            if S.get('nop'): g.add_init_script(NOP)
            for u in run.get('block',[]): g.context.route(u,lambda r:r.abort()) # 退路测试：让某个文件读不到
            la=os.getloadavg()[0]; w=Watch(); w.start(); t0=time.time(); o={'n':run['n'],'rep':rep,'load':la}
            try:
                g.goto(f"http://127.0.0.1:{srv.server_address[1]}/index.html?{S.get('q','test=1&warm=1&seed=7&q=high')}{run.get('q','')}",wait_until='commit'); g.wait_for_function('window.__game&&window.__game.ready',timeout=S.get('limit',240)*1000,polling=50); o['wall']=round(time.time()-t0,2); w.on=False; w.join(); o['cpu']=w.sum(); o['total']=round(sum(v[0] for v in o['cpu'].values()),1)
                o['info']=g.evaluate("()=>({iso:self.crossOriginIsolated,hc:navigator.hardwareConcurrency,marks:performance.getEntriesByType('mark').map(m=>[m.name.replace('载入 ',''),+(m.startTime/1000).toFixed(2)]),ready:+(performance.now()/1000).toFixed(2),pool:(window.__pool||[]).slice(0,90),warm:(__game.stats().destruction||{}).warm_ms})")
                x=rep==S.get('reps',3)-1 and run.get('extra') # 最后一遍顺带截图、算贴图校验和
                if S.get('first'): g.wait_for_timeout(1500); f=g.evaluate(FIRST); d=f['d']; o['first']={'帧':len(d),'最长':max(d),'前三':sorted(d)[-3:],'99%':sorted(d)[int(len(d)*.99)],'超33':sum(x>33.5 for x in d),'超50':sum(x>50 for x in d),'均':round(st.mean(d),1),**{k:v for k,v in f.items() if k!='d'}}
                if x: g.evaluate("()=>{__game.key('Backspace',true)}"); g.wait_for_timeout(300); g.evaluate("()=>{__game.key('Backspace',false)}"); g.wait_for_timeout(1500); g.evaluate("()=>{__game.stepMode(true);__game.cam={pos:[-15.6,2.6,-12.4],look:[-36,6.5,-30],fov:60};return __game.step(40)}"); g.screenshot(path=f"{O}/{run['n']}-{rep}.png"); g.evaluate("()=>{__game.cam=null;__game.stepMode(false)}")
                if x: o['hash']=g.evaluate(HASH)
            except Exception as e: o['err']=str(e)[:300]; w.on=False
            o['log']=log[:14]; res.append(o); json.dump(res,open(O+'/ab.json','w'),ensure_ascii=False,indent=1); print(o['n'],rep,'负载',round(la,1),'墙上',o.get('wall'),'占核',o.get('total'),'主',o.get('cpu',{}).get('页面/主'),'显卡进程',o.get('cpu',{}).get('显卡进程/主'),'塌楼',o.get('first'),o.get('err',''),'错' if any('GL_' in x or 'WebGL:' in x or 'ERR' in x or 'rror' in x for x in log) else '',flush=True)
            try: b.close()
            except Exception: pass
