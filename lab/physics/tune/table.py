#!/usr/bin/env python3
"""把 final.sh 取回的几批收成一张表：tune/table.py <批名…>。写 results/bench.json（只留摘要）并打印。基准叫 base 或 npm，没有就用擂台 ../results/bench.json 里的 rapier。"""
import json, glob, os, sys
H = os.path.dirname(os.path.abspath(__file__)); D = H + '/../../../.run/tune/res/'; R = {}
try: R = json.load(open(H + '/results/bench.json'))
except FileNotFoundError: pass
for b in sys.argv[1:]:
    for f in sorted(glob.glob(D + b + '/*.json')):
        v, s, c = os.path.basename(f)[:-5].split('@'); j = json.load(open(f)); q = j['summary']; act = j.get('act') or [0]
        R[f'{b}|{v}|{s}|{c[1:]}'] = dict(batch=b, variant=v, scene=s, cores=int(c[1:]), x=j['args'].get('x', ''), hz=j['args'].get('hz', '60'), reps=len(j['reps']), date=j['date'], cpu=j['cpu'], load=j['load'], others=q['others']['median'], active=round(sum(act) / len(act)), peak=max(act), **{k: [q[k]['median'], q[k]['worst']] for k in ('mean', 'p95', 'p99', 'max', 'over8', 'over16')})
os.makedirs(H + '/results', exist_ok=True); json.dump(R, open(H + '/results/bench.json', 'w'), ensure_ascii=False, indent=0)
A = json.load(open(H + '/../results/bench.json')); arena = {(('nocut-' if r['kind'] == 'nocut' else 'snap-' if r['kind'] == 'snap' else '') + r['scene'], r['cores']): r for r in A.values() if r['engine'] == 'rapier'}
sel = [r for r in R.values() if r['batch'] in sys.argv[1:]] if len(sys.argv) > 1 else list(R.values())
print('场景            核 变体       动体      平均 中/差       95分位 中/差     最慢 中/差      对基准平均')
for r in sorted(sel, key=lambda r: (r['scene'], r['cores'], r['variant'] not in ('base', 'npm'), r['variant'])):
    b = next((q for q in sel if q['scene'] == r['scene'] and q['cores'] == r['cores'] and q['variant'] in ('base', 'npm')), None); m = b['mean'][0] if b else (arena[(r['scene'], r['cores'])]['mean']['median'] if (r['scene'], r['cores']) in arena else None)
    print(f"{r['scene']:<16}{r['cores']:>2} {r['variant']:<10}{r['active']:>4}/{r['peak']:<5} {r['mean'][0]:>6.2f}/{r['mean'][1]:<6.2f} {r['p95'][0]:>6.2f}/{r['p95'][1]:<6.2f} {r['max'][0]:>6.1f}/{r['max'][1]:<6.1f} " + (f"{(1 - r['mean'][0] / m) * 100:+5.0f}%" + ('' if b else '（对擂台表）') if m else ''))
