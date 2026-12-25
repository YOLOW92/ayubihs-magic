#!/usr/bin/env python3
"""把正式跑分收成一张 tsv，和 ../results/bench.json 里的现状（Rapier）并排。每格 中位/最差，毫秒每步。由 final.sh get 调用"""
import json, glob, os, sys
D = os.path.dirname(os.path.abspath(__file__)); base = json.load(open(D + '/../results/bench.json')); R = {}
for f in glob.glob(sys.argv[1] + '/*.json'):
    n = os.path.basename(f)[:-5]; j = json.load(open(f)); k = next(q for q in ('nocut', 'snap', 'full') if f'-{q}-' in n); e, r = n.split(f'-{k}-'); s, c = r.rsplit('-c', 1); R[(e, k, s, int(c))] = j
K = {'full': '整局现状设置', 'nocut': '整局不缩减', 'snap': '定格'}; v = lambda q, k: f"{q[k]['median']}/{q[k]['worst']}"
print('\t'.join('引擎 跑法 场景 核 线程 动体均/峰 现状平均 平均 快几倍 现状95分位 95分位 快几倍 现状最慢 最慢 占核毫秒每步 别人占的核 各遍位姿相同'.split()))
for (e, k, s, c), j in sorted(R.items(), key=lambda t: (t[0][0], t[0][3], list(K).index(t[0][1]), t[0][2])):
    q = j['summary']; b = base.get(f'rapier-{k}-{s}-c{c}'); a = j.get('act') or [0]; x = lambda m: f"{b[m]['median'] / q[m]['median']:.1f}" if b else '—'
    print('\t'.join(map(str, [e, K[k], s, c, j['args'].get('threads'), f'{round(sum(a) / len(a))}/{max(a)}', v(b, 'mean') if b else '—', v(q, 'mean'), x('mean'), v(b, 'p95') if b else '—', v(q, 'p95'), x('p95'), v(b, 'max') if b else '—', v(q, 'max'), q['cpuPerStep']['median'], q['others']['median'], '是' if len({r['hash'] for r in j['reps']}) == 1 else '否'])))
