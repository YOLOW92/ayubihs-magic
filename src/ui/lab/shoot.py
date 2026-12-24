# 在云上截界面的各种状态：shoot.py <打包目录> <输出目录>
import sys,os,http.server,threading,functools
from playwright.sync_api import sync_playwright
R,O=sys.argv[1:3]; os.makedirs(O,exist_ok=True)
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(H,directory=R)); threading.Thread(target=s.serve_forever,daemon=True).start()
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=True,args=['--no-sandbox']); g=b.new_page(viewport={'width':1920,'height':1080}); g.on('pageerror',lambda e:print('ERR',e)); g.on('console',lambda m:print(m.text))
    f=next(os.path.join(d,'index.html') for d,_,fs in os.walk(R) if 'index.html' in fs); g.goto(f'http://127.0.0.1:{s.server_address[1]}/{os.path.relpath(f,R)}'); g.wait_for_function('window.lab')
    J=lambda c,w=700:(g.evaluate('()=>{const{fake,ctx,ui,boot,tick}=window.lab;'+c+'}'),g.wait_for_timeout(w)); S=lambda n:g.screenshot(path=f'{O}/{n}.jpg',type='jpeg',quality=92)
    J("boot.stage('city')",1500); S('load'); J("boot.ready();void boot.click(()=>{})",1500); S('start')
    J("boot.gone();ui.begin(false);tick(3);fake.cur='gravity';fake.cd.blast=.6;tick(2)",1000); S('hud'); J("fake.hold=true;fake.charge=.64;fake.energy=.4;tick(400)",900); S('hold')
    J("fake.hold=false;fake.energy=1;ctx.time.rewinding=true;tick(3)"); S('rewind'); J("ctx.time.rewinding=false;tick(2);ctx.input.inject({key:'Tab',down:true});tick(1)"); S('panel')
    J("ctx.input.inject({key:'Tab',down:false});ctx.input.inject({key:'Tab',down:true});tick(1);ui.pause()"); S('pause')
    J("boot.fail('显卡重置了画面','多半是显卡驱动重启、电脑刚睡醒，或者显存不够了。重新载入就好，这一局从头来。')"); S('fail'); b.close()
