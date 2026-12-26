#!/usr/bin/env python3
"""大楼塌一栋、倒回去的看图场景：python3 topple.py <场景> [楼名，缺省 tower_c] > x.json，再 tools/gpu.sh play <标签> x.json（没显卡就 sw.sh）
  all 断光底层、half 断前半：街上和高处各 12 张连拍，每张之后 view.audit()，再倒回去  mid 倒到一半松手、倒回、重置  ctl 什么都不打，放到同一时刻，给倒回后的图做对照
  scout / scoutold 完好的新楼和 towers=0 的旧楼，五个机位  perfC / perfA 实时跑量帧时间（C 是这栋大楼，A 是 zakkyo_a；名字里带 old = towers=0，带 mid、low = 画质）
机位写在楼的本地坐标里，照着 tower_c 门前那条街摆的；换楼要先 scout 看一眼有没有被别的楼挡住。画面有抗锯齿抖动，对图前先缩到四分之一。"""
import json,sys,os
T=sys.argv[2] if len(sys.argv)>2 else 'tower_c'
HELP=r"""(()=>{const g=__game,D=g.ctx.destruction,v=__destr.view;g.stepMode(true);const I=window.I=a=>v.insts.find(i=>i&&i.name.startsWith(a)),W=window.W=(a,x,y,z)=>{const q=I(a).pose,t=2*Math.atan2(q[4],q[6]);return[q[0]+x*Math.cos(t)+z*Math.sin(t),q[1]+y,q[2]-x*Math.sin(t)+z*Math.cos(t)]};
window.CAM={eye:{pos:W('tower_c',26,1.7,24),look:W('tower_c',0,14,0),fov:72},eye2:{pos:W('tower_c',-25,1.7,27),look:W('tower_c',1,12,2),fov:74},high:{pos:W('tower_c',-36,46,30),look:W('tower_c',2,10,3),fov:56},side:{pos:W('tower_c',-52,24,30),look:W('tower_c',0,14,0),fov:52},near:{pos:W('tower_c',3,1.7,18),look:W('tower_c',-3,3,4),fov:62}};
window.cam=(k)=>{g.cam=CAM[k];return 1};
window.cut=(f)=>{const n=I('tower_c'),J=n.L.json;let c=0;J.pieces.forEach((p,i)=>{const k=J.protos[p.p].kind;if((k==='column'||k==='core')&&p.floor%100===0&&f(p.t,k)){c++;D.damage({shape:'sphere',pos:[...v.rest.subarray((n.base+i)*7,(n.base+i)*7+3)],radius:.5,amount:40,kind:'blast',impulse:2})}});return c};
window.cutB=(b,f)=>{const n=I(b),J=n.L.json;J.pieces.forEach((p,i)=>{const k=J.protos[p.p].kind;if((k==='column'||k==='core')&&p.floor%100===0&&f(p.t))D.damage({shape:'sphere',pos:[...v.rest.subarray((n.base+i)*7,(n.base+i)*7+3)],radius:.9,amount:40,kind:'blast',impulse:2})})};
window.au=(k)=>{const A=v.audit(),i=g.ctx.render.renderer.info.render;return JSON.stringify([k,+g.ctx.time.now.toFixed(2),A,'显示'+v.batch.opaque.shown,v.slots?.(),'物理步',__destr.last?.last_ms,'动',__destr.last?.active,'三角',i.triangles,'调用',i.calls])};
window.back=async(k,to)=>{g.key('KeyR',true);let m=0;while(g.ctx.time.now>to+.01&&m++<900){await g.step(6);if(D.rewindDepth<.03)break}g.key('KeyR',false);await g.step(1);return k+' 倒回到 '+g.ctx.time.now.toFixed(2)+' 深度 '+D.rewindDepth};
return 1})()""".replace("'tower_c'","'"+T+"'")
s=[{"wait":1},{"eval":HELP},{"eval":"(async()=>{const g=__game;g.key('KeyH',true);g.key('KeyH',false);while(g.ctx.time.now<5||g.ctx.time.frame%16)await g.step(1);return g.ctx.time.now})()"}]
def shot(c,n,dt=1/60): s.extend([{"eval":f"cam('{c}')"},{"step":dt},{"shot":n}])
def to(t): s.append({'eval':'(async()=>{const g=__game;while(g.ctx.time.now<%g||g.ctx.time.frame%%16)await g.step(1);return "时刻"+g.ctx.time.now.toFixed(3)})()'%t})
def au(k): s.append({"eval":f"au('{k}')"})
n=sys.argv[1]; Q="seed=7&q=high"
if n in('scout','scoutold'):
    if n=='scoutold': Q+="&towers=0"
    for c in('eye','eye2','high','side','near'): shot(c,c,32/60)
    au('完好')
