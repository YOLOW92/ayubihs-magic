"""在真 Windows 上量调度：计时器准不准、线程叫醒要多久、载入各段多久、物理几条线程每步多少毫秒。只报数，不判过不过
用法：python tools/ci/windows_speed.py <打包目录> <输出目录>"""
import functools, http.server, json, os, sys, threading, time
from playwright.sync_api import sync_playwright
D, O = sys.argv[1:3]; os.makedirs(O, exist_ok=True); out = {}; ARGS = ['--use-gl=angle', '--use-angle=d3d11-warp', '--ignore-gpu-blocklist', '--mute-audio', '--disable-gpu-watchdog']
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        for k, v in (('Cross-Origin-Opener-Policy', 'same-origin'), ('Cross-Origin-Embedder-Policy', 'require-corp'), ('Cross-Origin-Resource-Policy', 'same-origin')): self.send_header(k, v)
        super().end_headers()
H.extensions_map.update({'.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json'})
http.server.ThreadingHTTPServer.request_queue_size = 256
class S(http.server.ThreadingHTTPServer):
    def handle_error(self, *a): pass
s = S(('127.0.0.1', 0), functools.partial(H, directory=D)); threading.Thread(target=s.serve_forever, daemon=True).start(); U = f'http://127.0.0.1:{s.server_address[1]}/'
TIMERS = """async()=>{const q=a=>{a.sort((x,y)=>x-y);return {中位:+a[a.length>>1].toFixed(2),最差一成:+a[Math.floor(a.length*.9)].toFixed(2),最差:+a.at(-1).toFixed(2)}},o={核:navigator.hardwareConcurrency,隔离:crossOriginIsolated};
const T=async(ms,n)=>{const a=[];for(let i=0;i<n;i++){const t=performance.now();await new Promise(r=>setTimeout(r,ms));a.push(performance.now()-t)}return q(a)};o['主线程 setTimeout 1']=await T(1,60);o['主线程 setTimeout 8']=await T(8,40);
const src=`onmessage=async e=>{const {b,m}=e.data,I=new Int32Array(b);if(m==='wait'){const r=[];for(const ms of [1,4,8]){const a=[];for(let i=0;i<60;i++){const t=performance.now();Atomics.wait(I,9,0,ms);a.push(performance.now()-t)}r.push(a)}const a=[];for(let i=0;i<60;i++){const t=performance.now();await new Promise(r=>setTimeout(r,1));a.push(performance.now()-t)}r.push(a);postMessage(r)}else{postMessage('up');for(;;){Atomics.wait(I,0,I[1]);const v=Atomics.load(I,0);if(v<0)break;Atomics.store(I,1,v);Atomics.notify(I,1)}}}`;
const url=URL.createObjectURL(new Blob([src])),b=new SharedArrayBuffer(64),w=new Worker(url),r=await new Promise(k=>{w.onmessage=e=>k(e.data);w.postMessage({b,m:'wait'})});['线程里 Atomics.wait 1','线程里 Atomics.wait 4','线程里 Atomics.wait 8','线程里 setTimeout 1'].forEach((n,i)=>o[n]=q(r[i]));w.terminate();
const c=new SharedArrayBuffer(64),J=new Int32Array(c),v=new Worker(url);await new Promise(k=>{v.onmessage=k;v.postMessage({b:c,m:'pong'})});const a=[];for(let i=1;i<=300;i++){await new Promise(k=>setTimeout(k,2));const t=performance.now();Atomics.store(J,0,i);Atomics.notify(J,0);while(Atomics.load(J,1)!==i&&performance.now()-t<50);a.push(performance.now()-t)}o['叫醒线程再答话']=q(a);Atomics.store(J,0,-1);Atomics.notify(J,0);v.terminate();return o}"""
def go(b, name, q, play=True):
    g = b.new_page(viewport={'width': 480, 'height': 270}); err = []; g.on('pageerror', lambda e: err.append(str(e)[:300])); t0 = time.time(); g.goto(wait_until='commit', timeout=120000, url=U + '?test=1&seed=7&' + ('' if 'q=' in q else 'q=low&') + q); g.wait_for_function('window.__game&&window.__game.ready', timeout=900000); r = {'载入秒': round(time.time() - t0, 1)}
    r['载入分段'] = g.evaluate("performance.getEntriesByType('mark').slice(0,60).map(m=>[m.name,Math.round(m.startTime)])")
    if play:
        g.evaluate("""()=>{const G=__game;window.__ph=[];const D=G.ctx.destruction;(async()=>{G.key('Digit2',true);await new Promise(r=>setTimeout(r,60));G.key('Digit2',false);G.mouse('left',true);await new Promise(r=>setTimeout(r,120));G.mouse('left',false)})();setInterval(()=>{const s=G.stats().destruction;__ph.push([s.active,s.step_ms,s.hz,s.threads,s.delay_ms])},100)}""")
        g.wait_for_timeout(14000); P = [x for x in g.evaluate('__ph') if x[0] and x[0] > 60 and x[1] is not None]; k = sorted(x[1] for x in P); r['物理'] = {'采样': len(P), '在动最多': max([x[0] for x in P] or [0]), '每步毫秒 中位': k[len(k) // 2] if k else None, '最差一成': k[int(len(k) * .9)] if k else None, '线程': P[-1][3] if P else None, '步率': sorted({x[2] for x in P}), '画面落后毫秒': max([x[4] or 0 for x in P] or [0])}
    r['脚本报错'] = err; g.close(); print(name, json.dumps(r, ensure_ascii=False)[:3000], flush=True); out[name] = r
with sync_playwright() as p:
    b = p.chromium.launch(channel='chrome', headless=True, ignore_default_args=['--disable-gpu'], args=ARGS)
    g = b.new_page(); g.goto(U + 'version.txt') if os.path.exists(D + '/version.txt') else g.goto(U + 'LICENSE' if os.path.exists(D + '/LICENSE') else U); out['计时'] = g.evaluate(TIMERS); print('计时', json.dumps(out['计时'], ensure_ascii=False, indent=1), flush=True); g.close()
    for n, q in (('自动', ''), ('物理 1 条', 'threads=1'), ('物理 2 条', 'threads=2'), ('物理 3 条', 'threads=3'), ('物理 4 条', 'threads=4')):
        try: go(b, n, q)
        except Exception as e: print(n, '断了', str(e)[:300], flush=True)
    b.close()
    # 第一次来（没有着色器缓存）载入要多久：每种都开一个全新的浏览器
    for n, q in (('第一次来，先交编译', ''), ('第一次来，等贴图齐了再编', 'x_late'), ('第一次来，先交编译 二', ''), ('第一次来，等贴图齐了再编 二', 'x_late')):
        c = p.chromium.launch(channel='chrome', headless=True, ignore_default_args=['--disable-gpu'], args=ARGS)
        try: go(c, n, q + '&q=high', False)
        except Exception as e: print(n, '断了', str(e)[:300], flush=True)
        c.close()
json.dump(out, open(O + '/speed.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
