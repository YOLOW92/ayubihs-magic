#!/usr/bin/env python3
# audit.sh 的结果按场景取三个种子的平均，各方案并排
import json, glob, collections
K = ['生过的体', '在动均值', '在动峰值', '成渣吨', '剩下块吨', '淡出', '停下次数', '又醒', '停前活了几秒', '停时间隙中位', '停时间隙95', '停时离两厘米以上', '停时速度95', '动体里没动的百分比', '每动体挨着', '每动体插2厘米', '每动体插5厘米', '每动体插10厘米', '引擎出错', '引擎超界']
D = collections.defaultdict(dict)
for p in sorted(glob.glob('~/try/.run/recheck/out/audit/*.jsonl')):
    n = p.split('/')[-1].rsplit('-', 1)[0]
    for l in open(p):
        d = json.loads(l); D[d['场景']].setdefault(n, []).append(d)
for s, V in D.items():
    print(f'\n### {s}（{max(len(v) for v in V.values())} 个种子平均）\n| 方案 | ' + ' | '.join(K) + ' |\n|' + '---|' * (len(K) + 1))
    for n in sorted(V, key=lambda n: ['rapier', 'tune-npm', 'tune-all', 'islands', 'jolt', 'rapier-src', 'custom'].index(n)):
        L = V[n]; g = lambda k: [x[k] for x in L if x.get(k) is not None]
        print(f'| {n}×{len(L)} | ' + ' | '.join(('—' if not g(k) else f'{sum(g(k)) / len(g(k)):.4g}') for k in K) + ' |')
