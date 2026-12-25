#!/usr/bin/env python3
"""把 matrix 的一批结果列成表：tune/show.py <批名> [基准名]。每格 平均/95分位/最慢（各遍中位），后面是比基准省百分之几（平均）"""
import json, glob, sys, os, re
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../.run/tune/res', sys.argv[1]); base = sys.argv[2] if len(sys.argv) > 2 else 'base'; R = {}
for f in sorted(glob.glob(D + '/*.json')):
    v, s = os.path.basename(f)[:-5].split('@'); j = json.load(open(f)); R[(v, s)] = j
S = sorted({k[1] for k in R}); V = list(dict.fromkeys(k[0] for k in R)); V.sort(key=lambda v: (v != base, v))
print('变体'.ljust(18) + ''.join(s.ljust(34) for s in S))
for v in V:
    L = []
    for s in S:
        j = R.get((v, s)); b = R.get((base, s))
        if not j: L.append('—'.ljust(34)); continue
        q = j['summary']; m = q['mean']['median']; d = f"{(1 - m / b['summary']['mean']['median']) * 100:+.0f}%" if b else ''; same = b and {r['hash'] for r in j['reps']} == {r['hash'] for r in b['reps']}
        L.append(f"{m:.2f}/{q['p95']['median']:.1f}/{q['max']['median']:.1f} {d}{' 逐位同' if same and v != base else ''}".ljust(34 - (3 if same and v != base else 0)))
    print(v.ljust(20) + ''.join(L))
