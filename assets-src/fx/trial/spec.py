"""生成 docs/FX.md 用的四份连拍场景：python3 assets-src/fx/trial/spec.py <输出目录> ["&fx2=1"]
base1 火，base2 尘和其余，base3 真楼（一炮、塌、废墟近看），base4 最乱时各机位的显卡时间。前后对比用同一份，只差后面那个参数。
然后 T=4000 tools/gpu.sh play fx-<名> <输出目录>/base1.json"""
import json, sys, os
OUT = sys.argv[1]; X = sys.argv[2] if len(sys.argv) > 2 else ''; os.makedirs(OUT, exist_ok=True)
# (名字, 触发js, 近机位, 远机位, 时刻表)
V=lambda p,l,f=60: json.dumps(dict(pos=p,look=l,fov=f))
near=V([1.5,1.7,11],[0,2.6,0],62); far=V([-9,2.2,34],[0,6,0],50)
def E(js): return js
fx={
 'ball':("__fx.fire('fireball',[0,0,0],4.5)",near,far,[.03,.07,.13,.25,.45,.8,1.3,2.2,4,8]),
 'ballS':("__fx.fire('fireball',[0,.6,0],1.6)",V([1,1.6,6],[0,1.2,0]),None,[.03,.1,.25,.5,1,2,4]),
 'ballL':("__fx.fire('fireball',[0,0,-6],11)",V([2,1.7,20],[0,6,-6],64),None,[.05,.2,.5,1,1.8,3,6,10]),
 'air':("__fx.fire('fireball',[0,7,0],4.5)",V([1.5,1.7,13],[0,6,0],62),None,[.05,.15,.4,.9,1.8,4]),
 'fire':("__fx.fire('fire',[0,0,0],1.4);__ctx.fx.spawn('smokeColumn',{pos:[0,1.6,0],radius:.8,duration:20,intensity:.8})",V([.8,1.6,5.5],[0,1.6,0]),V([-6,2,30],[0,7,0],50),[.3,.9,1.7,3,5,7]),
 'fnado':("__fx.fire('fireTornado',[0,0,0],2.6)",V([1.5,1.7,13],[0,6,0],66),V([-9,2,44],[0,9,0],50),[.4,1,2,3.2,4.4,6]),
 'met':("__fx.fire('meteorTrail',[0,0,0],1.6)",V([4,1.7,18],[10,16,-10],66),None,[.4,1,1.6,2.1,2.6,3.4]),
 'embers':("__fx.fire('embers',[0,.5,0],2);__fx.fire('sparks',[0,0,0],.6)",V([.8,1.6,5],[0,1.6,0]),None,[.05,.2,.6,1.4,2.5]),
}
fx2={
 'surge':("__ctx.bus.emit('collapse',{pos:[0,9,0],size:[14,18,12],mass:2500,building:'q'})",V([2,1.7,26],[0,4,0],62),V([-14,14,50],[0,3,0],52),[.6,1,1.6,2.4,3.6,5,7.5,11]),
 'surgeIn':("__ctx.bus.emit('collapse',{pos:[0,9,0],size:[14,18,12],mass:2500,building:'q'})",V([2,1.7,9],[0,3,0],62),None,[1,2,4,7]),
 'puff':("__fx.fire('dustPuff',[0,0,0],2.5)",V([1,1.6,8],[0,1.3,0]),V([-6,2,26],[0,2,0],45),[.06,.2,.5,1,2,3.6]),
 'gdust':("__fx.fire('groundDust',[0,0,0],5)",V([1,1.7,10],[0,1,0]),None,[.1,.4,1,2.2,4]),
 'wall':("__ctx.bus.emit('fracture',{pos:[0,3,0],size:2.5,mat:'concrete',vel:[0,1,3],count:8})",V([1,1.7,9],[0,2,0]),None,[.06,.2,.5,1.1,2.2]),
 'crack':("__fx.fire('groundCrack',[0,0,0],2.2)",V([2.5,2.4,9],[0,.6,0]),V([10,9,18],[0,0,0],50),[.15,.4,.8,1.5,3,5]),
 'column':("__fx.fire('smokeColumn',[0,1,0],1.4)",V([1,1.7,14],[0,9,0],70),V([-8,2,46],[0,12,0],50),[1,2.5,4.5,7]),
 'steam':("__fx.fire('steam',[0,0,0],1.2)",V([.6,1.6,5],[0,1.2,0]),None,[.4,1.2,2.5,5]),
 'bolt':("__fx.fire('lightningBolt',[0,0,0],1);__ctx.lights.skyFlash(1,.35)",V([1.5,1.7,12],[0,5,0],66),V([-9,2,46],[0,16,0],58),[.017,.05,.1,.2,.4,1]),
 'wind':("__fx.fire('tornado',[0,0,0],3)",V([1.5,1.7,13],[0,6,0],66),V([-9,2,48],[0,10,0],52),[.6,1.5,2.5,3.6,5,7]),
 'frost':("__ctx.bus.emit('freeze',{pos:[0,0,0],radius:7})",V([1.5,1.7,9],[0,.6,0]),V([8,8,16],[0,0,0],52),[.2,.6,1.2,2.5,5,9]),
 'splash':("__fx.fire('waterSplash',[0,0,0],1.4)",V([.6,1.3,4.5],[0,.9,0]),None,[.05,.15,.3,.5,.9]),
 'glass':("__fx.fire('glassBurst',[0,0,0],1.6)",V([1.4,1.7,6],[0,2,0]),None,[.05,.2,.45,.8,1.4,2.5]),
 'spk':("__ctx.bus.emit('impact',{pos:[0,1,0],normal:[0,.5,1],energy:1e6,mat:'steel'})",V([.6,1.5,4],[0,1,0]),None,[.05,.15,.35,.7,1.3]),
}
def spec(d,q,name,size=(1280,720)):
    st=[{'eval':"window.__ctx=__game.ctx;__game.stepMode(true);0"},{'eval':"__game.step(20).then(()=>0)"}]
    for k,(js,a,b,ts) in d.items():
        for tag,cam in (('n',a),('f',b)):
            if not cam: continue
            st.append({'eval':"(async()=>{__fx.clear();__game.cam=%s;await __game.step(6);const h=(()=>{%s})();return 0})()"%(cam,js)}); t=0
            for x in ts:
                dt=x-t; n=max(1 if dt<.03 else 3, round(dt/.05)); t=x
                st.append({'eval':"__game.step(%d,%f).then(()=>0)"%(n,dt/n)}); st.append({'shot':f'{k}_{tag}_{x:05.2f}'})
    json.dump(dict(query=q,size=size,steps=st),open(name,'w'),ensure_ascii=False); print(name,len(st))
