"""选材试穿：掀翻、倒地、起身的候选，看衣服在哪些姿势下会坏。只用来挑，不进游戏"""
import pack; from mocap import get
Q = dict(fb=('cmu:90_17', 2.8, 4.0), ff=('cmu:90_16', 2.9, 4.0), up1=('cmu:139_16', 1.4, 3.8), up2=('cmu:139_18', 1.4, 4.8), stag=('cmu:76_03', 1.0, 2.4), duck=('cmu:76_03', 6.6, 8.0), cold=('cmu:80_41', 1.2, 6.0), hard=('cmu:127_05', .25, 1.9)); C = {}
for k, (n, a, b) in Q.items(): L, r = get(n, a, b); C[k] = dict(L=L, root=r, **(dict(yaw=(0, 0)) if k in ('fb', 'ff', 'up1', 'up2') else {}))
pack.save('tryfall', C)
