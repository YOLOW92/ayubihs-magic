#!/usr/bin/env python3
"""三种画法同一份打包轮流比（在云上跑，由 bench.sh 调用）：bench.py <打包目录> <输出目录> <spec.json>
spec：{soft, size, modes:["main","gl","world"], reps, scenes:["idle","fight","rewind"], lat:按几次键, vsync:true, shots:true 每种存一张固定机位, iso:false 去掉隔离头看退路, query}
每一遍：开新浏览器 → 载入 → 各场景逐线程读占核（/proc 的 schedstat，不开采样器）→ 量延迟。
延迟：真按键 B，画布左下角那块变白；同时页面上一个小方块在按键事件里直接变白。用浏览器自己的投屏画面看两块各在第几帧、几毫秒后变，投屏给的是上屏时刻，按键用事件自带的时刻。"""
import sys,json,time,os,re,io,base64,threading,http.server,functools,fcntl,random
from playwright.sync_api import sync_playwright
root,out,spec=sys.argv[1],sys.argv[2],json.load(open(sys.argv[3])); os.makedirs(out,exist_ok=True); soft=spec.get('soft',False); here=os.path.dirname(os.path.abspath(__file__)); JS=re.search(r'^JS=r"""(.*?)"""',open(os.path.join(here,'perf.py')).read(),re.S|re.M).group(1); PUB=spec.get('public','/content/public')
class H(http.server.SimpleHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(s,*a): pass
    def translate_path(s,q): f=super().translate_path(q); alt=PUB+f[len(os.path.abspath(root)):]; return f if os.path.exists(f) or not os.path.exists(alt) else alt
    def end_headers(s):
        if spec.get('iso',True): s.send_header('Cross-Origin-Opener-Policy','same-origin'); s.send_header('Cross-Origin-Embedder-Policy','require-corp')
        super().end_headers()
H.extensions_map.update({'.js':'text/javascript','.wasm':'application/wasm','.glb':'model/gltf-binary','.json':'application/json'})
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),lambda *a:H(*a,directory=os.path.abspath(root))); threading.Thread(target=srv.serve_forever,daemon=True).start(); U=f'http://127.0.0.1:{srv.server_address[1]}/index.html?'
if not soft and not os.environ.get('HAVE_SLOT'):
    q=open('/tmp/gpuq.lock','a'); fcntl.flock(q,fcntl.LOCK_EX); slots=[open(f'/tmp/gpu{i}.lock','a') for i in (0,1)]
    if spec.get('share'): # 只看能不能跑：占一个槽，和别人的截图任务并着来
        got=None
        while got is None:
            for x in slots:
                try: fcntl.flock(x,fcntl.LOCK_EX|fcntl.LOCK_NB); got=x; break
                except OSError: pass
            else: time.sleep(1)
    else: [fcntl.flock(x,fcntl.LOCK_EX) for x in slots]
    fcntl.flock(q,fcntl.LOCK_UN)
if spec.get('cores'): a,b=map(int,spec['cores'].split('-')); os.sched_setaffinity(0,range(a,b+1))
elif soft: os.sched_setaffinity(0,range(8)) # 软件渲染一次最多占 8 核
def family():
    par={}
    for d in os.listdir('/proc'):
        if d.isdigit():
            try: par[d]=open(f'/proc/{d}/stat').read().rsplit(')',1)[1].split()[1]
            except OSError: pass
    me=str(os.getpid()); o=[]
    for d in par:
        x=d
        while x in par and x!=me: x=par[x]
        if x==me and d!=me: o.append(d)
    return o
def threads():
    """每条线程占核毫秒。网页进程里的 Worker 按建立先后编号：gl 和 world 的第一条是绘制（游戏）线程，再后面是物理"""
    o={}
    for d in family():
        try:
            if 'chrome' not in open(f'/proc/{d}/comm').read(): continue
            a=open(f'/proc/{d}/cmdline').read(); k='页面' if '--type=renderer' in a else '显卡进程' if '--type=gpu-process' in a else '网络' if 'network' in a else '浏览器'
            for t in os.listdir(f'/proc/{d}/task'):
                n=open(f'/proc/{d}/task/{t}/comm').read().strip(); w=n.startswith('Dedicated'); o[(k,'主' if n=='chrome' else 'Worker '+t.zfill(8) if w else n,t)]=int(open(f'/proc/{d}/task/{t}/schedstat').read().split()[0])/1e6
        except (OSError,ValueError,IndexError): pass
    return o
def stat(): f=[int(x)*10 for x in open('/proc/stat').readline().split()[1:9]]; return f[0]+f[1]+f[2]+f[5]+f[6]
def name(mode,T):
    ws=sorted({k[1] for k in T if k[0]=='页面' and k[1].startswith('Worker')}); lab={'main':['物理'],'gl':['绘制线程','物理'],'world':['游戏线程','物理']}[mode]; return {w:(lab[i] if i<len(lab) else '其他线程') for i,w in enumerate(ws)}
