"""火的看图场景：python3 shots.py <输出.json> <名字,名字…> [附加网址参数，默认 &fx2=1] [只留哪几个时刻，逗号隔开]
机位、种子和 trial/spec.py 的 fx-base1 一样，图名也一样，直接比。多几样：贴墙、街道、连炸三次、倒流。"""
import json, sys
V = lambda p, l, f=60: dict(pos=p, look=l, fov=f)
F = {
 'ball': ("__fx.fire('fireball',[0,0,0],4.5)", V([1.5, 1.7, 11], [0, 2.6, 0], 62), [.03, .07, .13, .25, .45, .8, 1.3, 2.2, 4, 8]),
 'ballf': ("__fx.fire('fireball',[0,0,0],4.5)", V([-9, 2.2, 34], [0, 6, 0], 50), [.07, .25, .6, 1.3, 4, 8]),
 'ballS': ("__fx.fire('fireball',[0,.6,0],1.6)", V([1, 1.6, 6], [0, 1.2, 0]), [.03, .1, .25, .5, 1, 2, 4]),
 'ballL': ("__fx.fire('fireball',[0,0,-6],11)", V([2, 1.7, 20], [0, 6, -6], 64), [.05, .2, .5, 1, 1.8, 3, 6, 10]),
 'air': ("__fx.fire('fireball',[0,7,0],4.5)", V([1.5, 1.7, 13], [0, 6, 0], 62), [.05, .15, .4, .9, 1.8, 4]),
 'fire': ("__fx.fire('fire',[0,0,0],1.4);__ctx.fx.spawn('smokeColumn',{pos:[0,1.6,0],radius:.8,duration:20,intensity:.8})", V([.8, 1.6, 5.5], [0, 1.6, 0]), [.3, .9, 1.7, 3]),
 'fireB': ("__fx.fire('fire',[0,0,0],2.6)", V([2, 1.6, 12], [0, 4, 0]), [.9, 1.7, 3]),
 'met': ("__fx.fire('meteorTrail',[0,0,0],1.6)", V([4, 1.7, 18], [10, 16, -10], 66), [.4, 1, 1.6, 2.1, 2.6, 3.4]),
 'wall': ("(()=>{const p=[-35.6,5,-27.4];__ctx.bus.emit('explosion',{pos:p,radius:5.5,strength:1})})()", V([-24, 1.7, -14], [-35, 6, -27.5], 60), [.07, .25, .5, 1, 2.2, 5]),
 'three': ("for(const x of [-9,0,9])__ctx.fx.spawn('fireball',{pos:[x,0,-4],radius:3})", V([0, 1.7, 14], [0, 3, -4], 66), [.12, .3, .6]),
 'car': ("__ctx.destruction.damage({shape:'sphere',pos:[6.6,.8,-2.4],radius:2.4,amount:6,kind:'blast',impulse:6})", V([14, 1.8, 5], [6, 2, -3], 60), [.6, .9, 1.2, 1.6, 2.4, 4, 7, 10]),
 'nado': ("__fx.fire('fireTornado',[0,0,0],2.6)", V([1.5, 1.7, 13], [0, 6, 0], 66), [1, 2.5, 4]),
 'rev': ("__fx.fire('fireball',[0,0,0],4.5)", V([1.5, 1.7, 11], [0, 2.6, 0], 62), [.3, .7, 1.2]),
 'in': ("__fx.fire('fireball',[0,0,0],4.5)", V([.6, 1.6, 2.6], [0, 1.6, 0], 66), [.13, .4, .9]),
 'top': ("__fx.fire('fireball',[0,0,0],4.5)", V([6, 16, 14], [0, 0, 0], 55), [.13, .4, .9]),
}
if __name__ == '__main__':
    out, names = sys.argv[1], sys.argv[2].split(','); X = sys.argv[3] if len(sys.argv) > 3 else '&fx2=1'; keep = [float(x) for x in sys.argv[4].split(',')] if len(sys.argv) > 4 else None
    st = [{'eval': "window.__ctx=__game.ctx;__game.stepMode(true);0"}, {'eval': "__game.step(12).then(()=>0)"}]
    for k in names:
        if k == 'check': continue
        js, cam, ts = F[k]; ts = keep or ts; st.append({'eval': "(async()=>{__fx.clear();__game.cam=%s;await __game.step(3);const h=(()=>{%s})();return 0})()" % (json.dumps(cam), js)}); t = 0
        for x in ts: n = max(1 if x-t < .03 else 2, min(6, round((x-t)/.05))); st += [{'eval': "__game.step(%d,%f).then(()=>0)" % (n, (x-t)/n)}, {'shot': f'{k}_{x:05.2f}'}]; t = x
        if k == 'rev':  # 按住 R 倒回去：同一刻的图要和正着走时一样
            st.append({'eval': "__ctx.input.inject({key:'KeyR',down:true});0"}); st += [q for j in range(6) for q in ({'eval': '__game.step(5,.0333).then(()=>+__ctx.time.now.toFixed(3))'}, {'shot': f'rev_back{j}'})]; st.append({'eval': "__ctx.input.inject({key:'KeyR',down:false});__game.step(2).then(()=>0)"})
    if 'check' in names: st.append({'eval': "JSON.stringify(__fx.check(['fireball','fire','meteorTrail','heatHaze','fireTornado']))"})
    st.append({'eval': "JSON.stringify(__game.stats().fx)"}); json.dump(dict(query='scene=fxlab&noground=1&nowalls=1&seed=3'+X, steps=st), open(out, 'w'), ensure_ascii=False); print(len(st))
