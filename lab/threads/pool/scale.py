#!/usr/bin/env python3
"""scale.py [结果.json]：伸缩表。只取别人占核最少的那一轮，和所有轮里最快的一次"""
import json,sys,statistics as st
f=sys.argv[1] if len(sys.argv)>1 else 'lab/threads/results/pool-scale-sim.json'; d=list(json.load(open(f)).values())[0]; R=d['rounds']; b=min(R,key=lambda x:x['others'])
ks=[]; [ks.append(k.split(' 加')[0]) for k in R[0]['o'] if k.split(' 加')[0] not in ks]; Ts=sorted({int(k.split(' 加')[1][:-1]) for k in R[0]['o']})
print('各轮别人占核',[x['others'] for x in R],'负载',[round(x['load']) for x in R]); print('加几条',Ts)
def show(nm,f):
    print(nm)
    for k in sorted(ks): r=[f(f'{k} 加{T}条') for T in Ts]; print(f'  {k:<10}',' '.join(f'{x:6.3f}' for x in r),' 倍',' '.join(f'{r[0]/x:4.1f}' for x in r))
show(f"最闲一轮（别人占 {b['others']} 核）的中位，毫秒",lambda k:b['o'][k][0]); show('所有轮里最快的一次',lambda k:min(x['o'][k][5] for x in R)); show('各轮中位数的中位',lambda k:st.median(x['o'][k][0] for x in R))
