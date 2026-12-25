#!/usr/bin/env python3
"""多种子对照：out/mw/<场景>-<方案>-<种子>.txt。每项给中位，和原样 Rapier 做秩和检验（正态近似），p 小于 0.01 的打星。mw.py 目录"""
import sys, glob, os, math, re
D = {}
for f in glob.glob(sys.argv[1] + '/*.txt'):
    m = re.match(r'(\w+)-(\w+)-(\d+)\.txt', os.path.basename(f)); 
    if not m: continue
    for l in open(f, encoding='utf8'):
        p = l.split()
        if len(p) != 2 or '/' in p[1]: continue
        try: D.setdefault(m[1], {}).setdefault(p[0], {}).setdefault(m[2], []).append(float(p[1]))
        except ValueError: pass
def mw(a, b):
    r = sum((x > y) + .5 * (x == y) for x in a for y in b); n, m = len(a), len(b); allv = a + b; t = sum(c ** 3 - c for c in (allv.count(v) for v in set(allv))); N = n + m; s = math.sqrt(max(1e-9, n * m / 12 * ((N + 1) - t / (N * (N - 1))))); return math.erfc(abs(r - n * m / 2) / s / math.sqrt(2))
for s, K in D.items():
    V = [v for v in ('rapier', 'k1', 'k4', 'k8') if any(v in q for q in K.values())]; print(f'== {s}  ' + '  '.join(f'{v}({max(len(q.get(v, [])) for q in K.values())} 个种子)' for v in V))
    for k, q in K.items():
        a = q.get('rapier', []); med = lambda L: sorted(L)[len(L) // 2]
        if not a: continue
        out = []
        for v in V:
            L = q.get(v, []); 
            if L: out.append(f'{med(L):.4g}' + (f' p={mw(a, L):.3f}' + ('*' if mw(a, L) < .01 else '') if v != 'rapier' else f' [{min(L):.4g} … {max(L):.4g}]'))
        print(f'{k:<26}' + '  |  '.join(out))
