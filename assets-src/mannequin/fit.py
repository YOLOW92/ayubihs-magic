#!/usr/bin/env python3
"""替身碰撞盒的两处修正：python3 assets-src/mannequin/fit.py（打包取回后跑，ship.sh 会自动跑；重复跑没事）
一、破坏模块把每只盒子往里收 12 毫米（state.ts 里防相邻件卡住的缝），人偶一醒就往下沉 12 毫米，8 毫米厚的底座盘整个没进地里。所以着地的盒子往下多伸 12 毫米。
二、坐姿。一件只能有一只盒子。坐着的胯腿是折的，整件的外形盒子从腰一直包到脚，和椅面叠在一起，一醒就被弹开。
改成：胯那只盒子只包坐在椅面上的骨盆，另一条腿的盒子只包小腿，躯干的盒子不低于椅面。件心是矩阵的参照点，跟着盒子走，替身和配方表一起改，画出来不变。"""
import json, math, os
P = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/mannequin/')
#        件号: (件心, 半边长)。椅面顶 0.46 米，收过以后 0.448；胯的底面收过以后正好搁在上面
FIX = {'r21': {1: ([0, 0.546, -0.105], [0.16, 0.110, 0.14]), 2: ([-0.11, 0.215, 0.34], [0.045, 0.21, 0.09])},
       'r22': {1: ([0.02, 0.546, -0.12], [0.18, 0.110, 0.14]), 2: ([-0.15, 0.215, 0.38], [0.065, 0.21, 0.11]), 3: ([0.0007, 0.80, -0.1916], [0.2114, 0.33, 0.1366])}}
NAME = {1: 'hips', 2: 'leg', 3: 'torso'}
F = json.load(open(P + 'dummies.json')); n = m = 0; GAP = 0.012
for r in F['recipes']:
    f = P + r['proxy'] + '.json'; A = json.load(open(f)); b = next((p for p in A['pieces'] if p['p'] == 'base'), None)
    if b and b['t'][1] - A['protos']['base']['half'][1] > -GAP + 1e-4: A['protos']['base']['half'][1] = round(b['t'][1] + GAP, 4); m += 1
    for i, (c, h) in FIX.get(r['id'], {}).items():
        k = next(j for j, p in enumerate(r['parts']) if p['i'] == i); q, a = r['parts'][k], A['pieces'][k]; assert a['p'] == NAME[i] and a['t'] == q['c']
        d = [q['c'][j] - c[j] for j in range(3)]
        if max(map(abs, d)) < 1e-6: continue
        q['c'] = c; q['r'] = round(q['r'] + math.hypot(*d), 3); a['t'] = c; pr = A['protos'][NAME[i]]; pr['half'] = h; n += 1
        for b in pr['chunks']: b['pos'] = [round(b['pos'][j] + d[j], 4) for j in range(3)]
    json.dump(A, open(f, 'w'), separators=(',', ':'))
json.dump(F, open(P + 'dummies.json', 'w'), separators=(',', ':')); print(f'底座改了 {m} 个，坐姿改了 {n} 件')
