"""楼层破坏的看图场景：python3 assets-src/ruin/spec.py <输出目录> ["&ruin=1"]。前后对比用同一份，只差后面那个参数。
wall 一炮打外墙的连拍、远近洞口、两米看断口、地上的碎块；fall 断前排底柱：前兆、塌、废墟近看；rew 倒流；perf 真街区里量物理一步和三角形。"""
import json, os, sys
OUT, X = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else ''; os.makedirs(OUT, exist_ok=True); B = os.environ.get('B', 'zakkyo_a')
# 跳着推进：中间不画，画之前把只传改动那几行的缓冲整份补传一次，不然石子会停在半空
PRE = """window.__c=__game.ctx;__game.stepMode(true);__c.player.enabled=false;__game.key('KeyH',true);__game.key('KeyH',false);const r=__c.render,R0=r.render.bind(r);window.C=(p,l,f)=>{__game.cam={pos:p,look:l,fov:f||60}};
const full=()=>r.scene.traverse(o=>{const g=o.geometry;if(!g)return;for(const k of['_matricesTexture','_colorsTexture'])if(o[k])o[k].needsUpdate=true;const L=Object.values(g.attributes);if(o.instanceMatrix)L.push(o.instanceMatrix);for(const a of L){const b=a.isInterleavedBufferAttribute?a.data:a;if(b.updateRanges&&(b.usage!==35044||a===o.instanceMatrix)){b.clearUpdateRanges();b.needsUpdate=true}}});
window.G=async(n,dt,k)=>{r.render=()=>{};if(n>1)await __game.step(n-1,dt);r.render=R0;full();await __game.step(1,dt);for(let i=1;i<(k||3);i++)await __game.step(1,.0004)};
window.CUT=f=>{const v=__destr.view,n=[...v.insts].reverse().find(i=>i&&i.name==='%s'),J=n.L.json;J.pieces.forEach((p,i)=>{if(J.protos[p.p].kind==='column'&&p.floor===0&&f(p.t))__c.destruction.damage({shape:'sphere',pos:[...v.rest.subarray((n.base+i)*7,(n.base+i)*7+3)],radius:.6,amount:30,kind:'blast',impulse:3})})}""" % B
E = lambda js: dict(eval='(async()=>{' + js + ';return 0})()'); S = lambda n: dict(shot=n); C = lambda p, l, f=60: f'C({json.dumps(p)},{json.dumps(l)},{f})'
def seq(t0, ts, pre):
    o = []
    for t in ts: n = max(1, round((t - t0) / .034)); o += [E(f'await G({n},{(t - t0) / n:.5f})'), S(f'{pre}{t:05.2f}')]; t0 = t
    return o
BLAST = "__c.destruction.damage({shape:'sphere',pos:[-1,6.5,6.2],radius:4.6,amount:3,kind:'blast',impulse:11});__c.bus.emit('explosion',{pos:[-1,6.5,7.6],radius:4,strength:1,normal:[0,0,1]})"
wall = [E(PRE + ';' + C([-3, 2, 17], [0, 6.5, 4], 62) + ';await G(3,.017)'), S('0'), E(BLAST)] + seq(0, [.1, .5, 1.5, 6], 'w') + sum([[E(C(*c) + ';await G(1,.004)'), S(n)] for n, c in dict(n5=([-1, 6.4, 11], [-.5, 6, 4], 62), nl=([-4.2, 7.4, 8.4], [-1.5, 6.6, 4.5], 55), nr=([3.4, 7.8, 8], [.6, 6.8, 4], 55), up=([1.5, 4.9, 8.2], [-.5, 7.4, 3.5], 62), g=([-2.5, 1.6, 12], [-.5, .3, 8.6], 55)).items()], []) + [dict(eval='JSON.stringify(__c.destruction.stats())')]
fall = [E(PRE + ';' + C([-9, 2, 22], [0, 7, 2], 62) + ';await G(3,.017)'), S('0'), E('CUT(t=>t[2]>-1)')] + seq(0, [.3, .5, 1, 1.6, 2.4, 3.6, 6], 'f') + [E('await G(200,.034)')] + sum([[E(C(*c) + ';await G(1,.004)'), S(n)] for n, c in dict(p10=([-10, 2.2, 21], [0, 1.6, 6], 55), p5=([4, 1.9, 15.5], [0, 1, 8], 55), p2=([-3, 1.6, 13.6], [-1.2, .6, 11], 55), top=([6, 15, 20], [0, 0, 3], 55)).items()], []) + [dict(eval='JSON.stringify(__c.destruction.stats())')]
col = [E(PRE + ';' + C([-3.5, 2, 12], [0, 2.4, 2], 60) + ';await G(3,.017)'), E('CUT(t=>t[2]>5&&t[0]<-3)')] + seq(0, [.1, .3, .5, .7, .9, 1.2], 'c')
Q = f'scene=destlab&b={B}&test=1&seed=3' + X
# 真显卡上一趟跑完，不反复载入：中间重置；画面每步都真画，再倒流一次，最后在真街区量每步毫秒
RESET = "__c.destruction.reset();__c.bus.emit('reset',{});await __game.step(6,.017)"
LIVE = 'window.G=async(n,dt)=>{await __game.step(n,dt);await __game.step(3,.0004)}'
rew = [E("__game.cam={pos:[-9,2,22],look:[0,7,2],fov:62};__game.key('KeyR',true);await __game.step(40,.034)"), S('r1'), E('await __game.step(60,.034)'), S('r2'), E("__game.key('KeyR',false);await __game.step(2,.017)")]
every = [wall[0], E(LIVE)] + wall[1:] + [E(RESET)] + fall[1:-1] + [dict(eval='JSON.stringify(__c.destruction.stats())')] + rew + [E(RESET)] + col[1:]
for n, st in dict(all=every, wall=wall, fall=fall, col=col).items(): json.dump(dict(query=Q, size=[1920, 1080], swsize=[1024, 576], steps=st), open(f'{OUT}/{n}.json', 'w'), ensure_ascii=False); print(f'{OUT}/{n}.json', len(st))
