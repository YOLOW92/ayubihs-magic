#!/usr/bin/env python3
"""打包冒烟：用 serve.py 起 release，真显卡的无头 Chrome 像真人一样走一遍（真鼠标真键盘，不走 __game 注入）。由 tools/release.sh 在云机器上调用。
用法：smoke.py <目录> <输出目录> [只跑哪几段，逗号隔开：main,rules,game,cold,soft,nogl,lost]。soft（软件渲染提示）要在没有显卡的机器上跑，有显卡的机器强开不出软件渲染"""
import sys,os,json,time,subprocess,fcntl,re
from playwright.sync_api import sync_playwright
app,out=sys.argv[1:3]; only=set((sys.argv[3] if len(sys.argv)>3 else 'main,rules,game,nogl,lost').split(',')); os.makedirs(out,exist_ok=True); here=os.path.dirname(os.path.abspath(__file__))
slots=[open(f'/tmp/gpu{i}.lock','a') for i in (0,1)]
def grab(f,nb=True):
    try: fcntl.flock(f,fcntl.LOCK_EX|(fcntl.LOCK_NB if nb else 0)); return True
    except BlockingIOError: return False
q=open('/tmp/gpuq.lock','a'); grab(q,False)  # 和 runner.py 一个队
while not (grab(slots[0]) or grab(slots[1])): time.sleep(.1)
fcntl.flock(q,fcntl.LOCK_UN)
srv=subprocess.Popen([sys.executable,'-I',f'{here}/serve.py',app,'--no-open','--port','8400'],stdout=subprocess.PIPE,text=True); url=re.search(r'http://\S+',srv.stdout.readline()).group(0)
GPU=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu','--use-gl=angle','--use-angle=gl-egl','--mute-audio']; SOFT=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']; NOGL=['--no-sandbox','--disable-gpu','--disable-3d-apis']
res={'checks':[],'console':[],'t':{}}; bad=0
def ok(name,cond,info=''):
    global bad; bad+=not cond; res['checks'].append([bool(cond),name,str(info)]); print('通过' if cond else '不过',name,info,flush=True)
def page(p,args):
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=True,ignore_default_args=['--disable-gpu','--mute-audio'],args=args); c=b.new_context(viewport={'width':1920,'height':1080}); g=c.new_page()
    g.on('console',lambda m:res['console'].append(f'[{m.type}] {m.text[:300]}') if m.type in('error','warning') and len(res['console'])<200 else None); g.on('pageerror',lambda e:res['console'].append('[pageerror] '+str(e)[:400])); g.on('response',lambda r:res['console'].append(f'[http] {r.status} {r.url}') if r.status>=400 else None); return b,g
