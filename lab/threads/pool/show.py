#!/usr/bin/env python3
"""show.py <结果.json>…：每一档跨轮汇总。每格是各轮中位数的中位 / 各轮 99 分位的中位；括号里是别人占的核"""
import json,sys,statistics as st
for f in sys.argv[1:]:
    for q,r in json.load(open(f)).items():
        R=r['rounds']; print(f"\n{f} {q}  {len(R)} 轮，别人占核 {[x['others'] for x in R]}，负载 {[round(x['load']) for x in R]}"); [print('  记录',l) for l in r['log'][:4]]
        for k in sorted({k for x in R for k in x['o']}): a=[x["o"][k] for x in R if k in x["o"]]; print(f"  {k:<28} 最快 {min((v[5] if len(v)>5 else 0) for v in a):8.3f}  中位 {st.median(v[0] for v in a):8.3f}  最好一轮 {min(v[0] for v in a):8.3f}  p95 {st.median(v[1] for v in a):8.3f}  p99 {st.median(v[2] for v in a):8.3f}  平均 {st.median(v[4] for v in a):8.3f}")
        for k,v in (r.get('stats') or {}).items(): print('   次数',k,{a:round(b,2) for a,b in v.items()})
