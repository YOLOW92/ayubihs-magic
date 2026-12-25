#!/usr/bin/env python3
"""多核账本的采样器（在云上跑，由 run.sh 调用）：prof.py <打包目录> <输出目录> <spec.json>
每一遍：开新浏览器 → 从导航开始采主线程、同时每 50 毫秒记一次各线程占核 → ready → 静止、乱战、倒流各采一段。
乱战脚本直接取 tools/perf.py 里那份，和 docs/PERF.md 的数同一套动作。原始 .cpuprofile 全留着，归类在 split.py 做。
spec：{soft, size:[w,h], query, reps, scenes:[…], iso:true 带 COOP/COEP, args:[附加浏览器参数], cores:"0-7" 限核, vsync:true 按屏幕刷新, eval:载入后在页面里跑一段，结果存 eval-*.json, variants:[{name,iso,query}] 几种开法轮流跑，每遍次序往后错一位}
只量载入（scenes 是空的）时自动按屏幕刷新：不限帧率的话，加载画面的进度条动画会让合成线程空转，白吃两核机器的四分之一。"""
import sys,json,time,os,re,threading,http.server,functools,fcntl
from collections import defaultdict
from playwright.sync_api import sync_playwright
root,out,spec=sys.argv[1],sys.argv[2],json.load(open(sys.argv[3])); os.makedirs(out,exist_ok=True); soft=spec.get('soft',False)
here=os.path.dirname(os.path.abspath(__file__)); perf=open(os.path.join(here,'perf.py')).read(); JS=re.search(r'^JS=r"""(.*?)"""',perf,re.S|re.M).group(1); HOME=re.search(r'^HOME="(.*?)"$',perf,re.M).group(1)
class H(http.server.SimpleHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(self,*a): pass
    def translate_path(self,q):
        f=super().translate_path(q); alt='/content/public'+f[len(os.path.abspath(root)):]; return f if os.path.exists(f) or not os.path.exists(alt) else alt
    def end_headers(self):
        if spec.get('iso'): self.send_header('Cross-Origin-Opener-Policy','same-origin'); self.send_header('Cross-Origin-Embedder-Policy','require-corp')
        super().end_headers()
H.extensions_map.update({'.js':'text/javascript','.wasm':'application/wasm','.glb':'model/gltf-binary','.json':'application/json'})
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),lambda *a:H(*a,directory=os.path.abspath(root))); threading.Thread(target=srv.serve_forever,daemon=True).start(); U=f'http://127.0.0.1:{srv.server_address[1]}/index.html?'
if not soft: # 和别的测试一样排队，拿两个槽独占
    gq=open('/tmp/gpuq.lock','a'); fcntl.flock(gq,fcntl.LOCK_EX); slots=[open(f'/tmp/gpu{i}.lock','a') for i in (0,1)]
    for f in slots: fcntl.flock(f,fcntl.LOCK_EX)
    fcntl.flock(gq,fcntl.LOCK_UN)
if spec.get('cores'):
    a,b=map(int,spec['cores'].split('-')); os.sched_setaffinity(0,range(a,b+1))
elif soft: os.sched_setaffinity(0,range(8,16)) # 约定：软件渲染一次最多占 8 核
def threads():
    o={}
    for d in os.listdir('/proc'):
        if not d.isdigit(): continue
        try:
            if 'chrome' not in open(f'/proc/{d}/comm').read(): continue
            a=open(f'/proc/{d}/cmdline').read(); k='页面' if '--type=renderer' in a else '显卡进程' if '--type=gpu-process' in a else '网络' if 'network' in a else '浏览器'
            for t in os.listdir(f'/proc/{d}/task'):
                n=open(f'/proc/{d}/task/{t}/comm').read().strip(); r,w=open(f'/proc/{d}/task/{t}/schedstat').read().split()[:2]; o[f"{k}/{'主' if n=='chrome' else n}/{t}"]=(int(r)/1e6,int(w)/1e6)
        except (FileNotFoundError,ProcessLookupError,PermissionError,ValueError): pass
    return o
def stat(): f=[int(x)*10 for x in open('/proc/stat').readline().split()[1:9]]; return f[0]+f[1]+f[2]+f[5]+f[6],f[7],os.getloadavg()[0]
class Watch(threading.Thread):
    """每 50 毫秒一行：时刻、每个线程这段里跑了几毫秒（不到 1 毫秒的不记）、排队等核几毫秒"""
    def __init__(s): super().__init__(daemon=True); s.rows=[]; s.on=True
    def run(s):
        p=threads(); t0=time.time()
        while s.on:
            time.sleep(.05); c=threads(); t=time.time(); s.rows.append([round(t,3),{k:[round(v[0]-p.get(k,(0,0))[0],1),round(v[1]-p.get(k,(0,0))[1],1)] for k,v in c.items() if v[0]-p.get(k,(0,0))[0]>1}]); p=c