S="""(()=>{const g=__game,c=g.ctx,s=g.stats();return {lock:!!document.pointerLockElement,ui:s.ui['状态'],yaw:+c.player.yaw.toFixed(3),pitch:+c.player.pitch.toFixed(3),pos:c.player.pos.toArray().map(x=>+x.toFixed(2)),now:c.time.now,real:c.time.real,active:s.destruction.active,acts:s.spells.acts,cur:s.spells.current,audio:s.audio['状态'],scale:c.time.scale,rq:c.quality.scale,calls:s.gl.calls}})()"""
def shot(g,n,k='jpeg'): g.screenshot(path=f'{out}/{n}.'+('jpg' if k=='jpeg' else k),type=k,**({'quality':90} if k=='jpeg' else {}))
def main(p):
    b,g=page(p,GPU); st=lambda:g.evaluate(S); t0=time.time(); g.goto(url); g.wait_for_timeout(1500); shot(g,'load1'); n=0
    while not g.evaluate('!!(window.__game&&window.__game.ready)'):
        g.wait_for_timeout(1000); n+=1
        if n==14: shot(g,'load2')
        if time.time()-t0>240: ok('载入',False,'240 秒没好'); shot(g,'error'); return b.close()
    res['t']['load_s']=round(time.time()-t0,1); ok('载入 60 秒内',res['t']['load_s']<60,res['t']['load_s']); res['t']['stages']=g.evaluate("localStorage.getItem('shibuya.load.1')"); g.wait_for_timeout(1800); shot(g,'start')
    a=st(); ok('点之前没锁鼠标、没出界面',not a['lock'] and a['ui']=='未开始',a); g.mouse.click(960,540); g.wait_for_timeout(1500); a=st(); ok('点一下锁住鼠标',a['lock'],a); ok('声音解锁',a['audio']=='running',a['audio']); shot(g,'spawn0'); g.keyboard.press('h'); g.wait_for_timeout(400); shot(g,'spawn','png'); g.keyboard.press('h')
    hit=g.evaluate("(()=>{const h=__game.ctx.player.aim(140).hit;return h&&{kind:h.kind,id:h.id,d:h.distance,mat:h.mat}})()"); ok('准星落在可拆的楼上',hit and hit['kind']=='piece',hit)
    g.evaluate("(()=>{const d=window.__ft=[];let p=0;const f=t=>{if(p)d.push(t-p);p=t;requestAnimationFrame(f)};requestAnimationFrame(f)})()"); F=lambda n:res['t'].__setitem__(n,g.evaluate("(()=>{const d=window.__ft.splice(0).sort((a,b)=>a-b),n=d.length;return {frames:n,avg:+(d.reduce((a,b)=>a+b,0)/n).toFixed(1),p99:+d[Math.floor(n*.99)].toFixed(1),max:+d[n-1].toFixed(1),over33:d.filter(x=>x>34).length}})()"))
    g.wait_for_timeout(3000); F('idle'); g.mouse.down(); g.wait_for_timeout(90); g.mouse.up(); g.wait_for_timeout(3500); F('first_shot'); g.keyboard.press('Backspace'); g.wait_for_timeout(800)
    g.mouse.down(); g.wait_for_timeout(90); g.mouse.up(); g.wait_for_timeout(700); shot(g,'cast1'); g.wait_for_timeout(1500); a=st(); ok('左键放出法术',a['acts']>0,a); shot(g,'cast2')
    y=a['yaw']; g.mouse.move(1100,540,steps=8); g.wait_for_timeout(300); a=st(); ok('转视角',abs(a['yaw']-y)>.05,[y,a['yaw']]); g.mouse.move(960,540,steps=8); q=a['pos']; g.keyboard.down('w'); g.wait_for_timeout(1300); g.keyboard.up('w'); a=st(); ok('走路',abs(a['pos'][0]-q[0])+abs(a['pos'][2]-q[2])>1,[q,a['pos']])
    names=[]
    for k in '123456789': g.keyboard.press(k); g.wait_for_timeout(120); names.append(st()['cur'])
    res['spells']=names; g.wait_for_timeout(200); shot(g,'bar'); g.keyboard.press('1'); g.keyboard.down('e'); g.wait_for_timeout(1500); shot(g,'fly'); g.keyboard.up('e'); g.wait_for_timeout(900)
    n=st()['now']; g.keyboard.down('r'); g.wait_for_timeout(1300); shot(g,'rewind'); g.keyboard.up('r'); a=st(); ok('倒流',a['now']<n-1,[n,a['now']]); g.wait_for_timeout(300); g.keyboard.press('Backspace'); g.wait_for_timeout(600); a=st(); ok('重置',a['acts']==0,a)
    g.evaluate("Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))"); g.wait_for_timeout(400); a=st(); g.evaluate("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))"); g.wait_for_timeout(500); c=st(); ok('切到后台自动暂停，回来还停着',a['ui']=='暂停' and c['now']==a['now'] and c['audio']=='suspended',[a['now'],c['now'],c['audio']]); g.locator('.pause .go').click(); g.wait_for_timeout(1700); a=st(); ok('从后台回来点继续',a['lock'] and a['audio']=='running',a)
    g.keyboard.press('Tab'); g.wait_for_timeout(700); a=st(); ok('Tab 开面板并放开鼠标',a['ui']=='调节' and not a['lock'],a); shot(g,'panel'); r=g.locator('.panel .knob',has_text='时间流速').locator('input').bounding_box(); g.mouse.click(r['x']+r['width']*.2,r['y']+r['height']/2); g.wait_for_timeout(900); a=st(); ok('慢动作拖杆立即生效',a['scale']<.35,a['scale'])
    g.locator('.panel .seg button',has_text='低').click(); g.wait_for_timeout(500); a=st(); ok('画质立即生效',a['rq']<.7,a['rq']); g.locator('.panel .check').click(); g.locator('.panel footer button').click(); g.locator('.panel .seg button',has_text=__import__('re').compile('^高$')).click(); g.wait_for_timeout(700); a=st(); ok('恢复默认、画质切回高',a['scale']>.9 and a['rq']>.85,a); g.locator('.panel .seg button',has_text='自动').click(); g.wait_for_timeout(200); ok('设置存下来',g.evaluate("JSON.parse(localStorage.getItem('shibuya.settings.1')).fps"),''); shot(g,'panel2')
    g.keyboard.press('Tab'); g.wait_for_timeout(700); a=st(); ok('Tab 关面板并锁回鼠标',a['lock'] and a['ui']=='玩',a); g.evaluate('document.exitPointerLock()'); g.wait_for_timeout(500); a=st(); g.wait_for_timeout(700); c=st(); ok('放开鼠标就暂停、时间停住',a['ui']=='暂停' and c['now']==a['now'],[a['now'],c['now']]); shot(g,'pause'); g.set_viewport_size({'width':1280,'height':900}); g.wait_for_timeout(500); shot(g,'pause_small'); g.set_viewport_size({'width':1920,'height':1080}); g.wait_for_timeout(300)
    g.locator('.pause .go').click(); g.wait_for_timeout(1700); a=st(); ok('点继续接着玩',a['lock'] and a['ui']=='玩' and a['now']>c['now'],a)
    if 'lost' in only: g.evaluate("(()=>{const c=document.querySelector('#app canvas'),x=c.getContext('webgl2').getExtension('WEBGL_lose_context');x.loseContext()})()"); g.wait_for_timeout(1200); ok('丢失上下文有提示','显卡重置' in g.inner_text('#boot'),g.inner_text('#boot')[:60]); shot(g,'lost')
    b.close()
