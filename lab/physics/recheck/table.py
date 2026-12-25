#!/usr/bin/env python3
# 复测结果和各方案自己报的数并排。先把 phys 的 /content/recheck/out 取到 .run/recheck/out。用法：table.py > ../results/recheck.md
import json, glob, os, re, statistics as S
os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/..'); O = '../../.run/recheck/out/'
def J(p):
    try: return json.load(open(p))
    except Exception: return {}
B, I, R, T = J('results/bench.json'), J('islands/results/bench.json'), J('results/rapier-src/bench.json'), J('tune/results/bench.json')
C = {os.path.basename(p)[:-5]: J(p) for p in glob.glob('results/raw/bench/custom*.json')}
JT = {}
for l in open('jolt/results.tsv').read().split('\n')[1:]:
    a = l.split('\t')
    if len(a) > 13: JT[(a[0], {'整局现状设置': 'full', '整局不缩减': 'nocut', '定格': 'snap'}[a[1]], a[2], int(a[3]))] = (float(a[7].split('/')[0]), float(a[10].split('/')[0]), float(a[13].split('/')[0]))
def m(d, k): 
    if not d: return None
    d = d.get('summary', d); v = d.get(k); return None if v is None else v[0] if isinstance(v, list) else v['median']
def said(n, kind, s, c):
    k3 = ('mean', 'p95', 'max'); key = f'{kind}-{s}-c{c}'
    d = {'现状': B.get('rapier-' + key), 'islands': I.get('islands-' + key), 'rapier-src': R.get('mt-' + key), 'custom': C.get('custom-' + key), 'rapier-src-单线程': R.get(f'st-{kind}-{s}-c2')}.get(n)
    if n in ('tune-all', 'tune-npm'): d = T.get(f"{'z' if n == 'tune-all' else 'n'}{c}|{'all' if n == 'tune-all' else 'npmfix'}|{s if kind == 'full' else kind + '-' + s}|{c}")
    if n in ('jolt', 'jolt-单线程'): t = JT.get(('jolt' if n == 'jolt' else 'jolt-st', kind, s, c)); return t and dict(zip(k3, t))
    return d and {k: m(d, k) for k in k3}
rows = []; bad = []
for p in sorted(glob.glob(O + '*-c*.json')):
    d = J(p)
    if not d.get('v'): continue
    kind, s, c = d['kind'], d['scene'], d['cores']
    for n, v in d['v'].items():
        q = said(n, kind, s, c); base = d['v'].get('现状', {}).get('med', {}); a = v['med']; w = v['worst']
        dev = {k: (a[k] / q[k] - 1) * 100 for k in ('mean', 'p95', 'max') if q and q.get(k)}
        rows.append((bool(d['st']), {'nocut': 0, 'full': 1, 'snap': 2}[kind], s, c, n, a, w, q, dev, base, v, d['load']))
        for k, x in dev.items():
            if abs(x) > 20: bad.append((n, kind, s, c, k, q[k], a[k], x))
rows.sort(key=lambda r: (r[0], r[1], r[2], r[3]))
N = {0: '不缩减', 1: '整局', 2: '定格'}
print('| 场景 | 核 | 方案 | 平均 中位/最差 | 95 分位 | 最慢一步 | 超 8.3 毫秒 % | 占核 毫秒/步 | 动体 均/峰 | 快几倍（平均/95） | 他自己报的 平均/95/最慢 | 我量的偏多少 % | 别人占的核（最差） |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|')
f = lambda x: f'{x:.2f}' if x < 10 else f'{x:.1f}'
for st, k, s, c, n, a, w, q, dev, b, v, load in rows:
    print(f"| {N[k]} {s} | {c} | {n} | {f(a['mean'])} / {f(w['mean'])} | {f(a['p95'])} / {f(w['p95'])} | {f(a['max'])} / {f(w['max'])} | {a['over8']:.1f} | {f(a['cpu'])} | {a['act']:.0f} / {a['peak']} | {b['mean'] / a['mean']:.2f} / {b['p95'] / a['p95']:.2f} | " + (' / '.join(f(q[x]) if q.get(x) else '—' for x in ('mean', 'p95', 'max')) if q else '没报') + ' | ' + ' / '.join(f'{dev[x]:+.0f}' if x in dev else '—' for x in ('mean', 'p95', 'max')) + f" | {w['others']:.2f} |")
print('\n差超过两成的：')
for x in sorted(bad, key=lambda x: (x[4], x[0])): print(f'- {x[0]} {x[1]} {x[2]} {x[3]} 核 {x[4]}：报 {x[5]}，量 {x[6]}（{x[7]:+.0f}%）')
h = [r for r in rows if len(r[10]['hash']) != 1]; print('\n五遍位姿不全同的：', [(r[2], r[3], r[4]) for r in h] or '没有'); print('计时之外的活（毫秒每步，最大）：', max((r[5]['hidden'], r[4], r[2], r[3]) for r in rows) if rows else '')
