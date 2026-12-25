"""摔碎第二次用的小块，和地上的碎石子：python3 bits.py <输出目录>。形状是随机削几刀的凸块，一两个面留着原来的表面（混凝土、瓷砖、抹灰），其余是断面，再走 chunk.py 那一套。
bit0..N 是真刚体（0.2 到 0.6 米），grit0..M 是碎渣（单位大小，grit.ts 按颗缩放）。"""
import math, sys, os
import numpy as np
from scipy.spatial import HalfspaceIntersection, ConvexHull
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import chunk
from ruin import pack
def rock(rng, half, faces, cuts=5):
    """half 半边长；faces 哪几面留原来的表面 {(轴, 正负): (层, 种子)}"""
    H = [[*(np.eye(3)[a] * s), -half[a]] for a in range(3) for s in (1, -1)]; tag = [faces.get((a, s)) for a in range(3) for s in (1, -1)]; keep = {a for a, _ in faces}
    for _ in range(cuts):
        n = rng.normal(size=3)
        for a in keep: n[a] *= .25
        n /= np.linalg.norm(n); far = np.abs(n) @ half; H.append([*n, -far * rng.uniform(.62, .86)]); tag.append(None)
    H = np.array(H); V = HalfspaceIntersection(H, np.zeros(3)).intersections; V = V[np.isfinite(V).all(1)]; h = ConvexHull(V); P, N, L, S = [], [], [], []
    for t, e in zip(h.simplices, h.equations):
        q = V[t]; q = q if np.cross(q[1] - q[0], q[2] - q[0]) @ e[:3] > 0 else q[::-1]; k = int(np.argmin([np.linalg.norm(w[:3] - e[:3]) + abs(w[3] - e[3]) for w in H])); g = tag[k]; P.append(q); N.append([e[:3]] * 3); L.append(g[0] if g else 2); S.append(g[1] if g else .5)
    P = np.array(P); N = np.array(N); a = np.abs(N[:, 0]).argmax(1); U = np.stack([np.where(a[:, None] == 0, P[:, :, 2], P[:, :, 0]), np.where(a[:, None] == 1, P[:, :, 2], P[:, :, 1])], -1); return dict(P=P, N=N, U=U, C=np.tile([.95, .2, 0, .1], (len(P), 3, 1)), lay=np.array(L), seed=np.array(S))
if __name__ == '__main__':
    rng = np.random.default_rng(12); M = []; surf = [(0, .3), (1, .4), (3, .1), (4, .2), (7, .3), (0, .6), (1, .1), (22, .3)]
    for i in range(16):
        L = .18 + .38 * ((i + .5) / 16) ** 1.2; th = L * rng.uniform(.38, .75); half = np.array([L, th, L * rng.uniform(.6, .95)]) / 2; f = {} if i % 4 == 3 else {(1, 1): surf[i % 8]}
        if i % 5 == 1: f[(1, -1)] = (0, .4)
        r = chunk.redo(rock(rng, half, f), 'slab' if half[1] * 2 > .12 else 'wall', 'concrete', half * [1.6, 1, 1.6], [0, 0, 0], 100 + i * 7, 230, None, 3, .55); c = r[0]['P'][r[0]['L'] != 12].mean(0)
        for g in r[:2]: g['P'] -= (r[0]['P'].max(0) + r[0]['P'].min(0)) / 2 * 0 + c
        M += [(f'bit{i}', r[0]), (f'bit{i}_l', r[1])]; print(f'bit{i}', np.round(np.ptp(r[0]['P'], axis=0), 2), r[2])
    # 碎石子：不进物理，几千颗，每颗六十来个三角形；按最长半边 1 归一，材质用灰的混凝土层
    for i, flat in enumerate((.5, .42, .6, .5, .34, .62, .26)):
        L = .3; half = np.array([L * rng.uniform(.8, 1), L * flat * 1.15, L * rng.uniform(.62, .85)]) / 2; r = chunk.redo(rock(rng, half, {}, 6), 'wall', 'concrete', half * 3, [0, 0, 0], 700 + i * 13, 200, None, 1, 0.); g = r[1]; T = g['P'][g['I']]; T = (T - (g['P'].max(0) + g['P'].min(0)) / 2) / np.abs(g['P'] - (g['P'].max(0) + g['P'].min(0)) / 2).max(); N = chunk.soften(T, 30); k = np.abs(chunk.unit(chunk.tnorm(T))).argmax(1); U = np.stack([np.where(k[:, None] == 0, T[:, :, 2], T[:, :, 0]), np.where(k[:, None] == 1, T[:, :, 2], T[:, :, 1])], -1) * .16 + i * .37
        O = chunk.Mesh(); O.add(T, N, U, 16, (i % 8 + .4) / 8, np.stack([np.clip(.62 + .3 * N[:, :, 1], .3, .95), np.full(N.shape[:2], .08), np.zeros(N.shape[:2]), np.full(N.shape[:2], .25)], -1)); o = O.out(); M.append((f'grit{i}', o)); print(f'grit{i}', len(o['I']), len(o['P']))
    print('包', pack(sys.argv[1] + '/bits.bin', M))
