#!/usr/bin/env python3
"""流畅度测试台：在测试显卡 上真显卡跑正式游戏，锁住显卡主频，同一机位多轮，分趟显卡计时，主线程火焰图，逐个尖峰归因。由 tools/perf.sh 调用。
HOST=sim 时在 16 核机器上用软件显卡跑：显卡数和帧间隔没有意义，只看主线程和截图。step 只真画截图前十来帧（SIZE=960x540 看样子够用），pics 每个机位画十二帧。
场景：idle 开局静止；after 接在 fight 后面，打完那一刻的废墟和火；views 固定机位巡一圈（layout.json 的 views）；walk 跑动转镜头；fight 九个法术轮着放一遍加强制连塌两栋楼；rewind 紧接 fight 倒流和重置。用逗号连写，按次序跑。模式里另有 vsync：和玩家一样按 60 帧上屏，“掉帧”是间隔超过 25 毫秒的次数，最接近真实手感。
验收线看两样，都不受抢核影响：
 step 步进：一帧画完、等显卡交差再画下一帧，同一段放三轮，逐帧取最小。显卡按趟计时，主线程只算同步那一段。报平均、最重连续八帧、最长一帧和是谁。场景固定：静止、mess（爆炎、火龙卷、陨石、冰封碎城）、rest（其余五个）。同时在几个固定帧存 1080p 原图，两份源码能逐帧对比画质。stepflame 多放一轮，给主线程最长的帧归因；step:nop=1、stepflame:nop=1 连画图命令也换成空操作，可以放到 16 核机器上跑。
 null 空画：画图命令换成空操作，只看主线程自己要多久。HOST=sim 在 16 核机器上跑（那台忙的时候也不准，看“别人”一列）。
另有 gc：实时跑，把脚本引擎每次整体回收的时刻、停顿、起因记进 gc.txt。
实时场景每段默认三轮，汇总报中位数和范围：一个物理核上四家抢，同一份代码的超时帧能差几十倍，单次数不能当改好改坏的依据。
每段先不开任何采样跑干净的几轮报数，再开火焰图跑一轮找原因。数字的意思：
 帧   两次 requestAnimationFrame 的间隔（不限帧率）。测试显卡 机器只有 2 个虚拟核（一个物理核），主线程、显卡进程、物理线程抢着用，所以帧间隔比真机大；
 主   主线程一帧里真正在算的时间（所有系统加画图命令）；
 占核 每帧各线程真正占用的处理器毫秒（被抢走、排队的不算），比帧间隔稳得多，改前改后主要比它；被偷、别人两项高的那一轮不作数；
 显卡 计时器查询的整帧显卡时间中位数；分趟时间来自单独一轮 ?prof，隔帧画的已摊匀到每帧（分趟计时本身会打断并行，合计略大于整帧）；
 核频 整段里显卡主频的中位数，锁住时应是 1590。没锁住的数不能互相比。
"""
import sys,json,time,os,base64,subprocess,threading,http.server,functools,fcntl,bisect,statistics as st
from collections import defaultdict
from playwright.sync_api import sync_playwright
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome'); root,out,spec=sys.argv[1],sys.argv[2],json.load(open(sys.argv[3])); os.makedirs(out,exist_ok=True)
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
    def translate_path(self,q):
        f=super().translate_path(q); alt='/content/public/'+'/'.join(f[len(os.path.abspath(root))+1:].split('/')[1:]) # 网址第一段是第几份源码
        return f if os.path.exists(f) or not os.path.exists(alt) else alt
H.extensions_map.update({'.js':'text/javascript','.wasm':'application/wasm','.glb':'model/gltf-binary','.json':'application/json'})
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(H,directory=os.path.abspath(root))); port=srv.server_address[1]
threading.Thread(target=srv.serve_forever,daemon=True).start()
soft=spec.get('soft',False); slots=[] if soft else [open(f'/tmp/gpu{i}.lock','a') for i in (0,1)]; t=time.time()
if not soft: # 和 runner.py 一样先在 gpuq 上排队，先来后到
    gq=open('/tmp/gpuq.lock','a'); fcntl.flock(gq,fcntl.LOCK_EX)
for f in slots: fcntl.flock(f,fcntl.LOCK_EX)
if not soft: fcntl.flock(gq,fcntl.LOCK_UN)
waited=round(time.time()-t,1); smi=lambda *a:subprocess.run(['echo','soft'] if soft else ['nvidia-smi',*a],capture_output=True,text=True)
lock=smi('-lgc','1590,1590'); locked='set to' in lock.stdout.lower()
clk=[]; stop=False
def sample():
    if soft: return
    p=subprocess.Popen(['nvidia-smi','--query-gpu=clocks.gr,utilization.gpu','--format=csv,noheader,nounits','-lms','200'],stdout=subprocess.PIPE,text=True)
    for l in p.stdout:
        if stop: break
        try: a,b=l.split(','); clk.append((time.time(),int(a),int(b)))
        except ValueError: pass
    p.kill()
threading.Thread(target=sample,daemon=True).start()
def clock(a,b): x=[c for t,c,u in clk if a<=t<=b]; return int(st.median(x)) if x else 0

def cpu():
    """各线程累计占用的处理器时间（毫秒，不含被抢走等着的时间），按线程名合并；再加整机的被偷和别的进程"""
    o=defaultdict(float); mine=0
    for d in os.listdir('/proc'):
        if not d.isdigit(): continue
        try:
            if 'chrome' not in open(f'/proc/{d}/comm').read(): continue
            a=open(f'/proc/{d}/cmdline').read(); k='主线程' if '--type=renderer' in a else '显卡进程' if '--type=gpu-process' in a else '浏览器'
            for t in os.listdir(f'/proc/{d}/task'):
                n=open(f'/proc/{d}/task/{t}/comm').read().strip(); n=k if n=='chrome' else n; v=int(open(f'/proc/{d}/task/{t}/schedstat').read().split()[0])/1e6; o[n]+=v; mine+=v
        except (FileNotFoundError,ProcessLookupError,PermissionError): pass
    f=[int(x)*10 for x in open('/proc/stat').readline().split()[1:9]]; o['_偷']=f[7]; o['_别人']=f[0]+f[1]+f[2]+f[5]+f[6]-mine; return o
