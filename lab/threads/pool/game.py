#!/usr/bin/env python3
"""真游戏能不能照常开：game.py <目录>。目录里有 site（打包加素材）、old.py、new.py（打没打 serve.patch 的服务器）。用软件显卡，只看能不能载入、有没有报错、任务池活没活，快慢不算数"""
import sys,json,os,subprocess,time,re,atexit
from playwright.sync_api import sync_playwright
d=os.path.abspath(sys.argv[1]); R={}; os.sched_setaffinity(0,range(8,16)) # 约定：软件渲染一次最多占 8 核
Q='?test=1&seed=7&q=low&calcprobe=1&threads='; rounds=int(sys.argv[2]) if len(sys.argv)>2 else 3

def busy(): f=[int(x)*10 for x in open('/proc/stat').readline().split()[1:9]]; return f[0]+f[1]+f[2]+f[5]+f[6]
def threads():
    """自己开的那个浏览器，各线程累计占核毫秒"""
    par={}; o={}; me=str(os.getpid())
    for q in os.listdir('/proc'):
        if q.isdigit():
            try: par[q]=open(f'/proc/{q}/stat').read().rsplit(')',1)[1].split()[1]
            except OSError: pass
    for q in par:
        x=q
        while x in par and x!=me: x=par[x]
        if x!=me or q==me: continue
        try:
            a=open(f'/proc/{q}/cmdline').read(); k='页面' if '--type=renderer' in a else '显卡进程' if 'gpu-process' in a else '其他'
            for t in os.listdir(f'/proc/{q}/task'): n=k+'/'+open(f'/proc/{q}/task/{t}/comm').read().strip(); o[n]=o.get(n,0)+int(open(f'/proc/{q}/task/{t}/schedstat').read().split()[0])/1e6
        except (OSError,IndexError): pass
    return o
with sync_playwright() as p:
    V=(('打补丁，2 条线程','new.py','1,2,1'),('打补丁，0 条线程','new.py','1,0,1'),('现在的服务器','old.py','1,2,1'))[:int(sys.argv[3]) if len(sys.argv)>3 else 3]
    for nm,py,th in [V[(i+k)%len(V)] for k in range(rounds) for i in range(len(V))]:
        s=subprocess.Popen([sys.executable,'-I',f'{d}/{py}',d+'/site','--no-open','--port','18400'],stdout=subprocess.PIPE,text=True); atexit.register(s.kill); u=re.search(r'http://\S+',s.stdout.readline()).group(0)
        b=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=True,ignore_default_args=['--disable-gpu'],args=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu','--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio']); g=b.new_page(viewport={'width':320,'height':180}); log=[]; bad=[]; seen={}
        g.on('console',lambda m:log.append(m.type+' '+m.text[:600]) if m.type in ('error','warning') or m.text.startswith('@载入') else None); g.on('pageerror',lambda e:log.append('ERR '+str(e)[:300])); g.on('requestfailed',lambda r:bad.append([r.url.split('/',4)[-1],r.failure])); g.on('response',lambda r:seen.__setitem__(r.url.split('?')[0].rsplit('.',1)[-1][:8] if r.status==200 else f'{r.status} '+r.url[-50:],seen.get(r.url.split('?')[0].rsplit('.',1)[-1][:8],0)+1))
        for _ in range(60): # 等别人闲下来再开，最多等一分半
            a=busy(); time.sleep(1.5); a=(busy()-a)/1500
            if a<4: break
        l0,lh=threads(),busy(); t=time.time(); g.goto(u+Q+th,wait_until='commit'); ok=False
        while time.time()-t<1500 and not ok: time.sleep(1); ok=g.evaluate('!!(window.__game&&window.__game.ready)')
        r={'载入成了':ok,'秒':round(time.time()-t,1),'负载':os.getloadavg()[0]}; l1=threads(); lw=(time.time()-t)*1000; mine=sum(l1.values())-sum(l0.values()); r['载入时占核']={'自己':round(mine/lw,1),'别人':round((busy()-lh-mine)/lw,1),'页面':round(sum(v-l0.get(k,0) for k,v in l1.items() if k[:2]=='页面')/1000,1),'显卡进程':round(sum(v-l0.get(k,0) for k,v in l1.items() if k[0]=='显')/1000,1)}
        if ok: r['网络']=g.evaluate("performance.getEntriesByType('resource').map(r=>[r.name.split('/').slice(-1)[0],Math.round(r.startTime),Math.round(r.requestStart),Math.round(r.responseEnd)]).sort((a,b)=>b[3]-b[1]-a[3]+a[1]).slice(0,12)")
        if ok and os.environ.get('ONLY')=='load': ok=False
        if ok: c0,h0,t1=threads(),busy(),time.time()
        if ok: r['stats']=g.evaluate("async()=>{const G=window.__game;G.stepMode(true);await G.step(60);const a=G.stats().calc.probe,t=performance.now();await G.step(200);const c=G.stats().calc,b=c.probe;return {...c,每帧毫秒:(performance.now()-t)/200,收法:Object.fromEntries(['sent','ready','help','redo','self','off'].map(k=>[k,b[k]-a[k]])),主线程每次毫秒:(b.main-a.main)/200}}")
        if ok: c1=threads(); w=(time.time()-t1)*1000; r['占核']={k:round((v-c0.get(k,0))/w,2) for k,v in sorted(c1.items(),key=lambda x:c0.get(x[0],0)-x[1]) if (v-c0.get(k,0))/w>.01}; r['别人占核']=round((busy()-h0-sum(c1.values())+sum(c0.values()))/w,1)
        r.update({'文件':seen,'没加载成':bad,'记录':log[:20]}); R.setdefault(nm,[]).append(r); b.close(); s.kill(); s.wait(); json.dump(R,open(d+'/game.json','w'),ensure_ascii=False,indent=1); print(nm,json.dumps(r,ensure_ascii=False),flush=True)
