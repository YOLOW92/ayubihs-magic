#!/usr/bin/env python3
"""加载慢在哪：loadprof.py <打包目录> <输出.json> [网址参数]。在云上跑，占一个截图槽。各阶段秒数，加上每个阶段里主线程最花时间的函数（含被调用的）。
打包用 npx vite build --minify false，不然函数名看不懂。"""
import sys,json,time,fcntl,os,http.server,functools,threading,collections
from playwright.sync_api import sync_playwright
R,O=sys.argv[1:3]; Q=sys.argv[3] if len(sys.argv)>3 else 'test=1&warm=1&seed=7'
slots=[open(f'/tmp/gpu{i}.lock','a') for i in (0,1)]
def grab(f,nb=True):
    try: fcntl.flock(f,fcntl.LOCK_EX|(fcntl.LOCK_NB if nb else 0)); return True
    except BlockingIOError: return False
q=open('/tmp/gpuq.lock','a'); grab(q,False)
if os.environ.get('SOLO'): grab(slots[0],False); grab(slots[1],False)
else:
    while not (grab(slots[0]) or grab(slots[1])): time.sleep(.1)
fcntl.flock(q,fcntl.LOCK_UN)
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
    def translate_path(self,q):
        f=super().translate_path(q); alt='/content/public'+f[len(os.path.abspath(R)):]; return f if os.path.exists(f) or not os.path.exists(alt) else alt
H.extensions_map.update({'.js':'text/javascript','.wasm':'application/wasm','.glb':'model/gltf-binary','.json':'application/json'})
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(H,directory=os.path.abspath(R))); threading.Thread(target=s.serve_forever,daemon=True).start()
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=True,ignore_default_args=['--disable-gpu'],args=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu','--use-gl=angle','--use-angle=gl-egl','--mute-audio']); g=b.new_page(viewport={'width':1920,'height':1080}); c=g.context.new_cdp_session(g)
    g.on('console',lambda m:print(m.text[:300],flush=True) if m.text.startswith('@载入') or m.type=='error' else None); g.on('pageerror',lambda e:print('ERR',e))
    c.send('Profiler.enable'); c.send('Profiler.setSamplingInterval',{'interval':1000}); g.goto(f'http://127.0.0.1:{s.server_address[1]}/index.html?{Q}',wait_until='commit'); c.send('Profiler.start'); t=time.time(); g.wait_for_function('window.__game&&window.__game.ready',timeout=240000); print('总',round(time.time()-t,1)); m=g.evaluate("performance.getEntriesByType('mark').filter(m=>m.name.startsWith('载入')).map(m=>[m.name.slice(3),m.startTime])"); now=g.evaluate('performance.now()'); P=c.send('Profiler.stop')['profile']; b.close()
N={n['id']:n for n in P['nodes']}; par={k:n['id'] for n in P['nodes'] for k in n.get('children',[])}; end=P['endTime']; off=now*1000-end; T=P['startTime']
nm=lambda i:(lambda f:f"{f['functionName'] or '(匿名)'}@{f['url'].split('/')[-1][:18]}:{f['lineNumber']+1}")(N[i]['callFrame'])
tot=collections.defaultdict(collections.Counter); slf=collections.defaultdict(collections.Counter)
for i,d in zip(P['samples'],P['timeDeltas']):
    T+=d; ms=(T+off)/1000; st=[k for k,v in m if v<=ms]; st=st[-1] if st else '开头'; slf[st][nm(i)]+=d/1000; seen=set(); j=i
    while j is not None:
        n=nm(j)
        if n not in seen: tot[st][n]+=d/1000; seen.add(n)
        j=par.get(j)
for k in ['开头']+[k for k,_ in m]:
    a=sum(slf[k].values())/1000; print(f'\n== {k} {a:.1f}s，空闲 {(slf[k]["(idle)@:0"]+slf[k]["(program)@:0"])/1000:.1f}s'); print(' 总：'+'  '.join(f'{n} {v/1000:.2f}' for n,v in tot[k].most_common(26) if v>150 and n!='(root)@:0')); print(' 自己：'+'  '.join(f'{n} {v/1000:.2f}' for n,v in slf[k].most_common(12) if v>100))
json.dump({'marks':m},open(O,'w'))
