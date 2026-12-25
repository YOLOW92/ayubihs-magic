#!/usr/bin/env python3
"""云机器上跑游戏：读一个场景 JSON，开无头 Chrome，按步骤操作、截图、测帧率。由 tools/gpu.sh 调用。
场景：{"query":"scene=slice&seed=1","size":[1920,1080],"steps":[...]}
步骤：{"wait":1.5} | {"until":"js 表达式","max":30} | {"eval":"js"} | {"shot":"名字"} | {"key":"Digit1","hold":0.2}
 | {"mouse":[x,y]} | {"mouse":"down"} | {"mouse":"up"}   真鼠标；网址带 intro=1 走真人那套（要先点一下画面）
 | {"sheet":"名字","n":12,"every":0.15,"cols":4,"during":"js 可选"}   连拍拼图，看动态用。按固定步长推进游戏时间，every 是游戏秒，可复现
 | {"step":0.5}   推进这么多游戏秒（进入步进模式）；{"live":true} 回到实时
 | {"bench":"名字","seconds":6,"during":"js 可选"}                   不限帧率测帧时间（会独占显卡）
"""
import sys,json,time,os,subprocess,threading,http.server,functools,fcntl
from playwright.sync_api import sync_playwright
root,out,spec=sys.argv[1],sys.argv[2],json.load(open(sys.argv[3])); os.makedirs(out,exist_ok=True)
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
    def end_headers(self):  # 和正式的小服务器一样带这两个头，多线程才开得起来；场景里写 "iso":false 就不带，测退路
        if spec.get('iso',True):
            for k,v in (('Cross-Origin-Opener-Policy','same-origin'),('Cross-Origin-Embedder-Policy','require-corp'),('Cross-Origin-Resource-Policy','same-origin')): self.send_header(k,v)
        super().end_headers()
    def translate_path(self,q):
        f=super().translate_path(q); alt='/content/public'+f[len(os.path.abspath(root)):]
        return f if os.path.exists(f) or not os.path.exists(alt) else alt
H.extensions_map.update({'.js':'text/javascript','.wasm':'application/wasm','.glb':'model/gltf-binary','.json':'application/json'})
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(H,directory=os.path.abspath(root))); port=srv.server_address[1]
threading.Thread(target=srv.serve_forever,daemon=True).start()
bench=any('bench' in s for s in spec['steps'])
slots=[open(f'/tmp/gpu{i}.lock','a') for i in (0,1)]; t=time.time()
def grab(f,nb=False,share=False):
    try: fcntl.flock(f,(fcntl.LOCK_SH if share else fcntl.LOCK_EX)|(fcntl.LOCK_NB if nb else 0)); return True
    except BlockingIOError: return False
