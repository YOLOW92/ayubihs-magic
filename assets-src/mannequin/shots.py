"""生成看图场景：shots.py 配方[:距离[:高[:方位差]]] ... > x.json。每个配方找到街上第一个，绕着拍；另带 crossing、lowwet、crowd 三个机位"""
import sys, json
S = [{"wait": 1.5}, {"eval": "__game.key('KeyH',true)"}, {"step": .05}, {"eval": "__game.key('KeyH',false)"}]
for n, (p, l, f) in {'crossing': ([14.6, 1.72, 17.4], [-15, 8.2, -20], 60), 'lowwet': ([9.5, .55, 12.2], [-10, 4.2, -18], 55), 'crowd': ([12.5, 2.0, 24.5], [-6, .8, 18.5], 60)}.items(): S += [{"eval": f"__game.cam={{pos:{p},look:{l},fov:{f}}};1"}, {"step": .4}, {"shot": n}]
for a in sys.argv[1:]:
    q = a.split(':'); r = q[0]; d = float(q[1]) if len(q) > 1 else 3.2; h = float(q[2]) if len(q) > 2 else 1.0; o = float(q[3]) if len(q) > 3 else .5
    S += [{"eval": f"(()=>{{const L=__mq.link.at,c=L.map((a,i)=>[a.recipe.id==='{r}'?L.reduce((m,b)=>b===a?m:Math.min(m,Math.hypot(b.at[0]-a.at[0]-Math.sin(a.spot.yaw+{o})*1.5,b.at[2]-a.at[2]-Math.cos(a.spot.yaw+{o})*1.5)),9):-1,i]).sort((x,y)=>y[0]-x[0])[0],a=L[c[1]],p=a.at,y=a.spot.yaw+{o};__game.cam={{pos:[p[0]+Math.sin(y)*{d},p[1]+{h}+{d}*.08,p[2]+Math.cos(y)*{d}],look:[p[0],p[1]+{h},p[2]],fov:46}};return a.recipe.id}})()"}, {"step": .35}, {"shot": f"{r}_{d:g}_{h:g}_{o:g}".replace('.', '')}]
S += [{"eval": "JSON.stringify(__mq.stats())"}]; print(json.dumps({"query": "dummies=1&seed=7&q=high", "steps": S}))
