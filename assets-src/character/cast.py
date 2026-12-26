"""九个法术的全身动作包 cast.{json,bin}。用法：python3 cast.py
做法：动捕片段打底（腿、胯、躯干的重心和余势都是真人的），改时间凑上法术的打点；再叠躯干的扭、倾、侧，双手按关键帧反解到掌心该在的位置。
坐标："右、上、前"，原点在两肩关节中间，朝准星方向。段里的时间见 src/character/cast.ts 的表，两边要一起改。"""
import numpy as np, sys
from scipy.spatial.transform import Rotation as R, RotationSpline
from scipy.interpolate import PchipInterpolator, Akima1DInterpolator
import anim as A, pack
from mocap import get, CORE, CI, CP
F = 60
def K(keys, n, fps, lead=0., soft=False):
    """关键帧 {秒: 值或向量} -> 逐帧。默认单调三次，不过冲；soft：过关键帧时不停（甩出去的手、拧的腰），会自然过一点头。lead：整条提前几秒（胯比胸先动）"""
    t = sorted(keys); v = np.array([np.atleast_1d(keys[k]) for k in t], float)
    if len(t) == 1: return np.repeat(v, n, 0)
    x = np.clip(np.arange(n) / fps + lead, t[0], t[-1]); return (Akima1DInterpolator(np.array(t, float), v, axis=0, method='makima') if soft and len(t) > 3 else PchipInterpolator(np.array(t, float), v, axis=0))(x)
def even(S, D, fps):
    """改时间用的对照表：段内每一帧 -> 动捕第几秒。打点之间快慢是滑过去的，不是一段一个速度"""
    n = int(round(D[-1] * fps)) + 1; t = np.arange(n) / fps; return t, (PchipInterpolator(D, S)(np.clip(t, 0, D[-1])) if len(D) > 2 else np.interp(t, D, S))
def ring(t0, a, f=2.6, d=7.):
    """出手以后余下的晃：t0 秒起，幅度 a，每秒 f 下，衰减 d"""
    return lambda t: np.where(t > t0, a * np.exp(-d * np.maximum(t - t0, 0)) * np.sin(2 * np.pi * f * np.maximum(t - t0, 0)), 0)
def src(name, S, D, mir=False, turn=0, fps=F):
    """动捕 S 秒 -> 段内 D 秒"""
    L, r = get(name, S[0], S[-1], fps, mir); t, s = even([x - S[0] for x in S], D, fps); L, r = pack.warp(L, r, s, t, fps)
    if turn: L, r = A.turn(L, r, np.radians(turn))
    return L, r
def src2(name, a, S, D, mir=False, fps=F):
    """同 src，但朝向按动捕第 a 秒摆正，S 可以倒着走（从弓步退回去再下来）"""
    L, r = get(name, a, max(S), fps, mir); t, s = even([x - a for x in S], D, fps); return pack.warp(L, r, s, t, fps)
def steady(d):
    """差的转动接近半圈时，最短方向会忽左忽右；跟着上一帧走"""
    d = d.copy()
    for i in range(1, len(d)):
        l = np.linalg.norm(d[i])
        if l > 1.6 and d[i] @ d[i - 1] < 0: d[i] -= 2 * np.pi * d[i] / l
    return d
def mix(a, b, w, fps=F):
    """两段同长，按 w(t) 从 a 过渡到 b。水平位置先对齐到 w 刚离开 0 的那一刻"""
    (La, ra), (Lb, rb) = a, b; n = min(len(La), len(Lb)); w = K(w, n, fps)[:, 0]; i = int(np.argmax(w > .001)); rb = rb[:n] + [ra[i, 0] - rb[i, 0], 0, ra[i, 2] - rb[i, 2]]; o = np.zeros_like(La[:n])
    for j in range(22):
        d = steady((R.from_matrix(La[:n, j]).inv() * R.from_matrix(Lb[:n, j])).as_rotvec()); o[:, j] = (R.from_matrix(La[:n, j]) * R.from_rotvec(d * w[:, None])).as_matrix()
    return o, ra[:n] * (1 - w[:, None]) + rb * w[:, None]
def E(yaw, lean, side): return (R.from_rotvec(np.outer(np.radians(yaw), [0, 1, 0])) * R.from_rotvec(np.outer(np.radians(lean), [1, 0, 0])) * R.from_rotvec(np.outer(np.radians(side), [0, 0, 1]))).as_matrix()
LED = dict(hips=.045, spine1=.032, spine2=.018, chest=0.)   # 一节节往上传：胯先动，胸最后到
def body(L, r, fps=F, yaw=0, lean=0, side=0, hyaw=0, up=0, fwd=0, right=0, gaze=.75, nod=0, wide=0, knee=0, hlean=0, hside=0, led=1., calm=1., ring=None):
    """躯干（三节脊椎分摊）和胯。yaw 正 = 往左转，lean 正 = 前倾，side 正 = 往右倒；hyaw hlean hside 是胯自己的（腿不跟着转）；up fwd right 是胯挪多少米；wide 两腿各往外张几度；knee 两膝各往外转几度（蹲着时）；gaze：头把躯干的转动找回来多少。
    都可以给关键帧字典。led：胯比胸早动几成；calm：动捕原来的侧歪留几成；ring：{'yaw': ring(...)} 出手后余下的晃"""
    n = len(L); t = np.arange(n) / fps; ring = ring or {}
    def k(v, b='chest', nm=''): x = K(v, n, fps, LED[b] * led)[:, 0] if isinstance(v, dict) else np.broadcast_to(np.asarray(v, float), (n,)); return x + ring[nm](t + LED[b] * led) if nm in ring else x
    G, P = A.fk(r, L)
    if np.ndim(calm) or calm != 1: u = G[:, CI['chest'], :, 1]; side0 = np.degrees(np.arctan2(-u[:, 0], u[:, 1])) * (k(calm) - 1)
    else: side0 = np.zeros(n)
    r = r + np.stack([-k(right), k(up, nm='up'), k(fwd)], 1); L = L.copy(); H = E(k(hyaw, 'hips'), k(hlean, 'hips'), k(hside, 'hips') + side0 * .35); G2 = G.copy(); G2[:, 0] = H @ G[:, 0]
    for b, c in (('spine1', .30), ('spine2', .63), ('chest', 1.)): G2[:, CI[b]] = H @ E(k(yaw, b, 'yaw') * c, k(lean, b, 'lean') * c, k(side, b, 'side') * c + side0 * .65 * c) @ G[:, CI[b]]
    y_, l_, s_, n_ = k(yaw, nm='yaw') + k(hyaw), k(lean, nm='lean') + k(hlean), k(side, nm='side') + k(hside) + side0, k(nod)
    for b, c in (('neck', gaze * .5), ('head', gaze)): G2[:, CI[b]] = E(y_ * (1 - c), l_ * (1 - c) + n_ * (c / gaze if gaze else 1), s_ * (1 - c)) @ G[:, CI[b]]
    w_, o_ = k(wide), k(knee)
    for i in range(22):
        if CORE[i][:-1] == 'thigh': G2[:, i] = E(o_ * (1 if CORE[i][-1] == 'L' else -1), 0 * w_, w_ * (1 if CORE[i][-1] == 'L' else -1)) @ G[:, i]
    for b in ('hips', 'spine1', 'spine2', 'chest', 'neck', 'head', 'thighL', 'thighR'):
        i = CI[b]; L[:, i] = G2[:, i] if CP[i] < 0 else np.swapaxes(G2[:, CP[i]], 1, 2) @ G2[:, i]
    return L, r
unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
def basis(x, y): return np.stack([x, y, np.cross(x, y)], -1)
L1 = np.linalg.norm(A.OFFS[CI['loarmL']]); L2 = np.linalg.norm(A.OFFS[CI['handL']])
def twist(V, Y, s, gh):
    """手相对小臂的转动里，绕小臂那一份（摆动—扭转分解）。推掌时手背正好顺着小臂，拿手背方向量会乱跳"""
    q = R.from_matrix(np.swapaxes(basis(V * s, Y), 1, 2) @ gh).as_quat(); a = 2 * np.arctan2(q[:, 0], q[:, 3]); return s * ((a + np.pi) % (2 * np.pi) - np.pi)
