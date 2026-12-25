#!/usr/bin/env python3
"""浏览器能力实测：cap.py <本目录> <输出.json> [soft]。带头、不带头各一遍；再把同一段绘制放主线程和 Worker 各跑，读各线程占核"""
import sys,json,os,threading,http.server,functools,time,fcntl
from playwright.sync_api import sync_playwright
root,out=sys.argv[1:3]; soft='soft' in sys.argv; iso=[True]
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
    def end_headers(s):
        if iso[0]: s.send_header('Cross-Origin-Opener-Policy','same-origin'); s.send_header('Cross-Origin-Embedder-Policy','require-corp')
        s.send_header('Cache-Control','no-store'); super().end_headers()
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(H,directory=root)); threading.Thread(target=srv.serve_forever,daemon=True).start(); U=f'http://127.0.0.1:{srv.server_address[1]}/index.html?m='
if not soft: q=open('/tmp/gpuq.lock','a'); fcntl.flock(q,fcntl.LOCK_EX); s=[open(f'/tmp/gpu{i}.lock','a') for i in (0,1)]; [fcntl.flock(x,fcntl.LOCK_EX) for x in s]; fcntl.flock(q,fcntl.LOCK_UN)
def family():
    """自己开的那个浏览器的全部进程（机器上还有别人的 Chrome）"""
    par={}
    for d in os.listdir('/proc'):
        if d.isdigit():
            try: par[d]=open(f'/proc/{d}/stat').read().rsplit(')',1)[1].split()[1]
            except OSError: pass
    out=[]; me=str(os.getpid())
    for d in par:
        x=d
        while x in par and x!=me: x=par[x]
        if x==me and d!=me: out.append(d)
    return out
def threads():
    o={}; kin=family()
    for d in kin:
        if not d.isdigit(): continue
        try:
            if 'chrome' not in open(f'/proc/{d}/comm').read(): continue
            a=open(f'/proc/{d}/cmdline').read(); k='页面' if '--type=renderer' in a else '显卡进程' if '--type=gpu-process' in a else '浏览器'
            for t in os.listdir(f'/proc/{d}/task'): n=open(f'/proc/{d}/task/{t}/comm').read().strip(); o[f"{k}/{'主' if n=='chrome' else n}"]=o.get(f"{k}/{'主' if n=='chrome' else n}",0)+int(open(f'/proc/{d}/task/{t}/schedstat').read().split()[0])/1e6
        except (FileNotFoundError,ProcessLookupError,PermissionError,IndexError): pass
    return o
if soft:
    try: os.nice(-12) # 和 perf.py 一样让测试优先，不然几组人挤满时量的全是排队
    except OSError: pass
if soft and os.cpu_count()>8: os.sched_setaffinity(0,range(8)) # 约定：软件渲染一次最多占 8 核
R={'load':os.getloadavg()[0]}
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=True,ignore_default_args=['--disable-gpu'],args=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu',*(['--use-angle=swiftshader','--enable-unsafe-swiftshader'] if soft else ['--use-gl=angle','--use-angle=gl-egl']),'--disable-frame-rate-limit','--disable-gpu-vsync'])
    def go(m):
        g=b.new_page(); g.goto(U+m); g.wait_for_function('window.R&&R.done',timeout=300000); r=g.evaluate('R'); g.close(); return r
    R['带头']=go('cap'); iso[0]=False; R['不带头']=go('cap'); iso[0]=True; R['画在哪']=[]
    for k in range(0 if soft else 3): # 软件显卡上画在哪没有意义
        for m in ('main','worker'): a=threads(); r=go(m+'&frames=800'); c=threads(); R['画在哪'].append([m,r.get('画') or r,{x:round((v-a.get(x,0))/800,2) for x,v in sorted(c.items(),key=lambda z:-z[1]+a.get(z[0],0)) if (v-a.get(x,0))/800>.08}])
    b.close()
json.dump(R,open(out,'w'),ensure_ascii=False,indent=1); print(json.dumps(R,ensure_ascii=False,indent=1))
