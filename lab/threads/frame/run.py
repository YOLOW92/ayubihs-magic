#!/usr/bin/env python3
"""每帧计算进线程池的对比台（在云上跑，由 run.sh 调用）：run.py <打包目录> <输出目录> <spec.json>
几份打包、几种网址参数轮流跑同一段步进脚本：九个法术加两次断柱塌楼、倒流、松手接着走、重来。
 hash  每帧给送去显卡的东西各留一个指纹：在用槽位的矩阵、每一趟的绘制命令和间接表、骨架和下摆矩阵、每一趟的面片和尘团。逐帧比，查“画面变没变”。
 pair  同一份打包、同一份物理录像放好几遍，每四帧一组轮流开、关线程，下一遍反过来：同一帧开和关各有几个样本，机器多忙两边都摊匀。逐帧各取最小再相减，就是线程省的。机器挤的时候只有这个数能信。
 tape  几份打包轮流放同一份录像，逐帧比快慢：看改写本身有没有变慢
 step  每帧量主线程同步那一段的毫秒数，几轮逐帧取最小，去掉被抢核的那些；另记主线程真正占核（schedstat，含收消息和回收）。
 live  实时跑 perf.py 的乱战和倒流，记主线程占核、帧间隔。
spec：{soft, size, variants:[{name,dist,q,noiso}], modes:[…], rounds, tail, nop（不真画，sim 上默认开）, shots:[第几帧存原图，要 nop:false], cores:"0-7"}"""
import sys,json,time,os,re,threading,http.server,fcntl,statistics as st
from collections import defaultdict
from playwright.sync_api import sync_playwright
root,out,spec=sys.argv[1],sys.argv[2],json.load(open(sys.argv[3])); os.makedirs(out,exist_ok=True); soft=spec.get('soft',False); here=os.path.dirname(os.path.abspath(__file__)); perf=open(os.path.join(here,'perf.py')).read()
JS=re.search(r'^JS=r"""(.*?)"""',perf,re.S|re.M).group(1)
NOP="(()=>{const P=WebGL2RenderingContext.prototype,n=()=>{};for(const k of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced','drawRangeElements','clear','clearBufferfv','clearBufferfi','clearBufferiv','clearBufferuiv','blitFramebuffer','generateMipmap'])P[k]=n;const G=P.getExtension;P.getExtension=function(x){const e=G.call(this,x);if(e&&x==='WEBGL_multi_draw'){const Q=Object.getPrototypeOf(e);for(const k of Object.getOwnPropertyNames(Q))if(/^multiDraw/.test(k))Q[k]=n}return e}})()" # 画图命令换成空操作，只看主线程
class H(http.server.SimpleHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(self,*a): pass
    def translate_path(self,q):
        q=q.replace('/noiso/','/',1); f=super().translate_path(q); alt='/content/public/'+'/'.join(f[len(os.path.abspath(root))+1:].split('/')[1:]); return f if os.path.exists(f) or not os.path.exists(alt) else alt
    def end_headers(self): # 网址以 /noiso/ 开头的不带那两个头，看没有共享内存时的退路
        if not self.path.startswith('/noiso/'): self.send_header('Cross-Origin-Opener-Policy','same-origin'); self.send_header('Cross-Origin-Embedder-Policy','require-corp')
        super().end_headers()
H.extensions_map.update({'.js':'text/javascript','.wasm':'application/wasm','.glb':'model/gltf-binary','.json':'application/json'})
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),lambda *a:H(*a,directory=os.path.abspath(root))); threading.Thread(target=srv.serve_forever,daemon=True).start(); PORT=srv.server_address[1]
if not soft:
    gq=open('/tmp/gpuq.lock','a'); fcntl.flock(gq,fcntl.LOCK_EX); slots=[open(f'/tmp/gpu{i}.lock','a') for i in (0,1)]
    for f in slots: fcntl.flock(f,fcntl.LOCK_EX)
    fcntl.flock(gq,fcntl.LOCK_UN)
