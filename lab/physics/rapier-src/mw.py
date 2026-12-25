#!/usr/bin/env python3
"""现状和自编版各跑一批种子，逐项做秩和检验（正态近似）。mw.py [文件名，默认 seeds10] [版本，默认 all]，读 results/rapier-src/ 下的那份。z 绝对值过 2 才算有差别；一次比几十项，难免有一两项碰巧过线。"""
import json, os, math, statistics as st, sys
J = json.load(open(os.path.dirname(os.path.abspath(__file__)) + '/../results/rapier-src/' + (sys.argv[1] if len(sys.argv) > 1 else 'seeds10') + '.json')); B = sys.argv[2] if len(sys.argv) > 2 else 'all'; big = lambda v: '没有' if abs(v) >= 1e9 else f'{v:.3g}'
for s in sorted({k.split('/')[1] for k in J}):
    a, b = J['npm/' + s], J[B + '/' + s]; print(f'\n## {s}（各 {len(a)} 个种子）\n\n| 项 | 现状 中位 [最小, 最大] | 自编 中位 [最小, 最大] | z |\n|---|---|---|---|')
    for q in a[0]:
        A = [r[q] for r in a]; C = [r[q] for r in b]; n, m = len(A), len(C); u = sum((x < y) + 0.5 * (x == y) for x in A for y in C); z = (u - n * m / 2) / math.sqrt(n * m * (n + m + 1) / 12)
        if len(set(A + C)) > 1: print(f'| {q} | {big(st.median(A))} [{big(min(A))}, {big(max(A))}] | {big(st.median(C))} [{big(min(C))}, {big(max(C))}] | {z:+.1f}{" *" if abs(z) > 2 else ""} |')
