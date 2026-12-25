"""断茬：整件还在、隔壁那件没了，接缝处不该是一刀切的直边。这里给每种梁板柱墙的每个方向做一小段（约 1.2 米长）参差的断茬，带钢筋，
按隔壁那件在不在决定露不露（src/destruction/ruin/edge.ts）。贴面，不参与碰撞，不超出原来边线 22 厘米。
外皮取自这件边上 26 厘米的一条，翻过去接着画，所以颜色和贴图是连着的。"""
import math, zlib
import numpy as np
import chunk
from field import vnoise
B, SEG = .26, 1.25

def clip(poly, ax, v, keep):
    """凸多边形（每行是一个角的全部数）按坐标轴平面裁，留 keep*(x-v)<=0 的一边"""
    d = keep * (poly[:, ax] - v); out = []
    for i in range(len(poly)):
        j = (i + 1) % len(poly)
        if d[i] <= 0: out.append(poly[i])
        if (d[i] < 0) != (d[j] < 0) and d[i] != d[j]: t = d[i] / (d[i] - d[j]); out.append(poly[i] + (poly[j] - poly[i]) * t)
    return np.array(out) if len(out) >= 3 else None

def band(m, u, v, edge, v0, seg):
    """边上那一条的外表面，翻到边线外面"""
    P, N = m['P'], m['N']; fn = chunk.unit(chunk.tnorm(P)); rows = []
    for i in np.flatnonzero((np.abs(fn[:, u]) < .3) & (m['lay'] != chunk.BROKEN) & (m['lay'] != chunk.REBAR) & (P[:, :, u].max(1) > edge - B) & (P[:, :, v].max(1) > v0 - seg / 2) & (P[:, :, v].min(1) < v0 + seg / 2)):
        q = np.c_[P[i], N[i], m['U'][i], m['C'][i]]
        for ax, w, k in ((u, edge - B, -1), (v, v0 - seg / 2, -1), (v, v0 + seg / 2, 1)):
            q = clip(q, ax, w, k)
            if q is None: break
        if q is None: continue
        q[:, u] = 2 * edge - q[:, u]; q[:, 3 + u] *= -1; q = q[::-1]
        for j in range(1, len(q) - 1): rows.append((q[[0, j, j + 1]], m['lay'][i], m['seed'][i]))
    return rows

def make(m, kind, mat, half, u, v, var, name):
    half = np.asarray(half, float); t = 3 - u - v; edge = float(half[u]); wide = kind in ('column', 'beam', 'core') and half[v] < .5; seg = 2 * float(half[v]) if wide else min(SEG, 2 * float(half[v])); lab = chunk.comps(m['P']); big = np.bincount(lab, np.linalg.norm(chunk.tnorm(m['P']), axis=1)); m = {k: x[big[lab] > .2 * big.max()] for k, x in m.items()}
    best = None
    for c in ([0.] if wide else np.linspace(-half[v] + seg / 2, half[v] - seg / 2, 5)):
        r = band(m, u, v, edge, c, seg); a = sum(np.linalg.norm(np.cross(q[1, :3] - q[0, :3], q[2, :3] - q[0, :3])) for q, l, _ in r if l not in (8, 9, 10, 18, 19, 27)) if r else 0
        if best is None or a > best[0] * 1.03: best = (a, c, r)
    a, v0, r = best
    if not r: return None
    zs = np.concatenate([q[:, t] for q, l, _ in r if np.linalg.norm(np.cross(q[1, :3] - q[0, :3], q[2, :3] - q[0, :3])) > 2e-3] or [r[0][0][:, t]]); z0, z1 = float(zs.min()), float(zs.max()); e = np.eye(3)
    q = np.zeros((4, 3)); q[:, u] = edge + B; q[:, t] = [z0, z1, z1, z0]; q[:, v] = [v0 - seg / 2, v0 - seg / 2, v0 + seg / 2, v0 + seg / 2]; q = q if np.cross(q[1] - q[0], q[2] - q[0])[u] > 0 else q[::-1]; cap = q[[[0, 1, 2], [0, 2, 3]]]; n = len(r)
    M = dict(P=np.concatenate([np.array([x[0][:, :3] for x in r]), cap]), N=np.concatenate([np.array([x[0][:, 3:6] for x in r]), np.tile(e[u], (2, 3, 1))]), U=np.concatenate([np.array([x[0][:, 6:8] for x in r]), np.zeros((2, 3, 2))]), C=np.concatenate([np.array([x[0][:, 8:12] for x in r]), np.tile([.9, .1, 0, 0.], (2, 3, 1))]), lay=np.r_[[x[1] for x in r], 2, 2].astype(int), seed=np.r_[[x[2] for x in r], .5, .5]); sd = zlib.crc32(name.encode()) % 4093
    def extra(p):
        s = p[:, v] - v0; w = np.array([vnoise(x * 2.7 + var * 7.3, z * 1.9, var * 3.1, sd) * .62 + vnoise(x * 8.1, z * 6., var * 5.7, sd + 5) * .38 for x, z in zip(s, p[:, t])]); reach = .025 + .235 * np.clip((w - .28) / .5, 0, 1) ** 1.35
        if not wide: reach = .02 + (reach - .02) * np.clip((seg / 2 - np.abs(s)) / .10, 0, 1)
        return np.maximum(0, B - reach - .02)
    h2 = half.copy(); h2[u] += B + .12; R = chunk.redo(M, kind, mat, h2, [0, 0, 0], sd + var * 97, 330 if not wide else 420, extra, 5 if not wide else 8, .75)
    if not R: return None
    for g in R[:2]: g['P'][:, u] -= edge; g['P'][:, v] -= v0
    return R

