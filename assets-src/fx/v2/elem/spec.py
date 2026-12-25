"""元素那一路的场景：python3 spec.py <输出.json> <名字,名字…> ["&fx2=1"] [宽x高]。前后对比用同一份，只差后面那个参数"""
import json, sys
OUT, NAMES = sys.argv[1], sys.argv[2].split(','); X = sys.argv[3] if len(sys.argv) > 3 else ''; W, H = map(int, (sys.argv[4] if len(sys.argv) > 4 else '960x540').split('x'))
st = []
ev = lambda js: st.append({'eval': js})
adv = lambda n, d=2: ev(f'__adv({n},{min(n, d)}).then(()=>0)')
shot = lambda n: st.append({'shot': n})
def key(k): ev(f"__game.key('{k}',true)"); adv(2, 1); ev(f"__game.key('{k}',false)"); adv(2, 1)
def cam(p, l, f=60): ev('__game.cam=' + json.dumps(dict(pos=p, look=l, fov=f)) + ';0')
def nocam(): ev('__game.cam=null;0')
def reset(): key('Backspace'); adv(18, 4)
def warp(p, yaw, pitch): ev(f'__game.ctx.player.warp({json.dumps(p)},{yaw},{pitch});0'); adv(20, 6)
def frames(tag, times, t=0.):
    """从现在起（特效年龄 t）走到每个时刻拍一张"""
    for x in times: n = max(1, round((x - t) * 60)); adv(n, 3); t += n / 60; shot(f'{tag}_{x:05.2f}')
def tap(): ev("__game.mouse('left',true);0"); adv(3, 1); ev("__game.mouse('left',false);0")
def fire(js): ev('(()=>{const c=__game.ctx;' + js + ';return 0})()')

def bolt():  # 劈路面，十八米外；3 帧按下
    warp([0, 0, 14], 0, -.11); key('Digit4'); tap(); frames('bolt', [.2, .33, .35, .367, .383, .40, .433, .45, .5, .55, .6, .8, 1.1, 1.8, 3], 3 / 60); reset()
def boltfar():
    warp([0, 0, 14], 0, -.11); cam([-16, 2.2, 42], [2, 24, -8], 74); key('Digit4'); tap(); frames('boltf', [.2, .35, .367, .40, .45, .55, .8], 3 / 60); nocam(); reset()
def boltwall():
    key('Digit4'); tap(); frames('boltw', [.33, .35, .383, .433, .45, .55, .7, 1.1, 1.8], 3 / 60); reset()
def spark():
    cam([.8, 1.5, 4.6], [0, 1.1, 0], 55); fire("c.bus.emit('spark',{pos:[0,1.6,0],dir:[.3,.4,1],count:90})"); frames('spk', [.033, .083, .15, .25, .4, .6, .9, 1.4]); adv(90)
    cam([.8, 1.5, 7], [0, 2, 0], 55); fire("c.bus.emit('spark',{pos:[0,5,0],dir:[0,-1,0],count:70})"); frames('wire', [.1, .4, .8, 1.1, 1.4, 2]); nocam(); reset()
def glass():
    cam([1.8, 1.6, 8], [0, 3, 0], 62); fire("for(let k=0;k<3;k++)c.bus.emit('glass',{pos:[k*2.2-2.2,6,-1],normal:[0,0,1],area:4,vel:[0,0,1.5]})"); frames('gls', [.05, .2, .45, .75, 1, 1.15, 1.3, 1.6, 2.2, 3.5]); cam([1, 1.1, 3.4], [0, 0, .6], 50); adv(6, 6); shot('gls_near'); nocam(); reset()
def splash():
    cam([1, 1.4, 5], [0, .7, 0], 55); fire("c.fx.spawn('waterSplash',{pos:[0,0,0],radius:1.4,intensity:1})"); frames('spl', [.033, .083, .15, .25, .4, .6, .9]); adv(60)
    cam([.6, .9, 2.4], [0, .2, 0], 50); fire("c.fx.spawn('waterSplash',{pos:[0,0,0],radius:.35,intensity:.5})"); frames('foot', [.05, .1, .18, .3, .5]); adv(60); nocam(); reset()
def curtain():
    cam([-3, 1.7, 21], [0, 1.4, 0], 60); fire("c.bus.emit('explosion',{pos:[0,.6,0],radius:9,strength:1.2})"); frames('cur', [.033, .067, .1, .15, .2, .3, .45, .65, .9]); nocam(); reset()
def pipe():
    cam([-2, 1.8, 13], [0, 3, 0], 66); [(fire(f"c.fx.spawn('waterSplash',{{pos:[{.2*(i%2)},0,0],radius:{1.35-.1*i},intensity:{1.2-.1*i}}})"), adv(16, 1)) for i in range(9)]; frames('pipe', [2.5, 4, 8, 14, 17], 2.4); nocam(); reset()
