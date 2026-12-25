#!/usr/bin/env python3
"""真游戏能不能照常开：game.py <目录>。目录里有 site（打包加素材）、old.py、new.py（打没打 serve.patch 的服务器）。用软件显卡，只看能不能载入、有没有报错、任务池活没活，快慢不算数"""
import sys,json,os,subprocess,time,re,atexit
from playwright.sync_api import sync_playwright
d=os.path.abspath(sys.argv[1]); R={}; os.sched_setaffinity(0,range(8,16)) # 约定：软件渲染一次最多占 8 核
Q='?test=1&seed=7&q=low&threads=1,2,1&calcprobe=1'
with sync_playwright() as p:
    for nm,py in (('打了补丁','new.py'),('现在的服务器','old.py')):
        s=subprocess.Popen([sys.executable,'-I',f'{d}/{py}',d+'/site','--no-open','--port','18400'],stdout=subprocess.PIPE,text=True); atexit.register(s.kill); u=re.search(r'http://\S+',s.stdout.readline()).group(0)
        b=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=True,ignore_default_args=['--disable-gpu'],args=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu','--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio']); g=b.new_page(viewport={'width':320,'height':180}); log=[]; bad=[]; seen={}
        g.on('console',lambda m:log.append(m.type+' '+m.text[:240]) if m.type in ('error','warning') else None); g.on('pageerror',lambda e:log.append('ERR '+str(e)[:300])); g.on('requestfailed',lambda r:bad.append([r.url.split('/',4)[-1],r.failure])); g.on('response',lambda r:seen.__setitem__(r.url.split('?')[0].rsplit('.',1)[-1][:8] if r.status==200 else f'{r.status} '+r.url[-50:],seen.get(r.url.split('?')[0].rsplit('.',1)[-1][:8],0)+1))
        t=time.time(); g.goto(u+Q,wait_until='commit'); ok=False
        while time.time()-t<1500 and not ok: time.sleep(5); ok=g.evaluate('!!(window.__game&&window.__game.ready)')
        r={'载入成了':ok,'秒':round(time.time()-t),'负载':os.getloadavg()[0]}
        if ok: r['stats']=g.evaluate("async()=>{const G=window.__game;G.stepMode(true);await G.step(1200);return G.stats().calc}")
        r.update({'文件':seen,'没加载成':bad,'记录':log[:20]}); R[nm]=r; b.close(); s.kill(); s.wait(); json.dump(R,open(d+'/game.json','w'),ensure_ascii=False,indent=1); print(nm,json.dumps(r,ensure_ascii=False),flush=True)