if n in('all','half'):
    pick={'all':'()=>true','half':'(t)=>t[2]>0'}[n]
    for c in('eye2','high'): shot(c,f'full_{c}',32/60)
    au('完好'); s.append({"eval":"window.T0=__game.ctx.time.now;1"})
    s.append({"eval":f"'断'+cut({pick})"})
    TS=[.3,.7,1.1,1.5,2,2.5,3,3.5,4.2,5,6.5,9]; t=0
    for i,x in enumerate(TS):
        shot('eye2',f'eye_{i:02d}',x-t-1/60 if x-t>.05 else x-t); shot('high',f'high_{i:02d}'); au(f'{x}秒'); t=x
    s.append({"step":6}); shot('eye2','pile_eye'); shot('high','pile_high'); shot('near','pile_near'); shot('side','pile_side'); au('塌完')
    s.append({"eval":"back('倒回',T0-.05)"})
    for c in('eye2','high'): shot(c,f'back_{c}')
    au('倒回后'); to(13)
    for c in('eye2','high'): shot(c,f'later_{c}',32/60)
    au('倒回后六秒')
PROBE=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'probe.js')).read()
SZ=[1280,720]
if n.startswith('perf'):   # perf<c|a>[q]：实时跑，看帧时间
    b=T if 'C' in n else 'zakkyo_a'; q='mid' if 'mid' in n else 'low' if 'low' in n else 'high'; Q=f"seed=7&q={q}"+("&towers=0" if 'old' in n else '')+("&prof=1" if 'prof' in n else ''); SZ=[1920,1080]
    cam=(f"W('{T}',-13,1.7,24)",f"W('{T}',2,10,0)") if b==T else ("W('zakkyo_a',-7,1.7,22)","W('zakkyo_a',1,8,0)")
    def run(k,js,tail): s.append({'eval':'(async()=>{const p=__probe,g=__game;p.start();'+js+';await p.wait('+str(tail)+');const r=p.report("'+k+'",8);r.gpu2=g.ctx.render.stats?.();return "PERF"+JSON.stringify(r)})()'})
    s[:]=[{"wait":2},{"eval":PROBE+';1'},{"eval":HELP},{"eval":"__game.stepMode(false);__game.key('KeyH',true);__game.key('KeyH',false);__game.cam={pos:%s,look:%s,fov:78};1"%cam},{"wait":4}]
    run('idle','',4); run('fall',f"window.cutB('{b}',t=>t[2]>-1)",6); run('fall2','',6); run('settled','',4); s.append({"shot":"end"}); run('rew',"g.key('KeyR',true);await p.wait(5);g.key('KeyR',false)",1)
if n=='mid':
    s+=[{"eval":"window.T0=__game.ctx.time.now;1"},{"eval":"'断'+cut(()=>true)"},{"step":3.5}]; au('塌到一半'); shot('high','m0_fall')
    s.append({"eval":"back('倒到一半',T0+1.2)"}); shot('high','m1_backmid'); au('倒到一半松手')
    for k,x in enumerate((1,1,1.5,2,6)): s.append({"step":x}); shot('high',f'm{k+2}_again'); au(f'松手后{k}')
    s.append({"eval":"back('倒回',T0-.05)"}); s.append({"step":3}); shot('high','m8_back'); au('倒回'); s.append({"eval":"__game.ctx.destruction.reset();1"}); s.append({"step":1}); shot('high','m9_reset'); au('重置后')
if n=='ctl':
    s.append({"eval":"window.T0=__game.ctx.time.now;1"})
    for c in('eye2','high'): shot(c,f'full_{c}',32/60)   # 和 all 走一样的机位，自动曝光才一样
    to(13)
    for c in('eye2','high'): shot(c,f'later_{c}',32/60)
    s.append({"eval":"'时刻'+__game.ctx.time.now.toFixed(3)"})
json.dump({"query":Q,"size":SZ,"ready_ms":900000,"steps":s},sys.stdout,ensure_ascii=False)
