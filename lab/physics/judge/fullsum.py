import json,numpy as np
R=[json.loads(l) for l in open('out/full.json')]; print(len(R)); E=['rapier','tune-all','rapier-src','jolt','custom','islands']
for s in ('collapse','meteor','gravity','rubble'):
    print('==',s,'四个种子平均｜碎块 碎块吨 动动穿插95 99.5 动静95 99.5 过5厘米 穿墙(地/挡/楼;各种子) 穿墙速度 冻住悬空 地下 散布中位 九成 质心高(范围) 末刻在动')
    for e in E:
        L=[r for r in R if r['f'].startswith(f'{s}@{e}@')]; 
        if not L: continue
        a=lambda f:np.mean([f(r) or 0 for r in L]); k=np.sum([r['穿墙类'] for r in L],0); print(f"{e:10s} n{len(L)} {a(lambda r:r['末刻碎块']):5.0f} {a(lambda r:r['碎块吨']):5.0f} | {a(lambda r:r['动动'][1]):4.0f} {a(lambda r:r['动动'][2]):4.0f} | {a(lambda r:r['动静'][1]):4.0f} {a(lambda r:r['动静'][2]):4.0f} | {a(lambda r:r['过5厘米']):5.0f} | {k.tolist()} {[r['穿墙'] for r in L]} {a(lambda r:r['穿墙速度中位']):4.1f} | {sum(r['冻住悬空'] for r in L)} | {sum(r['地下'] for r in L)} | {a(lambda r:r['散布中位九成'][0]):.2f} {a(lambda r:r['散布中位九成'][1]):.2f} | {a(lambda r:r['质心高']):.2f} {min(r['质心高'] for r in L):.2f}-{max(r['质心高'] for r in L):.2f} | {a(lambda r:r['末刻在动']):.0f}")
