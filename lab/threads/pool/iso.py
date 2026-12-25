#!/usr/bin/env python3
"""两个响应头的影响：iso.py <装着旧、新 serve.py 和素材的目录>。同一个浏览器配置里先开旧服务器（不带头），再在同一个端口换成新的，看存着的旧文件会不会坏事"""
import sys,json,os,subprocess,time,shutil,atexit
from playwright.sync_api import sync_playwright
d=os.path.abspath(sys.argv[1]); P=18317; R={}
def start(py): s=subprocess.Popen([sys.executable,py,d+'/site','--no-open','--port',str(P)],stdout=subprocess.DEVNULL); atexit.register(s.kill); time.sleep(1.5); assert s.poll() is None,'端口被占着，多半是上次没关掉的'; return s
half=open(d+'/new.py').read().replace("version() + '-i'","version()"); open(d+'/half.py','w').write(half)
with sync_playwright() as p:
    shutil.rmtree('/tmp/mcpool-prof',ignore_errors=True); b=p.chromium.launch_persistent_context('/tmp/mcpool-prof',executable_path='/usr/bin/google-chrome',headless=True,args=['--no-sandbox','--disable-gpu'])
    for nm,py in (('旧服务器','old.py'),('只加头、网址不变','half.py'),('加头、网址也换','new.py'),('再开一次（全走缓存）','new.py')):
        s=start(d+'/'+py); g=b.new_page(); log=[]; bad=[]; g.on('pageerror',lambda e:log.append('ERR '+str(e)[:200])); g.on('console',lambda m:log.append(m.text[:240])); g.on('requestfailed',lambda r:bad.append([r.url.split('/',4)[-1],r.failure]))
        g.goto(f'http://127.0.0.1:{P}/'); g.wait_for_function('window.R&&R.done',timeout=40000); r=g.evaluate('R'); r['记录']=log; r['没加载成']=bad; R[nm]=r; g.close(); s.terminate(); s.wait()
    b.close()
json.dump(R,open(d+'/iso.json','w'),ensure_ascii=False,indent=1); print(json.dumps(R,ensure_ascii=False,indent=1))