# 先在 gpuq 上排队（内核按先来后到给）。测帧的独占两把锁；截图的共享这两把锁，核多的机器同时四个，两核的两个
n=4 if os.cpu_count()>=8 else 2; seats=[open(f'/tmp/gpus{i}.lock','a') for i in range(n)]
q=open('/tmp/gpuq.lock','a'); grab(q)
for f in slots: grab(f,share=not bench)
while not bench and not any(grab(f,True) for f in seats): time.sleep(.1)
fcntl.flock(q,fcntl.LOCK_UN)
res={'waited_s':round(time.time()-t,1),'console':[],'bench':{},'eval':[],'shots':[]}
W,Hh=spec.get('size',[1920,1080]); t0=time.time()
BENCH="""async([sec,during])=>{const g=window.__game;const d=[];if(during)await (0,eval)('(async()=>{'+during+'})()');
return await new Promise(r=>{const t0=performance.now();let p=t0;const f=t=>{const n=performance.now();d.push(n-p);p=n;if(n-t0<sec*1000)requestAnimationFrame(f);else{d.shift();const s=[...d].sort((a,b)=>a-b),q=x=>+s[Math.min(s.length-1,Math.floor(s.length*x))].toFixed(2);
r({frames:d.length,avg_ms:+(d.reduce((a,b)=>a+b,0)/d.length).toFixed(2),p50:q(.5),p95:q(.95),p99:q(.99),max:+s.at(-1).toFixed(2),over16:d.filter(x=>x>16.7).length,over33:d.filter(x=>x>33.4).length,stats:g?.stats?.()})}};requestAnimationFrame(f)})}"""
code=0
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=True,ignore_default_args=['--disable-gpu'],args=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu','--use-gl=angle','--use-angle=gl-egl','--mute-audio','--autoplay-policy=no-user-gesture-required','--enable-precise-memory-info']+(['--disable-frame-rate-limit','--disable-gpu-vsync'] if bench else []))
    g=b.new_page(viewport={'width':W,'height':Hh})
    def con(kind,s):
        if len(res['console'])<60: res['console'].append(f'[{kind}] {s[:400]}')
    g.on('console',lambda m:con(m.type,m.text) if m.type in('error','warning') or m.text.startswith('@') else None)
    g.on('pageerror',lambda e:con('pageerror',str(e)+' '+(e.stack or '')[:300])); g.on('requestfailed',lambda r:con('net',r.url))
    g.on('response',lambda r:con('http',f'{r.status} {r.url}') if r.status>=400 else None)
    try:
        g.goto(f"http://127.0.0.1:{port}/index.html?test=1&{'warm=1&' if bench else ''}{spec.get('query','')}")
        g.wait_for_function('window.__game&&window.__game.ready',timeout=spec.get('ready_ms',150000)); res['ready_s']=round(time.time()-t0,1)
        for s in spec['steps']:
            if 'wait' in s: g.wait_for_timeout(s['wait']*1000)
            elif 'until' in s: g.wait_for_function(s['until'],timeout=s.get('max',30)*1000)
            elif 'eval' in s: res['eval'].append(g.evaluate(s['eval']))
            elif 'key' in s: g.keyboard.down(s['key']); g.wait_for_timeout(s.get('hold',.1)*1000); g.keyboard.up(s['key'])
            elif 'mouse' in s: m=s['mouse']; g.mouse.down() if m=='down' else g.mouse.up() if m=='up' else g.mouse.move(*m,steps=8)
            elif 'shot' in s: g.screenshot(path=f"{out}/{s['shot']}.jpg",type='jpeg',quality=90); res['shots'].append(s['shot']+'.jpg')
            elif 'sheet' in s:
                n,ev,c=s.get('n',12),s.get('every',.15),s.get('cols',4); fs=[]
                if s.get('during'): g.evaluate('(async()=>{'+s['during']+'})()')
                ts=[]; g.evaluate('__game.stepMode(true)')
                for i in range(n):
                    if i: g.evaluate('k=>__game.step(k)',max(1,round(ev*60)))
                    ts.append(g.evaluate('+__game.ctx.time.now.toFixed(2)')); f=f"{out}/.{s['sheet']}{i:03d}.jpg"; g.screenshot(path=f,type='jpeg',quality=85); fs.append(f)
                subprocess.run(['montage',*fs,'-tile',f'{c}x','-geometry',f'{1920//c}x+4+4',f"{out}/{s['sheet']}.jpg"]); [os.remove(f) for f in fs]
                res['shots'].append(s['sheet']+'.jpg'); res.setdefault('sheet_times',{})[s['sheet']]=ts
            elif 'step' in s: g.evaluate('__game.stepMode(true)'); g.evaluate('k=>__game.step(k)',max(1,round(s['step']*60)))
            elif 'live' in s: g.evaluate('__game.stepMode(false)')
            elif 'bench' in s: g.evaluate('__game.stepMode(false)'); res['bench'][s['bench']]=g.evaluate(BENCH,[s.get('seconds',6),s.get('during')])
        res['stats']=g.evaluate('window.__game.stats?.()')
        res['gpu']=g.evaluate("(()=>{const c=document.createElement('canvas').getContext('webgl2');return c.getParameter(c.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)})()")
    except Exception as e:
        code=1; res['error']=str(e)[:600]
        try: g.screenshot(path=f'{out}/error.jpg',type='jpeg'); res['shots'].append('error.jpg')
        except Exception: pass
    b.close()
json.dump(res,open(f'{out}/result.json','w'),ensure_ascii=False,indent=1); print(json.dumps(res,ensure_ascii=False)); sys.exit(code)
