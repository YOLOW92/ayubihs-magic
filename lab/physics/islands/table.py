#!/usr/bin/env python3
"""本方案的跑分（results/raw/final/*.json，不入库）和 ../results/bench.json 里的现状并排，写 results/bench.md 和 bench.json。"""
import json, glob, os
D = os.path.dirname(os.path.abspath(__file__)); B = json.load(open(D + '/../results/bench.json')); R = {}
for f in sorted(glob.glob(D + '/results/raw/final/*.json')):
    j = json.load(open(f)); q = j['summary']; R[os.path.basename(f)[:-5]] = dict(cores=j['cores'], load=j['load'], date=j['date'], args=j['args'], act=[round(sum(j['act']) / len(j['act'])), max(j['act'])] if 'act' in j else None, reps=len(j['reps']), hash=sorted({r['hash'] for r in j['reps']}), seg=j.get('seg'), **{k: q[k] for k in ('mean', 'p95', 'p99', 'max', 'cpuPerStep', 'others')})
json.dump(R, open(D + '/results/bench.json', 'w'), ensure_ascii=False, indent=0); out = ['# 拆世界和现状并排（毫秒每步，五遍的中位 / 最差）', '', '由 table.py 生成。phys，服务器处理器，taskset 限核、拿锁独占。现状的数取自 ../results/bench.json（同一台机器、同样的跑法）。', '', '| 跑法 | 场景 | 核 | 平均 现状 → 拆世界 | 快几倍 | 比修过的单线程快几倍（8 核） | 95 分位 现状 → 拆世界 | 最慢一步 现状 → 拆世界 | 占核 毫秒/步 现状 → 拆世界 | 别人占的核 |', '|---|---|---|---|---|---|---|---|---|---|']
v = lambda r, k: f"{r[k]['median']} / {r[k]['worst']}"
def fix(kind, s, c, b):
    u = R.get(f'unmap-{kind}-{s}-c8') if c == 8 else None; return f"{u['mean']['median'] / b['mean']['median']:.2f}" if u else '—'
for kind, n in (('full', '整局'), ('nocut', '整局不缩减'), ('snap', '定格')):
    for s in ('collapse', 'meteor', 'gravity', 'rubble', 'clump', 'meteor-nocut'):
        for c in (2, 8, 16):
            a, b = B.get(f'rapier-{kind}-{s}-c{c}'), R.get(f'islands-{kind}-{s}-c{c}')
            if a and b: out.append(f"| {n} | {s} | {c} | {v(a, 'mean')} → {v(b, 'mean')} | {a['mean']['median'] / b['mean']['median']:.2f} | {fix(kind, s, c, b)} | {v(a, 'p95')} → {v(b, 'p95')} | {v(a, 'max')} → {v(b, 'max')} | {a['cpuPerStep']['median']} → {b['cpuPerStep']['median']} | {b['others']['median']} |")
out += ['', '## 只修“删刚体扫全表”（单线程，结果逐位不变），8 核', '', '| 跑法 | 场景 | 平均 | 95 分位 | 99 分位 | 最慢一步 | 位姿指纹和现状一样 |', '|---|---|---|---|---|---|---|']
for kind, n in (('full', '整局'), ('nocut', '整局不缩减')):
    for s in ('collapse', 'meteor', 'gravity', 'rubble'):
        a, b = B.get(f'rapier-{kind}-{s}-c8'), R.get(f'unmap-{kind}-{s}-c8')
        if a and b: out.append(f"| {n} | {s} | {v(a, 'mean')} → {v(b, 'mean')} | {v(a, 'p95')} → {v(b, 'p95')} | {v(a, 'p99')} → {v(b, 'p99')} | {v(a, 'max')} → {v(b, 'max')} | {'是' if a['hash'] == b['hash'] else '否'} |")
open(D + '/results/bench.md', 'w').write('\n'.join(out) + '\n'); print('\n'.join(out))