NAME={'DedicatedWorker':'物理','ThreadPoolForeg':'垃圾回收等后台','VizCompositorTh':'合成'}
try: os.nice(-12) # 同一台机器上常有别人在拼图、传文件，让测试优先
except OSError: pass

JS=r"""()=>{ { const P=__game.ctx.player; window.__home=[P.pos.x,P.pos.y,P.pos.z,P.yaw,P.pitch]; } const g=__game, zz=s=>new Promise(r=>setTimeout(r,s*1000)); const P=g.ctx.player; window.__sync=function perfSyncMark(){ const t=performance.now(); while(performance.now()-t<30); return t; };
 const at=(x,z,yaw,pitch=0)=>{ P.pos.set(x,g.ctx.destruction.groundHeight(x,z),z); P.yaw=yaw; P.pitch=pitch; }, face=(tx,ty,tz)=>{ const dx=tx-P.pos.x,dz=tz-P.pos.z; P.yaw=Math.atan2(-dx,-dz); P.pitch=Math.atan2(ty-P.pos.y-1.6,Math.hypot(dx,dz)); };
 const key=async(c,h=.08)=>{ g.key(c,true); await zz(h); g.key(c,false); };
 // 断一栋楼靠路口一侧的底柱：不经过法术，只为每次都有两栋楼真塌
 const fell=n=>{ const a=n===0?[-35.8,-28.2]:[-58.6,-22.9]; for(let k=0;k<3;k++) g.ctx.destruction.damage({shape:'capsule',pos:[a[0]-9,1.2,a[1]-2-k*3],to:[a[0]+9,1.2,a[1]-2-k*3],radius:3.2,amount:6,kind:'quake',impulse:2}); };
 window.__S={
  idle:{s:5,go:null},
  after:{s:5,go:null},
  views:{s:0,go:null},
  walk:{s:12,go:async()=>{ at(0,0,0); g.key('ShiftLeft',true); g.key('KeyW',true); for(let i=0;i<110;i++){ P.yaw+=.055; await zz(.1); } g.key('KeyW',false); g.key('ShiftLeft',false); }},
  fight:{s:62,go:async()=>{ const T=[[-36,6,-30],[-36,2,-30],[-20,1,-16],[-10,12,-30],[-24,1,-18],[-36,3,-30],[-40,2,-26],[-58,3,-24],[-58,8,-24]], hold=[.1,.1,2.2,.1,2.4,.6,2.4,.6,1.2];
    at(-14,-8,0); for(let i=0;i<9;i++){ face(...T[i]); await key('Digit'+(i+1)); g.mouse('left',true); await zz(hold[i]); if(i===2) face(-36,8,-30); g.mouse('left',false); await zz(i===0?1.2:3.2); if(i===0){ for(let k=0;k<3;k++){ g.mouse('left',true); await zz(.08); g.mouse('left',false); await zz(.62); } } if(i===4) fell(0); if(i===6) fell(1); } await zz(4); }},
  rewind:{s:9,go:async()=>{ g.key('KeyR',true); await zz(5); g.key('KeyR',false); await zz(2); await key('Backspace'); await zz(1.5); }} };
 // 主线程每帧忙多久：把主循环那一次 requestAnimationFrame 回调包起来量
 const raf=window.requestAnimationFrame.bind(window); let busy=0; const G=g.ctx.render.renderer.getContext(), Fq=[]; // 画布不上屏时没有东西挡着主线程一直往前跑：自己留两帧的栅栏，显卡没画完就等
 window.requestAnimationFrame=f=>{ const go=t=>{ if(window.__hide&&Fq.length>1){ const s=G.clientWaitSync(Fq[0],0,0); if(s===G.TIMEOUT_EXPIRED) return void raf(go); G.deleteSync(Fq.shift()); } const a=performance.now(); f(t); if(window.__hide){ Fq.push(G.fenceSync(G.SYNC_GPU_COMMANDS_COMPLETE,0)); G.flush(); } busy+=performance.now()-a; window.__n=(window.__n||0)+1; }; raf(go); };
 window.__bench=async(sec,go)=>{ const GT=g.ctx.render.gpu; if(GT) GT.sum={}; const d=[],b=[],at=[]; let done=false,p=0,last=-1; await zz(.3); const mark=window.__sync(), t0=performance.now(); if(go) go().then(()=>{done=true});
  await new Promise(r=>{ const f=()=>{ const n=performance.now(); if(window.__hide){ if(window.__n===last){ if(go?!done:n-t0<sec*1000) raf(f); else r(); return; } last=window.__n; } if(p){ d.push(n-p); b.push(busy); at.push(n); } busy=0; p=n; if(go?!done:n-t0<sec*1000) raf(f); else r(); }; raf(f); }); return {d,b,at,mark,stats:g.stats(),gsum:GT?{...GT.sum}:{}}; };
}"""
GLCOUNT="""()=>{const g=__game.ctx.render.renderer.getContext(),old=window.__glc;if(old){for(const k in old)old[k][0]=old[k][1]=0;return}const C=window.__glc={};g.__counted=1;for(const k in g){let f;try{f=g[k]}catch{continue}if(typeof f!=='function')continue;const c=C[k]=[0,0],up=/^(tex|buffer|compressed).*(Image|Data)/.test(k);g[k]=function(...a){c[0]++;if(up){const b=a.find(x=>x&&x.byteLength!==undefined);if(b){if(k==='texSubImage2D'&&a.length>8)c[1]+=a[4]*a[5]*(b.byteLength/b.length)*4;else c[1]+=k==='bufferSubData'&&a[4]?a[4]*b.BYTES_PER_ELEMENT:b.byteLength}}return f.apply(g,a)}}}"""
def trace(raw,frames):
    """各线程上各类事件的总时长（含嵌套），另列主线程上最长的垃圾回收和编译"""
    ev=json.loads(raw)['traceEvents']; T={(e['pid'],e['tid']):e['args']['name'] for e in ev if e.get('ph')=='M' and e['name']=='thread_name'}; P={e['pid']:e['args']['name'] for e in ev if e.get('ph')=='M' and e['name']=='process_name'}
    a=defaultdict(lambda:[0,0.,0.]); long=[]; t0=min((e['ts'] for e in ev if e.get('ts')),default=0)
    for e in ev:
        if e.get('ph')!='X': continue
        d=e.get('dur',0)/1000; k=(P.get(e['pid'],'?')[:9]+'/'+T.get((e['pid'],e['tid']),'?')[:22],e['name']); x=a[k]; x[0]+=1; x[1]+=d; x[2]=max(x[2],d)
        if d>4 and ('GC' in e['name'] or 'ompil' in e['name'] or 'ptimiz' in e['name']): long.append((d,(e['ts']-t0)/1e6,k))
    return '== 每帧毫秒 次数 最长\n'+'\n'.join(f'{x[1]/frames:8.3f} {x[0]:7d} {x[2]:7.1f} {k[0]:34} {k[1]}' for k,x in sorted(a.items(),key=lambda z:-z[1][1])[:90])+'\n-- 超过 4 毫秒的回收和编译\n'+'\n'.join(f'{d:7.1f} ms @{t:.2f}s {k[0]} {k[1]}' for d,t,k in sorted(long,reverse=True)[:40])