def game(p):  # 整局：点击进入 → 九个法术各放一遍 → 塌楼 → 倒流 5 秒 → 重置 → 开关面板 → 重置后还能接着玩
    b,g=page(p,GPU); t0=time.time(); g.goto(url); g.wait_for_function('window.__game&&window.__game.ready',timeout=240000); res['t']['game_load_s']=round(time.time()-t0,1); g.wait_for_timeout(1500); shot(g,'g0_title'); st=lambda:g.evaluate(S)
    g.evaluate("(()=>{const n=window.__ev={},c=__game.ctx;for(const k of ['explosion','fracture','glass','collapse','freeze','lightning','quake','blackout','ignite','impact'])c.bus.on(k,e=>{n[k]=(n[k]||0)+1;if(k==='collapse'&&e.size[1]>3.7)(n.big=n.big||[]).push([e.building,+e.size[1].toFixed(1),Math.round(e.mass)])});const d=window.__ft=[];let p=0;const f=t=>{if(p)d.push(t-p);p=t;requestAnimationFrame(f)};requestAnimationFrame(f)})()")
    ev=lambda:g.evaluate('JSON.parse(JSON.stringify(window.__ev))'); F=lambda n:res['t'].__setitem__('g_'+n,g.evaluate("(()=>{const d=window.__ft.splice(0).sort((a,b)=>a-b),n=d.length;return {frames:n,avg:+(d.reduce((a,b)=>a+b,0)/n).toFixed(1),p99:+d[Math.floor(n*.99)].toFixed(1),max:+d[n-1].toFixed(1),over33:d.filter(x=>x>34).length}})()"))
    D=lambda:g.evaluate("(()=>{const d=__game.stats().destruction,o={};for(const k in d)if(['active','heaps','grit','depth_s','settled','error'].includes(k))o[k]=d[k];return o})()")
    g.mouse.click(960,540); g.wait_for_timeout(1800); a=st(); ok('整局：点击进入',a['lock'] and a['ui']=='玩',a); shot(g,'g0_play'); F('open')
    for i,(n,h) in enumerate([('blast',.15),('quake',.15),('gravity',2.2),('lightning',.15),('wind',2.6),('frost',.5),('firestorm',3.2),('shatter',.6),('meteor',.6)],1):
        e0=ev(); g.keyboard.press(str(i)); g.wait_for_timeout(250); cur=st()['cur']; g.mouse.down(); g.wait_for_timeout(int(h*1000)); mid=st(); shot(g,f'g{i}_{n}_a'); g.mouse.up(); g.wait_for_timeout(1100); shot(g,f'g{i}_{n}_b'); g.wait_for_timeout(1900); shot(g,f'g{i}_{n}_c'); e1=ev(); F(n)
        d={k:e1[k]-e0.get(k,0) for k in e1 if k!='big' and e1[k]!=e0.get(k,0)}; ok(f'整局：{i} {n}',cur==n and (mid['acts']>0 or st()['acts']>0) and bool(d),d)
    g.keyboard.press('2'); k=0
    while not ev().get('big') and k<6: g.mouse.down(); g.wait_for_timeout(150); g.mouse.up(); g.wait_for_timeout(3500); k+=1
    ok('整局：塌一栋楼',ev().get('big'),[k,ev().get('big')]); shot(g,'g10_ruin'); before=D(); n=st()['now']; F('collapse')
    g.keyboard.down('r'); g.wait_for_timeout(2500); shot(g,'g11_rewind_a'); g.wait_for_timeout(2500); shot(g,'g11_rewind_b'); g.keyboard.up('r'); a=st(); F('rewind'); ok('整局：按住 R 五秒',a['now']<n-4,[n,a['now'],before,D()]); g.wait_for_timeout(1500); c=st(); ok('整局：松开 R 时间接着走',c['now']>a['now']+.5,[a['now'],c['now']]); shot(g,'g12_after_rewind')
    g.keyboard.press('Backspace'); g.wait_for_timeout(1500); a=st(); ok('整局：重置',a['acts']==0,[a,D()]); shot(g,'g13_reset')
    g.keyboard.press('Tab'); g.wait_for_timeout(700); a=st(); ok('整局：开面板',a['ui']=='调节' and not a['lock'],a['ui']); shot(g,'g14_panel'); g.wait_for_timeout(900); g.keyboard.press('Tab'); g.wait_for_timeout(1700); a=st(); ok('整局：关面板',a['ui']=='玩' and a['lock'],a['ui'])
    e0=ev(); g.keyboard.press('1'); g.wait_for_timeout(200); g.mouse.down(); g.wait_for_timeout(150); g.mouse.up(); g.wait_for_timeout(2500); ok('整局：重置后还能接着打',ev().get('explosion',0)>e0.get('explosion',0),''); shot(g,'g15_again'); 
    def clean(): g.keyboard.press('Backspace'); g.wait_for_timeout(1300)
    def click(): g.mouse.down(); g.wait_for_timeout(120); g.mouse.up()
    clean(); e0=ev(); g.keyboard.press('4'); g.wait_for_timeout(200); click()  # 干净街面上单看落雷和引力
    g.wait_for_function("n=>(window.__ev.lightning||0)>n",arg=e0.get('lightning',0),timeout=5000); shot(g,'g16_bolt'); g.wait_for_timeout(2500); clean(); g.keyboard.press('3'); g.wait_for_timeout(200); g.mouse.down(); g.wait_for_timeout(2600); shot(g,'g17_gravity'); g.mouse.up(); g.wait_for_timeout(500); shot(g,'g17_throw'); g.wait_for_timeout(1500)
    clean(); up=lambda:g.evaluate("(()=>{const l=__game.ctx.player.aim(140).hit;return l&&{kind:l.kind,d:+l.distance.toFixed(1)}})()"); u0=up(); big=len(ev().get('big',[])); g.keyboard.press('2'); g.wait_for_timeout(200); k=0  # 塌一栋再倒回去，看它立起来
    while len(ev().get('big',[]))<=big and k<5: click(); g.wait_for_timeout(3500); k+=1
    g.wait_for_timeout(2500); shot(g,'g18_fallen'); u1=up(); n=st()['now']; g.keyboard.down('r'); g.wait_for_timeout(1000); shot(g,'g19_back_a'); g.wait_for_timeout(1200); shot(g,'g19_back_b'); g.wait_for_timeout(2800); g.keyboard.up('r'); g.wait_for_timeout(900); shot(g,'g20_stood'); u2=up()
    ok('整局：塌了的楼倒流后立回来',len(ev().get('big',[]))>big and u2 and u0 and abs(u2['d']-u0['d'])<1.5 and u2['kind']=='piece',[k,n,st()['now'],u0,u1,u2])
    d=g.evaluate('__game.stats().destruction.error||""'); ok('整局：物理没报错',not d,d); b.close()
