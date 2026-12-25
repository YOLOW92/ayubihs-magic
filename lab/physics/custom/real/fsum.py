import json,sys,numpy as np
A=[json.loads(l) for t in sys.argv[2:] for l in open(f'out/full-{t}.json')]; J=[json.loads(l) for l in open('/content/judge/out/full.json')]; V=['rapier','custom']; R=[(r,r['f'].split('@')) for r in J if r['f'].split('@')[1] in V]+[(r,r['f'].split('@')) for r in A]
print('（rapier=现状，custom=裁判跑过的自写；四个种子平均±标准误）场景 名字 | 碎块 吨 | 动动穿插95 | 动静95 | 过5厘米 | 穿墙 | 悬空 | 散布中位 | 九成 | 质心高 | 末刻在动')
for s in('collapse','meteor','gravity','rubble'):
    for v in V+sys.argv[2:]:
        L=[r for r,k in R if k[0].split('/')[-1]==s and k[1]==v]
        if not L: continue
        q=lambda f,p=2:(lambda x:f'{x.mean():.{p}f}±{x.std(ddof=1)/len(x)**.5 if len(x)>1 else 0:.{p}f}')(np.array([float(f(r) or 0) for r in L]))
        print(f"{s:9s}{v:9s} n{len(L)} | {q(lambda r:r['末刻碎块'],0)} {q(lambda r:r['碎块吨'],0)} | {q(lambda r:r['动动'][1],1)} | {q(lambda r:r['动静'][1],1)} | {q(lambda r:r['过5厘米'],0)} | {[r['穿墙'] for r in L]} | {sum(r['冻住悬空'] for r in L)} | {q(lambda r:r['散布中位九成'][0])} | {q(lambda r:r['散布中位九成'][1])} | {q(lambda r:r['质心高'])} | {q(lambda r:r['末刻在动'],1)}")
