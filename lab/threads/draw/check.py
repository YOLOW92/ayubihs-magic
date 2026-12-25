#!/usr/bin/env python3
"""真按键真鼠标走一遍，外加两种退路（软件显卡就行，不排测试显卡）：check.py <打包目录>。由 check.sh 调用
每种画法：点击开始 → 鼠标锁上 → 动鼠标视角要转 → 按 W 要走 → 退出锁定要弹暂停页 → 点继续要回来 → 主动弄丢显卡要出提示。再去掉隔离头，gl 要自己退回老路"""
import sys,os,json,time
sys.argv=[sys.argv[0],sys.argv[1],'/tmp/mc-draw-check','spec.json']; src=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'bench.py')).read(); exec(src[:src.index('res=[]\nwith sync')])
bad=0
def ok(m,n,c,i=''):
    global bad; bad+=not c; print('通过' if c else '不过',m,n,i,flush=True)
with sync_playwright() as p:
    for mode,iso in [x for x in (('main',True),('gl',True),('world',True),('gl',False)) if not os.environ.get('ONLY') or f'{x[0]}{int(x[1])}' in os.environ['ONLY']]:
        spec['iso']=iso; tag=mode+('' if iso else '（没有隔离头）'); b=p.chromium.launch(executable_path=EXE,headless=True,ignore_default_args=['--disable-gpu'],args=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu','--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio'])
        g=b.new_page(viewport={'width':480,'height':270}); errs=[]; g.on('pageerror',lambda e:errs.append(str(e)[:200])); g.on('console',lambda m:errs.append(m.text[:200]) if m.type=='error' and '声音' not in m.text else None)
        g.goto(U+f'test=1&intro=1&seed=7&q=low&nop=1&draw={mode}',wait_until='commit')
        try:
            g.wait_for_function("document.querySelector('.say').textContent==='点击开始'",timeout=200000); w=next(x for x in g.workers if 'world.worker' in x.url) if mode=='world' else g
            st=lambda: w.evaluate("()=>{const P=__game.ctx.player,g=__game.ctx.render.renderer.getContext();return {yaw:P.yaw,x:P.pos.x,z:P.pos.z,gl:g.constructor.name}}"); g.mouse.click(240,130); g.wait_for_timeout(3000); ok(tag,'鼠标锁上',g.evaluate('!!document.pointerLockElement')); s0=st()
            for i in range(12): g.mouse.move(240+i*8,130); g.wait_for_timeout(30)
            g.wait_for_timeout(300); s1=st(); ok(tag,'视角转了',abs(s1['yaw']-s0['yaw'])>.02,round(s1['yaw']-s0['yaw'],3)); g.keyboard.down('w'); g.wait_for_timeout(1500); g.keyboard.up('w'); s2=st(); d=((s2['x']-s1['x'])**2+(s2['z']-s1['z'])**2)**.5; ok(tag,'走了',d>.5,round(d,2)); ok(tag,'上下文',s2['gl']==('GLThread' if mode=='gl' and iso else 'WebGL2RenderingContext'),s2['gl'])
            g.evaluate('document.exitPointerLock()'); g.wait_for_timeout(800); ok(tag,'暂停页',g.evaluate("!!document.querySelector('.pause.on')")); g.wait_for_timeout(1300); g.click('.pause .go'); g.wait_for_timeout(1500); ok(tag,'继续',g.evaluate("!document.querySelector('.pause.on')&&!!document.pointerLockElement"))
            g.keyboard.press('Tab'); g.wait_for_timeout(600); ok(tag,'调节面板',g.evaluate("document.querySelectorAll('.panel.on .knob').length")>5,g.evaluate("document.querySelectorAll('.panel.on .knob').length")); ok(tag,'没有报错',not errs,errs[:3])
            g.keyboard.press('Tab'); g.set_viewport_size({'width':640,'height':360}); g.wait_for_timeout(1500); f=w.evaluate("()=>{const G=__game,c=G.ctx.render.renderer.domElement,q=G.ctx.quality;q.auto=false;q.scale=.68;return [c.width,c.height,G.ctx.time.frame]}"); g.wait_for_timeout(1200); f2=w.evaluate("()=>{const q=__game.ctx.quality;q.scale=.9;return __game.ctx.time.frame}"); g.wait_for_timeout(800); ok(tag,'改窗口、换分辨率档还在画',f[:2]==[640,360] and f2>f[2]+5 and not errs,[f,f2,errs[:2]])
            w.evaluate("()=>{__game.ctx.render.renderer.getContext().getExtension('WEBGL_lose_context').loseContext()}"); g.wait_for_timeout(2500); t=g.evaluate("document.querySelector('.card h1').textContent"); ok(tag,'显卡重置有提示','显卡' in t,t)
        except Exception as e: ok(tag,'跑完',False,str(e)[:300]+str(errs[:3]))
        b.close()
print('全过' if not bad else f'{bad} 条不过'); sys.exit(bad>0)
