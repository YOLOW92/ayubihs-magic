"""把要用到的字从 Noto Sans CJK JP Bold 取出轮廓，曲线拆两段、去掉多余的点，三角化后存成 glyphs.json（em=1，y 向上，基线 0）。
本机跑一次就行，几秒：uv run --no-project --with fonttools --with mapbox-earcut --with numpy python assets-src/station/glyphs.py
只用字形，不分发字体文件；来源见 CREDITS.md。"""
import json, os, sys
import numpy as np, mapbox_earcut as ec
from fontTools.ttLib import TTCollection
from fontTools.pens.recordingPen import DecomposingRecordingPen
CH = '霞ヶ原駅西東南北口きっぷうりば改札番のりば月見台桜木方面タクシー喫煙所地下鉄運転見合わせ調整中停止お手洗精算駐輪禁者以外立入関係非常ボタン号車急行各乗降左右側通待室足元注意電発次先普特別回送当到着'
CH += ''.join(chr(c) for c in range(0x3041, 0x3094)) + ''.join(chr(c) for c in range(0x30a1, 0x30f7)) + '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,:-/→←↑↓・ー～（）「」'
F = [f for f in TTCollection('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc').fonts if 'JP' in f['name'].getDebugName(1) and 'Mono' not in f['name'].getDebugName(1)][0]
gs, cm, U, tol = F.getGlyphSet(), F.getBestCmap(), F['head'].unitsPerEm, .0035
def simp(P):
    """闭合轮廓：反复去掉离两邻连线最近的点，直到都超过 tol"""
    P = [np.array(p) for p in P]
    while len(P) > 4:
        d = []
        for i in range(len(P)): a, b, p = P[i - 1], P[(i + 1) % len(P)], P[i]; l = np.linalg.norm(b - a); d.append(abs(np.cross(b - a, p - a)) / l if l > 1e-9 else 0)
        k = int(np.argmin(d))
        if d[k] > tol: break
        P.pop(k)
    return P
area = lambda P: sum(P[i - 1][0] * P[i][1] - P[i][0] * P[i - 1][1] for i in range(len(P))) / 2
def inside(p, Q):
    c = False
    for i in range(len(Q)):
        a, b = Q[i - 1], Q[i]
        if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]: c = not c
    return c
out = {}
np.cross = lambda a, b, _c=np.cross: a[0] * b[1] - a[1] * b[0]
for ch in dict.fromkeys(CH):
    g = cm.get(ord(ch))
    if not g: print('没有字', ch); continue
    pen = DecomposingRecordingPen(gs); gs[g].draw(pen); C, cur = [], []
    for op, a in pen.value:
        if op == 'moveTo': cur = [a[0]]
        elif op == 'lineTo': cur.append(a[0])
        elif op == 'curveTo': p = [np.array(q, float) for q in (cur[-1], *a)]; cur += [tuple((1 - t) ** 3 * p[0] + 3 * (1 - t) ** 2 * t * p[1] + 3 * (1 - t) * t * t * p[2] + t ** 3 * p[3]) for t in (.5, 1)]
        elif op in ('closePath', 'endPath'): C.append(simp([(x / U, y / U) for x, y in (cur[:-1] if len(cur) > 1 and np.allclose(cur[0], cur[-1]) else cur)]))
    # 重叠的同向轮廓各自成片；反向的归到包着它的那片当洞
    sg = np.sign(area(max(C, key=lambda c: abs(area(c)))) ) if C else 1; V, T, K = [], [], []
    for o in [c for c in C if np.sign(area(c)) == sg]:
        hs = [h for h in C if np.sign(area(h)) != sg and inside(h[0], o)]; P = list(o); ends = [len(P)]
        for h in hs: P += list(h); ends.append(len(P))
        t = ec.triangulate_float64(np.array(P, np.float64), np.array(ends, np.uint32)).reshape(-1, 3); b = len(V); V += [[round(float(x), 4), round(float(y), 4)] for x, y in P]
        for i, j, k in t:
            q = np.array([P[i], P[j], P[k]]); T.append([int(b + v) for v in ((i, j, k) if np.cross(q[1] - q[0], q[2] - q[0]) > 0 else (i, k, j))])
        s = 0
        for e in ends: K.append([b + i for i in range(s, e)]); s = e
        if sg < 0: K[-len(ends):] = [k[::-1] for k in K[-len(ends):]]
    out[ch] = dict(w=round(F['hmtx'][g][0] / U, 4), v=V, t=T, c=K)
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'glyphs.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(out), '字；三角形', {c: len(out[c]['t']) for c in '霞ヶ原駅西口改札番月見台方面1K'})
