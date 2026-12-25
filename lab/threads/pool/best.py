#!/usr/bin/env python3
"""best.py <结果.json> [哪一段的开头]：先列各轮别人占的核，再给最闲一轮和各轮中位。每格：中位 / 95% / 99%（毫秒）"""
import json,sys,statistics as st
for q,r in json.load(open(sys.argv[1])).items():
    if len(sys.argv)>2 and not q.startswith(sys.argv[2]): continue
    R=r['rounds']; b=min(R,key=lambda x:x['others']); print(f"\n{q}\n各轮别人占核 {[x['others'] for x in R]} 负载 {[round(x['load'],1) for x in R]}；最闲一轮 {b['others']}")
    for k in sorted(R[0]['o']): m=lambda i:st.median(x['o'][k][i] for x in R); v=b['o'][k]; print(f"  {k:<26} 最闲 {v[0]:7.3f} {v[1]:7.3f} {v[2]:7.3f} 平均 {v[4]:7.3f} │ 各轮中位 {m(0):7.3f} {m(1):7.3f} {m(2):7.3f} 平均 {m(4):7.3f}")
    for k,v in (r.get('stats') or {}).items(): print('  ',k,v)