P=lambda a,x: round(sorted(a)[min(len(a)-1,int(len(a)*x))],2) if a else None
MARK="""()=>{window.__k=[];if(window.__mk)return;window.__mk=1;const d=document.createElement('div');d.style.cssText='position:fixed;right:0;bottom:0;width:80px;height:80px;background:#000;z-index:99999';document.body.append(d);for(const t of['keydown','keyup'])addEventListener(t,e=>{if(e.code!=='KeyB'||e.repeat)return;d.style.background=t==='keydown'?'#fff':'#000';__k.push(performance.timeOrigin+e.timeStamp)},true)}"""
def latency(g,c,n):
    from PIL import Image
    fr=[]; W,Hh=480,270
    def on(e):
        fr.append((e['metadata']['timestamp']*1000,e['data'])); c.send('Page.screencastFrameAck',{'sessionId':e['sessionId']})
    c.on('Page.screencastFrame',on); g.evaluate(MARK); c.send('Page.startScreencast',{'format':'jpeg','quality':40,'maxWidth':W,'maxHeight':Hh,'everyNthFrame':1}); g.wait_for_timeout(800)
    for i in range(n):
        for d in ('keyDown','keyUp'): c.send('Input.dispatchKeyEvent',{'type':d,'code':'KeyB','key':'b','windowsVirtualKeyCode':66}); g.wait_for_timeout(230+random.random()*40)
    c.send('Page.stopScreencast'); keys=g.evaluate('__k'); c.remove_listener('Page.screencastFrame',on); S=[]
    for t,d in fr: im=Image.open(io.BytesIO(base64.b64decode(d))).convert('L'); w,h=im.size; k=w/spec.get('size',[1920,1080])[0]; S.append((t,im.getpixel((int(40*k),h-1-int(40*k)))>128,im.getpixel((w-1-int(40*k),h-1-int(40*k)))>128))
    cv,dm,lag=[],[],[]
    for i,k in enumerate(keys):
        want=i%2==0; e=keys[i+1] if i+1<len(keys) else 9e15; a=next((j for j,x in enumerate(S) if x[0]>k-5 and x[1]==want and x[0]<e+100),None); b=next((j for j,x in enumerate(S) if x[0]>k-5 and x[2]==want and x[0]<e+100),None)
        if a is None or b is None: continue
        cv.append(S[a][0]-k); dm.append(S[b][0]-k); lag.append(S[a][0]-S[b][0])
    iv=[S[i+1][0]-S[i][0] for i in range(len(S)-1)]
    return {'量到':len(cv),'按了':len(keys),'投屏帧间隔中位':P(iv,.5),'画面 中位':P(cv,.5),'画面 平均':round(sum(cv)/max(1,len(cv)),1),'画面 90%':P(cv,.9),'页面元素 中位':P(dm,.5),'画面比页面元素晚 平均':round(sum(lag)/max(1,len(lag)),1),'raw':[round(x,1) for x in cv]}