def orbit():
    cam([-1, 1.8, 15], [0, 5, 0], 66); fire("c.fx.spawn('tornado',{pos:[0,0,4],radius:3.4,duration:9,intensity:0})"); frames('orb', [1, 2, 3, 3.1, 3.2, 3.3, 5]); nocam(); reset()
def paper():
    cam([.6, 1.6, 6], [0, 1.4, 0], 58); fire("c.fx.spawn('paper',{pos:[0,3.2,0],radius:3,intensity:2,vel:[0,1,0]});c.fx.spawn('paper',{pos:[1.6,3.4,1],radius:2,intensity:.8,burn:true})"); frames('pap', [.3, .8, 1.3, 1.8, 2.4, 3.2, 5]); cam([.4, .9, 2.6], [0, 0, .2], 50); adv(4, 4); shot('pap_near'); nocam(); reset()
def frostlab():  # 小试验台：车顶、路缘、墙
    cam([5.6, 2.2, 5], [7, 1.3, 1.5], 50); fire("c.bus.emit('freeze',{pos:[5.5,0,1.5],radius:7})"); frames('frl', [.4, 1, 2]); cam([3.2, .5, 3.2], [4, .12, 1.6], 45); adv(3, 3); shot('frl_kerb'); nocam(); reset()
    cam([1, 1.6, 0], [0, 1.6, -4], 55); fire("c.fx.spawn('frostSpread',{pos:[0,1.6,-4],dir:[0,0,1],radius:4,duration:8,intensity:.6,vel:[15,0,0]})"); frames('frl_w', [.6, 2]); nocam(); reset()
def birds(): birds1()
def birds1():
    ev("(()=>{const f=__game.ctx.render.scene.getObjectByName('fx2.flock');const h=f.geometry.getAttribute('p0');window.__b=[h.getX(0),h.getY(0),h.getZ(0)];const b=__b;__game.cam={pos:[b[0]+3.4,b[1]+1.2,b[2]+3.4],look:[b[0],b[1]+.2,b[2]],fov:50};return b})()"); adv(20, 6); shot('brd_sit'); ev("(()=>{const b=__b;__game.cam={pos:[b[0]*.4,1.7,b[2]*.4],look:[b[0],b[1]+3,b[2]],fov:66};__game.ctx.bus.emit('explosion',{pos:[b[0]*.5,30,b[2]*.5],radius:4,strength:.5});return 0})()"); frames('brd', [.5, .9, 1.4, 2, 3, 5, 9, 12]); nocam(); reset()
def wind():
    warp([0, 0, 14], 0, -.06); key('Digit5'); ev("__game.mouse('left',true);0"); adv(3, 1); frames('wind', [.4, .7, 1, 1.5, 2.2, 3, 3.1, 3.2, 3.3, 3.4], 3 / 60); ev("__game.mouse('left',false);0"); frames('windr', [.15, .5, 1.2]); reset()
def frost():
    warp([0, 0, 14], 0, -.16); key('Digit6'); tap(); frames('fro', [.2, .4, .6, .8, 1.1, 1.6, 3, 6], 3 / 60); cam([1.2, 1.3, 6], [.4, 0, 2], 55); adv(6, 6); shot('fro_near'); nocam(); reset()
    key('Digit6'); tap(); frames('frw', [.5, .8, 1.1, 1.6, 3], 3 / 60); reset()
def look():  # 软件渲染用的短版：每样两三张
    warp([0, 0, 14], 0, -.06); key('Digit5'); ev("__game.mouse('left',true);0"); adv(3, 1); frames('wind', [1.5, 3, 3.15], 3 / 60); ev("__game.mouse('left',false);0"); frames('windr', [.5]); reset()
    warp([0, 0, 14], 0, -.16); key('Digit6'); tap(); frames('fro', [.6, 1.6, 4], 3 / 60); cam([1.2, 1.3, 6], [.4, 0, 2], 55); adv(6, 6); shot('fro_near'); nocam(); reset()
    key('Digit6'); tap(); frames('frw', [1.6], 3 / 60); reset()
    cam([-3, 1.7, 13], [0, 1.4, 0], 60); fire("c.bus.emit('explosion',{pos:[0,.6,0],radius:9,strength:1.2})"); frames('cur', [.1, .2, .3]); nocam(); reset()
    cam([1.8, 1.6, 8], [0, 3, 0], 62); fire("for(let k=0;k<3;k++)c.bus.emit('glass',{pos:[k*2.2-2.2,6,-1],normal:[0,0,1],area:4,vel:[0,0,1.5]})"); frames('gls', [.75, 1.15]); nocam(); reset()
