#!/usr/bin/env python3
"""把 bench.py 的几遍并起来看：show.py .run/out/<标签>/draw.json […]。每格是各遍的平均，括号里是最小到最大"""
import json,sys
R=[x for f in sys.argv[1:] for x in json.load(open(f))]; M=list(dict.fromkeys(x['mode'] for x in R)); avg=lambda a:sum(a)/len(a)
def cell(a,d=2): return f'{avg(a):.{d}f}（{min(a):.{d}f}–{max(a):.{d}f}）' if a else '—'
print('遍数',{m:sum(x['mode']==m for x in R) for m in M},'出错',[(x['mode'],x['错'][:80]) for x in R if '错' in x],'GL错误',[x.get('GL错误') for x in R if x.get('GL错误')]); print('载入秒',{m:cell([x['载入秒'] for x in R if x['mode']==m and '载入秒' in x],1) for m in M})
BIG=[('页面主线程',['页面/主']),('绘制线程',['页面/绘制线程']),('游戏线程',['页面/游戏线程']),('显卡进程主线程',['显卡进程/主']),('物理',['页面/物理']),('合成（页面、显卡进程）',['页面/Compositor','显卡进程/VizCompositorTh']),('脚本引擎后台',['页面/ThreadPoolForeg'])]
for s in ('idle','fight','rewind'):
    S={m:[x[s] for x in R if x['mode']==m and s in x] for m in M}
    if not any(S.values()): continue
    print('\n==',s,'帧数',{m:[x['帧'] for x in S[m]] for m in M},'别人占核',{m:[x['别人占核'] for x in S[m]] for m in M})
    for n,k in BIG:
        v={m:[sum(x['占核'].get(i,0) for i in k) for x in S[m]] for m in M}
        if any(sum(a) for a in v.values()): print(f'  {n:12}',' | '.join(f'{m} {cell(v[m])}' for m in M if v[m]))
    print('  最忙那条（主/绘制/游戏）',' | '.join(f"{m} {cell([max(x['占核'].get('页面/'+i,0) for i in ('主','绘制线程','游戏线程')) for x in S[m]])}" for m in M if S[m]))
    for k in ('全部占核','忙 平均','忙 99%','间隔 平均','间隔 中位','间隔 99%'): print(f'  {k:12}',' | '.join(f'{m} {cell([x[k] for x in S[m]])}' for m in M if S[m]))
    print('  超33毫秒占比',' | '.join(f"{m} {cell([100*x['超33']/x['帧'] for x in S[m]],1)}%" for m in M if S[m])); print('  显卡整帧',{m:cell([x['显卡毫秒'].get('frame',0)*3 for x in S[m]]) for m in M},'（三帧量一次，已乘三）'); print('  命令',{m:S[m][0].get('命令') for m in M if S[m]})
for s in ('lat','latmess'):
    S={m:[x[s] for x in R if x['mode']==m and s in x and x[s]['量到']] for m in M}
    if any(S.values()): print('\n== 按键到上屏',s,'\n ','\n  '.join(f"{m}: 平均 {cell([x['画面 平均'] for x in S[m]],1)} 中位 {cell([x['画面 中位'] for x in S[m]],1)} 90% {cell([x['画面 90%'] for x in S[m]],1)} 比页面元素晚 {cell([x['画面比页面元素晚 平均'] for x in S[m]],1)}" for m in M if S[m]))