EXE=next((x for x in ['/usr/bin/google-chrome',*__import__('glob').glob('/root/.cache/ms-playwright/chromium-*/chrome-linux64/chrome')] if os.path.exists(x)),None)
res=[]
with sync_playwright() as p:
    for rep in range(spec.get('reps',1)):
        M=spec.get('modes',['main','gl','world']); M=M[rep%len(M):]+M[:rep%len(M)] # 每遍换个先后
        for mode in M:
            W,Hh=spec.get('size',[1920,1080]); b=p.chromium.launch(executable_path=EXE,headless=True,ignore_default_args=['--disable-gpu'],args=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu',*(['--use-angle=swiftshader','--enable-unsafe-swiftshader'] if soft else ['--use-gl=angle','--use-angle=gl-egl']),'--mute-audio','--autoplay-policy=no-user-gesture-required',*([] if spec.get('vsync',True) else ['--disable-frame-rate-limit','--disable-gpu-vsync'])])
            g=b.new_page(viewport={'width':W,'height':Hh}); c=g.context.new_cdp_session(g); log=[]; g.on('console',lambda m:log.append(m.text[:400]) if m.type in('error','warning') else None); g.on('pageerror',lambda e:log.append('ERR '+str(e)[:500])); draw,_,extra=mode.partition('&')
            o={'mode':mode,'rep':rep,'load0':os.getloadavg()[0]}; t0=time.time(); g.goto(U+spec.get('query','test=1&warm=1&seed=7&q=high')+f'&lat=1&draw={mode}',wait_until='commit'); w=None; end=t0+spec.get('timeout',600)
            try:
                while time.time()<end:
                    w=next((x for x in g.workers if 'world.worker' in x.url),None) if draw=='world' else g
                    if w and w.evaluate('()=>!!(self.__game&&self.__game.ready)'): break
                    g.wait_for_timeout(300)
                else: o['卡在']=[(w or g).evaluate("()=>performance.getEntriesByType('mark').map(m=>[m.name,Math.round(m.startTime)])"),g.evaluate("document.querySelector('.say').textContent")]; raise TimeoutError('没载入完 '+json.dumps(o['卡在'],ensure_ascii=False))
                o['载入秒']=round(time.time()-t0,1); o['隔离']=g.evaluate('self.crossOriginIsolated'); print(mode,rep,'载入',o['载入秒'],log[-4:],flush=True)
                if spec.get('shots'):
                    w.evaluate("async()=>{const g=self.__game;g.stepMode(true);g.cam={pos:[-15.6,2.6,-12.4],look:[-36,6.5,-30],fov:60};if(self.__gl)self.__gl.context.patience=3e5;for(let i=0;i<30;i++){await g.step(1);await new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)))}}"); g.wait_for_timeout(1500 if not soft else 20000); g.wait_for_timeout(500); g.screenshot(path=f'{out}/{draw}-{rep}.png'); w.evaluate("()=>{self.__game.cam=null;self.__game.stepMode(false)}")
                g.wait_for_timeout(2000)
                if spec.get('scenes'): g.evaluate('window.focus()'); w.evaluate(JS); w.evaluate("()=>{__S.idle.s=8}")
                for _ in range(20 if spec.get('scenes') else 0): # 载入后显卡进程可能还在编着色器，等帧间隔稳了再量
                    if w.evaluate("()=>new Promise(r=>{let n=0,t=performance.now(),l=t,m=0;const f=()=>{const x=performance.now();m=Math.max(m,x-l);l=x;++n<90?requestAnimationFrame(f):r(m<34)};requestAnimationFrame(f)})"): break
                for s in spec.get('scenes',[]):
                    if s in ('lat','latmess'): # 真按键会打开声音，所以排在各场景量完之后。latmess：先塌一栋楼，满地废墟时再量
                        if s=='latmess': w.evaluate("()=>{const d=__game.ctx.destruction;for(let k=0;k<3;k++)d.damage({shape:'capsule',pos:[-44.8,1.2,-30.2-k*3],to:[-26.8,1.2,-30.2-k*3],radius:3.2,amount:6,kind:'quake',impulse:2})}"); g.wait_for_timeout(2500)
                        o[s]=latency(g,c,spec.get('lat',30)); print(' ',s,{k:v for k,v in o[s].items() if k!='raw'},flush=True); continue
                    gx="()=>{const c=self.__gl&&self.__gl.context;return c&&{ops:c.ops,bytes:c.bytes,asked:c.asked,stall:c.stall}}"; x0=w.evaluate(gx); a=threads(); s0=stat(); t1=time.time(); r=w.evaluate('([n])=>__bench(__S[n].s,__S[n].go)',[s]); t2=time.time(); s1=stat(); z=threads(); x1=w.evaluate(gx); nm=name(draw,z); n=len(r['d']); T={}
                    for k,v in z.items(): l=k[0]+'/'+nm.get(k[1],k[1]); T[l]=T.get(l,0)+(v-a.get(k,0))/n
                    o[s]={'帧':n,'墙':round(t2-t1,1),'别人占核':round((s1-s0-sum(v-a.get(k,0) for k,v in z.items()))/1000/(t2-t1),2),'间隔 平均':round(sum(r['d'])/n,2),'间隔 中位':P(r['d'],.5),'间隔 99%':P(r['d'],.99),'超33':sum(x>33.4 for x in r['d']),'忙 平均':round(sum(r['b'])/n,2),'忙 99%':P(r['b'],.99),'占核':{k:round(v,2) for k,v in sorted(T.items(),key=lambda x:-x[1]) if v>.05},'全部占核':round(sum(T.values()),2),'显卡毫秒':{k:round(v/n,2) for k,v in (r.get('gsum') or {}).items() if v/n>.1}}
                    if x0: o[s]['命令']={k:round((x1[k]-x0[k])/n,2) for k in x0}
                    print(' ',s,json.dumps(o[s],ensure_ascii=False),flush=True)
                o['GL错误']=w.evaluate("()=>{const g=self.__game.ctx.render.renderer.getContext(),o=[];for(let i=0;i<6;i++){const e=g.getError();if(!e)break;o.push(e)}return o}")
            except Exception as e: o['错']=str(e)[:600]; print(mode,'错',o['错'],flush=True)
            o['log']=[x for x in log if '声音加载失败' not in x][:14]; o['load1']=os.getloadavg()[0]; res.append(o); json.dump(res,open(f'{out}/draw.json','w'),ensure_ascii=False,indent=1); b.close()