def alloc(prof,frames,sec):
    """谁在造垃圾：按函数合并的分配量"""
    a,b=defaultdict(float),defaultdict(float)
    def walk(n,ch):
        f=n['callFrame']; k=(f['functionName'] or '(匿名)')+(f":{f['url'].split('/')[-1][:18]}:{f['lineNumber']+1}" if f['url'] else ''); ch=ch+[k]; v=n['selfSize']
        a[k]+=v
        for x in set(ch): b[x]+=v
        for c in n.get('children',[]): walk(c,ch)
    sys.setrecursionlimit(20000); walk(prof['head'],[]); T=sum(a.values())
    return f'== 分配 每帧 {T/frames/1024:.1f} KB，每秒 {T/sec/1e6:.1f} MB\n-- 自身 KB/帧\n'+'\n'.join(f'{v/frames/1024:9.2f} {k}' for k,v in sorted(a.items(),key=lambda z:-z[1])[:50])+'\n-- 累计 KB/帧\n'+'\n'.join(f'{v/frames/1024:9.2f} {k}' for k,v in sorted(b.items(),key=lambda z:-z[1])[:60])
DRAWS="""async mess=>{const R=__game.ctx.render,r=R.renderer,o=r.renderBufferDirect.bind(r),L=[];await __game.stepMode(true);await __game.step(5);if(mess){const G=__game,P=G.ctx.player;P.pos.set(-14,G.ctx.destruction.groundHeight(-14,-8),-8);P.yaw=.8;for(const [c,h,w] of[["Digit7",140,60],["Digit1",6,30],["Digit1",6,40]]){G.key(c,true);await G.step(5);G.key(c,false);await G.step(1);G.mouse("left",true);await G.step(h);G.mouse("left",false);await G.step(w)}}r.renderBufferDirect=function(c,s,g,m,ob,gr){const t=r.getRenderTarget(),a=performance.now();o(c,s,g,m,ob,gr);L.push([t?t.width:0,(ob.name||ob.parent?.name||'')+'/'+ob.type+(ob.isInstancedMesh?ob.count:''),m.name||m.type,m.id,(g.index?g.index.count:g.attributes.position.count)/3|0,performance.now()-a])};const MP=ctxMat(),K={};function ctxMat(){let m;R.scene.traverse(o=>{if(!m&&o.material&&!Array.isArray(o.material))m=o.material});let p=m;while(p&&!Object.hasOwn(p,'customProgramCacheKey'))p=Object.getPrototypeOf(p);return Object.getPrototypeOf(p)&&Object.hasOwn(p,'customProgramCacheKey')?p:p}
const wrap=(o)=>{const f=o.customProgramCacheKey;o.customProgramCacheKey=function(){const n=(this.name||this.type)+' #'+this.id;K[n]=(K[n]||0)+1;return f.call(this)}};const done=new Set();for(const s of[R.scene,R.fxScene])s.traverse(o=>{for(const m of[].concat(o.material||[],o.customDepthMaterial||[],o.customDistanceMaterial||[]))if(!done.has(m)){done.add(m);wrap(m)}});
const out=[];for(let i=0;i<4;i++){L.length=0;await __game.step(1);out.push(L.slice())}out.push(Object.entries(K).map(([k,v])=>[0,'每四帧重算参数 '+k,'',0,v,0]));return out}"""
q=lambda s,x:round(sorted(s)[min(len(s)-1,int(len(s)*x))],2) if s else 0
def nums(d,b): return {'frames':len(d),'miss':sum(x>25 for x in d),'avg':round(sum(d)/len(d),2),'p50':q(d,.5),'p95':q(d,.95),'p99':q(d,.99),'max':round(max(d),1),'over16':sum(x>16.7 for x in d),'over33':sum(x>33.4 for x in d),'main_avg':round(sum(b)/len(b),2),'main_p50':q(b,.5),'main_p99':q(b,.99),'main_max':round(max(b),1)}
def gpums(r):
    try: return json.loads(r['stats']['render']['gpu'])
    except Exception: return {}