def merge(a,b):
    o=defaultdict(float)
    for k,v in b.items(): o['/'.join(k.split('/')[:2])]+=v[0]-a.get(k,(0,0))[0]
    return o
res=[]
with sync_playwright() as p:
    V=spec.get('variants') or [{}]; runs=[(d,V[(i+k)%len(V)]) for k in range(spec.get('reps',1)) for d in (spec.get('dists') or [root]) for i in range(len(V))]; base=dict(spec)
    for rep,(root,var) in enumerate(runs): # dists：几份打包轮流跑，一遍轮完再来一遍
        spec.clear(); spec.update({**base,**var}); W,Hh=spec.get('size',[1920,1080]); b=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=True,ignore_default_args=['--disable-gpu'],args=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu',*(['--use-angle=swiftshader','--enable-unsafe-swiftshader'] if soft else ['--use-gl=angle','--use-angle=gl-egl']),'--mute-audio','--autoplay-policy=no-user-gesture-required',*([] if spec.get('vsync') or spec.get('scenes')==[] else ['--disable-frame-rate-limit','--disable-gpu-vsync']),*spec.get('args',[])])
        g=b.new_page(viewport={'width':W,'height':Hh}); c=g.context.new_cdp_session(g); log=[]; g.on('console',lambda m:log.append(m.text[:300]) if m.type in('error','warning') or m.text.startswith('@') else None); g.on('pageerror',lambda e:log.append('ERR '+str(e)[:300]))
        c.send('Profiler.enable'); c.send('Profiler.setSamplingInterval',{'interval':1000}); g.goto(U+spec.get('query','test=1&warm=1&seed=7&q=high'),wait_until='commit'); c.send('Profiler.start'); w=Watch(); t0=time.time(); s0=stat(); w.start()
        g.wait_for_function('window.__game&&window.__game.ready',timeout=900000,polling=100); t1=time.time(); s1=stat(); w.on=False
        info=g.evaluate("()=>({now:performance.now(),wall:Date.now(),iso:self.crossOriginIsolated,hc:navigator.hardwareConcurrency,marks:performance.getEntriesByType('mark').map(m=>[m.name,m.startTime]),res:performance.getEntriesByType('resource').map(r=>[r.name.split('/').slice(-2).join('/'),Math.round(r.startTime),Math.round(r.responseEnd),r.decodedBodySize])})")
        P=c.send('Profiler.stop')['profile']; json.dump(P,open(f'{out}/load-{rep}.cpuprofile','w')); mine=sum(sum(v[0] for v in r[1].values()) for r in w.rows)
        json.dump({'root':root,'variant':var.get('name'),'info':info,'rows':w.rows,'t0':t0,'wall':round(t1-t0,2),'load':[s0[2],s1[2]],'others_cores':round((s1[0]-s0[0]-mine)/1000/(t1-t0),2)},open(f'{out}/load-{rep}.json','w')); print(f'第 {rep} 遍 {root} 载入 {t1-t0:.1f} 秒 别人占 {(s1[0]-s0[0]-mine)/1000/(t1-t0):.1f} 核 隔离 {info["iso"]}',flush=True)
        if spec.get('eval'): ev=g.evaluate(spec['eval']); json.dump({'root':root,'eval':ev},open(f'{out}/eval-{rep}.json','w'),ensure_ascii=False)
        g.add_style_tag(content='canvas{width:32px!important;height:18px!important}'); g.wait_for_timeout(2500); g.evaluate(JS); c.send('Profiler.setSamplingInterval',{'interval':250}); g.evaluate("__S.idle.s=6")
        for s in spec.get('scenes',['idle','fight','rewind']):
            c.send('Profiler.start'); a=threads(); s0=stat(); t0=time.time(); r=g.evaluate('([n])=>__bench(__S[n].s,__S[n].go)',[s]); t1=time.time(); z=threads(); s1=stat(); P=c.send('Profiler.stop')['profile']; json.dump(P,open(f'{out}/{s}-{rep}.cpuprofile','w')); T=merge(a,z); n=len(r['d']); mine=sum(T.values())
            o={'scene':s,'rep':rep,'variant':var.get('name'),'frames':n,'wall':round(t1-t0,2),'main_avg':round(sum(r['b'])/n,2),'frame_avg':round(sum(r['d'])/n,2),'cpu':{k:round(v/n,3) for k,v in sorted(T.items(),key=lambda x:-x[1]) if v/n>.05},'others_cores':round((s1[0]-s0[0]-mine)/1000/(t1-t0),2),'stats':r['stats'],'log':log[-6:]}; res.append(o); json.dump(res,open(f'{out}/run.json','w'),ensure_ascii=False,indent=1); print(s,n,'帧 主线程占核',o['cpu'].get('页面/主'),'别人',o['others_cores'],'核',flush=True)
        json.dump(log,open(f'{out}/log-{rep}.json','w'),ensure_ascii=False,indent=1); b.close()
