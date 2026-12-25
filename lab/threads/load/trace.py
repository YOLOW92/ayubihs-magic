#!/usr/bin/env python3
"""载入时每个线程到底在忙什么：trace.py <打包目录,…> <输出目录> [网址参数]。在测试显卡 上跑，独占排队。
用浏览器自己的跟踪记录，按线程、按活儿的名字算“自己那部分”的占核秒（扣掉里面套着的活），分“全程”和各载入阶段。"""
import sys,json,os,http.server,threading,fcntl
from collections import defaultdict
from playwright.sync_api import sync_playwright
PUB=os.environ.get('PUB','/content/public'); CH={'executable_path':'/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {'channel':'chromium'}
R0,O=sys.argv[1:3]; R=''; Q=sys.argv[3] if len(sys.argv)>3 and sys.argv[3] else 'test=1&warm=1&seed=7&q=high'; os.makedirs(O,exist_ok=True)
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
    def translate_path(s,q):
        f=super().translate_path(q); alt=PUB+f[len(os.path.abspath(R)):]; return f if os.path.exists(f) or not os.path.exists(alt) else alt
    def end_headers(s): s.send_header('Cross-Origin-Opener-Policy','same-origin'); s.send_header('Cross-Origin-Embedder-Policy','require-corp'); super().end_headers()
H.extensions_map.update({'.js':'text/javascript','.wasm':'application/wasm','.glb':'model/gltf-binary','.json':'application/json'})
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),lambda *a:H(*a,directory=os.path.abspath(R))); threading.Thread(target=s.serve_forever,daemon=True).start()
if os.environ.get('SOFT') is None:
    gq=open('/tmp/gpuq.lock','a'); fcntl.flock(gq,fcntl.LOCK_EX); L=[open(f'/tmp/gpu{i}.lock','a') for i in (0,1)]; [fcntl.flock(f,fcntl.LOCK_EX) for f in L]; fcntl.flock(gq,fcntl.LOCK_UN)
NOP="(()=>{const P=WebGL2RenderingContext.prototype,n=()=>{};for(const k of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced','drawRangeElements','clear','clearBufferfv','clearBufferfi','clearBufferiv','clearBufferuiv','blitFramebuffer','generateMipmap'])P[k]=n;const G=P.getExtension;P.getExtension=function(x){const e=G.call(this,x);if(e&&x==='WEBGL_multi_draw'){const Q=Object.getPrototypeOf(e);for(const k of Object.getOwnPropertyNames(Q))if(/^multiDraw/.test(k))Q[k]=n}return e}})()" # 画图命令换成空操作，软件显卡上只看主线程和后台线程（照抄 tools/perf.py 的）
def one(D):
    global R; R=D; o=O+'/'+os.path.basename(D.rstrip('/')); os.makedirs(o,exist_ok=True)
    with sync_playwright() as p:
        b=p.chromium.launch(**CH,headless=True,ignore_default_args=['--disable-gpu'],args=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu',*(['--use-angle='+os.environ['SOFT']]+(['--enable-unsafe-swiftshader','--disable-angle-features=warmUpPipelineCacheAtLink'] if os.environ['SOFT']=='swiftshader' else ['--disable-gpu-sandbox']) if os.environ.get('SOFT') else ['--use-gl=angle','--use-angle=gl-egl']),'--mute-audio']); g=b.new_page(viewport={'width':1920,'height':1080}); (g.add_init_script(NOP) if os.environ.get('SOFT') else None); g.on('console',lambda m:print(m.type,m.text[:200],flush=True) if m.type=='error' or m.text.startswith('@载入') else None)
        b.start_tracing(page=g,path=o+'/trace.json',categories=['toplevel','gpu','gpu.angle','v8','v8.wasm','blink','blink.user_timing','devtools.timeline','cc','loading','base','disabled-by-default-v8.gc','disabled-by-default-v8.compile']); g.goto(f'http://127.0.0.1:{s.server_address[1]}/index.html?{Q}',wait_until='commit'); g.wait_for_function('window.__game&&window.__game.ready',timeout=400000,polling=200); b.stop_tracing(); b.close()
    E=json.load(open(o+'/trace.json')); E=E['traceEvents'] if isinstance(E,dict) else E
    P={};T={};marks=[]
    for e in E:
        if e.get('ph')=='M' and e['name']=='process_name': P[e['pid']]=e['args']['name']
        if e.get('ph')=='M' and e['name']=='thread_name': T[e['pid'],e['tid']]=e['args']['name']
        if e.get('cat')=='blink.user_timing' and e['name'].startswith('载入'): marks.append((e['ts'],e['name'][3:]))
    marks.sort(); by=defaultdict(list)
    for e in E:
        if e.get('ph')=='X' and 'tdur' in e: by[e['pid'],e['tid']].append(e)
    def stage(t):
        n='起步'
        for a,m in marks:
            if t>=a: n=m
        return n
    out={'阶段':[[m,round((t-marks[0][0])/1e6,2)] for t,m in marks]}; A=defaultdict(lambda:defaultdict(lambda:[0,0,0])); S=defaultdict(lambda:defaultdict(float))
    for k,L in by.items():
        n=f"{P.get(k[0],'?')}/{T.get(k,'?')}".replace('CrRendererMain','主线程').replace('CrGpuMain','主线程'); n=''.join(c for c in n if not c.isdigit()); L.sort(key=lambda e:(e['ts'],-e['dur'])); st=[]
        for e in L:
            while st and st[-1]['ts']+st[-1]['dur']<=e['ts']: st.pop()
            e['self']=e['tdur']
            if st: st[-1]['self']-=e['tdur']
            st.append(e)
        for e in L:
            nm=e['name']+(' '+str(e['args'].get('src_func') or e['args'].get('functionName') or '') if e.get('args') else ''); a=A[n][nm]; a[0]+=e['self']/1e6; a[1]+=1; a[2]=max(a[2],e['dur']/1e6); S[n][stage(e['ts'])]+=e['self']/1e6
    for n in sorted(A,key=lambda n:-sum(v[0] for v in A[n].values()))[:14]:
        t=sum(v[0] for v in A[n].values())
        if t<.2: continue
        out[n]={'占核秒':round(t,2),'各阶段':{k:round(v,2) for k,v in S[n].items() if v>.05},'活儿（自己的占核秒，次数，最长一次）':[[k,round(v[0],2),v[1],round(v[2],2)] for k,v in sorted(A[n].items(),key=lambda x:-x[1][0])[:26] if v[0]>.03]}
    json.dump(out,open(o+'/sum.json','w'),ensure_ascii=False,indent=1); print(json.dumps(out,ensure_ascii=False,indent=1))
for d in R0.split(','): one(d)
