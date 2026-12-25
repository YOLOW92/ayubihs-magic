# 真 Chrome（软件渲染）里走一遍配乐：真点击、真按键。python3 music_test.py <dist> <public> <原始 wav 目录>
import http.server,functools,threading,time,json,sys,os,wave
import numpy as np
from playwright.sync_api import sync_playwright
D,P,W=sys.argv[1:4]; reqs=[]
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
    def translate_path(self,q):
        f=super().translate_path(q); alt=P+f[len(os.path.abspath(D)):]; return f if os.path.exists(f) else alt
H.extensions_map.update({'.js':'text/javascript','.wasm':'application/wasm','.json':'application/json'})
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(H,directory=os.path.abspath(D))); threading.Thread(target=s.serve_forever,daemon=True).start()
log=[]; M='__game.ctx.audio.lab.music'; bad=0
def ok(n,c,x=''):
    global bad; bad+=0 if c else 1; print(('过 ' if c else '不过 ')+n,x,flush=True)
def rd(p):
    w=wave.open(p); a=np.frombuffer(w.readframes(w.getnframes()),np.uint8).reshape(-1,3); a=(a[:,0].astype(np.int32)<<8|a[:,1].astype(np.int32)<<16|a[:,2].astype(np.int32)<<24)/2**31; return a.reshape(-1,2)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=True,args=['--no-sandbox','--ignore-gpu-blocklist','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio'])
    def page(q):
        g=b.new_page(viewport={'width':256,'height':144}); g.on('console',lambda c:log.append(f'[{c.type}] '+c.text[:300]) if c.type in('error','warning') else None); g.on('pageerror',lambda e:log.append('PAGEERR '+str(e)[:400])); g.on('response',lambda r:log.append(f'http {r.status} {r.url}') if r.status>=400 else None); g.on('request',lambda r:reqs.append(r.url) if '/music/' in r.url else None)
        reqs.clear(); g.goto(f'http://127.0.0.1:{s.server_address[1]}/index.html?test=1&intro=1&cold=1&q=low&dummies=0&station=0'+q); g.wait_for_function('window.__game&&window.__game.ready',timeout=300000); return g
    I=lambda g:g.evaluate(M+'.info')
    def until(g,js,t=40): 
        try: g.wait_for_function(js,timeout=t*1000); return True
        except Exception: return False
    t0=time.time(); g=page(''); ok('进游戏前没拉配乐',not reqs,len(reqs)); print('载入',round(time.time()-t0,1)); time.sleep(1)
    g.mouse.click(128,72); t1=time.time(); ok('平时层放起来',until(g,M+'.info.playing',60),round(time.time()-t1,1)); g.evaluate('''()=>{const m=__game.ctx.audio.lab.music,a=m.tap().context.createAnalyser();a.fftSize=8192;m.tap().connect(a);const f=new Float32Array(8192);window.__rms=()=>{a.getFloatTimeDomainData(f);let s=0;for(const x of f)s+=x*x;return +(10*Math.log10(s/8192+1e-12)).toFixed(1)};window.__log=(ms)=>new Promise(r=>{const o=[],e=performance.now()+ms,k=()=>{const i=m.info;o.push([+(m.tap().context.currentTime).toFixed(2),i.bar,i.rate,i.fight?1:0,i.w,i.duck,__rms(),i.heat]);performance.now()<e?setTimeout(k,120):r(o)};k()})}''')
    ok('全部到齐',until(g,f'(()=>{{const h={M}.info.has;return h.calm&&h.battle&&h.calmR&&h.battleR}})()',90),round(time.time()-t1,1)); print(I(g)); time.sleep(1.5); x=g.evaluate('__rms()'); ok('有声',x>-60,x)
    for l,f in(('calm','calm'),('battle','battle_full')):  # 对齐：和原始 wav 比
        a=rd(f'{W}/dusk/{f}.wav'); L=len(a); r=[]
        for at in(100000,512000-2048,512000*4-2048,L-4096-100,0):
            q=np.array(g.evaluate(f"at=>Array.from({M}.pcmOf('{l}').getChannelData(0).subarray(at,at+4096))",at)); c=[(np.corrcoef(q,a[(np.arange(at,at+4096)+k)%L,0])[0,1],k) for k in range(-400,401)]; r.append((round(max(c)[0],3),max(c)[1]))
        ok('拼好的整条和原稿对得上 '+l,all(k==0 and c>.9 for c,k in r),r)
    print('平时',I(g))
    g.evaluate("(async()=>{for(let i=0;i<3;i++){__game.ctx.bus.emit('explosion',{pos:[0,1,-10],radius:6,strength:1.2});await new Promise(r=>setTimeout(r,250))}})()"); o=g.evaluate('__log(6500)'); 
    for r in o[::4]: print('  打',r)
    ok('大爆炸时让一让',min(r[5] for r in o)<.75); ok('战斗层进来了',o[-1][3]==1 and o[-1][4]>.95,o[-1]); f=[r for r in o if .05<r[4]<.95]; print('  淡入时在第几小节',[r[1] for r in f][:4],[r[1] for r in o if r[4]>.95][:1])
    ok('静下来退回',until(g,'!'+M+'.info.fight&&'+M+'.info.w<.05',40),I(g))
    g.evaluate("__game.ctx.bus.emit('explosion',{pos:[0,1,-10],radius:6,strength:3})"); time.sleep(4); b0=I(g); g.keyboard.down('r'); o=g.evaluate('__log(2600)'); g.keyboard.up('r')
    for r in o[::3]: print('  倒',r)
    b1=I(g); ok('倒着放',any(r[2]<-.5 for r in o) and b1['bar']<b0['bar'],(b0['bar'],b1['bar'])); ok('倒放有声',max(r[6] for r in o[8:])>-60); o=g.evaluate('__log(1500)')
    for r in o[::3]: print('  松',r)
    ok('松手接回去',o[-1][2]==1 and o[-1][1]>o[0][1]-.01 and abs(o[0][1]-b1['bar'])<1.2 and o[-1][6]>-60)
    for i in range(3): g.keyboard.down('r'); time.sleep(.15); g.keyboard.up('r'); time.sleep(.1)
    time.sleep(1); print('连点三下 R',I(g))
    g.evaluate("document.exitPointerLock();document.dispatchEvent(new Event('x'))"); g.keyboard.press('Escape'); time.sleep(.6); u='__game.stats().ui.状态+\" \"+__game.stats().audio.状态+\" \"+'+M+'.tap().context.currentTime'; a1=g.evaluate(u); i1=I(g)['bar']; time.sleep(1.5); a2=g.evaluate(u); ok('暂停停住',a1==a2 and 'suspended' in a1,a1); g.keyboard.press('Enter'); time.sleep(1.5); a3=g.evaluate(u); ok('恢复接着放','running' in a3 and 0<=I(g)['bar']-i1<1.5,(a3,i1,I(g)['bar']))
    g.keyboard.press('Tab'); time.sleep(.5); print('面板按钮',g.evaluate("[...document.querySelectorAll('.panel .knob .seg button')].map(x=>x.textContent+(x.classList.contains('on')?'*':''))")); g.screenshot(path='panel.jpg',type='jpeg')
    for n,k in(('风暴','storm'),('玻璃','glass')):
        t2=time.time(); g.evaluate("n=>[...document.querySelectorAll('.panel .knob .seg button')].find(x=>x.textContent===n).click()",n); ok('换成'+n,until(g,f"{M}.info.song==='{k}'&&{M}.info.has.battleR",60),round(time.time()-t2,1)); time.sleep(1.2); print(I(g),g.evaluate('__rms()'))
        g.evaluate("(async()=>{for(let i=0;i<3;i++){__game.ctx.bus.emit('explosion',{pos:[0,1,-10],radius:6,strength:1.2});await new Promise(r=>setTimeout(r,250))}})()"); ok(n+' 战斗',until(g,M+'.info.w>.95',12),I(g)); g.evaluate("__game.ctx.time.rewinding"); 
    g.evaluate("[...document.querySelectorAll('.panel .knob .seg button')].find(x=>x.textContent==='关').click()"); time.sleep(1.5); ok('关掉',I(g)['song']=='off' and I(g)['mb']==0 and g.evaluate('__rms()')<-90,I(g)); print(g.evaluate('__game.stats().audio')); g.close()
    for q,k in(('&music=storm','storm'),('&music=off',None),('&music=0',None)):
        g=page(q); g.mouse.click(128,72); until(g,M+'.info.playing',40) if k else time.sleep(8); i=I(g); ok('网址 '+q,(i['song']==k) if k else (i['song']=='off' and not reqs),(i['song'],len(reqs))); g.close()
    b.close()
print('控制台',json.dumps(sorted(set(log)),ensure_ascii=False)[:3000]); print('不过的',bad)