def flame(prof,r,frames):
    """自身时间、累计时间按函数名合并；再把每个尖峰时段里的样本单独归因"""
    N={n['id']:n for n in prof['nodes']}; par={}
    for n in prof['nodes']:
        for c in n.get('children',[]): par[c]=n['id']
    def name(n): f=n['callFrame']; return (f['functionName'] or '(匿名)')+(f":{f['url'].split('/')[-1][:18]}:{f['lineNumber']+1}" if f['url'] else '')
    ts=prof['startTime']; S=[]
    for s,dt in zip(prof['samples'],prof['timeDeltas']): ts+=dt; S.append((ts,s,dt))
    m=next((t for t,s,_ in S if 'perfSyncMark' in name(N[s])),None); off=m-r['mark']*1000 if m else prof['startTime']-r['on']*1000 # 对不上记号就按开始采样的时刻估，差几毫秒
    chain={}
    def up(i):
        if i in chain: return chain[i]
        c=[]; j=i
        while j is not None: c.append(name(N[j])); j=par.get(j)
        chain[i]=c; return c
    def agg(sel):
        a,b=defaultdict(float),defaultdict(float)
        for _,s,dt in sel:
            c=up(s); a[c[0]]+=dt/1000
            for x in set(c): b[x]+=dt/1000
        return a,b
    a,b=agg(S); idle=a.get('(idle)',0); top=lambda x,n,d: [[k,round(v/d,3)] for k,v in sorted(x.items(),key=lambda z:-z[1])[:n]]
    R={'self_ms_per_frame':top(a,45,frames),'total_ms_per_frame':top(b,70,frames),'idle_ms_per_frame':round(idle/frames,2),'spikes':[]}
    if off is not None:
        T=[x[0] for x in S]; ix=sorted(range(len(r['d'])),key=lambda i:-r['d'][i])[:60]; sel=[] # 最重的六十帧合起来看：单独一帧里谁都可能是被抢了核，六十帧里都高的才是真重
        for i in ix: e=r['at'][i]*1000+off; sel+=S[bisect.bisect(T,e-r['d'][i]*1000):bisect.bisect(T,e)]
        ha,hb=agg(sel); R['heavy']=[top(ha,30,len(ix)),[x for x in top(hb,60,len(ix)) if x[0]!='(root)'],round(sum(r['d'][i] for i in ix)/len(ix),1)]
        for i in sorted(range(len(r['d'])),key=lambda i:-r['d'][i])[:14]:
            if r['d'][i]<20: break
            e=r['at'][i]*1000+off; s0=e-r['d'][i]*1000; a,b=agg(S[bisect.bisect(T,s0):bisect.bisect(T,e)]); R['spikes'].append({'ms':round(r['d'][i],1),'busy':round(r['b'][i],1),'t':round((r['at'][i]-r['mark'])/1000,2),'self':top(a,9,1),'total':[x for x in top(b,26,1) if x[0]!='(root)']})
    return R
def text(n,R):
    L=[f"== {n} 主线程，毫秒每帧（空闲 {R['idle_ms_per_frame']}）",'-- 自身']+[f"{v:8.3f} {k}" for k,v in R['self_ms_per_frame']]+['-- 累计']+[f"{v:8.3f} {k}" for k,v in R['total_ms_per_frame']]+(['-- 最重的六十帧合计，平均 %s 毫秒，自身'%R['heavy'][2]]+[f"{v:8.3f} {k}" for k,v in R['heavy'][0]]+['-- 最重的六十帧，累计']+[f"{v:8.3f} {k}" for k,v in R['heavy'][1]] if 'heavy' in R else [])+['-- 最长的帧']
    for s in R['spikes']: L.append(f"{s['ms']} ms（忙 {s['busy']}）@{s['t']}s  自身: "+' | '.join(f'{k} {v:.1f}' for k,v in s['self'])+'\n      累计: '+' | '.join(f'{k} {v:.1f}' for k,v in s['total']))
    return '\n'.join(L)
res={'waited_s':waited,'locked':locked,'lock_msg':(lock.stdout+lock.stderr).strip()[:160],'console':[],'runs':[]}; code=0
names=spec['scenes']; rounds=spec.get('rounds',3); base=spec.get('query','q=high'); views=spec.get('views') or {}; W,Hh=spec.get('size',[1920,1080])
NOP="(()=>{const P=WebGL2RenderingContext.prototype;for(const k of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced','drawRangeElements','clear','clearBufferfv','clearBufferfi','clearBufferiv','clearBufferuiv','blitFramebuffer','generateMipmap']){const o=P[k];P[k]=function(...a){if(!window.__nop)return o.apply(this,a)}}const G=P.getExtension;P.getExtension=function(x){const e=G.call(this,x);if(e&&x==='WEBGL_multi_draw'){const Q=Object.getPrototypeOf(e);for(const k of Object.getOwnPropertyNames(Q))if(/^multiDraw/.test(k)&&!Q[k].w){const o=Q[k];Q[k]=function(...a){if(!window.__nop)return o.apply(this,a)};Q[k].w=1}}return e}})();window.__nop=%d;" # 画图命令的开关：window.__nop 为真时什么都不画
def page(b,extra='',src=0,nop=False):
    g=b.new_page(viewport={'width':W,'height':Hh})
    g.on('console',lambda m: res['console'].append(f'[{m.type}] {m.text[:300]}') if len(res['console'])<80 and (m.type in('error','warning') or m.text.startswith('@')) and '404' not in m.text else None)
    g.on('pageerror',lambda e:res['console'].append('[pageerror] '+str(e)[:300]))
    t=time.time(); (g.add_init_script(NOP%(1 if nop is True else 0)) if nop else None); g.goto(f'http://127.0.0.1:{port}/{src}/index.html?test=1&{base}{extra}'); g.wait_for_function('window.__game&&window.__game.ready',timeout=900000 if soft else 240000)
    if spec.get('tiny',True): g.add_style_tag(content='canvas{width:32px!important;height:18px!important}') # 照样按 1080p 画，只是贴到页面上时缩成邮票：无界面 Chrome 每帧要把整屏读回内存，白占 4 毫秒处理器，真机没有这一步
    res.setdefault('ready_s',round(time.time()-t,1)); (None if 'mute' in extra+base else g.keyboard.press('F9')); g.wait_for_timeout(3000); g.evaluate(JS); return g