Q='scene=fxlab&noground=1&nowalls=1&seed=3'+X

def ruin():
    C3=lambda p,l,f=60: "__game.cam="+json.dumps(dict(pos=p,look=l,fov=f))+";"
    near=C3([-17,1.7,-15],[-37,7,-29],66); far=C3([6,3.2,4],[-36,9,-28],52); side=C3([-30,1.7,-10],[-37,9,-29],70)
    st=[{'eval':"window.__c=__game.ctx;__game.stepMode(true);__c.player.enabled=false;0"},{'eval':near+"__game.step(20).then(()=>0)"},{'shot':'a0_whole'}]
    # 一炮打二楼外墙
    st.append({'eval':"__c.destruction.damage({shape:'sphere',pos:[-36.5,6.5,-28.7],radius:4.6,amount:3,kind:'blast',impulse:11});__c.bus.emit('explosion',{pos:[-35.2,6.5,-27.8],radius:7,strength:1});0"})
    t=0
    for x in [.05,.15,.4,.9,1.8,3.5,7]:
        n=max(3,round((x-t)/.034)); st.append({'eval':"__game.step(%d,%f).then(()=>0)"%(n,(x-t)/n)}); t=x; st.append({'shot':f'a1_{x:05.2f}'})
    st+= [{'eval':C3([-29,5.5,-23],[-37,6.3,-29],50)+"__game.step(6).then(()=>0)"},{'shot':'a2_hole10m'},{'eval':C3([-33.6,6.6,-26.6],[-37,6.2,-29],60)+"__game.step(6).then(()=>0)"},{'shot':'a2_hole3m'}]
    # 断底柱，塌楼
    st.append({'eval':near+"""(()=>{const v=window.__destr.view,n=v.insts.find(i=>i&&i.name==='zakkyo_a'),J=n.L.json;let k=0;J.pieces.forEach((p,i)=>{if(J.protos[p.p].kind==='column'&&p.floor===0){k++;__c.destruction.damage({shape:'sphere',pos:[...v.rest.subarray((n.base+i)*7,(n.base+i)*7+3)],radius:.7,amount:30,kind:'blast',impulse:4});}});return k})()"""})
    t=0
    for x in [.3,.8,1.4,2,2.6,3.2,4,5,6.5,9,13]:
        n=max(3,round((x-t)/.034)); st.append({'eval':"__game.step(%d,%f).then(()=>0)"%(n,(x-t)/n)}); t=x; st.append({'shot':f'b_n_{x:05.2f}'})
        if x in (1.4,2.6,4,6.5): st+= [{'eval':far+"__game.step(2,.001).then(()=>0)"},{'shot':f'b_f_{x:05.2f}'},{'eval':near+"__game.step(2,.001).then(()=>0)"}]
    st+= [{'eval':"__game.step(300,.034).then(()=>0)"}]
    for nm,c in dict(r10=C3([-24,2,-20],[-36,1.5,-28],55),r5=C3([-28.5,1.7,-23],[-34,.8,-27],55),r2=C3([-31,1.5,-25],[-33.5,.6,-27],55),rtop=C3([-24,14,-18],[-37,0,-29],55)).items(): st+= [{'eval':c+"__game.step(8).then(()=>0)"},{'shot':'c_'+nm}]
    st.append({'eval':"JSON.stringify(__game.stats())"})
    return dict(query='seed=3'+X,size=[1920,1080],steps=st)

def chaos():
    st=[{'wait':8}]
    for n,c in (('mid','__fx.cam("mid")'),('near','__fx.cam("near")'),('in','__game.cam={pos:[1,1.7,3.5],look:[-2,2.5,-8],fov:62}'),('far','__fx.cam("far")')):
        st+=[{'eval':c+';0'},{'wait':5},{'bench':n,'seconds':6},{'eval':"JSON.stringify({gpu:__game.stats().render.gpu,fx:__game.stats().fx,tex:__game.stats().render.texMB})"},{'shot':'chaos_'+n}]
    return dict(query='scene=fxlab&noground=1&nowalls=1&fx=chaos&every=0&prof=1&seed=3'+X,size=[1920,1080],steps=st)
os.chdir(OUT); spec(fx,Q,'base1.json'); spec(fx2,Q,'base2.json')
for n,f in (('base3',ruin),('base4',chaos)): json.dump(f(),open(n+'.json','w'),ensure_ascii=False); print(n)
