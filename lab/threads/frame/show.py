#!/usr/bin/env python3
"""show.py <.run/out/标签/run.json>…：指纹逐帧比（对第一份）、步进逐帧取最小后按段报平均、分位数，另报占核"""
import sys,json,statistics as st
from collections import defaultdict
R=[r for f in sys.argv[1:] for r in json.load(open(f))['runs']]
H=[r for r in R if r['mode']=='hash']
if H:
    A=H[0]; print('指纹，和「%s」逐帧比，共 %d 帧'%(A['name'],len(A['out'])))
    seg=lambda r,i:[m for m,k in r['marks'] if k<=i][-1]
    for r in H[1:]:
        bad=defaultdict(list); n=0
        for i,(a,b) in enumerate(zip(A['out'],r['out'])):
            n+=len(a)
            for k in set(a)|set(b):
                if a.get(k)!=b.get(k): bad[k].append(i)
        print(f"  {r['name']:8} {len(r['out'])} 帧 比了 {n} 个指纹 "+('全部逐位相同' if not bad else '；'.join(f"{k} 不同 {len(v)} 帧，头一帧 {v[0]}（{seg(r,v[0])}）" for k,v in sorted(bad.items(),key=lambda x:x[1][0]))),json.dumps(r['stats'],ensure_ascii=False) if r['stats'] else '')
P=[r for r in H if r.get('pics')]
if len(P)>1:
    import base64,io; from PIL import Image,ImageChops
    im=lambda x:Image.open(io.BytesIO(base64.b64decode(x.split(',')[1]))).convert('RGB')
    for r in P[1:]: print('  原图',r['name'],'比',P[0]['name'],' '.join(f"{k}帧:"+('一样' if P[0]['pics'][k]==v else (lambda d:f"最多差{max(a[1] for a in d.getextrema())}/255，不同像素{sum(1 for q in d.convert('L').getdata() if q)}")(ImageChops.difference(im(P[0]['pics'][k]),im(v)))) for k,v in r['pics'].items()))
for mode in ('step','live'):
    G=defaultdict(list)
    for r in R:
        if r['mode']==mode: G[r['name']].append(r)
    for n,L in G.items():
        pc=lambda x,q:sorted(x)[min(len(x)-1,int(len(x)*q))]; M=L[0]['marks']; print(f"{mode} {n}：{len(L)} 遍，负载 {[r['load'][0] for r in L]}，占核毫秒每帧 {[r['cpu'].get('主线程') for r in L]}"+('' if mode=='step' else f"，帧间隔 {[round(sum(r['d'])/len(r['d']),1) for r in L]}"))
        if mode=='step':
            m=[min(r['out'][i] for r in L) for i in range(min(len(r['out']) for r in L))]
            print('   '+'；'.join(f"{a} {sum(m[i:j])/max(1,j-i):.2f}（中位 {st.median(m[i:j]):.2f}，99 分位 {pc(m[i:j],.99):.1f}）" for (a,i),(_,j) in zip(M,M[1:]) if j>i))
        if L[-1]['stats']: print('   活：[线程算好 自己算 掉队 等了几毫秒 线程上微秒 歇了几回] '+json.dumps(L[-1]['stats']['jobs'],ensure_ascii=False),L[-1]['stats']['why'],L[-1].get('hits') or '')

G=defaultdict(list)
for r in R:
    if r['mode']=='pair': G[r['name']].append(r)
for n,L in G.items():
    M=L[0]['marks']; N=min(len(r['out']) for r in L); on=[[r['out'][i] for r in L if ((i>>2)+r['rep'])%2==0] for i in range(N)]; off=[[r['out'][i] for r in L if ((i>>2)+r['rep'])%2] for i in range(N)]
    print(f"同帧开关对比 {n}：{len(L)} 遍，负载 {[r['load'][0] for r in L]}"); pc=lambda x,q:sorted(x)[min(len(x)-1,int(len(x)*q))]
    for (a,i),(_,j) in zip(M,M[1:]):
        if j<=i: continue
        for how,f in (('逐帧取最小',min),('逐帧取中位',st.median)):
            A=[f(off[k]) for k in range(i,j)]; B=[f(on[k]) for k in range(i,j)]; d=[x-y for x,y in zip(A,B)]; q=sorted(d)[len(d)//10:len(d)-len(d)//10] or d
            print(f"   {a} {how}：关 {sum(A)/len(A):.2f} 开 {sum(B)/len(B):.2f}，去掉头尾一成后平均省 {sum(q)/len(q):.2f} ± {st.pstdev(q)/len(q)**.5:.2f}；99 分位 关 {pc(A,.99):.1f} 开 {pc(B,.99):.1f}")
    J=defaultdict(lambda:[0]*6)
    for r in L:
        for k,v in r['stats']['jobs'].items(): J[k]=[round(x+y,1) for x,y in zip(J[k],v)]
    print('   活合计 [线程算好 自己算 掉队 等了几毫秒 线程上微秒 歇了几回] ',json.dumps(J,ensure_ascii=False))

G=defaultdict(list)
for r in R:
    if r['mode']=='tape': G[r['name']].append(r)
if G:
    base=None
    for n,L in G.items():
        M=L[0]['marks']; m=[st.median(r['out'][i] for r in L) for i in range(len(L[0]['out']))]; lo=[min(r['out'][i] for r in L) for i in range(len(m))]; base=base or (m,lo)
        print(f"同一份录像 {n}：{len(L)} 遍，负载 {[r['load'][0] for r in L]}，占核 {[r['cpu'].get('主线程') for r in L]}\n   "+'；'.join(f"{a} 最小 {sum(lo[i:j])/(j-i):.2f} 中位 {sum(m[i:j])/(j-i):.2f}（比头一份 {(sum(lo[i:j])-sum(base[1][i:j]))/(j-i):+.2f} {(sum(m[i:j])-sum(base[0][i:j]))/(j-i):+.2f}）" for (a,i),(_,j) in zip(M,M[1:]) if j>i))