def rules(p):  # 第一轮审查抓到过的几样，别再坏回去
    b,g=page(p,GPU); g.goto(url); g.wait_for_function('window.__game&&window.__game.ready',timeout=240000); g.wait_for_timeout(1500); st=lambda:g.evaluate(S); g.mouse.click(960,540); g.wait_for_timeout(1800)
    g.evaluate("(()=>{const L=window.__ev=[];for(const k of ['spell','rewind','explosion'])__game.ctx.bus.on(k,e=>L.push([k,k==='spell'?e.id+':'+e.phase:k==='rewind'?e.active:e.strength]))})()"); ev=lambda:g.evaluate('window.__ev.splice(0)'); pose=lambda:g.evaluate('__game.stats().player.pose'); w=g.wait_for_timeout; M=g.mouse; K=g.keyboard
    for _ in range(14): M.down(); w(40); M.up(); w(150)
    w(1200); n=sum(1 for e in ev() if e==['spell','blast:release']); ok('狂点爆炎 14 下，出手 8 发以上',n>=8,n)
    K.down('r'); w(9000); a=st()['now']; w(3000); c=st()['now']; K.up('r'); w(400); r=[e for e in ev() if e[0]=='rewind']; ok('按住 R 到头停住，倒流事件只有两次',a==c and len(r)==2,[a,c,len(r)])
    o={}
    for k,h in (('1',900),('3',1200),('5',1200),('7',1200),('9',1200)): K.press(k); w(200); M.down(); w(h); K.press('Backspace'); w(500); o[k]=pose(); M.up(); w(900)
    ok('蓄力途中重置，手放下来',set(o.values())=={'idle'},o); K.press('1'); w(200); ev(); M.down(); w(900); g.evaluate("window.dispatchEvent(new Event('blur'))"); w(600); M.up(); e1=ev(); ok('蓄力时失焦不出手',['spell','blast:release'] not in e1 and not any(x[0]=='explosion' for x in e1),e1)
    K.press('3'); w(200); M.down(); w(1400); g.evaluate('document.exitPointerLock()'); w(700); M.up(); g.locator('.pause .go').click(); w(1800); e2=ev(); ok('按住引力时暂停再继续，不砸出去',['spell','gravity:release'] not in e2,e2)
    K.press('Tab'); w(700); q=st()['cur']; x=g.locator('.panel .body').bounding_box(); M.move(x['x']+100,x['y']+300); M.wheel(0,300); w(300); M.wheel(0,300); w(300); ok('面板里滚轮不换法术',st()['cur']==q,[q,st()['cur']]); b.close()
