#!/usr/bin/env python3
"""载入时编了哪些着色器、哪些白编了：progs.py <打包目录>。在 sim 上跑（不真画）。预先编好、但到能玩为止一次都没用上的，就是白编的；第一帧又现编的，列出和最像的那份差在哪"""
import sys,json,http.server,threading,os
from playwright.sync_api import sync_playwright
PUB=os.environ.get('PUB','/content/public'); CH={'executable_path':'/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {'channel':'chromium'}
D=os.path.dirname(os.path.abspath(__file__)); R=os.path.abspath(sys.argv[1]); NOP=open(D+'/nop.js').read()
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
    def translate_path(s,q):
        f=super().translate_path(q); alt=PUB+f[len(R):]; return f if os.path.exists(f) or not os.path.exists(alt) else alt
    def end_headers(s): s.send_header('Cross-Origin-Opener-Policy','same-origin'); s.send_header('Cross-Origin-Embedder-Policy','require-corp'); super().end_headers()
H.extensions_map.update({'.js':'text/javascript','.wasm':'application/wasm','.json':'application/json'})
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),lambda *a:H(*a,directory=R)); threading.Thread(target=s.serve_forever,daemon=True).start()
HOOK="""(()=>{const m=performance.mark.bind(performance);window.__P={pre:[],used:new Set()};performance.mark=(n,...a)=>{const r=m(n,...a);if(n==='载入 first'&&window.__game){const L=__game.ctx.render.renderer.info.programs;for(const p of L){__P.pre.push(p);const g=p.getUniforms;p.getUniforms=function(){__P.used.add(p);return g.call(p)}}}return r}})()"""
OUT="""()=>{const L=__game.ctx.render.renderer.info.programs,pre=new Set(__P.pre),late=L.filter(p=>!pre.has(p)),near=p=>{const k=p.cacheKey.split(',');let b=null,bd=1e9;for(const q of __P.pre){if(q.name!==p.name)continue;const j=q.cacheKey.split(',');if(j.length!==k.length)continue;const d=[];for(let i=0;i<k.length;i++)if(k[i]!==j[i])d.push([i,j[i].slice(0,24),k[i].slice(0,24)]);if(d.length<bd){bd=d.length;b=d}}return b&&b.slice(0,4)};return {'第一帧前编了':__P.pre.length,'用上':__P.used.size,'白编':__P.pre.filter(p=>!__P.used.has(p)).map(p=>p.name),'第一帧以后又编':late.map(p=>[p.name,near(p)]),'一共':L.length}}"""
with sync_playwright() as p:
    b=p.chromium.launch(**CH,headless=True,ignore_default_args=['--disable-gpu'],args=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu','--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio']); g=b.new_page(viewport={'width':480,'height':270}); g.add_init_script(NOP); g.add_init_script(HOOK); g.goto(f'http://127.0.0.1:{s.server_address[1]}/index.html?test=1&cold=1&seed=7&q=high',wait_until='commit'); g.wait_for_function('window.__game&&window.__game.ready',timeout=300000,polling=200); print(json.dumps(g.evaluate(OUT),ensure_ascii=False)); b.close()