def rows(J, meshes):
    """哪一件的哪一段边、隔壁是谁。每行：件、件上盖着这段的碎块序号、隔壁件、隔壁盖着这段的碎块序号、网格号、件坐标里的位置 3、转不转 180 度"""
    pcs, pr = J['pieces'], J['protos']; solid = {'slab', 'wall', 'beam', 'column', 'core', 'stair'}; Q = []
    for q in pcs:
        x, y, z, w = q.get('q', [0, 0, 0, 1]); R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]); Q.append((R, np.array(q['t'], float), np.array(pr[q['p']]['half'], float)))
    adj = {}
    for a, b, _ in J['links']: adj.setdefault(a, []).append(b); adj.setdefault(b, []).append(a)
    def cover(i, w):
        """世界点落在这件的哪块碎块上"""
        R, t, _ = Q[i]; l = R.T @ (w - t); c = pr[pcs[i]['p']]['chunks']
        return min(range(len(c)), key=lambda k: float(np.linalg.norm(np.maximum(0, np.abs(l - c[k]['pos']) - c[k]['half']))) + .05 * float(np.linalg.norm(l - np.array(c[k]['pos'])))) if c else -1
    out = []
    for i, q in enumerate(pcs):
        p = pr[q['p']]
        for (name, u, v, var, wide, seg), mid in meshes.items():
            if name != q['p']: continue
            R, t, h = Q[i]; th = 3 - u - v; n = 1 if wide else max(1, round(2 * h[v] / SEG))
            for sg in (1, -1):
                for k in range(n):
                    if (k + (sg < 0)) % 2 != var and not wide: continue
                    if wide and var != (i + (sg < 0)) % 2: continue
                    c = np.zeros(3); c[u] = sg * h[u]; c[v] = 0 if wide else -h[v] + 2 * h[v] * (k + .5) / n; o = c.copy(); o[u] += sg * .12; wp = R @ o + t; nb = -1
                    for j in adj.get(i, []):
                        a = pr[pcs[j]['p']]
                        if a['kind'] not in solid or a['mat'] not in ('concrete', 'tile', 'brick') or a['kind'] == 'column' and p['kind'] != 'beam' and p['kind'] != 'column' or p['kind'] == 'slab' and a['kind'] not in ('slab', 'wall') or p['kind'] == 'wall' and a['kind'] != 'wall': continue
                        Rj, tj, hj = Q[j]
                        if (np.abs(Rj.T @ (wp - tj)) <= hj + .02).all(): nb = j; break
                    if nb >= 0: out.append([i, cover(i, R @ (c - np.eye(3)[u] * sg * .1) + t), nb, cover(nb, wp), mid, *[round(float(x), 3) for x in c], 0 if sg > 0 else 1])
    return out