def cold(p):  # 第二次打开：素材走缓存
    b,g=page(p,GPU); g.goto(url); g.wait_for_function('window.__game&&window.__game.ready',timeout=240000); t=time.time(); g.reload(); g.wait_for_function('window.__game&&window.__game.ready',timeout=240000); res['t']['reload_s']=round(time.time()-t,1); b.close()
with sync_playwright() as p:
    for n,args,want in (('nogl',NOGL,'打不开三维画面'),('soft',SOFT,'没有用上显卡')):
        if n not in only: continue
        b,g=page(p,args); g.goto(url); g.wait_for_timeout(2500); t=g.inner_text('#boot'); res[n+'_gl']=g.evaluate("(()=>{const x=document.createElement('canvas').getContext('webgl2');if(!x)return 'none';const d=x.getExtension('WEBGL_debug_renderer_info');return d?x.getParameter(d.UNMASKED_RENDERER_WEBGL):x.getParameter(x.RENDERER)})()"); ok({'nogl':'没有 WebGL2 有提示','soft':'软件渲染有提示'}[n],want in t,t[:60].replace('\n',' ')+' | '+res[n+'_gl']); shot(g,n); b.close()
    for n,f in (('main',main),('rules',rules),('game',game),('cold',cold)):
        if n in only:
            try: f(p)
            except Exception as e: ok(n+' 走完',False,str(e)[:500])
srv.terminate(); subprocess.run(f'cd {out}; [ -f spawn.png ] && convert spawn.png -resize 1920x -quality 82 cover.webp',shell=True)
json.dump(res,open(f'{out}/result.json','w'),ensure_ascii=False,indent=1); print(json.dumps({k:res[k] for k in('t','console')},ensure_ascii=False)[:3000]); sys.exit(1 if bad else 0)
