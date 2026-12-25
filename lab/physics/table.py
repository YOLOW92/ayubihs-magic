#!/usr/bin/env python3
"""把 results/raw/bench/*.json 收成一张表，写 results/<引擎>.md 和 results/bench.json（只留摘要，不带逐步曲线）。用法：lab/physics/table.py"""
import json, glob, os
D = os.path.dirname(os.path.abspath(__file__)); R = {}
for f in sorted(glob.glob(D + '/results/raw/bench/*.json')):
    j = json.load(open(f)); n = os.path.basename(f)[:-5]; e, kind, rest = n.split('-', 2) if n.split('-', 2)[1] in ('full', 'snap', 'nocut') else n.rsplit('-', 3)[:3]; s, c = rest.rsplit('-c', 1); q = j['summary']; act = j.get('act') or [0]
    R[n] = dict(engine=e, kind=kind, scene=s, cores=int(c), src=j['src'], date=j['date'], cpu=j['cpu'], load=j['load'], threads=j['args'].get('threads'), others=q['others'], mean=q['mean'], p95=q['p95'], p99=q['p99'], max=q['max'], over8=q['over8'], over16=q['over16'], cpuPerStep=q['cpuPerStep'], denoised={k: v for k, v in j['denoised'].items() if k != 'curve'}, seg=j.get('seg'), timers=j.get('engineTimers'), active_mean=round(sum(act) / len(act)), active_peak=max(act), hash=sorted({r['hash'] for r in j['reps']}), reps=len(j['reps']))
json.dump(R, open(D + '/results/bench.json', 'w'), ensure_ascii=False, indent=0)
K = {'full': '整局（现状设置）', 'nocut': '整局（不缩减）', 'snap': '定格'}; out = []
for e in sorted({r['engine'] for r in R.values()}):
    L = [r for r in R.values() if r['engine'] == e]; out.append(f'## {e}\n\n| 跑法 | 场景 | 核 | 动体 均/峰 | 平均 | 95 分位 | 99 分位 | 最慢一步 | 超 8.3 毫秒的步 | 占核 毫秒/步 | 别人占的核 |\n|---|---|---|---|---|---|---|---|---|---|---|')
    for r in sorted(L, key=lambda r: (list(K).index(r['kind']), r['scene'], r['cores'])): v = lambda k: f"{r[k]['median']} / {r[k]['worst']}"; out.append(f"| {K[r['kind']]} | {r['scene']} | {r['cores']} | {r['active_mean'] or '—'} / {r['active_peak'] or '—'} | {v('mean')} | {v('p95')} | {v('p99')} | {v('max')} | {r['over8']['median']}% | {r['cpuPerStep']['median']} | {r['others']['median']} |")
    out.append('')
open(D + '/results/bench.md', 'w').write('# 跑分表（每格是几遍的中位 / 最差，毫秒每步）\n\n由 `table.py` 从原始结果生成，别手改。\n\n' + '\n'.join(out)); print('\n'.join(out))