def wind2():  # 近一点看漏斗脚下
    warp([0, 0, 14], 0, -.09); key('Digit5'); ev("__game.mouse('left',true);0"); adv(120, 1); ev("(()=>{let p=null;__game.ctx.render.fxScene.traverse(o=>{if(o.name=='spell.funnel'&&o.visible)p=o.material.uniforms.uBase.value});__game.cam={pos:[p.x+2,1.8,p.z+17],look:[p.x,5,p.z],fov:62};return [p.x,p.y,p.z]})()"); adv(4, 4); shot('w2_a'); adv(6, 3); shot('w2_b'); adv(6, 3); shot('w2_c'); ev("__game.mouse('left',false);0"); nocam(); reset()
def close():  # 近看：纸、烧着的纸、墙上和路缘的霜、断管、屋顶上（干地）的风
    cam([1.4, 1.3, 3.2], [0, .9, 0], 50); fire("c.fx.spawn('paper',{pos:[-.9,1.6,0],radius:1.6,intensity:.9,vel:[-.8,0,0]});c.fx.spawn('paper',{pos:[-.6,2.2,.6],radius:1.2,intensity:.6,burn:true,vel:[-.8,0,0]})"); frames('pc', [.5, 1.2, 2.2, 3.4]); nocam(); reset()
    fire("const r=c.destruction.raycast(c.player.pos.clone().set(-26,5,-22),c.player.pos.clone().set(-.72,0,-.69).normalize(),60);window.__w=r&&{p:[r.point.x,r.point.y,r.point.z],n:[r.normal.x,r.normal.y,r.normal.z]};const w=__w;c.fx.spawn('frostSpread',{pos:w.p,dir:w.n,radius:6,duration:8,intensity:.5,vel:[15,0,0]});__game.cam={pos:[w.p[0]+w.n[0]*3+1,w.p[1],w.p[2]+w.n[2]*3],look:[w.p[0],w.p[1],w.p[2]],fov:55}"); frames('wc', [.15, .3, .6, 1.5]); nocam(); reset()
    cam([20, .9, 15.5], [20, .1, 12.5], 50); fire("c.bus.emit('freeze',{pos:[20,0,13],radius:6})"); frames('kc', [2]); nocam(); reset()
    cam([-2, 1.8, 11], [0, 3, 0], 66); [(fire(f"c.fx.spawn('waterSplash',{{pos:[{.2*(i%2)},0,0],radius:{1.35-.1*i},intensity:{1.2-.1*i}}})"), adv(16, 1)) for i in range(9)]; frames('pipe', [4], 2.4); nocam(); reset()
def pipe2():
    cam([-2, 1.8, 11], [0, 3, 0], 66); [(fire(f"c.fx.spawn('waterSplash',{{pos:[{.2*(i%2)},0,0],radius:{1.35-.1*i},intensity:{1.2-.1*i}}})"), adv(16, 1)) for i in range(9)]; frames('pipe', [4, 9], 2.4); nocam(); reset()
def both():  # 和烟尘那一路放在一起：塌楼的尘里刮风、劈雷
    warp([0, 0, 14], 0, -.08); fire("c.bus.emit('collapse',{pos:[0,9,-16],size:[14,18,12],mass:2500,building:'q'});c.bus.emit('collapse',{pos:[0,2,-16],size:[14,3.2,12],mass:600,building:'q'})"); adv(150, 2); shot('bo_dust'); key('Digit4'); tap(); adv(19, 3); shot('bo_bolt1'); adv(2, 2); shot('bo_bolt2'); adv(30, 2)
    key('Digit5'); ev("__game.mouse('left',true);0"); adv(140, 3); shot('bo_wind'); adv(60, 3); shot('bo_wind2'); ev("__game.mouse('left',false);0"); reset()
def frostcar():
    cam([9.5, 1.6, 2.2], [6.6, .8, -2.4], 55); fire("c.bus.emit('freeze',{pos:[6.6,0,-2.4],radius:6})"); frames('frc', [.2, .5, .8, 1.2, 2, 4]); nocam(); reset()
def rew():
    ev("window.__chk=[];0"); warp([0, 0, 14], 0, -.11); key('Digit4'); tap(); adv(60, 2); shot('rew_a'); ev("__game.key('KeyR',true);0"); adv(16, 2); shot('rew_b'); ev("__game.key('KeyR',false);0"); adv(4, 2); shot('rew_c'); reset()
LAB = 'scene=fxlab' in X
ev("(()=>{const r=__game.ctx.render;__game.stepMode(true);const real=window.__rr??=r.render;window.__adv=async(n,d=3)=>{r.render=()=>{};if(n>d)await __game.step(n-d);r.render=real;await __game.step(Math.min(n,d))};return 1})()"); key('KeyH')
if LAB: ev('__game.ctx.player.warp([0,0,90],0,0);0'); adv(3, 3)
for n in NAMES: globals()[n]()
ev('JSON.stringify(__game.stats().fx)')
json.dump(dict(query='seed=7&q=high' + X, size=[W, H], steps=[{'wait': .5}] + st), open(OUT, 'w'), ensure_ascii=False); print(OUT, len(st))
