#!/usr/bin/env python3
"""看报告：python3 show.py .run/out/<标签>/result.json [列几帧]"""
import json,sys
r=json.load(open(sys.argv[1])); top=int(sys.argv[2]) if len(sys.argv)>2 else 12
for l in r['console']:
    if not any(k in l for k in ('404','缺资产','@渲染')): print(l[:260])
if 'error' in r: print('!!',r['error'])
for e in r['eval']:
    if not isinstance(e,str) or not e.startswith('{"name"'): 
        if e!=1: print(str(e)[:1500])
        continue
    e=json.loads(e); d=e['destr']; print(f"\n== {e['name']} 帧{e['frames']} 平均{e['avg']} 脚本{e['cpu_avg']} p50 {e['p50']} p95 {e['p95']} p99 {e['p99']} 最长{e['max']} >16:{e['over16']} >33:{e['over33']} 三角{e['tris_max']/1e6:.2f}M 回收{e['gcs']} GPU{e['gpu']}")
    print('  均值 '+' '.join(f'{k}={v}' for k,v in sorted(e['mean'].items(),key=lambda x:-x[1]) if v>=.05)); print('  破坏 '+' '.join(f'{k}={d.get(k)}' for k in ('active','bodies','step_ms','work_max','hz','budget','walked','delay_ms','underrun','main_avg','main_max','seg','ev_avg','ev_max','shown','draws','ktris','grit','heaps')))
    for l in e['slow'][:top]: print('   '+l)
for k,b in r['bench'].items(): print(k,{x:b[x] for x in b if x!='stats'})
