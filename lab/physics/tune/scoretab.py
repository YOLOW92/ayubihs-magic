#!/usr/bin/env python3
"""scores.sh 的一批结果列表：tune/scoretab.py <批名> [场景] [基准名]。每格是五份的中位；超出基准五份范围（两头各放宽四分之一）的带箭头。"""
import json, glob, sys, os, statistics as st
b = sys.argv[1]; only = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] != '-' else None; base = sys.argv[3] if len(sys.argv) > 3 else 'base'; D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../.run/tune/s', b); R = {}
for f in glob.glob(D + '/*.json'):
    s, v, j = os.path.basename(f)[:-5].split('@'); R.setdefault(s, {}).setdefault(v, []).append(json.load(open(f))['rows'][0]['score'])
K = ['动能_降到百分之一_秒', '停稳_剩百分之五在动_秒', '结束时还在动', '凭空多出的能量_比峰值动能', '穿插_该碰的_中位_毫米', '穿插_该碰的_95分位_毫米', '穿插_该碰的_最深_毫米', '穿插_超过5厘米_每刻对数', '穿过去了_次', '掉到地下_体数', '抖动_中位_毫米每秒', '抖动_95分位_毫米每秒', '堆_九成高_米', '堆_体积_立方米', '坡角_中位_度', '散布_中位_米', '悬空_件', '空中加速度_中位']
f = lambda v: '∞' if v == float('inf') else f'{v:.3g}'
def pad(s, n): return s + ' ' * max(0, n - sum(2 if ord(c) > 255 else 1 for c in s))
for s in sorted(R):
    if only and s != only: continue
    V = [base] + sorted(v for v in R[s] if v != base); print(f'\n== {s}（每个 {len(R[s][base])} 份）\n' + pad('', 28) + pad(base + '（范围）', 26) + ''.join(pad(v, 11) for v in V[1:]))
    keys = [k for k in K if k in R[s][base][0]] ; miss = [k for k in R[s][base][0] if k not in K] if '-a' in sys.argv else []
    for k in keys + miss:
        B = [r[k] if r[k] is not None else float('inf') for r in R[s][base]]; lo, hi = min(B), max(B); m = (hi - lo) * .25 if hi < 1e9 else 0; line = pad(k, 28) + pad(f'{f(st.median(B))}（{f(lo)}…{f(hi)}）', 26)
        for v in V[1:]:
            x = st.median([r[k] if r[k] is not None else float('inf') for r in R[s][v]]); line += pad(f(x) + ('↑' if x > hi + m + 1e-9 else '↓' if x < lo - m - 1e-9 else ''), 11)
        print(line)
