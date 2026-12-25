#!/usr/bin/env python3
"""自写和现状并排：读 results/raw/bench/ 里 custom-* 和 rapier-* 的摘要，写 results/custom.md。每格：现状 → 自写（中位/最差）。"""
import json, os
D = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/results'; K = {'nocut': '整局不缩减', 'full': '整局现状设置', 'snap': '定格'}; S = {'nocut': ['collapse', 'meteor', 'rubble'], 'full': ['collapse', 'meteor', 'gravity', 'rubble'], 'snap': ['collapse', 'meteor', 'clump', 'rubble', 'meteor-nocut']}; out = ['| 跑法 | 场景 | 核 | 平均 现状 → 自写 | 快几倍 | 95 分位 | 99 分位 | 最慢一步 | 超 8.3 毫秒的步 | 占核 毫秒/步 | 引擎外（自写） | 别人占的核 |', '|---|---|---|---|---|---|---|---|---|---|---|---|']
load = lambda e, k, s, c: json.load(open(f'{D}/raw/bench/{e}-{k}-{s}-c{c}.json'))
for k in K:
    for s in S[k]:
        for c in (2, 8, 16):
            a, b = load('rapier', k, s, c), load('custom', k, s, c); A, B = a['summary'], b['summary']; f = lambda q: f"{A[q]['median']}/{A[q]['worst']} → {B[q]['median']}/{B[q]['worst']}"; own = f"{sum(v for n, v in b['seg'].items() if n != '引擎解算'):.2f}" if b.get('seg') else '—'
            out.append(f"| {K[k]} | {s} | {c} | {f('mean')} | {A['mean']['median'] / B['mean']['median']:.1f} | {f('p95')} | {f('p99')} | {f('max')} | {A['over8']['median']}% → {B['over8']['median']}% | {A['cpuPerStep']['median']} → {B['cpuPerStep']['median']} | {own} | {B['others']['median']} |")
t = '\n'.join(out); open(D + '/custom.md', 'w').write('# 自写解算器和现状并排\n\nphys 独占，五遍，热过一遍，中位/最差，毫秒每步。线程数等于核数。由 custom/table.py 生成。\n\n' + t + '\n'); print(t)