def swivel(p, x, a, b, D, gh, w, s, S0, M, fps):
    """肘往哪边拐：绕"肩到手"这根轴每 7.5 度试一个，挑小臂拧得最少、离原定方向不远、肘不扎进身子、前后帧不跳的一条路（动态规划）。还拧过一百零五度的，手也退一点"""
    n = len(p); H = np.radians(np.arange(-120, 121, 7.5)); m = len(H); q = np.cross(x, p); C_ = np.zeros((n, m)); TWs = np.zeros((n, m))
    for j, h in enumerate(H):
        pp = p * np.cos(h) + q * np.sin(h); U = unit(x * a[:, None] + pp * b[:, None]); V = unit(x * (D - a)[:, None] - pp * b[:, None]); Y = unit(np.cross(U, V)) * -s; tw = twist(V, Y, s, gh); el = S0 + U * L1 - M; deep = np.clip(.17 - np.hypot(el[:, 0], el[:, 2] * 1.2), 0, 1) * (el[:, 1] < .05)
        C_[:, j] = (1.6 * (np.degrees(np.abs(tw)) / 75) ** 4).clip(0, 40) * np.clip(w, .15, 1) + 1.1 * h * h + 60 * deep + 14 * np.clip(el[:, 1] - np.maximum(.02, (S0 + x * D[:, None] - M)[:, 1] * .8), 0, 1); TWs[:, j] = tw
    T_ = 26 * (fps / 60) * (H[:, None] - H[None]) ** 2 * 4; J = C_[0]; B_ = np.zeros((n, m), int)
    for i in range(1, n): z = J[None] + T_; B_[i] = z.argmin(1); J = z.min(1) + C_[i]
    k = np.zeros(n, int); k[-1] = J.argmin()
    for i in range(n - 1, 0, -1): k[i - 1] = B_[i, k[i]]
    h = pack.smooth(H[k], 7 if fps > 40 else 5)[:, None]; pp = p * np.cos(h) + q * np.sin(h); V = unit(x * (D - a)[:, None] - pp * b[:, None]); U = unit(x * a[:, None] + pp * b[:, None]); Y = unit(np.cross(U, V)) * -s; tw = twist(V, Y, s, gh); lim = np.radians(105); m_ = np.abs(tw); t2 = np.where(m_ < lim, tw, np.sign(tw) * lim * (np.pi - m_) / (np.pi - lim))   # 过了一百零五度就往回收，正反两半圈接得上，循环段首尾也接得上
    if fps < 40: t2 = pack.smooth(t2, 9)   # 循环段慢，翻掌多花几帧
    return pp, R.from_rotvec(V * (t2 - tw)[:, None]).as_matrix() @ gh