STEP=r"""async([seq,tail,idle,shots,soft])=>{ const g=__game,P=g.ctx.player,R=g.ctx.render,GT=R.gpu,cv=R.renderer.domElement,out=[],pics={},I=R.renderer.info.render,NM=['blast','quake','gravity','lightning','wind','frost','firestorm','shatter','meteor']; g.stepMode(true);
 const face=(tx,ty,tz)=>{ const dx=tx-P.pos.x,dz=tz-P.pos.z; P.yaw=Math.atan2(-dx,-dz); P.pitch=Math.atan2(ty-P.pos.y-1.6,Math.hypot(dx,dz)); };
 const T=[[-36,6,-30],[-36,2,-30],[-20,1,-16],[-10,12,-30],[-24,1,-18],[-36,3,-30],[-40,2,-26],[-58,3,-24],[-58,8,-24]],H=[.1,.1,2.2,.1,2.4,1.8,2.4,1.5,1.5];
 const at=[],mark=window.__sync(); let ev='';const one=async()=>{ for(const k in GT.sum) GT.sum[k]=0; const n=out.length; if(soft) window.__nop=!shots.some(s=>n>=s-12&&n<=s); /* 软件渲染太慢，只真画截图前十来帧 */ const hot=window.__dgAt?.includes(n); if(hot) window.__dg=[]; const a=performance.now(),p=g.step(1),b=performance.now()-a; if(hot){ window.__dgOut[n]=window.__dg; window.__dg=null; } if(shots.includes(n)) pics[n]=cv.toDataURL('image/jpeg',.92); await p; const w=performance.now()-a; for(let i=0;i<40;i++){ await new Promise(r=>setTimeout(r,i<3?0:1)); GT.poll(); if(!GT.q.length) break; } at.push(a+b); const o={t:+g.ctx.time.now.toFixed(2),cpu:+b.toFixed(2),phys:+(w-b).toFixed(1),tri:I.triangles/1000|0,draw:I.calls}; if(ev){o.ev=ev;ev='';} let s=0; for(const k in GT.sum){ if(GT.sum[k]>.03) o[k]=+GT.sum[k].toFixed(2); s+=GT.sum[k]; } o.sum=+s.toFixed(2); out.push(o); };
 g.key('Backspace',true); await g.step(1); g.key('Backspace',false); await g.step(30); if(seq.length) P.pos.set(-14,g.ctx.destruction.groundHeight(-14,-8),-8); await g.step(10); for(let k=0;k<4;k++){ await new Promise(r=>setTimeout(r,30)); GT.poll(); }
 for(let k=0;k<idle;k++) await one();
 for(const i of seq){ face(...T[i]); g.key('Digit'+(i+1),true); for(let k=0;k<5;k++) await one(); g.key('Digit'+(i+1),false); await one(); ev=NM[i]+'按'; g.mouse('left',true); for(let k=0;k<H[i]*60;k++) await one(); if(i===2) face(-36,8,-30); ev=NM[i]+'放'; g.mouse('left',false); for(let k=0;k<tail*60;k++) await one(); }
 g.stepMode(false); return {out,pics,at,mark}; }"""
# drawgpu：在几个固定帧给每一笔绘制单独计显卡时间，看主画面的时间花在谁身上
DRAWGPU="at=>{const R=__game.ctx.render,r=R.renderer,g=r.getContext(),x=g.getExtension('EXT_disjoint_timer_query_webgl2'),o=r.renderBufferDirect.bind(r);R.gpu.ext=null;window.__dgAt=at;window.__dgOut={};window.__dg=null;r.renderBufferDirect=function(c,s,e,m,ob,gr){const L=window.__dg;if(!L)return o(c,s,e,m,ob,gr);const q=g.createQuery(),t=r.getRenderTarget();g.beginQuery(x.TIME_ELAPSED_EXT,q);o(c,s,e,m,ob,gr);g.endQuery(x.TIME_ELAPSED_EXT);L.push([t?t.width:0,(ob.name||ob.parent?.name||'')+'/'+(ob.type||''),m.name||m.type,q])}}"
DRAWOUT="async()=>{const g=__game.ctx.render.renderer.getContext(),O={};await new Promise(r=>setTimeout(r,300));for(const k in __dgOut)O[k]=__dgOut[k].map(x=>[x[0],x[1],x[2],g.getQueryParameter(x[3],g.QUERY_RESULT)/1e6]);return O}"
SCN={'idle':([],0,120,[60]),'met':([8],3,0,[]),'mess':([0,6,8,7],4.5,0,spec.get('shots') or [30,60,220,420,520,760,790,830,900,1180,1300]),'rest':([1,2,3,4,5],3,0,[90,420,560,880,1240])}
# step:again=1 主画面紧接着再画一遍：第二遍深度已经齐了，计成 again，和 main 的差就是重复着色白花的；again=tiny 第二遍只画到一个像素里，剩下的就是顶点
AGAIN="()=>{const R=__game.ctx.render,r=R.renderer,o=r.render.bind(r);r.render=(s,c)=>{o(s,c);if(s===R.scene&&c===R.camera&&r.getRenderTarget()===R.buf.main){R.gpu.end();R.gpu.begin('again');s.visible=true;const a=r.shadowMap.autoUpdate;r.shadowMap.autoUpdate=false;const m=R.buf.main,tiny=location.search.includes('again=tiny'),w=m.viewport.z,h=m.viewport.w;if(tiny){m.viewport.set(0,0,1,1);r.setRenderTarget(m)}o(s,c);if(tiny){m.viewport.set(0,0,w,h);r.setRenderTarget(m)}r.shadowMap.autoUpdate=a}}}"
def heavy(o,k):
    v=[x.get(k,0) for x in o]; n=len(v); m=max(range(max(1,n-7)),key=lambda i:sum(v[i:i+8])); return round(sum(v)/n,2),round(sum(v[m:m+8])/8,2),m,round(max(v),2),v.index(max(v))
def after(o,i): # 第 i 帧离最近一次按键多少帧
    for j in range(i,-1,-1):
        if 'ev' in o[j]: return f"{o[j]['ev']}+{i-j}"
    return f'{i}'
HOME="async()=>{const w=s=>new Promise(r=>setTimeout(r,s*1000));__game.key('Backspace',true);await w(.1);__game.key('Backspace',false);const P=__game.ctx.player,h=__home;P.pos.set(h[0],h[1],h[2]);P.yaw=h[3];P.pitch=h[4];await w(2)}"
def home(g): g.evaluate(HOME)
def shot(g,label): # 停住循环再截，截不成也别毁了整轮
    g.evaluate("()=>{const s=document.createElement('style');s.id='big';s.textContent='canvas{width:100vw!important;height:100vh!important;position:fixed;left:0;top:0;z-index:9}';document.head.append(s)}"); g.wait_for_timeout(200); g.evaluate('__game.stepMode(true)')
    try: g.evaluate('__game.step(1)'); g.screenshot(path=f'{out}/{label}.jpg',type='jpeg',quality=88,timeout=20000)
    except Exception as e: res['console'].append('截图没截成：'+str(e)[:80])
    g.evaluate("()=>{document.getElementById('big').remove();__game.stepMode(false)}"); g.wait_for_timeout(300)
