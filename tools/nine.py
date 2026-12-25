# 真鼠标真键盘把九个法术各放一遍。用法（云上）：python3 nine.py <目录> <出图目录>
import http.server,functools,threading,time,json,sys,re,os
from playwright.sync_api import sync_playwright
R,O=sys.argv[1:3]; os.makedirs(O,exist_ok=True)
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
H.extensions_map.update({'.js':'text/javascript','.wasm':'application/wasm'})
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(H,directory=R)); threading.Thread(target=s.serve_forever,daemon=True).start()
args=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu','--use-gl=angle','--use-angle=gl-egl','--mute-audio']
log=[]; HOLD={'gravity':1.8,'wind':1.8,'frost':1.8,'firestorm':1.5,'meteor':1.5,'shatter':1.5}
with sync_playwright() as p:
    b=p.chromium.launch(headless=True,executable_path='/usr/bin/google-chrome',ignore_default_args=['--disable-gpu'],args=args); g=b.new_page(viewport={'width':1600,'height':900})
    g.on('console',lambda c:log.append(c.text[:200]) if c.type=='error' else None); g.on('pageerror',lambda e:log.append('PAGEERR '+str(e)[:300])); g.on('requestfailed',lambda r:log.append('FAIL '+r.url[-80:]))
    t=time.time(); g.goto(f'http://127.0.0.1:{s.server_address[1]}/'); g.wait_for_function("/点击/.test(document.body.innerText)||(window.__game&&window.__game.ready)",timeout=200000); print('就绪',round(time.time()-t,1),'秒',flush=True); time.sleep(1.5)
    g.mouse.click(800,450); time.sleep(3); print('锁鼠标',g.evaluate('!!document.pointerLockElement'),'可注入接口',g.evaluate('!!window.__game'),g.evaluate("(c=>c.getParameter(c.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL))(document.createElement('canvas').getContext('webgl2'))"),flush=True)
    st=lambda:g.evaluate("window.__game?JSON.stringify({...__game.stats().spells,碎块:__game.stats().destruction?.active,yaw:+__game.ctx.player.yaw.toFixed(2)}):'无接口'")
    g.screenshot(path=O+'/0.jpg',type='jpeg')
    for i,n in enumerate(['blast','quake','gravity','lightning','wind','frost','firestorm','shatter','meteor'],1):
        g.keyboard.press(str(i)); time.sleep(.3); g.mouse.down(); time.sleep(HOLD.get(n,.15)); a=st(); g.screenshot(path=f'{O}/{i}a.jpg',type='jpeg'); g.mouse.up(); time.sleep(1.3); print(i,n,a,'→',st(),flush=True); g.screenshot(path=f'{O}/{i}b.jpg',type='jpeg'); time.sleep(.8)
    g.keyboard.down('r'); time.sleep(2); g.screenshot(path=O+'/r.jpg',type='jpeg'); g.keyboard.up('r'); time.sleep(.5); print('倒流后',st()); g.keyboard.press('Backspace'); time.sleep(1); g.screenshot(path=O+'/z.jpg',type='jpeg'); print('重置后',st()); print('报错',log[:15]); b.close()