TW = []   # 手要小臂拧过一百度的地方：这种姿势真人做不出来，得改肘或改掌心
def arm(L, r, side, keys, fps=F, pole=None, clav=.40):
    """一只手按关键帧走。keys：{秒: (位置, 手指方向, 掌心方向, 权重)}，都是"右、上、前"。位置的"上"写 None 就是贴地（掌根离地 4.8 厘米）。左手也写左手自己的坐标（右为正，所以左边是负）"""
    n = len(L); s = 1 if side == 'L' else -1; m = np.array([-1, 1, 1]); kt_ = sorted(keys); fx = unit(np.array([keys[t][1] for t in kt_], float) * m); fp = np.array([keys[t][2] for t in kt_], float) * m; fp = -unit(fp - (fp * fx).sum(1, keepdims=True) * fx); gh = RotationSpline(kt_, R.from_matrix(basis(fx * s, fp)))(np.clip(np.arange(n) / fps, kt_[0], kt_[-1])).as_matrix(); flo = {t: 1. if k[0][1] is None else 0. for t, k in keys.items()}; q = {t: np.concatenate([[k[0][0], -.8 if k[0][1] is None else k[0][1], k[0][2]], [k[3]]]) for t, k in keys.items()}; v = K(q, n, fps, soft=not any(flo.values()) and fps > 40); v[:, 3] = K({t: x[3] for t, x in q.items()}, n, fps)[:, 0]; fl = K(flo, n, fps)[:, 0]; w = np.clip(v[:, 3], 0, 1); L = L.copy()
    hi = np.clip((v[:, 1] - .05) / .45, 0, 1); hi = hi * hi * (3 - 2 * hi) * w; c = CI['clav' + side]; L[:, c] = R.from_rotvec(np.outer(hi * clav * s, [0, 0, 1])).as_matrix() @ L[:, c]
    G, P = A.fk(r, L); u, f, h = CI['uparm' + side], CI['loarm' + side], CI['hand' + side]; M = (P[:, CI['uparmL']] + P[:, CI['uparmR']]) / 2; T = v[:, :3] * m; T[:, 1] += fl * (.048 - M[:, 1] - T[:, 1]); d = T + M - P[:, u]; D = np.clip(np.linalg.norm(d, axis=1), .12, (L1 + L2) * .992); x = unit(d)
    up = v[:, 1]; sm = lambda a, b, z: (lambda q: q * q * (3 - 2 * q))(np.clip((z - a) / (b - a), 0, 1)); hh = sm(.15, .5, up); ot = .75 + hh * .5 - .45 * sm(.1, .35, -up); p = np.stack([ot * s, -.85 + hh * .75, np.full(n, -.35)], 1)
    if pole is not None: p = K(pole, n, fps) * m if isinstance(pole, dict) else np.broadcast_to(np.array(pole, float) * m, (n, 3))
    p = unit(p - (p * x).sum(1, keepdims=True) * x); a = (L1 * L1 - L2 * L2 + D * D) / (2 * D); b = np.sqrt(np.maximum(1e-6, L1 * L1 - a * a)); p, gh = swivel(p, x, a, b, D, gh, w, s, P[:, u], M, fps); U = unit(x * a[:, None] + p * b[:, None]); V = unit(x * (D - a)[:, None] - p * b[:, None]); Y = unit(np.cross(U, V)) * -s
    gu = basis(U * s, Y); gf = basis(V * s, Y)
    an = twist(V, Y, s, gh); b_ = np.abs(an); bad = np.where((b_ > 1.75) & (w > .5))[0]; TW.append((side, [(round(i / fps, 2), int(np.degrees(an[i]))) for i in bad[::max(1, len(bad) // 8)]])) if len(bad) else None; an = np.where(b_ < 1.92, an, np.sign(an) * 1.92 * (np.pi - b_) / (np.pi - 1.92)) * .45   # 小臂分走一部分手的转动；快到半圈时收回去，过界不翻
    gf = R.from_rotvec(V * an[:, None]).as_matrix() @ gf
    par = CP[u]; new = {u: np.swapaxes(G[:, par], 1, 2) @ gu, f: np.swapaxes(gu, 1, 2) @ gf, h: np.swapaxes(gf, 1, 2) @ gh}
    for i, x_ in new.items(): d = steady((R.from_matrix(L[:, i]).inv() * R.from_matrix(x_)).as_rotvec()); L[:, i] = (R.from_matrix(L[:, i]) * R.from_rotvec(d * w[:, None])).as_matrix()
    return L
def swing(L, r, plant, h=.10, fps=F):
    """踩实时段之间的那一脚抬起来：不抬的话贴着地拖过去"""
    L = L.copy(); G, P = A.fk(r, L); t = np.arange(len(L)) / fps
    for s, q in zip('LR', plant):
        arc = np.zeros(len(L)); fo = CI['foot' + s]; XZ = P[:, fo].copy()
        for a, b in zip(q[1::2], q[2::2]):   # 水平先到位，再踩下去
            u = np.clip((t - a) / (b - a), 0, 1); arc += np.sin(np.pi * u) ** 1.2 * h; v = np.clip(u / .84, 0, 1); v = (v * v * (3 - 2 * v))[:, None]; i, j = int(round(a * fps)), int(round(b * fps)); go = P[i, fo] * (1 - v) + P[j, fo] * v; k = (t >= a) & (t <= b); XZ[k, 0] = go[k, 0]; XZ[k, 2] = go[k, 2]
        th, ca = CI['thigh' + s], CI['calf' + s]; T = XZ + np.outer(arc, [0, 1, 0]); d0 = P[:, fo] - P[:, th]; d = T - P[:, th]; l1, l2 = np.linalg.norm(A.OFFS[ca]), np.linalg.norm(A.OFFS[fo]); D = np.clip(np.linalg.norm(d, axis=1), .2, (l1 + l2) * .998); x = unit(d); k = P[:, ca] - P[:, th]; p = k - (k * x).sum(1, keepdims=True) * x + G[:, 0] @ [0, 0, .16]; p = unit(p - (p * x).sum(1, keepdims=True) * x); a = (l1 * l1 - l2 * l2 + D * D) / (2 * D); K_ = x * a[:, None] + p * np.sqrt(np.maximum(1e-6, l1 * l1 - a * a))[:, None]; m = arc > 1e-6
        ar = lambda u, v: (lambda c: R.from_rotvec(unit(c) * np.arctan2(np.linalg.norm(c, axis=1), (unit(u) * unit(v)).sum(1))[:, None]).as_matrix())(np.cross(unit(u), unit(v)) + 1e-12); g1 = ar(k, K_) @ G[:, th]; g2 = ar(P[:, fo] - P[:, ca], x * D[:, None] - K_) @ G[:, ca]; G0h = G[:, 0]
        for i, g, par in ((th, g1, G0h), (ca, g2, g1), (fo, G[:, fo], g2)): L[m, i] = (np.swapaxes(par, 1, 2) @ g)[m]
    return L
def face(L, r, want, fps=F):
    """整个人连脚一起转，让胯在每一刻朝 want（度，左为正）。原演员边蹲边转了九十度，这里转回准星"""
    a = np.radians(K(want, len(L), fps)[:, 0]) - pack.smooth(np.unwrap(A.yaw(L)), 5); M = R.from_rotvec(np.outer(a, [0, 1, 0])).as_matrix(); L = L.copy(); L[:, 0] = M @ L[:, 0]; return L, np.einsum('nij,nj->ni', M, r)
def shy(P): d = P[:, CI['uparmL']] - P[:, CI['uparmR']]; return np.unwrap(np.arctan2(-d[:, 2], d[:, 0]))   # 两肩连线朝哪，弯着腰也准
def square(L, r, hip=.4, chest=.5, fps=F):
    """演员侧着身子出招，从背后看成了一条线。整个人和两肩各往准星收回来：1 = 原样，0 = 正对。可以逐帧"""
    n = len(L); f = lambda v: K(v, n, fps)[:, 0] if isinstance(v, dict) else np.full(n, float(v)); a = pack.smooth(np.unwrap(A.yaw(L)), 5); c0 = shy(A.fk(r, L)[1]); d = a * (f(hip) - 1); M = R.from_rotvec(np.outer(d, [0, 1, 0])).as_matrix(); L = L.copy(); L[:, 0] = M @ L[:, 0]; r = np.einsum('nij,nj->ni', M, r)
    c1 = shy(A.fk(r, L)[1]); return body(L, r, fps, yaw=np.degrees(pack.smooth(c0 * f(chest) - c1, 5)), gaze=.0)
LEG = [i for i in range(22) if CORE[i][:-1] in ('thigh', 'calf', 'foot', 'toe')]; STAND = [None]
def soften(L, r, k, fps=F):
    """弓步收浅：腿往站姿靠 k 成，胯跟着升上来，脚还在原来的高度。k 可以给关键帧"""
    if STAND[0] is None: STAND[0] = get('cmu:79_01', 2.40, 2.45, 60)[0][0]
    n = len(L); k = K(k, n, fps)[:, 0] if isinstance(k, dict) else np.full(n, float(k)); low = lambda P: P[:, [CI[x] for x in ('footL', 'footR', 'toeL', 'toeR')], 1].min(1); mid = lambda P: (P[:, CI['footL']] + P[:, CI['footR']]) / 2; P0 = A.fk(r, L)[1]; L = L.copy()
    H = R.from_matrix(L[:, 0]); ya = R.from_rotvec(np.outer(np.unwrap(A.yaw(L)), [0, 1, 0]))
    for i in LEG: q = R.from_matrix(L[:, i]); to = H.inv() * ya * R.from_matrix(STAND[0][i]) if CORE[i][:-1] == 'thigh' else R.from_matrix(np.repeat(STAND[0][i][None], n, 0)); L[:, i] = (q * R.from_rotvec(steady((q.inv() * to).as_rotvec()) * k[:, None])).as_matrix()
    P1 = A.fk(r, L)[1]; r = r.copy(); d = mid(P0) - mid(P1); r[:, 0] += d[:, 0]; r[:, 2] += d[:, 2]; r[:, 1] += low(P0) - low(P1); return L, r
def stoop(L, r, sides, hip=.48, side=0, t=.32, fps=F):
    """手够不着地就再弯一点：找最小的前倾，让两肩低到手臂能撑到地面"""
    pr = lambda v: {0: 0, .13: 0, .29: v, .42: v * 1.03, .92: v * .97, 1.25: 0}
    drop = r[int(.40 * fps), 1] - hip
    for e in range(-10, 56, 2):
        a, b = body(L, r, fps, lean=pr(e), side=pr(side), up={0: 0, .13: 0, .29: -drop * .85, .40: -drop, .92: -drop * .9, 1.25: 0}, gaze=.75); _, P = A.fk(b, a); i = int(t * fps); hi = max(P[i, CI['uparm' + s], 1] for s in sides)
        if hi < .048 + .487: break
    print('  胯', round(float(b[int(.4 * fps), 1]), 2), '再弯', e, '度，肩高', round(hi, 2)); return a, b
def lie(L, r):
    """胯到脖子往右歪几度、往前倾几度"""
    P = A.fk(r, L)[1]; d = P[:, CI['neck']] - P[:, CI['hips']]; return np.degrees(np.arctan2(-d[:, 0], d[:, 1])), np.degrees(np.arctan2(d[:, 2], d[:, 1]))
def plumb(L, r, a, b, fps=F, hip=.09):
    """上身别斜成一根棍：左右歪在 a 度以内照旧，过了越来越硬，最多 b 度；腰背一节节弯回来。胯横向离两脚中间最多 hip 米。a、b 可以给关键帧"""
    n = len(L); f = lambda v: K(v, n, fps)[:, 0] if isinstance(v, dict) else np.full(n, float(v)); a, b = f(a), np.maximum(f(b), f(a) + .5); add = np.zeros(n); s0, _ = lie(L, r); m = np.abs(s0); want = np.where(m <= a, s0, np.sign(s0) * (a + (b - a) * (1 - np.exp(-np.maximum(m - a, 0) / (b - a)))))
    for _ in range(5): add += (want - lie(*body(L, r, fps, side=add, led=0))[0]) / .7
    L, r = body(L, r, fps, side=pack.smooth(add, 7 if fps > 40 else 3), led=0, gaze=1); P = A.fk(r, L)[1]; d = r[:, 0] - (P[:, CI['footL'], 0] + P[:, CI['footR'], 0]) / 2; e = np.clip(d, -hip, hip) - d; r = r.copy(); r[:, 0] += pack.smooth(e, 9 if fps > 40 else 5); return L, r
def reach(k, L, r, t, sides='R', fps=F): G, P = A.fk(r, L); i = int(t * fps); f = lambda b: round(float(np.degrees(np.arctan2(*G[i, CI[b]][[0, 2], 2])))); print(k, '胯朝', f('hips'), '胸朝', f('chest'), '头朝', f('head'), '两脚', np.round(P[i, [CI['footL'], CI['footR']]], 2).tolist(), '膝', np.round(P[i, [CI['calfL'], CI['calfR']], 1], 2).tolist(), '掌根离地', ' '.join(f"{s}{P[i, CI['hand' + s], 1] * 100:.1f}" for s in sides), '两肩高', round(float(P[i, CI['uparmR'], 1]), 2))
def center(L, r, t=0, fps=F, foot=None):
    """水平挪到：t 时刻两脚中点（或指定的脚）落在站立时该在的位置"""
    _, P = A.fk(r, L); i = int(t * fps)
    if foot: c = P[i, CI['foot' + foot]] - [.10 if foot == 'L' else -.10, 0, 0]
    else: c = (P[i, CI['footL']] + P[i, CI['footR']]) / 2
    return r - [c[0], 0, c[2] + .02]
def loopify(L, r): L, r, _ = A.close(L, r, True); return L, r
C = {}
def jerk(k, L):
    a = np.stack([np.degrees(np.linalg.norm((R.from_matrix(L[1:, i]) * R.from_matrix(L[:-1, i]).inv()).as_rotvec(), axis=1)) for i in range(22)], 1); t = sorted(((a[:, i].max(), CORE[i], int(a[:, i].argmax())) for i in range(22)), reverse=True)[:3]; print(k, '转得最快', ' '.join(f'{b}{v:.0f}度@第{f}帧' for v, b, f in t))
def far(L, r):
    """头、前脚、手最远伸到身前几米（fh ff fa），离墙近、站在楼边时照它往后让"""
    _, P = A.fk(r, L); m = lambda *b: float(max(P[:, CI[x], 2].max() for x in b)); return dict(fh=m('head'), ff=m('toeL', 'toeR'), fa=m('handL', 'handR'))
def out(k, L, r, fps=F, **o):
    if TW: print('  拧过头', k, TW); TW.clear()
    s_, f_ = lie(L, r); P_ = A.fk(r, L)[1]; print('   歪', ' '.join(f'{i / fps:.2f}:{s_[i]:.0f}/{f_[i]:.0f}/胯{-r[i, 0]:.2f},{r[i, 1]:.2f}/脚{-P_[i, CI["footL"], 0]:.2f},{-P_[i, CI["footR"], 0]:.2f}' for i in range(0, min(len(L), int(.8 * fps)), max(1, int(fps * .06))))) if '-v' in sys.argv else None
    jerk(k, L); o['at'] = {**o.get('at', {}), **far(L, r)}; C[k] = dict(L=L, root=r, fps=fps, **({'yaw': (0, 0)} if not o.get('loop') else {}), **o)
PF = (0, 0, 1); UP = (0, 1, 0)
# ---------------------------------------------------------------- 1 爆炎：拉弓，一掌推穿。0–0.5 蓄力（按进度取），0.50 松手，0.57 掌到
def blast(k, name, S, g=1.):
    D = [0, .42, .50, .57, .66, .95, 1.35]; L, r = src(name, S, D); L, r = square(L, r, 1, {0: 1, .50: 1, .60: .72, .95: .72, 1.35: 1}); L, r = body(L, r, calm={0: .5, .50: .5, .57: .35, .95: .35, 1.35: .2},
        yaw={0: 0, .25: -20 * g, .42: -25 * g, .50: -27 * g, .57: 0, .63: 10, .74: 4, .95: -2, 1.35: 0}, hyaw={0: 0, .25: -4 * g, .46: -5 * g, .57: -20, .66: -22, 1.1: -7, 1.35: 0}, lean={0: 0, .25: 2, .42: -4, .50: -7, .57: 7, .63: 12, .76: 5, .95: 2, 1.35: 0},
        side={0: 0, .25: 5 * g, .42: 9 * g, .50: 11 * g, .57: -3, .66: -5, .80: 0, 1.35: 0}, up={0: 0, .25: -.05 * g, .42: -.10 * g, .5: -.135 * g, .57: -.08, .66: -.11, .80: -.07, .95: -.05, 1.35: 0}, fwd={0: 0, .25: -.03, .42: -.08 * g, .50: -.13 * g, .57: .07, .66: .13, .82: .07, .95: .03, 1.35: 0}, right={0: 0, .25: .02, .5: .05 * g, .57: .02, .7: -.01, 1.35: 0}, nod=0); L, r = plumb(L, r, 10, 16)
    x = .40 if g == 1 else .34; L = arm(L, r, 'R', {0: ((.30, -.25, .18), (0, .5, .8), (-.3, -.2, 1), .5), .12: ((x - .02, -.16, .16), (.0, .6, .75), (-.2, -.2, 1), .9), .25: ((x, -.03, .04), (.05, .85, .4), (0, -.3, 1), 1), .40: ((x, .0 if g == 1 else -.05, -.08 if g == 1 else .0), (.12, .95, .15), (0, -.10, 1), 1), .50: ((x + .02, -.03 if g == 1 else -.06, .06 if g == 1 else .10), (.12, .97, .08), (0, 0, 1), 1), .535: ((.39, .02, .33), (.10, .98, .06), (0, 0, 1), 1), .57: ((.31, .07, .57), (.06, 1, 0), PF, 1), .63: ((.35, .08, .59), (.08, 1, 0), PF, 1), .72: ((.42, .09, .49), (.10, .97, .12), (0, .05, 1), 1), .84: ((.42, -.03, .40), (.1, .75, .6), (-.05, -.3, 1), .9), 1.02: ((.29, -.32, .32), (0, -.2, 1), (-.5, -.8, .1), 1), 1.35: ((.22, -.45, .10), (0, -.95, .25), (-1, 0, 0), 1)}, pole={0: (.8, -.8, -.3), .40: (.9, -.35, -.5), .5: (.9, -.5, -.3), .57: (.8, -.7, 0), 1.35: (.7, -.8, -.3)})
    L = arm(L, r, 'L', {0: ((-.26, -.25, .25), (0, .4, .9), (.5, 0, .5), .5), .16: ((-.20, -.04, .40), (.05, .8, .55), (.2, -.1, 1), 1), .30: ((-.13, .03, .50), (.05, .95, .3), (.15, -.1, 1), 1), .42: ((-.07, .06, .53), (.08, .97, .2), (.1, 0, 1), 1), .50: ((-.04, .08, .53), (.10, .97, .15), (.1, 0, 1), 1), .565: ((-.24, -.18, .22), (.1, .2, .95), (.9, -.2, 0), 1), .64: ((-.36, -.28, -.14), (-.1, -.2, .8), (.9, -.3, 0), 1), .74: ((-.42, -.24, -.24), (-.4, -.6, -.2), (.6, -.5, -.5), 1), .95: ((-.34, -.36, -.04), (-.1, -.8, .4), (.9, -.2, 0), 1), 1.35: ((-.23, -.45, .08), (0, -.95, .25), (.95, 0, 0), 1)})
    out(k, L, center(L, r), at=dict(go=.5, hit=.57))
blast('c_blast', 'accad:Male2_E4_CrossRight', [.40, .60, .67, .77, .88, 1.15, 1.60]); blast('c_jab', 'accad:Male2_E2_JabRight', [.40, .62, .68, .78, .88, 1.15, 1.60], .55)
# ---------------------------------------------------------------- 2 地裂：单膝砸地，0.29 掌贴地；另一臂甩到身后高处
D = [0, .12, .29, .42, .88, 1.2, 1.55]; L, r = src('cmu:144_28', [8.20, 8.50, 9.00, 9.20, 9.42, 9.80, 10.15], D); L, r = face(L, r, {0: 0, .12: -12, .29: 14, .9: 14, 1.4: 0}); L, r = square(L, r, 1, {0: 1, .12: 1, .29: .3, 1.0: .3, 1.5: .3})
L, r = body(L, r, wide={0: 0, .12: 2, .29: 6, .9: 6, 1.4: 0}, knee={0: 0, .12: 0, .28: -6, .9: -6, 1.4: 0}, yaw={0: 0, .13: -30, .29: 26, .36: 36, .50: 28, .80: 14, 1.3: 0}, hyaw={0: 0, .13: -10, .29: 6, .45: 4, 1.2: 0}, lean={0: 0, .12: -16, .29: 5, .38: 7, .54: -6, .72: -13, .90: -6, 1.3: 0}, side={0: 0, .12: 6, .29: 8, .40: 11, .60: 6, .88: 4, 1.3: 0}, up={0: 0, .06: -.04, .13: .05, .29: 0, .39: -.055, .52: -.02, .66: -.035, .80: -.01, 1.0: 0, 1.2: 0}, nod={0: 0, .12: -12, .29: 12, .38: 16, .56: -14, .75: -26, .95: -16, 1.3: 0}, gaze=.6); L, r = stoop(L, r, 'R', .47, 6); r = center(L, r, 0)
L = arm(L, r, 'R', {0: ((.27, -.30, .20), (.05, -.2, 1), (-.9, -.2, .2), .8), .06: ((.40, .14, .14), (.15, .8, .5), (-.6, .1, .8), 1), .13: ((.30, .58, -.08), (0, 1, -.1), (0, .1, 1), 1), .20: ((.32, .16, .45), (0, .5, .85), (0, -.6, .8), 1), .245: ((.37, -.28, .44), (.1, .2, 1), (0, -.9, .4), 1), .29: ((.38, None, .31), (.25, .05, 1), (0, -1, 0), 1), .88: ((.38, None, .29), (.25, .05, 1), (0, -1, 0), 1), 1.05: ((.22, -.42, .30), (0, -.5, .8), (-.3, -.9, 0), .8), 1.4: ((.2, -.45, .15), (0, -.9, .3), (-1, 0, 0), 0)})
L = arm(L, r, 'L', {0: ((-.28, -.2, .22), (0, .2, .9), (.4, -.8, 0), .7), .13: ((-.34, .04, .34), (.1, .5, .85), (.3, -.7, .5), 1), .24: ((-.50, -.10, .12), (-.7, -.2, .4), (.1, -1, 0), 1), .31: ((-.44, .16, -.28), (-.6, .6, -.5), (0, -.7, -.7), 1), .37: ((-.38, .24, -.34), (-.4, .8, -.45), (-.2, -.5, -.8), 1), .46: ((-.42, .0, -.14), (-.7, .1, .1), (-.1, -.9, -.3), 1), .58: ((-.28, -.30, .18), (-.2, -.3, .9), (.2, -.95, 0), 1), .90: ((-.27, -.31, .17), (-.2, -.35, .9), (.2, -.95, 0), .9), 1.3: ((-.3, -.4, .05), (0, -.9, .3), (1, 0, 0), 0)}, pole={0: (-.7, -.1, -.7), .13: (-.6, -.7, -.3), .26: (-.2, -1, .1), .75: (-.3, -1, 0), 1.05: (-.7, -.4, -.5), 1.3: (-.7, -.1, -.7)})
reach('c_quake', L, r, .32); pl = ([0, .06, .24, 1.55], [0, .04, .26, 1.55]); L = swing(L, r, pl); out('c_quake', L, r, plant=pl, at=dict(hit=.29))
# ---------------------------------------------------------------- 3 引力：双手拢住一团越收越紧（0–1 按蓄力取）；松手弓步甩出去
# 那一团抱在右胯外侧：左掌在上、右掌在下，右肘支出去，越满越往后腿坐、背越弓（从背后也认得出）
D = [0, .3, .75, 1.0]; L, r = src('cmu:120_04', [6.05, 6.55, 6.85, 7.05], D, fps=30); L, r = body(L, r, 30, yaw={0: -14, .28: -24, 1: -40}, hyaw={0: -10, .28: -18, 1: -28}, lean={0: 2, .28: 5, 1: 15}, side={0: 3, .28: 7, 1: 15}, up={0: -.04, .28: -.09, 1: -.17}, wide=10, right={0: 0, .28: .02, 1: .07}, fwd={0: 0, .28: -.03, 1: -.09}, nod={0: 0, 1: -8}); L, r = plumb(L, r, 11, 18, 30); r = center(L, r, 0, 30)
GR = {0: ((.36, -.34, .16), (.1, -.1, .95), (-.5, .75, .2), .8), .28: ((.40, -.35, .06), (.2, -.05, .95), (-.55, .8, .1), 1), 1: ((.36, -.33, .00), (.1, .1, .95), (-.65, .75, .15), 1)}; GL = {0: ((.02, -.14, .34), (.6, .1, .75), (.3, -.9, 0), .8), .28: ((.20, -.12, .28), (.75, -.1, .6), (.35, -.9, -.1), 1), 1: ((.22, -.17, .22), (.8, -.2, .5), (.4, -.85, -.2), 1)}
L = arm(L, r, 'R', GR, 30, pole=(1, .1, -.75)); L = arm(L, r, 'L', GL, 30, pole=(-.35, -.45, .8)); reach('c_grav', L, r, .9, 'RL', 30); out('c_grav', L, r, 30)
D = [0, .05, .12, .40, .60, .85]; L, r = src('cmu:120_03', [8.93, 9.02, 9.13, 9.45, 9.7, 9.9], D); L, r = body(L, r, yaw={0: -40, .05: -16, .12: 4, .3: 6, .85: 0}, hyaw={0: -24, .05: -10, .12: 0, .85: 0}, calm={0: 1, .05: .6, .11: .15, .85: .1}, side={0: 10, .10: 0, .85: 0}, lean={0: 4, .05: -10, .12: -20, .19: -10, .32: -36, .45: -28, 1.05: -34}, up={0: -.02, .05: .02, .12: .06, .19: -.01, .32: .05, .45: .03, .85: .12}, fwd={0: -.02, .12: .02, .19: .09, .32: -.02, .45: -.03, .85: -.06}, nod={0: 0, .12: -12, .45: -16}, gaze=1); L, r = plumb(L, r, {0: 14, .08: 6}, {0: 20, .08: 11}, hip=.05); r = center(L, r, .12) + [0, 0, .16]
for s in 'RL':
    x = 1 if s == 'R' else -1; e = .15 if s == 'R' else -.13; q0 = (GR if s == 'R' else GL)[1]; q1 = ((.33, -.02, .42), (.1, .75, .6), (-.3, .1, .95), 1) if s == 'R' else ((-.04, -.08, .52), (.1, .8, .55), (.2, -.2, .95), 1)
    L = arm(L, r, s, {0: q0, .05: q1, .11: ((.24 * x, .04 + e, .60), (.3 * x, 1, 0), PF, 1), .13: ((.24 * x, .04 + e, .60), (.3 * x, 1, 0), PF, 1), .30: ((.25 * x, .04 + e, .60), (.3 * x, 1, 0), PF, 1), .42: ((.27 * x, .0 + e, .55), (.3 * x, .9, .2), PF, 1), .62: ((.32 * x, -.16, .40), (.3 * x, .3, .9), (-.2 * x, -.8, .5), 1), .85: ((.28 * x, -.40, .18), (0, -.6, .8), (-.7 * x, -.5, 0), 1)}, pole={0: (1, .1, -.75) if s == 'R' else (-.35, -.45, .8), .10: (.9 * x, -.6, -.5), .85: (.9 * x, -.3, -.6)})
pl = ([0, .85], [0, .01, .11, .85]); L = swing(L, r, pl); out('c_throw', L, r, plant=pl, at=dict(hit=.12))
# ---------------------------------------------------------------- 4 落雷：0.14 指天，0.34 劈到底，低弓步、后手高扬
D = [0, .07, .14, .24, .34, 1.3]; a = src('cmu:79_01', [2.40, 2.60, 2.72, 2.80, 2.93, 3.2], D); b = src('accad:Male2_D9_Victory1', [2.30, 2.75, 3.10, 3.35, 3.75, 4.35], [0, .22, .34, .46, .80, 1.3]); L, r = mix(a, b, {0: 0, .16: 0, .34: 1, 1.3: 1}); lg = [i for i in range(22) if CORE[i] == 'hips' or CORE[i][:-1] in ('thigh', 'calf', 'foot', 'toe')]; L[:, lg] = b[0][:len(L), lg]; r = b[1][:len(L)].copy(); L, r = square(L, r, .7, {0: 1, .18: 1, .34: .45, 1.3: .4}); L, r = soften(L, r, {0: 0, .14: .1, .34: .45, .8: .45, 1.3: .3})
L, r = body(L, r, wide={0: 0, .12: 0, .33: -7, .8: -7, 1.3: 0}, calm={0: 1, .14: .6, .34: .1, 1.3: .1}, yaw={0: 0, .14: -24, .20: -26, .33: 16, .42: 26, .56: 14, .8: 6, 1.3: 0}, hyaw={0: 0, .14: -10, .30: 10, .5: 8, 1.2: 0}, lean={0: 0, .07: 2, .14: -16, .20: -18, .33: 16, .42: 25, .56: 13, .72: 14, .95: 5, 1.3: 0}, side={0: 0, .14: -7, .34: 3, .46: 4, .8: 1, 1.3: 0}, up={0: 0, .06: -.05, .14: .035, .20: .02, .33: .0, .43: -.06, .56: -.01, .72: -.03, .95: 0, 1.3: 0}, nod={0: 0, .14: -24, .22: -18, .34: 0, 1.3: 0}, gaze=.8); L, r = plumb(L, r, 8, 14); r = center(L, r, 0)
L = arm(L, r, 'R', {0: ((.27, -.32, .20), (.05, -.2, 1), (-.9, -.2, .2), 1), .06: ((.33, .10, .28), (.05, .7, .65), (-.7, 0, .7), 1), .10: ((.24, .48, .14), (.02, 1, .1), (-.4, 0, .9), 1), .14: ((.14, .66, .02), (-.02, 1, 0), (-.3, 0, .95), 1), .20: ((.15, .66, -.02), (0, 1, -.06), (-.4, 0, .9), 1), .27: ((.24, .34, .46), (0, .65, .75), (-.8, -.5, .4), 1), .34: ((.12, -.30, .54), (-.12, -.42, .9), (-.85, -.5, -.1), 1), .42: ((-.02, -.42, .42), (-.3, -.7, .7), (-.8, -.5, -.2), 1), .56: ((.07, -.35, .47), (-.15, -.35, .92), (-.75, -.65, 0), 1), .78: ((.15, -.38, .36), (-.05, -.5, .85), (-.8, -.6, 0), 1), 1.1: ((.2, -.4, .2), (0, -.8, .5), (-1, 0, 0), 1)})
L = arm(L, r, 'L', {0: ((-.28, -.3, .15), (0, -.4, .9), (.9, -.2, 0), .6), .14: ((-.36, -.34, -.08), (-.35, -.85, .1), (.5, -.3, -.6), 1), .22: ((-.40, -.18, .1), (-.5, -.3, .7), (0, -1, 0), 1), .34: ((-.46, .12, -.26), (-.6, .55, -.5), (-.2, -.6, -.7), 1), .44: ((-.34, .42, -.30), (-.35, .88, -.32), (-.2, -.4, -.9), 1), .58: ((-.45, .28, -.32), (-.5, .7, -.45), (-.2, -.45, -.85), 1), .78: ((-.52, .08, -.24), (-.7, .2, -.5), (-.1, -.8, -.6), 1), .96: ((-.50, -.13, -.12), (-.55, -.6, -.2), (.3, -.6, -.7), 1), 1.12: ((-.3, -.4, .05), (0, -.9, .3), (1, 0, 0), 1)}, pole={0: (-.7, -.1, -.7), .14: (-.7, -.1, -.7), .24: (-.4, -.7, -.4), .34: (-.3, -1, .15), .55: (-.3, -1, .15), .80: (-.7, -.4, -.5), 1.1: (-.7, -.1, -.7)})
pl = ([0, .20, .33, 1.3], [0, .17, .31, 1.3]); L = swing(L, r, pl); out('c_bolt', L, r, plant=pl, at=dict(up=.14, hit=.34))
B0 = r[int(.52 * F)].copy()   # 第一发弓步里胯在哪：后两发从这儿接
HIT_R = {.24: ((.26, .36, .44), (0, .65, .75), (-.8, -.5, .4), 1), .34: ((.10, -.28, .55), (-.12, -.42, .9), (-.85, -.5, -.1), 1), .42: ((-.06, -.42, .42), (-.35, -.65, .7), (-.8, -.5, -.2), 1), .56: ((.05, -.35, .47), (-.15, -.35, .92), (-.75, -.65, 0), 1), .78: ((.13, -.40, .36), (-.1, -.55, .8), (-.8, -.6, 0), 1), 1.1: ((.2, -.4, .2), (0, -.8, .5), (-1, 0, 0), 1)}
UP_L = {.34: ((-.46, .12, -.26), (-.6, .55, -.5), (-.2, -.6, -.7), 1), .44: ((-.34, .42, -.30), (-.35, .88, -.32), (-.2, -.4, -.9), 1), .58: ((-.45, .28, -.32), (-.5, .7, -.45), (-.2, -.45, -.85), 1), .78: ((-.52, .08, -.24), (-.7, .2, -.5), (-.1, -.8, -.6), 1), .96: ((-.50, -.13, -.12), (-.55, -.6, -.2), (.3, -.6, -.7), 1), 1.12: ((-.3, -.4, .05), (0, -.9, .3), (1, 0, 0), 1)}; PL = {0: (-.7, -.5, -.3), .24: (-.4, -.7, -.4), .34: (-.3, -1, .15), .55: (-.3, -1, .15), .80: (-.7, -.4, -.5), 1.1: (-.7, -.1, -.7)}
# 第二发：脚钉在弓步里（和上一发左右相反，播放时会镜像），胯只起一半，后面扬着的那只手直接抡下来
D = [0, .15, .34, .50, .80, 1.3]; L, r = src2('accad:Male2_D9_Victory1', 2.30, [3.42, 3.18, 3.36, 3.50, 3.75, 4.35], D, mir=True); L, r = soften(L, r, {0: .45, .15: .95, .34: .45, .8: .45, 1.3: .3})   # 连着劈：后脚先收半步、人站起来，再踩出去劈
L, r = square(L, r, .7, .45); L, r = body(L, r, wide=-7, calm=.15, yaw={0: -12, .14: -24, .34: 14, .5: 17, .8: 9, 1.3: 0}, lean={0: 13, .14: -3, .20: -4, .34: 20, .48: 23, .8: 10, 1.3: 0}, side={0: 0, .14: -6, .34: 3, 1.3: 0}, up={0: -.03, .14: .06, .34: .0, .48: -.05, .66: -.075, .95: -.02, 1.3: 0}, nod={0: 0, .14: -10, .34: 0, 1.3: 0}, gaze=.8); L, r = plumb(L, r, 8, 14); r = r + [-B0[0] - r[0, 0], 0, B0[2] - r[0, 2]]
L = arm(L, r, 'R', {0: ((.38, .36, -.32), (.4, .85, -.35), (.2, -.4, -.9), 1), .07: ((.33, .52, -.20), (.2, 1, -.1), (.1, -.1, -.9), 1), .14: ((.24, .60, -.02), (.05, 1, .1), (-.9, 0, -.1), 1), **HIT_R}, pole={0: (.3, -1, .15), .10: (.8, -.3, .2), .24: (.75, -.6, -.2), 1.1: (.7, -.6, -.4)}); L = arm(L, r, 'L', {0: ((-.06, -.38, .46), (.2, -.5, .85), (.8, -.6, -.1), 1), .14: ((-.24, -.24, .36), (-.1, .0, 1), (.6, -.8, 0), 1), .24: ((-.42, -.10, .06), (-.5, .1, .5), (.1, -1, -.2), 1), **UP_L}, pole=PL)
pl = ([0, 1.3], [0, .02, .17, .17, .32, 1.3]); L = swing(L, r, pl, .02); reach('c_bolt2', L, r, .34, 'RL'); out('c_bolt2', L, r, plant=pl, at=dict(hit=.34))
# 第三发：后脚收上来站直，带着半步转身单臂劈
D = [0, .12, .28, .40, .80, 1.2]; L, r = src2('accad:Male2_D9_Victory1', 2.30, [3.42, 3.10, 2.78, 2.72, 2.50, 2.32], D); L, r = soften(L, r, {0: .42, .8: .3, 1.2: .2}); L, r = square(L, r, .7, .45); L, r = body(L, r, calm=.2, wide={0: -7, .3: 0, 1.2: 0}, yaw={0: 12, .14: -30, .20: -32, .34: 26, .48: 32, .8: 14, 1.2: 0}, hyaw={0: 0, .15: -14, .34: 14, .6: 16, 1.2: 0}, lean={0: 13, .14: -9, .20: -10, .34: 20, .48: 25, .8: 10, 1.2: 0}, side={0: 0, .14: -7, .34: 4, .5: 5, 1.2: 0}, up={0: -.02, .14: .03, .24: .02, .36: -.10, .50: -.14, .8: -.07, 1.2: 0}, fwd={0: 0, .34: .05, .5: .08, 1.2: 0}, nod={0: 0, .14: -12, .34: 0, 1.2: 0}, gaze=.8); L, r = plumb(L, r, 8, 14); r = r + [B0[0] - r[0, 0], 0, B0[2] - r[0, 2]]
L = arm(L, r, 'R', {0: ((.38, .36, -.32), (.4, .85, -.35), (.2, -.4, -.9), 1), .08: ((.34, .54, -.18), (.2, 1, -.1), (.1, -.1, -.9), 1), .15: ((.22, .62, -.04), (.05, 1, .05), (-.9, 0, -.1), 1), **{t: ((k[0][0] - .10 * (t < .8), k[0][1], k[0][2]), *k[1:]) for t, k in HIT_R.items()}}, pole={0: (.3, -1, .15), .10: (.8, -.3, .2), .24: (.75, -.6, -.2), 1.1: (.7, -.6, -.4)}); L = arm(L, r, 'L', {0: ((-.06, -.38, .46), (.2, -.5, .85), (.8, -.6, -.1), 1), .15: ((-.22, .02, .44), (.1, .6, .8), (.4, -.6, .6), 1), .26: ((-.38, -.20, .10), (-.4, -.2, .7), (.1, -1, -.2), 1), .36: ((-.42, -.24, -.18), (-.5, -.5, -.5), (0, -.8, -.5), 1), .60: ((-.40, -.18, -.28), (-.5, -.4, -.7), (0, -.8, -.4), 1), 1.0: ((-.3, -.4, .05), (0, -.9, .3), (1, 0, 0), 1)}, pole=(-.8, -.2, -.6))
pl = ([0, .10, .28, 1.2], [0, .07, .25, 1.2]); L = swing(L, r, pl); reach('c_bolt3', L, r, .34, 'RL'); out('c_bolt3', L, r, plant=pl, at=dict(hit=.34))
# ---------------------------------------------------------------- 5 狂风：身子跟着手画大圈（循环）；松手旋身一甩
T = 1.2; D = [0, T]; L, r = src('cmu:120_04', [3.33, 4.40], D, fps=30); L, r = loopify(L, r); n = len(L); T = n / 30; u = np.arange(n) / n; c, s_ = np.cos(2 * np.pi * u), np.sin(2 * np.pi * u); kt = lambda v: {i / 30: v[i] for i in range(n)}
L, r = body(L, r, 30, led=0, yaw=kt(24 * c), lean=kt(5 + 7 * s_), side=kt(-10 * c), hyaw=kt(9 * np.cos(2 * np.pi * u + .5)), wide=5, up=kt(-.085 - .035 * np.sin(4 * np.pi * u)), right=kt(-.07 * c), fwd=kt(.03 * s_)); r = r - [r[:, 0].mean(), 0, 0]; r = center(L, r - (r.mean(0) * [0, 0, 1]), 0, 30)
def armc(L, r, s, q, fps, pole=None):   # 循环段：关键帧跨过首尾
    n = len(L); off = T; t = sorted(q); L3 = np.concatenate([L, L, L]); r3 = np.concatenate([r, r, r]); q3 = {a + off: v for a, v in q.items()}; return arm(L3, r3, s, q3, fps, pole or (.7 if s == 'R' else -.7, -.5, -.8))[n:2 * n]
def ring(s, ph): a = 2 * np.pi * u + ph; x = 1 if s == 'R' else -1; P = np.stack([.21 * x + .35 * np.cos(a), .18 + .35 * np.sin(a), .32 + .06 * np.sin(a + 1)], 1); f = np.stack([.4 * np.cos(a) + .2 * x, .62 + .45 * np.sin(a), .3 - .3 * np.sin(a)], 1); return {i / 30: (tuple(P[i]), tuple(f[i]), (-.25 * x * np.sin(a[i]), -.25 + .25 * np.sin(a[i]), 1), .9) for i in range(n)}
per3 = lambda q: {t + j * T: v for t, v in q.items() for j in (-1, 0, 1)}; L = armc(L, r, 'R', per3(ring('R', 0.)), 30, (.6, -.6, -.9)); L = armc(L, r, 'L', per3(ring('L', np.pi)), 30, (-.6, -.6, -.9)); out('c_windl', L, r, 30, loop=True)
D = [0, .06, .14, .30, .55, 1.0]; L, r = src('cmu:124_07', [8.40, 8.50, 8.66, 8.97, 9.27, 9.6], D, turn=-20); L, r = body(L, r, wide=5, yaw={0: 34, .06: 26, .14: -4, .26: -20, .55: -12, 1: 0}, hyaw={0: 10, .14: -20, .30: -55, .6: -58, 1: -45}, lean={0: 6, .14: 8, .3: 2, 1: 0}, side={0: -8, .14: 2, .26: 9, .55: 6, 1: 0}, up={0: -.08, .14: -.10, .30: -.06, 1: 0}, right={0: -.06, .14: .02, .3: .06, 1: 0}); L, r = plumb(L, r, 12, 18); r = center(L, r, .14)
L = arm(L, r, 'R', {0: ((-.12, .02, .44), (-.6, .5, .6), (.4, 0, .9), .9), .06: ((.05, .05, .56), (-.2, .6, .7), (.2, 0, 1), 1), .14: ((.44, .10, .46), (.5, .6, .6), (.1, 0, 1), 1), .26: ((.70, .20, .0), (.85, .5, -.05), (0, -.1, 1), 1), .50: ((.68, .10, -.10), (.9, .3, -.2), (0, -.3, .9), .9), .9: ((.35, -.35, .05), (.2, -.9, .2), (-1, 0, 0), 0)})
L = arm(L, r, 'L', {0: ((-.42, -.05, .25), (-.4, .4, .8), (.3, -.3, .9), .8), .14: ((-.22, -.14, .36), (.1, .5, .8), (.2, -.4, .9), 1), .26: ((-.32, -.20, .14), (-.2, .3, .9), (.2, -.7, .6), 1), .5: ((-.44, -.20, -.12), (-.6, -.4, -.4), (0, -.8, -.5), .8), .9: ((-.3, -.4, .05), (0, -.9, .3), (1, 0, 0), 0)})
pl = ([0, .10, .24, 1.0], [0, .02, .14, 1.0]); L = swing(L, r, pl); out('c_windr', L, r, plant=pl, at=dict(hit=.14))
# ---------------------------------------------------------------- 6 寒潮：反手从左肋横扫到右前方，0.10 过中线，0.32 到头
D = [0, .03, .10, .20, .32, .70, 1.10]; L, r = src('cmu:124_09', [4.45, 4.65, 4.93, 5.10, 5.32, 5.80, 6.3], D, turn=-15); L, r = body(L, r, wide=7, yaw={0: 10, .05: 26, .10: 18, .20: -6, .32: -22, .45: -26, .7: -18, 1.1: 0}, calm=.35, lean={0: 4, .10: 10, .32: 5, .44: 8, .7: 3, 1.1: 0}, hside={0: -2, .2: 0, .38: 2, .7: 1, 1.1: 0}, side={0: -5, .10: -3, .30: 1, .40: 3, .54: 1, .8: 0, 1.1: 0}, up={0: -.03, .06: -.10, .20: -.13, .40: -.10, .7: -.05, 1.1: 0}, right={0: -.05, .10: .02, .32: .05, .7: .03, 1.1: 0}, fwd={0: 0, .2: .04, 1.1: 0}); L, r = plumb(L, r, 7, 12); r = center(L, r, .10)
L = arm(L, r, 'R', {0: ((.12, -.38, .26), (-.3, -.7, .7), (-.9, -.1, .1), .9), .05: ((-.08, -.17, .45), (-.55, .35, .75), (-.6, -.5, .45), 1), .10: ((.02, -.02, .58), (-.3, 1, 0), PF, 1), .20: ((.34, .03, .54), (.05, 1, 0), PF, 1), .32: ((.60, .06, .34), (.5, .85, 0), PF, 1), .45: ((.64, .06, .26), (.6, .78, 0), (.1, 0, 1), 1), .70: ((.55, -.08, .22), (.6, .5, .4), (.1, -.4, .9), .7), 1.0: ((.3, -.38, .1), (.1, -.9, .3), (-1, 0, 0), 0)})
L = arm(L, r, 'L', {0: ((-.34, -.30, .05), (0, -.3, .9), (.8, -.6, 0), .8), .10: ((-.36, -.22, .02), (-.3, -.3, .7), (.3, -.9, 0), 1), .32: ((-.46, -.16, -.28), (-.6, -.25, -.7), (0, -.9, .3), 1), .5: ((-.45, -.14, -.30), (-.65, -.2, -.7), (0, -.9, .3), .9), 1.0: ((-.3, -.4, .05), (0, -.9, .3), (1, 0, 0), 0)}, pole=(-1, -.15, 0))
out('c_frost', L, r, at=dict(hit=.10, end=.32))
# ---------------------------------------------------------------- 7 火龙卷：两臂一上一下交替往上绞（循环 1.5 秒，右手 0.70 到顶）；收尾一合再分开
T = 1.5; a = src('accad:Male2_E8_UppercutRight', [.25, .45, .72, .95], [0, .30, .70, 1.0], fps=30); b = src('accad:Male2_E7_UppercutLeft', [.25, .55, .95, 1.35], [0, .30, .70, 1.0], fps=30)
pad = lambda c, n0, n1: (np.concatenate([np.repeat(c[0][:1], n0, 0), c[0], np.repeat(c[0][-1:], n1, 0)]), np.concatenate([np.repeat(c[1][:1], n0, 0), c[1], np.repeat(c[1][-1:], n1, 0)]))
n = 46; La, ra = pad(a, 0, n - len(a[0])); Lb, rb = pad(b, 22, max(0, n - 22 - len(b[0]))); L, r = mix((La, ra), (Lb[:n], rb[:n]), {0: 0, .72: 0, .95: 1, 1.5: 1}, 30); L, r = square(L, r, .22, .30, 30); L, r = loopify(L, r); n = len(L); T = n / 30; u = np.arange(n) / n; w = 2 * np.pi * u
L, r = body(L, r, 30, led=0, wide=5, yaw=kt(22 * np.sin(w - .9)), lean=kt(1 - 7 * np.cos(2 * w)), side=kt(-10 * np.sin(w - .7)), hyaw=kt(12 * np.sin(w - .4)), up=kt(-.09 + .05 * np.cos(2 * w)), right=kt(.055 * np.sin(w - .5))); r = center(L, r, 0, 30)
def climb(s):
    x = 1 if s == 'R' else -1; o = 0 if s == 'R' else T / 2; k = {.0: ((.10, -.44, .32), (-.2, .3, .9), (-.6, .75, -.2)), .22: ((.03, -.22, .40), (-.35, .75, .55), (-.5, .3, -.8)), .45: ((.05, .22, .40), (-.15, 1, .1), (-.4, 0, -.9)), .70: ((.12, .64, .12), (.05, 1, -.1), (-.7, .1, -.6)), .85: ((.32, .52, .10), (.35, .9, .2), (-.9, .2, .1)), 1.1: ((.52, .05, .16), (.7, .3, .6), (-.2, -.9, .4)), 1.32: ((.36, -.34, .22), (.15, -.3, .95), (-.9, -.3, 0))}
    q = {}
    for t, (p, f, m) in k.items():
        for j in (-1, 0, 1): q[t + o + j * T] = ((p[0] * x, p[1], p[2]), (f[0] * x, f[1], f[2]), (m[0] * x, m[1], m[2]), .95)
    return q
L = armc(L, r, 'R', climb('R'), 30); L = armc(L, r, 'L', climb('L'), 30); out('c_firel', L, r, 30, loop=True, at=dict(top=.70))
D = [0, .10, .30, .55, .95]; L, r = src('cmu:120_04', [18.42, 18.58, 19.10, 19.33, 19.5], D); L, r = body(L, r, lean={0: 6, .10: 14, .30: -8, .55: -6, .95: 0}, up={0: -.06, .10: -.12, .30: -.02, .95: 0}, nod={0: 0, .1: 8, .3: -10, .95: 0}); r = center(L, r, 0)
for s in 'RL':
    x = 1 if s == 'R' else -1; L = arm(L, r, s, {0: ((.16 * x, .12, .40), (-.2 * x, .9, .3), (-1 * x, 0, .2), .9), .10: ((.035 * x, -.02, .36), (0, .95, .3), (-1 * x, 0, 0), 1), .18: ((.22 * x, .04, .50), (.1 * x, .8, .5), (.3 * x, 0, 1), 1), .32: ((.64 * x, .12, .16), (.85 * x, .5, .2), (.2 * x, -.1, 1), 1), .55: ((.64 * x, .02, .06), (.9 * x, .2, .2), (0, -.6, .8), .9), .90: ((.3 * x, -.4, .05), (0, -.9, .3), (-1 * x, 0, 0), 0)})
out('c_firer', L, r, at=dict(hit=.1))
# ---------------------------------------------------------------- 8 冰封碎城：双手缓缓托起停在最高点，猛拍（0.29 双掌贴地）
D = [0, .42, 1.04, 1.35]; L, r = src('cmu:56_02', [20.35, 20.95, 21.8, 22.1], D, fps=30); L, r = body(L, r, 30, lean={0: 6, .20: 18, .45: 4, .75: -8, 1.06: -16, 1.35: -18}, up={0: -.05, .20: -.19, .45: -.13, .80: -.03, 1.06: .025, 1.35: .03}, fwd={0: 0, .20: -.05, 1.06: .05, 1.35: .05}, wide=8, nod={0: 0, .20: 8, .5: -4, 1.06: -20, 1.35: -22}); r = center(L, r, 0, 30)
for s in 'RL':
    x = 1 if s == 'R' else -1; h = .02 if s == 'R' else -.025; L = arm(L, r, s, {0: ((.30 * x, -.42, .20), (.1 * x, -.4, .9), (-.5 * x, .8, 0), .8), .18: ((.44 * x, -.42, .18), (.5 * x, -.3, .8), (-.1 * x, 1, .1), 1), .32: ((.54 * x, -.24 + h, .16), (.75 * x, .0, .65), (-.05 * x, 1, 0), 1), .55: ((.60 * x, .06 + h, .12), (.85 * x, .3, .4), (-.2 * x, .95, 0), 1), .82: ((.50 * x, .42 + h, .08), (.6 * x, .75, -.05), (-.3 * x, .75, -.3), 1), 1.06: ((.26 * x, .66, .00), (.15 * x, .5, -.8), (0, .9, .4), 1), 1.35: ((.22 * x, .67, -.04), (.1 * x, .4, -.9), (0, .95, .4), 1)}, 30, pole={0: (.8 * x, -.5, -.6), .4: (.3 * x, -1, -.3), .8: (.6 * x, -.7, .2), 1.06: (1 * x, -.1, -.1)})
out('c_lift', L, r, 30)
D = [0, .13, .29, .42, .95, 1.25, 1.65]; a = src('cmu:120_04', [12.40, 12.55, 12.93, 13.0, 13.1, 13.2, 13.3], D); b = src('cmu:144_28', [8.20, 8.50, 9.00, 9.20, 9.42, 9.80, 10.15], D); a = face(*a, {0: 0}); b = face(*b, {0: 0, .29: 6, .9: 6, 1.4: 0}); L, r = mix(a, b, {0: 0, .08: 0, .27: 1, 1.6: 1}); L, r = square(L, r, .6, {0: 1, .10: 1, .27: .08, 1.1: .08, 1.6: .3})
L, r = body(L, r, calm={0: 1, .10: 1, .27: .1, 1.1: .1, 1.6: .4}, lean={0: -16, .10: -24, .29: 0, .38: 5, .46: 0, .95: 0, 1.4: 0}, up={0: .02, .10: .06, .29: 0, .38: -.03, .5: 0, .95: -.03, 1.3: 0}, wide={0: 5, .10: 5, .29: 13, 1.0: 12, 1.4: 3}, knee={0: 0, .12: 0, .28: 3, .5: 3, .8: 0, 1.45: 0}, nod={0: -18, .20: -10, .29: -16, .38: -34, .47: -38, .75: -36, 1.0: -20, 1.4: 0}, gaze=.6); i = CI['calfL']; w = K({0: 0, .15: 0, .27: .42, .6: .42, 1.1: .3, 1.4: 0}, len(L), F); L[:, i] = R.from_rotvec(R.from_matrix(L[:, i]).as_rotvec() * (1 - w)).as_matrix()   # 左脚再往前踩开一点，膝盖低下来，不从后背顶出来
L, r = stoop(L, r, 'RL', .50); L, r = body(L, r, lean={0: 0, .44: 0, .68: -46, .80: -38, 1.0: -40, 1.35: -8, 1.65: 0}, up={0: 0, .44: 0, .68: .11, .80: .07, 1.0: .08, 1.4: 0}, gaze=1); r = center(L, r, 0)   # 贴地两拍就把上身顶起来，两臂往外往上掀开，正好对上全街碎裂
for s in 'RL':
    x = 1 if s == 'R' else -1; L = arm(L, r, s, {0: ((.25 * x, .66, -.01), (.13 * x, .45, -.87), (0, .93, .4), 1), .10: ((.17 * x, .64, -.10), (0, .8, -.55), (0, .5, .85), 1), .19: ((.24 * x, .20, .50), (0, .5, .85), (0, -.6, .8), 1), .29: ((.33 * x, None, .10), (.5 * x, .05, .9), (0, -1, 0), 1), .46: ((.33 * x, None, .09), (.5 * x, .05, .9), (0, -1, 0), 1), .58: ((.52 * x, -.26, .20), (.8 * x, -.1, .6), (0, -1, .2), 1), .74: ((.60 * x, .10 + .03 * x, .14), (.85 * x, .4, .3), (-.1 * x, -.3, .95), 1), 1.0: ((.58 * x, .22 + .03 * x, .06), (.75 * x, .7, .1), (-.1 * x, -.1, 1), 1), 1.25: ((.40 * x, -.30, .16), (.3 * x, -.7, .6), (-.4 * x, -.8, .1), .8), 1.5: ((.22 * x, -.45, .1), (0, -.9, .3), (-1 * x, 0, 0), 0)}, pole={0: (.8 * x, -.1, -.7), .46: (.8 * x, -.1, -.7), .74: (.3 * x, -1, -.3), 1.25: (.8 * x, -.5, -.6)})
reach('c_smash', L, r, .32, 'RL')
pl = ([0, .11, .26, 1.65], [0, .10, .27, 1.65]); L = swing(L, r, pl); out('c_smash', L, r, plant=pl, at=dict(hit=.29))
# ---------------------------------------------------------------- 9 陨石：仰身向天抓住，2.05 起整个人往下拽，2.45 拽到底，低头护脸到 3.9
m9 = lambda q: {float(np.interp(t, [0, .25, .30, .70, 1.4, 2.05, 2.22, 2.45, 3.0, 3.9, 4.7], [0, .20, .24, .55, 1.12, 1.62, 1.78, 2.0, 2.45, 3.2, 4.0])): v for t, v in q.items()}   # 原来按 3.9 秒落地排的，整体改到 3.2 秒
L, r = src('cmu:120_04', [11.50, 11.87, 12.13, 12.42, 12.62, 12.93, 13.20, 13.50, 14.5], sorted(m9({0: 0, .30: 0, .70: 0, 2.05: 0, 2.22: 0, 2.45: 0, 3.0: 0, 3.9: 0, 4.7: 0})), fps=30)
L, r = body(L, r, 30, side=m9({0: 0, .25: 0, .7: 4, 1.05: -6, 1.45: 6, 1.8: -5, 2.05: 2, 2.45: 0, 2.9: 3, 3.6: -2, 4.7: 0}), yaw=m9({0: 0, .7: 6, 1.1: -8, 1.5: 7, 1.85: -6, 2.08: 0, 2.45: -10, 2.8: -4, 4.7: 0}), right=m9({0: 0, .7: 0, 1.05: -.045, 1.45: .045, 1.8: -.03, 2.05: 0, 4.7: 0}), lean=m9({0: 4, .25: 12, .70: -7, .95: -4, 1.2: -11, 1.5: -5, 1.75: -13, 2.05: -17, 2.45: 16, 2.7: 12, 3.6: 14, 3.9: 18, 4.7: 0}), up=m9({0: -.02, .25: -.09, .7: -.01, .95: -.09, 1.2: -.015, 1.5: -.10, 1.75: -.02, 2.02: .02, 2.10: .035, 2.45: -.13, 2.62: -.09, 3.0: -.02, 3.85: -.05, 3.95: -.09, 4.7: 0}), wide=7, fwd=m9({0: 0, .7: .06, 2.05: .11, 2.45: -.08, 3.9: -.04, 4.7: 0}), nod=m9({0: 0, .7: -8, 2.05: -10, 2.45: 8, 2.9: -10, 3.5: 14, 3.95: 24, 4.7: 0}), gaze=.6); r = center(L, r, .55, 30)
for s in 'RL':
    x = 1 if s == 'R' else -1; g = .03 if s == 'R' else -.02
    L = arm(L, r, s, m9({0: ((.30 * x, -.34, .28), (0, -.2, .95), (-.4 * x, .8, 0), .8), .25: ((.30 * x, -.42, .24), (.1 * x, -.3, .9), (-.2 * x, .95, 0), 1), .50: ((.50 * x, .14 + g, .18), (.6 * x, .6, .4), (-.1 * x, .8, .4), 1), .74: ((.40 * x, .55 + g, .02), (.35 * x, .85, -.2), (0, .5, .8), 1), 1.0: ((.45 * x, .46 + g * 2, .02), (.45 * x, .85, -.2), (0, .5, .8), 1), 1.28: ((.36 * x, .58 - g, -.06), (.3 * x, .9, -.3), (0, .6, .75), 1), 1.55: ((.42 * x, .48 + g * 2, -.04), (.45 * x, .82, -.3), (0, .6, .75), 1), 1.84: ((.35 * x, .60, -.12), (.25 * x, .9, -.35), (0, .6, .75), 1), 2.03: ((.33 * x, .62, -.13), (.2 * x, .9, -.35), (0, .6, .75), 1), 2.12: ((.36 * x, .56, .04), (.1 * x, .95, .1), (-.2 * x, .1, .95), 1), 2.45: ((.20 * x, -.30 + g, .34), (-.1 * x, .3, .95), (-.4 * x, -.9, 0), 1), 2.75: ((.22 * x, -.26 + g, .32), (-.1 * x, .4, .9), (-.5 * x, -.8, 0), 1), 3.4: ((.14 * x, .06 + g, .32), (-.35 * x, .9, .1), (-.2 * x, .1, 1), 1), 3.9: ((.08 * x, .16 + g, .28), (-.5 * x, .85, 0), (-.2 * x, .1, 1), 1), 4.2: ((.14 * x, .02, .30), (-.3 * x, .8, .3), (-.3 * x, 0, .9), .8), 4.65: ((.26 * x, -.4, .1), (0, -.9, .3), (-1 * x, 0, 0), 0)}), 30)
out('c_meteor', L, r, 30, at=dict(grab=1.62, low=2.0, hit=3.2))
if __name__ == '__main__': print('臂长', round(L1 + L2, 3)); pack.save('cast', C)
