#!/usr/bin/env python3
"""主线程采样按“谁调的”归堆：top.py <x.cpuprofile> [几行]。自己花的和连下面一起花的都列。单位是采样秒（墙上，机器挤时偏大）"""
import sys,json
from collections import defaultdict
P=json.load(open(sys.argv[1])); K=int(sys.argv[2]) if len(sys.argv)>2 else 40; N={n['id']:n for n in P['nodes']}; par={}
for n in P['nodes']:
    for c in n.get('children',[]): par[c]=n['id']
S=defaultdict(float); I=defaultdict(float); f=lambda i:(N[i]['callFrame']['functionName'] or '匿名')+' '+N[i]['callFrame']['url'].split('/')[-1][:14]+':'+str(N[i]['callFrame']['lineNumber']+1)
for s,d in zip(P['samples'],P['timeDeltas']):
    S[f(s)]+=d/1e6; seen=set(); i=s
    while i in N:
        k=f(i)
        if k not in seen: seen.add(k); I[k]+=d/1e6
        i=par.get(i)
A=sorted(S.items(),key=lambda x:-x[1])[:K]; B=sorted(I.items(),key=lambda x:-x[1])[:K]
for (a,x),(b,y) in zip(A,B): print(f'{x:6.2f} {a:52.52} | {y:6.2f} {b:.60}')