def one(g,sec,go):
    t0=time.time(); c0=cpu(); r=g.evaluate('([s,n])=>__bench(s,n?__S[n].go:null)',[sec,go]); c1=cpu(); t1=time.time(); r['clock']=clock(t0,t1); n=max(1,len(r['d'])); w=(t1-t0)*1000
    x={k:c1[k]-c0.get(k,0) for k in c1}; r['cpu']={next((v for a,v in NAME.items() if k.startswith(a)),k):round(v/n,2) for k,v in sorted(x.items(),key=lambda z:-z[1]) if v/n>.15 and k[0]!='_'}; r['host']=[round(x['_偷']/w*50,1),round(max(0,x['_别人'])/w*50,1)]; return r
try:
    with sync_playwright() as p:
        wrap=out+'/chrome.sh'; open(wrap,'w').write(f'#!/bin/bash\nexec {CHROME} "$@" >> {os.path.abspath(out)}/gc.log 2>/dev/null\n'); os.chmod(wrap,0o755)
        launch=lambda free,gc=False: p.chromium.launch(executable_path=wrap if gc else CHROME,headless=True,ignore_default_args=['--disable-gpu'],args=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu',*(['--use-angle=swiftshader','--enable-unsafe-swiftshader'] if soft else ['--use-gl=angle','--use-angle=gl-egl']),'--mute-audio','--autoplay-policy=no-user-gesture-required','--enable-precise-memory-info',*(['--js-flags=--trace-gc'] if gc else [])]+(['--disable-frame-rate-limit','--disable-gpu-vsync'] if free else []))
        b=launch(True); free=True
        g=None; have=''
        srcs=spec.get('srcs') or ['']; plan=[(m,i,r) for m in spec.get('modes',['step','clean','flame']) for r in range(1) for i in range(len(srcs))] # 几份源码交替着测，主频和抢核的飘动两边摊匀
        for mode,src,turn in plan:
            who=srcs[src]+'/' if srcs[src] else ''
            if who: os.makedirs(out+'/'+who,exist_ok=True)
            if mode.split(':')[0] in('step','stepflame'): # 步进：显卡分趟和主线程同步段，都不受抢核影响
                if g: g.close(); g=None
                if not free: b.close(); free=True; b=launch(True)
                more=mode.partition(':')[2]; g=page(b,'&prof'+('&'+more if more else ''),src,True if 'nop' in more else 'soft' if soft else False); (g.evaluate(AGAIN) if 'again' in more else None)
                for n in [x for x in names if x in SCN] or ['idle','mess']:
                    seq,tail,idle,shots=SCN[n]; tag=f"{who}step-{n}{'+'+more if more else ''}"; R=[]; info=[]
                    for turn in range(1 if soft and 'nop' not in more else spec.get('steprounds',3)): # 同一段重放几轮。每一帧做的事都一样，逐帧取各轮最小的那次：被抢核、显卡进程饿着的那几帧就筛掉了
                        t0=time.time(); c0=cpu(); r=g.evaluate(STEP,[seq,tail,idle,shots if turn==0 and (not more or soft) else [],soft and 'nop' not in more]); c1=cpu(); o=r['out']; R.append(o); w=(time.time()-t0)*1000; x={k:c1[k]-c0.get(k,0) for k in c1}
                        info.append({'clock':clock(t0,time.time()),'other':round(max(0,x['_别人'])/w*50),'main_cpu':round(x['主线程']/len(o),2),'gpuproc_cpu':round(x['显卡进程']/len(o),2),'sec':round(w/1000)})
                        for k,v in r['pics'].items(): open(f'{out}/{tag}-{int(k):04d}.jpg','wb').write(base64.b64decode(v.split(',')[1]))
                    o=[]
                    for fs in zip(*R):
                        x={'t':fs[0]['t'],'tri':fs[0]['tri'],'draw':fs[0]['draw'],'cpu':min(f['cpu'] for f in fs),'phys':min(f['phys'] for f in fs)}; b_=min(fs,key=lambda f:f['sum']); ks={k for f in fs for k in f if k not in('t','cpu','phys','tri','draw','sum','ev')}
                        for k in ks: x[k]=min(f.get(k,0) for f in fs) if sum(k in f for f in fs)==len(fs) else b_.get(k,0)
                        x['sum']=round(sum(x[k] for k in ks),2); o.append({**x,**({'ev':fs[0]['ev']} if 'ev' in fs[0] else {})})
                    if 'flame' in mode.split(':')[0]: # 再放一轮开着采样，给主线程最长的十几帧归因
                        cdp=g.context.new_cdp_session(g); cdp.send('Profiler.enable'); cdp.send('Profiler.setSamplingInterval',{'interval':200}); cdp.send('Profiler.start'); r=g.evaluate(STEP,[seq,tail,idle,[],False]); r['d']=[x['cpu'] for x in r['out']]; r['b']=r['d']; F=flame(cdp.send('Profiler.stop')['profile'],r,len(r['d'])); L=text('步进 '+n,F).split('-- 最长的帧'); ix=sorted(range(len(r['d'])),key=lambda i:-r['d'][i])[:14]
                        open(f'{out}/{who}flame-step-{n}.txt','w').write(L[0]+'-- 最长的帧：'+' '.join(f"{r['d'][i]:.0f}@{after(r['out'],i)}" for i in ix)+L[1])
                    json.dump(o,open(f'{out}/{tag}.json','w')); G=heavy(o,'sum'); M=heavy(o,'cpu'); P=defaultdict(float); m=G[2]
                    for x in o:
                        for k,v in x.items():
                            if k not in('t','cpu','phys','tri','draw','sum','ev'): P[k]+=v
                    top=sorted(range(len(o)),key=lambda i:-o[i]['cpu'])[:10]
                    x={'mode':'step','src':srcs[src],'scene':n+('+'+more if more else ''),'round':0,'info':info,'clock':info[0]['clock'],'frames':len(o),'gpu_avg':G[0],'gpu_w8':G[1],'gpu_w8_at':after(o,m),'gpu_max':G[3],'cpu_avg':M[0],'cpu_w8':M[1],'cpu_max':M[3],'cpu_over16':sum(y['cpu']>16.7 for y in o),'cpu_over33':sum(y['cpu']>33.4 for y in o),'cpu_top':[f"{o[i]['cpu']}@{after(o,i)}" for i in top],'phys_avg':round(sum(y['phys'] for y in o)/len(o),1),'tri':round(sum(y['tri'] for y in o)/len(o)),'draw':round(sum(y['draw'] for y in o)/len(o)),'main_cpu':min(i['main_cpu'] for i in info),'gpuproc_cpu':min(i['gpuproc_cpu'] for i in info),'passes':{k:round(v/len(o),2) for k,v in sorted(P.items(),key=lambda z:-z[1])},'w8_passes':{k:round(sum(y.get(k,0) for y in o[m:m+8])/8,2) for k in P if sum(y.get(k,0) for y in o[m:m+8])>.8}}
                    res['runs'].append(x); json.dump(res,open(f'{out}/result.json','w'),ensure_ascii=False,indent=1)
                g.close(); g=None; continue
            if mode.split(':')[0]=='drawgpu':
                if g: g.close(); g=None
                more=mode.partition(':')[2]; g=page(b,'&'+more if more else '',src); g.evaluate(DRAWGPU,spec.get('drawat') or [60,250,520,760,900,1000,1290,1400]); g.evaluate(STEP,[*SCN['mess'][:2],0,[],False]); O=g.evaluate(DRAWOUT); L=[]
                for k,v in O.items():
                    A=defaultdict(lambda:[0,0.])
                    for w,n_,m_,t_ in v: x=A[(w,n_,m_)]; x[0]+=1; x[1]+=t_
                    L.append(f'== mess 第 {k} 帧，{len(v)} 笔，合计 {sum(x[3] for x in v):.2f} 毫秒'); L+=[f'{t_:7.2f} ms {c_:3d} 笔 {w:5d} 宽 {n_:36} {m_}' for (w,n_,m_),(c_,t_) in sorted(A.items(),key=lambda z:-z[1][1])[:22]]
                open(f'{out}/{who}drawgpu.txt','w').write('\n'.join(L)); g.close(); g=None; continue
            if mode.split(':')[0]=='pics': # 固定机位各存一张 1080p 原图，两份源码逐张对比画质；pics:网址参数 可以带调试开关
                if g: g.close(); g=None
                more=mode.partition(':')[2]; g=page(b,'&'+more if more else '',src); g.evaluate('()=>{__game.stepMode(true);document.documentElement.style.cursor="none"}')
                json.dump(g.evaluate('__game.ctx.lights.list.map(l=>[...l.pos,l.intensity,l.range,...l.color,l.duration===Infinity?1:0,l.cos,l.dir?1:0])'),open(f'{out}/{who}lights.json','w'))
                for k,v in {**views,**(spec.get('pics') or {})}.items():
                    u=g.evaluate("async c=>{const g=__game,cv=g.ctx.render.renderer.domElement;g.cam=c;await g.step(NN);const p=g.step(1),u=cv.toDataURL('image/jpeg',.93);await p;return u}".replace('NN','12' if soft else '28'),v); open(f"{out}/{who}pic{'+'+more if more else ''}-{k}.jpg",'wb').write(base64.b64decode(u.split(',')[1]))
                g.close(); g=None; continue
            if mode.split(':')[0]=='draws': # 开局机位连走四帧，列出每一笔绘制：画到多宽的缓冲、谁、什么材质、多少三角形、主线程多少毫秒
                if g: g.close()
                g=page(b,'',src); F=g.evaluate(DRAWS,'mess' in mode); g.close(); g=None; L=[]
                for i,f in enumerate(F): L.append(f'== 第 {i} 帧 {len(f)} 笔 {round(sum(x[5] for x in f),2)} ms'); L+=['%6d %-40s %-28s #%-5d %8d 三角 %.3f ms'%tuple(x) for x in f]
                open(f'{out}/{who}{mode.replace(':','-')}.txt','w').write('\n'.join(L)); continue
            if free is None or mode.startswith('vsync')==free: # vsync：和玩家一样按 60 帧上屏，数掉帧；不限帧率时合成线程空转，会从两个核里白吃掉四毫秒
                b.close(); g=None; free=not mode.startswith('vsync'); b=launch(free)
            if mode=='gc': b.close(); g=None; b=launch(True,True); free=None # 换个会打印回收日志的浏览器
            tag=mode; mode,_,more=mode.partition(':'); need=('&prof' if mode=='prof' else '')+('&'+more if more else '')+f'&src={src}'+('&nop' if mode=='null' else '') # 要的网址参数一样就接着用上一页，省一次一分钟的加载；先重置场面
            if g and have==need: home(g)
            else:
                if g: g.close()
                g=page(b,need,src,mode=='null'); have=need; cdp=g.context.new_cdp_session(g)
            if 'nodisp' in more: g.evaluate("()=>{window.__hide=1;const s=document.createElement('style');s.textContent='canvas{display:none!important}';document.head.append(s)}"); g.wait_for_timeout(500)
            dirty=False
            for k,s in [(k,s) for k in range(rounds if mode in('clean','vsync','null') else 1) for s in (names if not more or mode in('clean','vsync','null') else names[:1])]: # 带附加参数的 prof（如 prof:off=ALL）只跑第一个场景
                if s=='mess' or s=='rest': s='fight'
                if s in('idle','walk','views','fight') and dirty: home(g)
                dirty=s in('fight','walk','after','rewind')
                jobs=[(f'view-{k}',2.5,None,v) for k,v in views.items()] if s=='views' else [(s,g.evaluate('n=>__S[n].s',s),s if s not in('idle','after') else None,None)]
                for label,sec,go,cam in jobs:
                    if cam: g.evaluate('c=>{__game.cam=c}',cam); g.wait_for_timeout(700)
                    else: g.evaluate('()=>{__game.cam=null}')
                    if more: label+='+'+more.replace('=','').replace('&','_').replace(',','_')
                    if mode=='alloc': cdp.send('HeapProfiler.enable'); cdp.send('HeapProfiler.startSampling',{'samplingInterval':16384,'includeObjectsCollectedByMajorGC':True,'includeObjectsCollectedByMinorGC':True})
                    if mode=='gl': g.evaluate(GLCOUNT)
                    if mode=='trace': b.start_tracing(page=g,categories=['v8','disabled-by-default-v8.gc','disabled-by-default-v8.compile','devtools.timeline','blink.user_timing','gpu'])
                    if mode=='flame': cdp.send('Profiler.enable'); cdp.send('Profiler.setSamplingInterval',{'interval':250}); cdp.send('Profiler.start'); t_on=g.evaluate('performance.now()')
                    r=one(g,sec,go); r['on']=t_on if mode=='flame' else 0; o={'scene':label,'src':srcs[src],'mode':mode,'round':k,'clock':r['clock'],**nums(r['d'],r['b']),'cpu_ms_per_frame':r['cpu'],'steal_other_pct':r['host']}; gm=gpums(r); o['gpu']=gm.get('frame') if mode!='prof' else {k:round(v/max(1,len(r['d'])),2) for k,v in sorted(r['gsum'].items(),key=lambda z:-z[1]) if v/max(1,len(r['d']))>.02}
                    if mode=='flame': F=flame(cdp.send('Profiler.stop')['profile'],r,max(1,len(r['d']))); open(f'{out}/{who}flame-{label}.txt','w').write(text(label,F)); o['spikes']=[[x['ms'],x['self'][:4]] for x in F['spikes'][:6]]
                    if mode=='alloc': open(f'{out}/{who}alloc-{label}.txt','w').write(alloc(cdp.send('HeapProfiler.stopSampling')['profile'],max(1,len(r['d'])),sum(r['d'])/1000))
                    if mode=='trace': open(f'{out}/{who}trace-{label}.txt','w').write(trace(b.stop_tracing(),max(1,len(r['d']))))
                    if mode=='gl': C=g.evaluate('__glc'); n=len(r['d']); open(f'{out}/{who}gl-{label}.txt','w').write(f'== {label} 每帧的 GL 调用次数、上传字节（{n} 帧平均）\n'+'\n'.join(f'{v[0]/n:9.1f} 次 {v[1]/n/1024:9.1f} KB  {k}' for k,v in sorted(C.items(),key=lambda z:-z[1][0]-z[1][1]/2000)))
                    if mode in('clean','vsync','null'):
                        S=r['stats']; o['ms']=S['ms']; o['gl']=S['gl']; o['cpu']=S['render'].get('cpu'); o['scale']=S['render'].get('scale'); h=cdp.send('Runtime.getHeapUsage'); o['heap']=round(h['usedSize']/1e6); o['buffers']=round(h.get('backingStorageSize',0)/1e6)
                        json.dump({'d':[round(x,2) for x in r['d']],'b':[round(x,2) for x in r['b']],'at':[round(x-r['mark']) for x in r['at']]},open(f'{out}/{who}frames-{mode}-{label}-{k}.json','w'))
                        if k==0 and not soft and mode!='null': shot(g,who+label)
                    res['runs'].append(o)
        if g: g.close()
        b.close()
        if os.path.exists(out+'/gc.log'): open(out+'/gc.txt','w').write(''.join(l for l in open(out+'/gc.log',errors='replace') if 'Mark-' in l or 'ms: Scav' in l)); os.remove(out+'/gc.log')
except Exception as e: code=1; res['error']=str(e)[:800]
stop=True; smi('-rgc'); json.dump(res,open(f'{out}/result.json','w'),ensure_ascii=False,indent=1)
print(f"锁频 {'成功' if locked else '失败：'+res['lock_msg']}，等显卡 {waited}s，加载 {res.get('ready_s')}s")
for r in res['runs']:
    w=(r.get('src') or '')+' '
    if r['mode']=='step': print(f"步进 {w}{r['scene']:6} #{r['round']} 核频{r['clock']} {r['frames']}帧 | 显卡 均{r['gpu_avg']} 最重八帧{r['gpu_w8']}（{r['gpu_w8_at']}）最大{r['gpu_max']} | 主线程 均{r['cpu_avg']} 最重八帧{r['cpu_w8']} 最大{r['cpu_max']} >16:{r['cpu_over16']} >33:{r['cpu_over33']}，占核 {r['main_cpu']}，显卡进程占核 {r['gpuproc_cpu']} | 等物理 均{r['phys_avg']} | {r['draw']} 笔 {r['tri']} 千三角\n      各轮 {' '.join(f"{i['clock']}兆赫/别人{i['other']}%/占核{i['main_cpu']}" for i in r['info'])}\n      分趟 {json.dumps(r['passes'])}\n      最重八帧 {json.dumps(r['w8_passes'])}\n      主线程最长 {' '.join(r['cpu_top'])}"); continue
    print(f"{r['mode']:5} {w}{r['scene']:12} #{r['round']} 核频{r['clock']} 帧 均{r['avg']} 中{r['p50']} 99%{r['p99']} 最大{r['max']} >16:{r['over16']} >33:{r['over33']}/{r['frames']} 掉帧{r['miss']} | 主 均{r['main_avg']} 99%{r['main_p99']} 最大{r['main_max']} | 显卡 {json.dumps(r['gpu'])} | 占核/帧 {' '.join(f'{k}{v}' for k,v in list(r['cpu_ms_per_frame'].items())[:5])} | 被偷{r['steal_other_pct'][0]}% 别人{r['steal_other_pct'][1]}%"+(f" | 调用{r['gl']['calls']} 三角{r['gl']['tris']//1000}k 堆{r['heap']}M+缓冲{r['buffers']}M 比例{r['scale']}" if r['mode'] in('clean','vsync') else ''))
S=defaultdict(list)
for r in res['runs']: S[(r['mode'],r.get('src') or '',r['scene'])].append(r)
md=lambda v:f'{st.median(v):.2f} [{min(v):.2f}–{max(v):.2f}]'
print('== 汇总：中位数 [最小–最大]')
for (m,w,n),L in S.items():
    if m=='step': r=L[0]; print(f"步进 {w:5} {n:12} 显卡 均{r['gpu_avg']} 最重八帧{r['gpu_w8']} | 主线程 均{r['cpu_avg']} 最重八帧{r['cpu_w8']} 占核{r['main_cpu']} 显卡进程{r['gpuproc_cpu']}")
    elif m in('clean','vsync','null'): print(f"{m:5} {w} {n:6} x{len(L)} 帧 均{md([r['avg'] for r in L])} 99%{md([r['p99'] for r in L])} >33占%{md([100*r['over33']/r['frames'] for r in L])} | 主线程占核 {md([r['cpu_ms_per_frame'].get('主线程',0) for r in L])} 主均{md([r['main_avg'] for r in L])} 主99%{md([r['main_p99'] for r in L])}")
print('\n'.join(res['console'][-14:])); print(res.get('error','')); sys.exit(code)
