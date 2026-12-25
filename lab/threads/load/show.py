#!/usr/bin/env python3
"""show.py <ab.json>：每遍的阶段、占核，和各份的中位数"""
import sys,json,statistics as st
from collections import defaultdict
R=json.load(open(sys.argv[1])); G=defaultdict(list)
for r in R:
    m=r.get('info',{}).get('marks',[]); t=[a for _,a in m]+[r.get('info',{}).get('ready',0)]; print(r['n'],r['rep'],'负载',round(r['load'],1),'墙上',r.get('wall'),' '.join(f'{a}@{b}' for a,b in m),'预热',r.get('info',{}).get('warm'),'主',r.get('cpu',{}).get('页面/主'),'物理和载入线程',r.get('cpu',{}).get('页面/DedicatedWorker'),'后台',r.get('cpu',{}).get('页面/ThreadPoolForeg'),'显卡进程',r.get('cpu',{}).get('显卡进程/主'),'合计',r.get('total'),r.get('err','')[:80])
    if r.get('first'): print('    塌楼',r['first'])
    G[r['n']].append(r)
for n,L in G.items():
    f=lambda k:round(st.median(k),2); print('==',n,len(L),'遍 墙上中位',f([r['wall'] for r in L if 'wall' in r]),'主线程占核',f([r['cpu']['页面/主'][0] for r in L if 'cpu' in r]),'合计占核',f([r['total'] for r in L if 'total' in r]),*(['塌楼最长帧',f([r['first']['最长'] for r in L if 'first' in r]),'超33',f([r['first']['超33'] for r in L if 'first' in r])] if any('first' in r for r in L) else []))