if spec.get('cores'): a,b=map(int,spec['cores'].split('-')); os.sched_setaffinity(0,range(a,b+1))
def threads():
    o=defaultdict(float)
    for d in os.listdir('/proc'):
        if not d.isdigit(): continue
        try:
            if 'chrome' not in open(f'/proc/{d}/comm').read(): continue
            if f'mark={os.getpid()}' not in open(f'/proc/{d}/cmdline').read() and '--type=renderer' not in open(f'/proc/{d}/cmdline').read(): continue
            if not mine(int(d)): continue
            for t in os.listdir(f'/proc/{d}/task'):
                n=open(f'/proc/{d}/task/{t}/comm').read().strip(); k='主线程' if '--type=renderer' in open(f'/proc/{d}/cmdline').read() and t==d else '显卡进程' if '--type=gpu-process' in open(f'/proc/{d}/cmdline').read() else n; o[k]+=int(open(f'/proc/{d}/task/{t}/schedstat').read().split()[0])/1e6
        except (FileNotFoundError,ProcessLookupError,PermissionError,ValueError): pass
    return o
def mine(p):
    while p>1:
        if p==os.getpid(): return True
        p=int(open(f'/proc/{p}/stat').read().rsplit(')',1)[1].split()[1])
    return False
STEP=r"""async([hash,tail,seq,flip,shots])=>{ const pics={}; const g=__game,P=g.ctx.player,R=g.ctx.render,V=__destr.view,out=[],marks=[]; g.stepMode(true);
 const face=(tx,ty,tz)=>{ const dx=tx-P.pos.x,dz=tz-P.pos.z; P.yaw=Math.atan2(-dx,-dz); P.pitch=Math.atan2(ty-P.pos.y-1.6,Math.hypot(dx,dz)); };
 const T=[[-36,6,-30],[-36,2,-30],[-20,1,-16],[-10,12,-30],[-24,1,-18],[-36,3,-30],[-40,2,-26],[-58,3,-24],[-58,8,-24]],HD=[.1,.1,2.2,.1,2.4,1.8,2.4,1.5,1.5];
 const fell=n=>{ const a=n===0?[-35.8,-28.2]:[-58.6,-22.9]; for(let k=0;k<3;k++) g.ctx.destruction.damage({shape:'capsule',pos:[a[0]-9,1.2,a[1]-2-k*3],to:[a[0]+9,1.2,a[1]-2-k*3],radius:3.2,amount:6,kind:'quake',impulse:2}); };
 let h=0; const mix=(a,n)=>{ const u=new Uint32Array(a.buffer,a.byteOffset,a.byteLength>>2); let x=h; for(let i=0;i<n;i++) x=Math.imul(x^u[i],16777619); h=x; };
 let fin=()=>{}; const S={}; const put=(k)=>{ S[k]=((S[k]||0)*31+h)|0; h=0; };
 if(hash){ const F=new Float32Array(16), M=[]; R.scene.traverse(o=>{ if(o.isSkinnedMesh) M.push(o.skeleton); });
  for(const [w,b] of [['实体',V.batch.opaque],['玻璃',V.batch.glass]]){ const f=b._updateDrawParameters; b._updateDrawParameters=function(c,geo,...r){ const t0=b.tris; b.tris=0; f.call(b,c,geo,...r); const tri=Math.round(b.tris*3), D=b._multiDrawCount, st=b._multiDrawStarts, ct=b._multiDrawCounts, ix=b._indirectTexture.image.data; b.tris+=t0; let used=0,top=D; if(D){ const at=d=>ix[d]&0x7fffffff; for(let d=0;d<D-1;d++) used+=(at(d+1)-at(d))*ct[d]; top=at(D-1)+(tri-used)/ct[D-1]; } h=D; mix(st,D); mix(ct,D); mix(ix,top); if(out.length<70) (S.细??=[]).push([w,c.type.slice(0,3),c.fov|0,D,top,h,b.shown,c.position.x,c.projectionMatrix.elements[8],R.renderer.getRenderTarget()?.width]); put('命令'+w);
    if(c===R.camera){ const m=b._matricesTexture.image.data,u=new Uint32Array(m.buffer,m.byteOffset,m.length),on=b.on; let x=0; for(let q=0;q<b.shown;q++){ const o=on[q]*16; for(let k=0;k<16;k++) x=Math.imul(x^u[o+k],16777619); } h=x; put('矩阵'+w); } }; }
  const rb=R.renderer.renderBufferDirect.bind(R.renderer); R.renderer.renderBufferDirect=(c,s,geo,m,o,gr)=>{ if(o.name==='fx.sprites'){ const n=geo.instanceCount; h=n; mix(geo.attributes.a0.data.array,n*32); put('面片'); const U=m.uniforms; mix(U.tGrid.value.image.data,U.tGrid.value.image.data.length>>2); mix(U.tLights.value.image.data,U.tLights.value.image.data.length); put('灯格'); } if(o.name==='fx.haze'){ const u=m.uniforms,n=u.uHn.value,L=[n,...u.uTint.value.toArray(),...u.uP.value.toArray()]; for(let i=0;i<n;i++) L.push(...u.uHc.value[i].toArray(),...u.uHs.value[i].toArray()); mix(new Float64Array(L),L.length*2); put('尘团'); } rb(c,s,geo,m,o,gr); };
  fin=()=>{ for(const s of M) mix(s.boneMatrices,s.boneMatrices.length); put('骨架下摆'); const p=P.pos,c=R.camera.position; mix(new Float64Array([p.x,p.y,p.z,c.x,c.y,c.z,g.ctx.time.now]),14); put('角色镜头'); if(out.length<120&&out.length%30===0) (window.__raw??=[]).push([p.x,p.y,p.z,P.yaw,c.x,c.y,c.z,R.camera.fov,g.ctx.time.now,g.ctx.time.frame,g.ctx.time.real,g.ctx.rand.toString().length]); mix(V.now,V.now.length*2); put('体'); }; }
 const one=async()=>{ for(const k in S) delete S[k]; if(flip!=null) __calc.on=((out.length>>2)+flip)%2===0; const a=performance.now(),p=g.step(1),b=performance.now()-a; if(shots.includes(out.length)) pics[out.length]=R.renderer.domElement.toDataURL('image/png'); if(hash){ fin(); out.push({...S}); } else out.push(+b.toFixed(3)); await p; };
 const lap=n=>marks.push([n,out.length]); g.key('Backspace',true); await g.step(1); g.key('Backspace',false); await g.step(30); P.pos.set(-14,g.ctx.destruction.groundHeight(-14,-8),-8); P.yaw=.8; P.pitch=0; await g.step(10); if(window.__calc){ __calc.zero(); if(flip!=null) for(const j of __calc.jobs) j.sends=1e4; /* 预热那四百次的隔次自己算到此为止 */ } const t0=performance.now();
 lap('静止'); for(let k=0;k<60;k++) await one(); lap('乱战');
 for(const i of seq){ face(...T[i]); g.key('Digit'+(i+1),true); for(let k=0;k<5;k++) await one(); g.key('Digit'+(i+1),false); await one(); g.mouse('left',true); for(let k=0;k<HD[i]*60;k++) await one(); if(i===2) face(-36,8,-30); g.mouse('left',false); if(i===4) fell(0); if(i===6) fell(1); g.key('KeyD',i%2===0); for(let k=0;k<tail*60;k++) await one(); g.key('KeyD',false); }
 lap('倒流'); g.key('KeyR',true); for(let k=0;k<120;k++) await one(); g.key('KeyR',false); lap('松手'); for(let k=0;k<60;k++) await one(); lap('重来'); g.key('Backspace',true); await one(); g.key('Backspace',false); for(let k=0;k<40;k++) await one(); lap('完');
 return {out,marks,pics,ms:performance.now()-t0,stats:window.__calc?__calc.stats():null,hits:window.__hits||null,raw:window.__raw||null,iso:self.crossOriginIsolated}; }"""
