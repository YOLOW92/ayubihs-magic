#!/usr/bin/env python3
"""画面一不一样：same.py <打包目录>（软件显卡真画，不排测试显卡）。从第一帧起就用步进，每种画法走同样多帧，在同一机位存图逐像素比。
main 跑两遍，两遍之间的差就是游戏自己的随机和物理线程的出入；gl 和 main 的差不该比它大"""
import sys,os,json,io
out=os.environ.get('OUT','same'); sys.argv=[sys.argv[0],sys.argv[1],out,'spec.json']; src=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'bench.py')).read(); exec(src[:src.index('res=[]\nwith sync')])
from PIL import Image,ImageChops
STILL="(()=>{let g;Object.defineProperty(window,'__game',{get:()=>g,set:v=>{g=v;v.stepMode(true)},configurable:true})})()"
STEP="async n=>{const c=__game.ctx.render.renderer.getContext();if('patience' in c)c.patience=6e5;for(let i=0;i<n;i++){await __game.step(1);await new Promise(r=>setTimeout(r,0))}}"
W,Hh=spec.get('size',[640,360]); R={}; Q=spec.get('query','test=1&cold=1&seed=7&q=high')
with sync_playwright() as p:
    for tag,mode in (('main1','main'),('gl','gl'),('main2','main')):
        b=p.chromium.launch(executable_path=EXE,headless=True,ignore_default_args=['--disable-gpu'],args=['--no-sandbox','--ignore-gpu-blocklist','--enable-gpu','--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio']); g=b.new_page(viewport={'width':W,'height':Hh}); g.set_default_timeout(600000); g.add_init_script(STILL); err=[]; g.on('console',lambda m:err.append(m.text[:200]) if m.type=='error' else None)
        g.goto(U+Q+f'&draw={mode}',wait_until='commit'); g.wait_for_function('window.__game&&window.__game.ready',timeout=600000); g.add_style_tag(content='#ui{display:none}')
        g.evaluate("()=>{__game.cam={pos:[-15.6,2.6,-12.4],look:[-36,6.5,-30],fov:60}}"); g.evaluate(STEP,24); g.wait_for_timeout(6000); g.screenshot(path=f'{out}/{tag}-a.png')
        # 再塌一栋楼、带火：碎块、烟、贴花、按行更新的贴图都走到
        g.evaluate("()=>{const d=__game.ctx.destruction;for(let k=0;k<3;k++)d.damage({shape:'capsule',pos:[-44.8,1.2,-30.2-k*3],to:[-26.8,1.2,-30.2-k*3],radius:3.2,amount:6,kind:'quake',impulse:2});__game.key('Digit1',true)}"); g.evaluate(STEP,3); g.evaluate("()=>{__game.key('Digit1',false);__game.mouse('left',true)}"); g.evaluate(STEP,3); g.evaluate("()=>__game.mouse('left',false)"); g.evaluate(STEP,60); g.wait_for_timeout(8000); g.screenshot(path=f'{out}/{tag}-b.png')
        print(tag,'帧',g.evaluate('__game.ctx.time.frame'),'GL错误',g.evaluate("(()=>{const c=__game.ctx.render.renderer.getContext(),o=[];for(let i=0;i<4;i++){const e=c.getError();if(!e)break;o.push(e)}return o})()"),err[:3],flush=True); b.close()
def diff(a,b):
    d=ImageChops.difference(Image.open(f'{out}/{a}.png').convert('RGB'),Image.open(f'{out}/{b}.png').convert('RGB')); v=[max(x) for x in d.getdata()]; return {'平均差':round(sum(v)/len(v),3),'最大差':max(v),'差超过8的像素%':round(100*sum(x>8 for x in v)/len(v),2)}
for s in 'ab': R[{'a':'静止','b':'塌楼加爆炎'}[s]]={'main 两遍之间':diff(f'main1-{s}',f'main2-{s}'),'gl 对 main':diff(f'main1-{s}',f'gl-{s}'),'gl 对另一遍 main':diff(f'main2-{s}',f'gl-{s}')}
json.dump(R,open(f'{out}/same.json','w'),ensure_ascii=False,indent=1); print(json.dumps(R,ensure_ascii=False,indent=1))
