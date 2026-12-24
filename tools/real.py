# 真鼠标真键盘测试（不走 __game 注入）：在测试显卡 上打开打包好的目录，点击锁鼠标、转视角、走、放、倒流、重置。R 是云上的目录，先 rsync 过去。
import http.server,functools,threading,time,json,sys
from playwright.sync_api import sync_playwright
import re,subprocess
R='/content/release-0'
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
H.extensions_map.update({'.js':'text/javascript','.wasm':'application/wasm'})
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(H,directory=R)); threading.Thread(target=s.serve_forever,daemon=True).start()
src=open('/content/bin/runner.py').read(); m=re.search(r"args=\[(.*?)\]",src,re.S); args=eval('['+m.group(1)+']') if m else []
log=[]
with sync_playwright() as p:
    ex=re.search(r"(executable_path|channel)=['\"]([^'\"]+)",src); kw={ex.group(1):ex.group(2)} if ex else {}
    b=p.chromium.launch(headless=True,args=args,**kw); g=b.new_page(viewport={'width':1920,'height':1080}); g.on('console',lambda c:log.append(c.text[:200]) if c.type=='error' else None); g.on('pageerror',lambda e:log.append('PAGEERR '+str(e)[:300]))
    g.goto(f'http://127.0.0.1:{s.server_address[1]}/'); g.wait_for_function('window.__game&&window.__game.ready',timeout=240000); time.sleep(1); g.screenshot(path='/content/r0_a.jpg',type='jpeg')
    st=lambda n:print(n,g.evaluate('JSON.stringify({lock:!!document.pointerLockElement,yaw:__game.ctx.player.yaw,pos:__game.ctx.player.pos.toArray(),acts:__game.stats().spells.acts,active:__game.stats().destruction.active,now:__game.ctx.time.now,audio:__game.stats().audio.状态,hint:document.getElementById("hint").style.display})'),flush=True)
    st('before'); g.mouse.click(960,540); time.sleep(1.5); st('clicked'); g.mouse.move(1200,540,steps=8); time.sleep(.5); st('turned')
    g.keyboard.down('w'); time.sleep(1.5); g.keyboard.up('w'); st('walked'); g.mouse.down(); time.sleep(.1); g.mouse.up(); time.sleep(1.2); st('cast'); g.screenshot(path='/content/r0_b.jpg',type='jpeg')
    n0=g.evaluate('__game.ctx.time.now'); g.keyboard.down('r'); time.sleep(1.5); g.keyboard.up('r'); st('rewound'); g.keyboard.press('Backspace'); time.sleep(.5); st('reset'); print(log[:20]); b.close()