res=[]; log=defaultdict(list); K=spec.get('variants'); W,Hh=spec.get('size',[1920,1080]); seq=spec.get('seq',list(range(9)))
with sync_playwright() as p:
    for mode in spec.get('modes',['hash','step']):
        for rep in range(1 if mode in('hash','pair','tape') else spec.get('rounds',3)):
            keep=None
            for v in ([{**K[0],'name':'录像','rec':1},{**K[0],'name':K[0]['name']+'一'}]+K if mode=='hash' else [{**K[-1],'name':'录像','rec':1}]+[{**v,'flip':i} for i in range(spec.get('pairs',6)) for v in K] if mode in('pair','tape') else K if rep%2==0 else K[::-1]):
                rep=v.get('flip',rep); tape=mode in('hash','pair','tape')
                b=keep or p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=True,ignore_default_args=['--disable-gpu'],args=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu',*(['--use-angle=swiftshader','--enable-unsafe-swiftshader'] if soft else ['--use-gl=angle','--use-angle=gl-egl']),'--mute-audio','--autoplay-policy=no-user-gesture-required',*([] if spec.get('vsync') else ['--disable-frame-rate-limit','--disable-gpu-vsync'])])
                if tape: keep=b; ctx=ctx if v.get('rec') is None else b.new_context(viewport={'width':W,'height':Hh})
                g=ctx.new_page() if tape else b.new_page(viewport={'width':W,'height':Hh}); g.on('console',lambda m:log[v['name']].append(m.text[:300]) if m.type in('error','warning') else None); g.on('pageerror',lambda e:log[v['name']].append('ERR '+str(e)[:500])); t0=time.time()
                if spec.get('nop',soft): g.add_init_script(NOP)
                if mode!='live': g.add_init_script("(()=>{let G;Object.defineProperty(window,'__game',{configurable:true,get:()=>G,set(v){G=v;v.stepMode(true)}})})()") # 载入完不许实时跑：多跑几帧、每帧多长都看运气，两遍就对不上了
                if tape: g.add_init_script(open(os.path.join(here,'replay.js')).read().replace('MODE','rec' if v.get('rec') else 'play'))
                try:
                    g.goto(f"http://127.0.0.1:{PORT}/{'noiso/' if v.get('noiso') else ''}{v['dist']}/index.html?test=1&warm=1&seed=7&q=high&{v.get('q','')}"); g.wait_for_function('window.__game&&window.__game.ready',timeout=spec.get('ready',600)*1000,polling=200); t1=time.time()
                    g.add_style_tag(content='canvas{width:32px!important;height:18px!important}'); g.keyboard.press('F9'); g.wait_for_timeout(1500); L0=os.getloadavg()[0]; a=threads()
                    if mode=='live': g.evaluate(JS); r=g.evaluate('([n])=>__bench(__S[n].s,__S[n].go)',['fight']); n=len(r['d']); r={'out':r['b'],'d':r['d'],'marks':[['乱战',0],['完',n]],'stats':g.evaluate('()=>window.__calc?__calc.stats():null')}
                    else: r=g.evaluate(STEP,[mode=='hash',spec.get('tail',1.2),seq,rep if mode=='pair' else None,spec.get('shots',[])])
                    if v.get('rec'): print('录了',g.evaluate('__save()'),'段',flush=True); g.close(); continue
                    z=threads(); n=len(r['out']); r.update(mode=mode,name=v['name'],rep=rep,load=[round(L0,1),round(os.getloadavg()[0],1)],ready_s=round(t1-t0,1),cpu={k:round((z[k]-a.get(k,0))/n,3) for k in z if (z[k]-a.get(k,0))/n>.03}); res.append(r); print(mode,rep,v['name'],n,'帧 载入',r['ready_s'],'负载',r['load'],'占核每帧',r['cpu'].get('主线程'),json.dumps(r['stats'],ensure_ascii=False),flush=True)
                except Exception as e: print('没跑成',v['name'],str(e)[:600],log[v['name']][-5:],flush=True)
                g.close() if tape else b.close(); json.dump({'runs':res,'log':log},open(f'{out}/run.json','w'),ensure_ascii=False)
print('报错',{k:sorted(set(x))[:12] for k,x in log.items()})
