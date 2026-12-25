#!/usr/bin/env python3
"""跑分：bench.py <目录> <输出.json> '<网址参数>' [soft]。自带 COOP、COEP 两个头，另有 /go（等到机器闲下来，最多等 w 秒，默认 45）和 /busy（别人和自己各占了多少核毫秒）"""
import sys,json,os,threading,http.server,functools,time,fcntl,urllib.parse
from playwright.sync_api import sync_playwright
root,out,query=sys.argv[1:4]; soft='soft' in sys.argv; iso='plain' not in sys.argv; me=str(os.getpid())
def cpu():
    """整机忙的核毫秒，自己这一家子忙的核毫秒"""
    f=[int(x)*10 for x in open('/proc/stat').readline().split()[1:9]]; par={}; use={}
    for d in os.listdir('/proc'):
        if d.isdigit():
            try: s=open(f'/proc/{d}/stat').read().rsplit(')',1)[1].split(); par[d]=s[1]; use[d]=sum(map(int,s[11:15]))*10
            except (OSError,IndexError): pass
    m=0
    for d in par:
        x=d
        while x in par and x!=me: x=par[x]
        if x==me: m+=use[d]
    return f[0]+f[1]+f[2]+f[5]+f[6]+f[7],m
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
    def do_GET(s):
        if s.path.startswith('/go'):
            x=float(urllib.parse.parse_qs(s.path.split('?')[1])['x'][0]); t0=time.time(); r=9
            while time.time()-t0<float(urllib.parse.parse_qs(s.path)[ 'w'][0] if '&w=' in s.path else 45):
                a=cpu(); time.sleep(.4); b=cpu(); r=((b[0]-a[0])-(b[1]-a[1]))/400
                if r<x: break
            return s.js({'waited':round(time.time()-t0,1),'others':round(r,2)})
        if s.path=='/busy': a=cpu(); return s.js({'others':a[0]-a[1],'mine':a[1],'load':os.getloadavg()[0]})
        super().do_GET()
    def js(s,o): b=json.dumps(o).encode(); s.send_response(200); s.send_header('Content-Length',str(len(b))); s.end_headers(); s.wfile.write(b)
    def end_headers(s):
        if iso: s.send_header('Cross-Origin-Opener-Policy','same-origin'); s.send_header('Cross-Origin-Embedder-Policy','require-corp')
        s.send_header('Cache-Control','no-store'); super().end_headers()
H.extensions_map.update({'.mjs':'text/javascript'})
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(H,directory=root)); threading.Thread(target=srv.serve_forever,daemon=True).start()
if not soft: q=open('/tmp/gpuq.lock','a'); fcntl.flock(q,fcntl.LOCK_EX); L=[open(f'/tmp/gpu{i}.lock','a') for i in (0,1)]; [fcntl.flock(x,fcntl.LOCK_EX) for x in L]; fcntl.flock(q,fcntl.LOCK_UN)
else: os.nice(-12) # 和 perf.py、cap.py 一样让测试优先，不然几组人挤着时量的全是排队
if os.environ.get('CORES'): i,j=map(int,os.environ['CORES'].split('-')); os.sched_setaffinity(0,range(i,j+1)) # 限在几个核里，装成小机器
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=True,args=['--no-sandbox','--disable-gpu']); R={}
    for one in query.split(' '):
        g=b.new_page(); log=[]; g.on('console',lambda m:log.append(m.text[:300])); g.on('pageerror',lambda e:log.append('ERR '+str(e)[:300])); g.goto(f'http://127.0.0.1:{srv.server_address[1]}/index.html?{one}')
        try: g.wait_for_function('window.R&&R.done',timeout=5400000,polling=500)
        except Exception as e: log.append(str(e)[:200])
        r=g.evaluate('window.R'); r['log']=log; R[one]=r; g.close(); json.dump(R,open(out,'w'),ensure_ascii=False,separators=(",",":")); print(one,len(r['rounds']),'轮',log[:3],flush=True)
    b.close()
