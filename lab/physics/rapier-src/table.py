#!/usr/bin/env python3
"""把 results/raw/rapier-src/*.json 和基准 results/bench.json 收成一张并排的表。用法：table.py > ../results/rapier-src/bench.md"""
import json, glob, os, sys
H = os.path.dirname(os.path.abspath(__file__)); B = json.load(open(H + '/../results/bench.json')); R = {}
for f in sorted(glob.glob(H + '/../results/raw/rapier-src/*.json')):
    j = json.load(open(f)); R[os.path.basename(f)[:-5]] = j
json.dump({k: dict(engine=j['engine'], args=j.get('args'), date=j.get('date'), summary=j['summary'], denoised={a: b for a, b in j['denoised'].items() if a != 'curve'}, seg=j.get('seg'), act=[round(sum(j['act']) / len(j['act'])), max(j['act'])] if j.get('act') else None, hash=sorted({r['hash'] for r in j['reps']})) for k, j in R.items()}, open(H + '/../results/rapier-src/bench.json', 'w'), ensure_ascii=False, indent=0)
g = lambda q, k: f"{q[k]['median']:.2f} / {q[k]['worst']:.2f}"
def old(kind, s, c): return B.get(f'rapier-{kind}-{s}-c{c}')
print('# 自编 Rapier 跑分（中位 / 最差，毫秒每步）\n\n`rapier-src/table.py` 生成，别手改。现状一列取自 `results/bench.md` 同一台机器、同样核数。动体数两边不同是因为碎法各走各的。\n')
for kind, name in (('nocut', '整局，不缩减'), ('full', '整局，现状设置'), ('snap', '定格')):
    print(f'## {name}\n\n| 场景 | 核 | 版本 | 动体 均/峰 | 平均 | 95 分位 | 最慢一步 | 平均快几倍 | 95 分位快几倍 | 占核 毫秒/步 |\n|---|---|---|---|---|---|---|---|---|---|')
    for s in (('collapse', 'meteor', 'rubble') if kind == 'nocut' else ('collapse', 'meteor', 'gravity', 'rubble') if kind == 'full' else ('collapse', 'meteor', 'clump', 'rubble', 'meteor-nocut')):
        for c in (2, 8, 16):
            o = old(kind, s, c)
            if o: print(f"| {s} | {c} | 现状 | {o['active_mean'] or '—'}/{o['active_peak'] or '—'} | {g(o, 'mean')} | {g(o, 'p95')} | {g(o, 'max')} | 1 | 1 | {o['cpuPerStep']['median']} |")
            for v, t in ((f'st-{kind}-{s}-c{c}', '自编 单线程'), (f'mt-{kind}-{s}-c{c}', f'自编 {c} 线程')):
                j = R.get(v)
                if not j or not o: continue
                q = j['summary']; a = j.get('act') or []; print(f"| {s} | {c} | {t} | {round(sum(a) / len(a)) if a else '—'}/{max(a) if a else '—'} | {g(q, 'mean')} | {g(q, 'p95')} | {g(q, 'max')} | {o['mean']['median'] / q['mean']['median']:.1f} | {o['p95']['median'] / q['p95']['median']:.1f} | {q['cpuPerStep']['median']} |")
    print()
rest = [k for k in R if not k.startswith(('mt-nocut-', 'mt-full-', 'mt-snap-', 'st-'))]
if rest:
    print('## 其它\n\n| 名 | 平均 | 95 分位 | 最慢一步 | 别人占的核 |\n|---|---|---|---|---|'); cold = {}
    for k in rest:
        q = R[k]['summary']
        if k.startswith('cold'): cold.setdefault(k.split('-', 1)[1], []).append(q); continue
        print(f"| {k} | {g(q, 'mean')} | {g(q, 'p95')} | {g(q, 'max')} | {q['others']['median']} |")
    for k, L in cold.items():
        m = lambda f: sorted(x[f]['median'] for x in L); w = lambda f: f'{m(f)[len(L) // 2]:.2f} / {m(f)[-1]:.2f}'; print(f"| 没热过的第一遍 {k}（{len(L)} 个新进程） | {w('mean')} | {w('p95')} | {w('max')} | {L[0]['others']['median']} |")
