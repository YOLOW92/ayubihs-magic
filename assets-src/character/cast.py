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
# ---- 腿全露着，腿的形状直接给：前脚掌踩在哪、脚跟抬几度、膝朝哪，反解出大腿小腿
T1, T2, BALL = np.linalg.norm(A.OFFS[CI['calfL']]), np.linalg.norm(A.OFFS[CI['footL']]), .045   # BALL：脚掌关节踩平时离地
def Ry(d): return R.from_rotvec(np.outer(np.radians(d), [0, 1, 0]))
def Rx(d): return R.from_rotvec(np.outer(np.radians(d), [1, 0, 0]))
def leg(L, r, s, ank, pole, Fg, toe=None):
    """一条腿：脚踝放到 ank，膝朝 pole，脚的世界朝向 Fg；toe 脚趾往上折几度"""
    L = L.copy(); G, P = A.fk(r, L); th, ca, fo, to = (CI[b + s] for b in ('thigh', 'calf', 'foot', 'toe')); H = P[:, th]; d = ank - H; D = np.clip(np.linalg.norm(d, axis=1), .14, (T1 + T2) * .997); x = unit(d); p = unit(pole - (pole * x).sum(1, keepdims=True) * x); a = (T1 * T1 - T2 * T2 + D * D) / (2 * D); b = np.sqrt(np.maximum(1e-6, T1 * T1 - a * a)); U = unit(x * a[:, None] + p * b[:, None]); V = unit(x * (D - a)[:, None] - p * b[:, None]); hx = unit(np.cross(-x, p)); gt = np.stack([hx, -U, np.cross(hx, -U)], -1); gc = np.stack([hx, -V, np.cross(hx, -V)], -1); inv = lambda m: np.swapaxes(m, 1, 2)
    L[:, th] = inv(G[:, 0]) @ gt; L[:, ca] = inv(gt) @ gc; L[:, fo] = inv(gc) @ Fg; L[:, to] = Rx(-(np.zeros(len(L)) if toe is None else toe)).as_matrix(); return L
def stage(D, hips, chest, fL, fR, nod=0, kL=None, kR=None, fps=F, led=1.):
    """整个下半身和躯干照关键帧摆。hips {秒: (右, 高, 前, 转, 前倾, 右倾)}，chest {秒: (转, 前倾, 右倾)} 都是世界里的角度，中间几节脊椎分着弯；
    fL fR {秒: (右, 离地, 前, 脚尖朝左几度, 脚跟抬几度)} 是前脚掌；kL kR {秒: (膝朝左几度, 膝往上几成)}。胯先动、胸后到"""
    n = int(round(D * fps)) + 1; k = lambda q, lead=0., soft=True: K(q, n, fps, lead * led, soft); h = k(hips, LED['hips']); r = np.stack([-h[:, 0], h[:, 1], h[:, 2]], 1); L = np.repeat(np.eye(3)[None, None], n, 0).repeat(22, 1); gh = R.from_matrix(E(*h[:, 3:].T)); par = gh
    for b, c in (('spine1', .30), ('spine2', .63), ('chest', 1.)): q = k(chest, LED[b] if b in LED else 0); q = h[:, 3:] * (1 - c) + q * c; g = R.from_matrix(E(*q.T)); L[:, CI[b]] = (par.inv() * g).as_matrix(); par = g
    ch = k(chest); nd = k(nod)[:, 0] if isinstance(nod, dict) else np.full(n, float(nod))
    for b, c in (('neck', .55), ('head', 1.)): g = R.from_matrix(E(ch[:, 0] * (1 - c), ch[:, 1] * (1 - c) + nd * c, ch[:, 2] * (1 - c) * .8)); L[:, CI[b]] = (par.inv() * g).as_matrix(); par = g
    L[:, 0] = gh.as_matrix()
    for s, f, kn in (('L', fL, kL), ('R', fR, kR)):
        q = k(f, 0, False); Fg = Ry(q[:, 3]) * Rx(q[:, 4]); ank = np.stack([-q[:, 0], q[:, 1] + BALL, q[:, 2]], 1) - Fg.apply(A.OFFS[CI['toe' + s]]); kd = k(kn or {0: (6 if s == 'L' else -6, 0)}, 0, False); pole = np.stack([np.sin(np.radians(kd[:, 0])), kd[:, 1], np.cos(np.radians(kd[:, 0]))], 1); L = leg(L, r, s, ank, pole, Fg.as_matrix(), np.clip(q[:, 4], 0, 62) * (q[:, 1] < .03) + np.clip(q[:, 4], 0, 25) * (q[:, 1] >= .03))
    return L, r
def droop(L, side, d, fps=F):
    """那一侧肩胛往下沉、往前送几度：手按到地上时肩会跟着下去"""
    s = 1 if side == 'L' else -1; L = L.copy(); q = K(d, len(L), fps)[:, 0]; c = CI['clav' + side]; L[:, c] = (R.from_rotvec(np.outer(np.radians(q), [0, -.5 * s, -s])) * R.from_matrix(L[:, c])).as_matrix(); return L
def near(L, r, k=.6, out_=12, fps=F, lo=.09):
    """两脚左右收近：离两脚中线的横向距离乘 k（不小于 lo），膝顺着脚尖，最多往外 out_ 度"""
    G, P = A.fk(r, L); n = len(L); k = K(k, n, fps)[:, 0] if isinstance(k, dict) else np.full(n, float(k)); m = (P[:, CI['footL'], 0] + P[:, CI['footR'], 0]) / 2
    for s, g in (('L', 1), ('R', -1)):
        fo, th, ca = CI['foot' + s], CI['thigh' + s], CI['calf' + s]; T = P[:, fo].copy(); d = (T[:, 0] - m) * g; T[:, 0] = m + g * np.maximum(d * k, np.minimum(d, lo)); x = unit(P[:, fo] - P[:, th]); kn = P[:, ca] - P[:, th]; p = unit(kn - (kn * x).sum(1, keepdims=True) * x); ya = np.degrees(np.arctan2(p[:, 0], p[:, 2])) * g; y2 = pack.smooth(np.clip(ya, -4, out_), 5) * g; fy = np.degrees(np.arctan2(G[:, fo, 0, 2], G[:, fo, 2, 2])) * g; y3 = pack.smooth(np.clip(fy, -4, out_ + 8) - fy, 5) * g
        pole = np.stack([np.sin(np.radians(y2)), np.zeros(n), np.cos(np.radians(y2))], 1); toe = L[:, CI['toe' + s]].copy(); L = leg(L, r, s, T, pole, (Ry(y3) * R.from_matrix(G[:, fo])).as_matrix()); L[:, CI['toe' + s]] = toe
    return L, r
def grip(L, r, side, at, t0, t1, fd=(.25, .05, 1), fps=F, step=.04):
    """手按死在地上那一点 (右, 前)：身子怎么动手都不滑"""
    _, P = A.fk(r, L); M = (P[:, CI['uparmL']] + P[:, CI['uparmR']]) / 2; o = {}; x = 1 if side == 'R' else -1
    for t in [*np.arange(t0, t1 - .01, step), t1]: i = min(len(L) - 1, int(round(t * fps))); o[round(float(t), 3)] = ((at[0] + M[i, 0], None, at[1] - M[i, 2]), (fd[0] * x, *fd[1:]), (0, -1, 0), 1)
    return o
def sink(L, r, sides, hands, t, tol=.488, fps=F):
    """按地那一刻肩离掌根多远（要不超过臂长）"""
    _, P = A.fk(r, L); i = int(t * fps); return [round(float(np.linalg.norm(P[i, CI['uparm' + s]] - np.array([-h[0], .048, h[1]]))), 3) for s, h in zip(sides, hands)]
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
        side={0: 0, .25: 5 * g, .42: 9 * g, .50: 11 * g, .57: -3, .66: -5, .80: 0, 1.35: 0}, up={0: 0, .25: -.05 * g, .42: -.10 * g, .5: -.135 * g, .57: -.08, .66: -.11, .80: -.07, .95: -.05, 1.35: 0}, fwd={0: 0, .25: -.03, .42: -.08 * g, .50: -.13 * g, .57: .07, .66: .13, .82: .07, .95: .03, 1.35: 0}, right={0: 0, .25: .02, .5: .05 * g, .57: .02, .7: -.01, 1.35: 0}, nod=0); L, r = plumb(L, r, 10, 16); L, r = near(L, r, .62)
    x = .40 if g == 1 else .34; L = arm(L, r, 'R', {0: ((.30, -.25, .18), (0, .5, .8), (-.3, -.2, 1), .5), .12: ((x - .02, -.16, .16), (.0, .6, .75), (-.2, -.2, 1), .9), .25: ((x, -.03, .04), (.05, .85, .4), (0, -.3, 1), 1), .40: ((x, .0 if g == 1 else -.05, -.08 if g == 1 else .0), (.12, .95, .15), (0, -.10, 1), 1), .50: ((x + .02, -.03 if g == 1 else -.06, .06 if g == 1 else .10), (.12, .97, .08), (0, 0, 1), 1), .535: ((.39, .02, .33), (.10, .98, .06), (0, 0, 1), 1), .57: ((.31, .07, .57), (.06, 1, 0), PF, 1), .63: ((.35, .08, .59), (.08, 1, 0), PF, 1), .72: ((.42, .09, .49), (.10, .97, .12), (0, .05, 1), 1), .84: ((.42, -.03, .40), (.1, .75, .6), (-.05, -.3, 1), .9), 1.02: ((.29, -.32, .32), (0, -.2, 1), (-.5, -.8, .1), 1), 1.35: ((.22, -.45, .10), (0, -.95, .25), (-1, 0, 0), 1)}, pole={0: (.8, -.8, -.3), .40: (.9, -.35, -.5), .5: (.9, -.5, -.3), .57: (.8, -.7, 0), 1.35: (.7, -.8, -.3)})
    L = arm(L, r, 'L', {0: ((-.26, -.25, .25), (0, .4, .9), (.5, 0, .5), .5), .16: ((-.38, -.22, .28), (-.45, .1, .9), (.2, -.95, .2), 1), .30: ((-.47, -.20, .26), (-.6, .15, .8), (.1, -.95, .2), 1), .42: ((-.49, -.16, .27), (-.6, .25, .75), (.1, -.9, .35), 1), .50: ((-.48, -.12, .30), (-.55, .3, .8), (.1, -.9, .4), 1), .565: ((-.42, -.16, .16), (.1, .2, .95), (.9, -.2, 0), 1), .64: ((-.36, -.28, -.14), (-.1, -.2, .8), (.9, -.3, 0), 1), .74: ((-.42, -.24, -.24), (-.4, -.6, -.2), (.6, -.5, -.5), 1), .95: ((-.34, -.36, -.04), (-.1, -.8, .4), (.9, -.2, 0), 1), 1.35: ((-.23, -.45, .08), (0, -.95, .25), (.95, 0, 0), 1)})
    out(k, L, center(L, r), at=dict(go=.5, hit=.57))
blast('c_blast', 'accad:Male2_E4_CrossRight', [.40, .60, .67, .77, .88, 1.15, 1.60]); blast('c_jab', 'accad:Male2_E2_JabRight', [.40, .62, .68, .78, .88, 1.15, 1.60], .55)
# ---------------------------------------------------------------- 2 地裂：单膝砸地，0.29 掌贴地；另一臂甩到身后高处
# 右膝落地、左脚踩在前面，两膝收近一起略朝左；右肩沉下去把掌拍实，左臂甩到身后高处，顶一下再撑着膝起来
L, r = stage(1.45, hips={0: (0, .905, .0, 0, 2, 0), .06: (.01, .90, -.01, -6, 0, 2), .12: (.03, .90, -.03, -14, -4, 4), .20: (.02, .705, .0, 2, 10, 6), .29: (.01, .455, .06, 18, 26, 9), .36: (.0, .42, .08, 24, 32, 11), .50: (.0, .44, .06, 21, 26, 8), .66: (-.01, .465, .04, 17, 19, 4), .80: (-.01, .54, .05, 13, 17, 2), .98: (.0, .70, .10, 7, 14, 0), 1.18: (0, .85, .09, 2, 6, 0), 1.45: (0, .905, .04, 0, 2, 0)},
    chest={0: (0, 3, 0), .06: (-14, 0, 6), .13: (-34, -14, 10), .20: (-14, 6, 10), .29: (22, 66, 29), .37: (32, 76, 34), .50: (26, 67, 29), .66: (18, 57, 24), .80: (10, 42, 12), .98: (4, 26, 3), 1.18: (0, 11, 0), 1.45: (0, 3, 0)}, nod={0: 0, .12: -14, .29: 4, .38: 12, .54: -10, .74: -14, .95: -4, 1.3: 0},
    fL={0: (-.10, 0, .10, 8, 0), .06: (-.10, 0, .10, 8, 12), .15: (-.10, .10, .26, 9, 8), .25: (-.08, 0, .38, 12, 0), .95: (-.08, 0, .38, 12, 0), 1.45: (-.08, 0, .38, 9, 0)}, fR={0: (.10, 0, .08, -8, 0), .05: (.10, 0, .08, -8, 10), .10: (.10, 0, .08, -6, 34), .20: (.11, .05, -.05, 2, 58), .28: (.12, 0, -.10, 8, 66), .82: (.12, 0, -.10, 8, 66), 1.0: (.12, 0, -.10, 4, 50), 1.2: (.12, 0, -.06, -4, 14), 1.45: (.12, 0, -.06, -8, 0)},
    kL={0: (6, 0), .15: (12, 0), .29: (12, 0), .9: (8, 0), 1.4: (6, 0)}, kR={0: (-6, 0), .15: (2, 0), .29: (20, -.4), .8: (18, -.4), 1.2: (-2, 0), 1.4: (-6, 0)}); r = center(L, r, 0)
L = droop(L, 'R', {0: 0, .15: -8, .27: 20, .40: 24, .72: 18, .95: 0}); H = (.36, .40); print('  地裂 肩到掌', *[sink(L, r, 'R', [H], t) for t in (.29, .33, .37, .5, .6, .74)])
L = arm(L, r, 'R', {0: ((.27, -.30, .20), (.05, -.2, 1), (-.9, -.2, .2), 1), .06: ((.40, .14, .14), (.15, .8, .5), (-.6, .1, .8), 1), .13: ((.30, .56, -.08), (0, 1, -.1), (0, .1, 1), 1), .20: ((.36, .20, .40), (0, .5, .85), (0, -.6, .8), 1), .25: ((.38, -.24, .34), (.1, .2, 1), (0, -.9, .4), 1), **grip(L, r, 'R', H, .29, .76, (.45, .05, .9)), .94: ((.30, -.36, .24), (.1, -.5, .8), (-.4, -.9, 0), 1), 1.25: ((.24, -.46, .08), (0, -.95, .25), (-1, 0, 0), 1)})
L = arm(L, r, 'L', {0: ((-.28, -.26, .20), (0, .0, .95), (.5, -.8, 0), 1), .13: ((-.34, .04, .34), (.1, .5, .85), (.3, -.7, .5), 1), .24: ((-.50, -.10, .12), (-.7, -.2, .4), (.1, -1, 0), 1), .31: ((-.44, .16, -.28), (-.6, .6, -.5), (0, -.7, -.7), 1), .37: ((-.36, .28, -.32), (-.4, .8, -.45), (-.2, -.5, -.8), 1), .48: ((-.42, .16, -.28), (-.6, .5, -.4), (-.1, -.8, -.5), 1), .62: ((-.46, -.06, -.04), (-.6, .0, .3), (.1, -1, -.1), 1), .78: ((-.32, -.26, .20), (-.2, -.35, .9), (.2, -.95, 0), 1), .95: ((-.28, -.38, .18), (-.1, -.7, .6), (.6, -.7, 0), 1), 1.25: ((-.24, -.46, .06), (0, -.95, .25), (1, 0, 0), 1)}, pole={0: (-.7, -.1, -.7), .13: (-.6, -.7, -.3), .26: (-.2, -1, .1), .64: (-.5, -.8, -.1), .95: (-.7, -.4, -.5), 1.25: (-.7, -.1, -.7)})
reach('c_quake', L, r, .32); pl = ([0, .06, .25, 1.45], [0, .10, .28, 1.45]); out('c_quake', L, r, plant=pl, at=dict(hit=.29))
# ---------------------------------------------------------------- 3 引力：双手拢住一团越收越紧（0–1 按蓄力取）；松手弓步甩出去
# 那一团抱在右胯外侧：左掌在上、右掌在下，右肘支出去，越满越往后坐、背越弓（从背后也认得出）。后腿撑着，小腿立直；弯的是前腿
L, r = stage(1.0, fps=30, led=0, hips={0: (.01, .90, -.08, -12, 6, 1), .28: (.02, .89, -.15, -20, 13, 0), 1: (.03, .865, -.21, -30, 24, -4)}, chest={0: (-24, 8, 2), .28: (-42, 18, 0), 1: (-62, 30, -6)}, nod={0: 0, 1: -4}, fL={0: (-.10, 0, .23, 2, 0), 1: (-.10, 0, .23, -4, 10)}, fR={0: (.115, 0, -.05, -12, 0), 1: (.115, 0, -.05, -12, 0)}, kL={0: (0, 0), 1: (-8, 0)}, kR={0: (-12, 0), 1: (-14, 0)}); r = center(L, r, 0, 30)
GR = {0: ((.36, -.34, .16), (.1, -.1, .95), (-.5, .75, .2), .8), .28: ((.40, -.35, .06), (.2, -.05, .95), (-.55, .8, .1), 1), 1: ((.36, -.33, .00), (.1, .1, .95), (-.65, .75, .15), 1)}; GL = {0: ((.02, -.14, .34), (.6, .1, .75), (.3, -.9, 0), .8), .28: ((.20, -.12, .28), (.75, -.1, .6), (.35, -.9, -.1), 1), 1: ((.22, -.17, .22), (.8, -.2, .5), (.4, -.85, -.2), 1)}
L = arm(L, r, 'R', GR, 30, pole=(1, .1, -.75)); L = arm(L, r, 'L', GL, 30, pole=(-.35, -.45, .8)); reach('c_grav', L, r, .9, 'RL', 30); out('c_grav', L, r, 30)
# 左脚往前踩、胯跟着顶到两脚中间偏前；顶到头弯肘坐回来，再送一把，才收。后脚尖一直只朝外一点（踩住的脚不会再转），推出去时脚跟才不往里甩，从背后看两脚不交叉
L, r = stage(.85, hips={0: (.03, .86, -.19, -28, 22, -3), .05: (.04, .83, -.06, -14, 9, 3), .12: (.01, .825, .12, 2, 6, 0), .19: (.0, .775, .21, 6, 9, -1), .31: (.01, .70, .14, 4, 11, 1), .43: (.0, .755, .20, 5, 9, 0), .62: (.0, .83, .12, 1, 5, 0), .85: (0, .90, .05, 0, 2, 0)},
    chest={0: (-56, 26, -4), .05: (-28, 14, 0), .12: (4, 12, 0), .19: (9, 21, -1), .31: (0, 9, 2), .43: (5, 18, 0), .62: (1, 8, 0), .85: (0, 3, 0)}, nod={0: 0, .12: -4, .31: 4, .43: -4, .85: 0},
    fL={0: (-.10, 0, .23, -4, 10), .02: (-.10, .02, .25, 0, 12), .07: (-.095, .06, .36, 4, 4), .11: (-.09, 0, .43, 6, 0), .85: (-.09, 0, .43, 6, 0)}, fR={0: (.115, 0, -.05, -12, 4), .12: (.125, 0, -.05, -6, 38), .19: (.125, 0, -.05, -2, 46), .31: (.125, 0, -.05, -3, 26), .43: (.125, 0, -.05, -2, 38), .62: (.125, 0, -.05, -4, 22), .85: (.125, 0, -.05, -9, 4)},
    kL={0: (-12, 0), .12: (4, 0), .85: (6, 0)}, kR={0: (-14, 0), .12: (-6, 0), .19: (0, 0), .62: (-3, 0), .85: (-8, 0)}); r = center(L, r, 0)
for s in 'RL':
    x = 1 if s == 'R' else -1; e = .15 if s == 'R' else -.13; q0 = (GR if s == 'R' else GL)[1]; q1 = ((.33, -.02, .42), (.1, .75, .6), (-.3, .1, .95), 1) if s == 'R' else ((-.04, -.08, .52), (.1, .8, .55), (.2, -.2, .95), 1)
    L = arm(L, r, s, {0: q0, .05: q1, .11: ((.19 * x, .04 + e, .60), (.2 * x, 1, 0), PF, 1), .19: ((.24 * x, .06 + e, .62), (.3 * x, 1, 0), PF, 1), .32: ((.38 * x, -.05 + e, .42), (.3 * x, .97, .1), PF, 1), .45: ((.29 * x, .03 + e, .57), (.3 * x, 1, .05), PF, 1), .62: ((.32 * x, -.16, .40), (.3 * x, .3, .9), (-.2 * x, -.8, .5), 1), .85: ((.28 * x, -.40, .18), (0, -.6, .8), (-.7 * x, -.5, 0), 1)}, pole={0: (1, .1, -.75) if s == 'R' else (-.35, -.45, .8), .10: (.9 * x, -.6, -.5), .85: (.9 * x, -.3, -.6)})
pl = ([0, .02, .11, .85], [0, .85]); out('c_throw', L, r, plant=pl, at=dict(hit=.12))
# ---------------------------------------------------------------- 4 落雷：0.14 指天，0.34 劈到底，低弓步、后手高扬
# 右脚先往后撤一小步拉开，左脚踩出去劈下来；到底马上往上顶，后脚跟着拖回半步
L, r = stage(1.3, hips={0: (0, .905, .0, 0, 2, 0), .06: (.01, .865, -.01, -6, 0, 0), .14: (.02, .93, -.05, -16, -7, 3), .20: (.02, .92, .0, -14, -7, 2), .34: (.0, .74, .15, 10, 12, 2), .42: (.0, .685, .18, 14, 15, 3), .54: (.0, .725, .18, 11, 12, 2), .68: (.0, .775, .17, 8, 9, 1), .84: (.0, .83, .15, 4, 6, 0), 1.05: (.0, .88, .10, 1, 3, 0), 1.3: (0, .905, .06, 0, 2, 0)},
    chest={0: (0, 3, 0), .07: (-14, 0, -4), .14: (-36, -18, -8), .20: (-34, -20, -8), .34: (20, 28, 5), .42: (34, 42, 8), .54: (26, 32, 6), .68: (18, 24, 4), .84: (9, 14, 2), 1.05: (2, 6, 0), 1.3: (0, 3, 0)}, nod={0: 0, .14: -22, .22: -16, .34: 2, .46: 0, .8: -3, 1.3: 0},
    fL={0: (-.10, 0, .10, 8, 0), .17: (-.10, 0, .10, 8, 14), .25: (-.10, .09, .28, 8, 2), .32: (-.09, 0, .44, 6, 0), 1.3: (-.09, 0, .44, 6, 0)}, fR={0: (.10, 0, .08, -8, 0), .04: (.10, 0, .08, -8, 12), .09: (.11, .05, -.02, -10, 24), .14: (.12, 0, -.10, -14, 14), .24: (.12, 0, -.10, -14, 26), .36: (.12, 0, -.10, -10, 50), .50: (.12, 0, -.10, -9, 46), .60: (.12, .035, .02, -9, 40), .70: (.12, 0, .13, -10, 26), 1.0: (.12, 0, .13, -10, 6), 1.3: (.12, 0, .13, -10, 0)},
    kL={0: (6, 0), .34: (5, 0), 1.3: (6, 0)}, kR={0: (-6, 0), .34: (-7, 0), 1.3: (-6, 0)}); r = center(L, r, 0)
L = arm(L, r, 'R', {0: ((.27, -.32, .20), (.05, -.2, 1), (-.9, -.2, .2), 1), .06: ((.33, .10, .28), (.05, .7, .65), (-.7, 0, .7), 1), .10: ((.24, .48, .14), (.02, 1, .1), (-.4, 0, .9), 1), .14: ((.14, .66, .02), (-.02, 1, 0), (-.3, 0, .95), 1), .20: ((.15, .66, -.02), (0, 1, -.06), (-.4, 0, .9), 1), .27: ((.24, .34, .46), (0, .65, .75), (-.8, -.5, .4), 1), .34: ((.12, -.30, .54), (-.12, -.42, .9), (-.85, -.5, -.1), 1), .42: ((-.02, -.42, .42), (-.3, -.7, .7), (-.8, -.5, -.2), 1), .56: ((.07, -.35, .47), (-.15, -.35, .92), (-.75, -.65, 0), 1), .78: ((.15, -.38, .36), (-.05, -.5, .85), (-.8, -.6, 0), 1), 1.1: ((.2, -.4, .2), (0, -.8, .5), (-1, 0, 0), 1)})
L = arm(L, r, 'L', {0: ((-.28, -.3, .15), (0, -.4, .9), (.9, -.2, 0), .6), .14: ((-.36, -.34, -.08), (-.35, -.85, .1), (.5, -.3, -.6), 1), .22: ((-.40, -.18, .1), (-.5, -.3, .7), (0, -1, 0), 1), .34: ((-.46, .12, -.26), (-.6, .55, -.5), (-.2, -.6, -.7), 1), .44: ((-.42, .27, -.32), (-.5, .75, -.4), (-.2, -.4, -.9), 1), .58: ((-.49, .12, -.30), (-.65, .5, -.45), (-.2, -.5, -.8), 1), .78: ((-.51, -.06, -.17), (-.7, .0, -.35), (-.1, -.85, -.5), 1), .96: ((-.42, -.26, -.06), (-.45, -.75, -.05), (.4, -.6, -.6), 1), 1.12: ((-.3, -.4, .05), (0, -.9, .3), (1, 0, 0), 1)}, pole={0: (-.7, -.1, -.7), .14: (-.7, -.1, -.7), .24: (-.4, -.7, -.4), .34: (-.3, -1, .15), .55: (-.3, -1, .15), .80: (-.7, -.4, -.5), 1.1: (-.7, -.1, -.7)})
pl = ([0, .18, .32, 1.3], [0, .05, .14, .51, .70, 1.3]); out('c_bolt', L, r, plant=pl, at=dict(up=.14, hit=.34))
B0 = r[int(.52 * F)].copy()   # 第一发弓步里胯在哪：后两发从这儿接
HIT_R = {.24: ((.26, .36, .44), (0, .65, .75), (-.8, -.5, .4), 1), .34: ((.10, -.28, .55), (-.12, -.42, .9), (-.85, -.5, -.1), 1), .42: ((-.06, -.42, .42), (-.35, -.65, .7), (-.8, -.5, -.2), 1), .56: ((.05, -.35, .47), (-.15, -.35, .92), (-.75, -.65, 0), 1), .78: ((.13, -.40, .36), (-.1, -.55, .8), (-.8, -.6, 0), 1), 1.1: ((.2, -.4, .2), (0, -.8, .5), (-1, 0, 0), 1)}
UP_L = {.34: ((-.46, .12, -.26), (-.6, .55, -.5), (-.2, -.6, -.7), 1), .44: ((-.42, .27, -.32), (-.5, .75, -.4), (-.2, -.4, -.9), 1), .58: ((-.49, .12, -.30), (-.65, .5, -.45), (-.2, -.5, -.8), 1), .78: ((-.51, -.06, -.17), (-.7, .0, -.35), (-.1, -.85, -.5), 1), .96: ((-.42, -.26, -.06), (-.45, -.75, -.05), (.4, -.6, -.6), 1), 1.12: ((-.3, -.4, .05), (0, -.9, .3), (1, 0, 0), 1)}; PL = {0: (-.7, -.5, -.3), .24: (-.4, -.7, -.4), .34: (-.3, -1, .15), .55: (-.3, -1, .15), .80: (-.7, -.4, -.5), 1.1: (-.7, -.1, -.7)}
# 第二发：脚钉在弓步里（和上一发左右相反，播放时会镜像），胯只起一半，后面扬着的那只手直接抡下来
L, r = stage(1.3, hips={0: (0, .74, .18, -11, 11, -2), .14: (.0, .875, .16, -14, -2, 2), .20: (.0, .865, .17, -12, -2, 2), .34: (.0, .74, .20, 10, 12, 2), .43: (.0, .69, .22, 13, 14, 3), .56: (.0, .735, .20, 10, 11, 2), .72: (.0, .79, .18, 6, 8, 1), .90: (.0, .845, .15, 3, 5, 0), 1.1: (.0, .885, .10, 1, 3, 0), 1.3: (0, .905, .07, 0, 2, 0)},
    chest={0: (-26, 32, -6), .14: (-38, -6, -7), .20: (-36, -8, -7), .34: (18, 28, 5), .43: (30, 40, 7), .56: (23, 30, 5), .72: (14, 21, 3), .90: (7, 12, 1), 1.1: (1, 5, 0), 1.3: (0, 3, 0)}, nod={0: 0, .14: -12, .34: 2, .9: -3, 1.3: 0},
    fR={0: (.09, 0, .44, -6, 0), 1.3: (.09, 0, .44, -6, 0)}, fL={0: (-.12, 0, -.06, 9, 44), .03: (-.12, 0, -.06, 9, 46), .10: (-.11, .05, .10, 9, 34), .16: (-.11, 0, .20, 9, 24), .19: (-.11, 0, .20, 9, 26), .26: (-.12, .06, .04, 9, 36), .33: (-.12, 0, -.08, 9, 50), .52: (-.12, 0, -.08, 9, 46), .62: (-.12, .035, .04, 9, 40), .72: (-.12, 0, .14, 10, 26), 1.0: (-.12, 0, .14, 10, 6), 1.3: (-.12, 0, .14, 10, 0)},
    kL={0: (7, 0)}, kR={0: (-5, 0)}); r = r + [-B0[0] - r[0, 0], 0, B0[2] - r[0, 2]]
L = arm(L, r, 'R', {0: ((.38, .36, -.32), (.4, .85, -.35), (.2, -.4, -.9), 1), .07: ((.33, .52, -.20), (.2, 1, -.1), (.1, -.1, -.9), 1), .14: ((.24, .60, -.02), (.05, 1, .1), (-.9, 0, -.1), 1), **HIT_R}, pole={0: (.3, -1, .15), .10: (.8, -.3, .2), .24: (.75, -.6, -.2), 1.1: (.7, -.6, -.4)}); L = arm(L, r, 'L', {0: ((-.06, -.38, .46), (.2, -.5, .85), (.8, -.6, -.1), 1), .14: ((-.24, -.24, .36), (-.1, .0, 1), (.6, -.8, 0), 1), .24: ((-.42, -.10, .06), (-.5, .1, .5), (.1, -1, -.2), 1), **UP_L}, pole=PL)
pl = ([0, .03, .16, .19, .33, .53, .72, 1.3], [0, 1.3]); reach('c_bolt2', L, r, .34, 'RL'); out('c_bolt2', L, r, plant=pl, at=dict(hit=.34))
# 第三发：后脚收上来站直，带着半步转身单臂劈
L, r = stage(1.2, hips={0: (0, .74, .18, 11, 11, 2), .13: (.01, .895, .24, -14, -4, -2), .20: (.01, .89, .26, -13, -4, -2), .34: (.0, .82, .34, 16, 10, 3), .45: (.0, .775, .35, 19, 12, 4), .60: (.0, .815, .33, 14, 9, 2), .80: (.0, .86, .28, 7, 6, 1), 1.0: (.0, .89, .24, 2, 3, 0), 1.2: (0, .905, .21, 0, 2, 0)},
    chest={0: (26, 32, 6), .13: (-32, -10, -8), .20: (-34, -12, -8), .34: (24, 26, 5), .45: (38, 36, 8), .60: (30, 26, 6), .80: (15, 15, 2), 1.0: (4, 7, 0), 1.2: (0, 3, 0)}, nod={0: 0, .14: -12, .34: 2, 1.2: 0},
    fL={0: (-.09, 0, .44, 6, 0), .13: (-.09, 0, .44, 6, 8), .30: (-.09, 0, .44, 8, 0), 1.2: (-.09, 0, .44, 8, 0)}, fR={0: (.12, 0, -.06, -9, 44), .05: (.12, 0, -.06, -9, 46), .14: (.11, .07, .12, -8, 30), .25: (.10, 0, .29, -10, 6), .40: (.10, 0, .29, -4, 24), .60: (.10, 0, .29, -4, 22), 1.0: (.10, 0, .29, -8, 0), 1.2: (.10, 0, .29, -8, 0)},
    kL={0: (6, 0)}, kR={0: (-6, 0)}); r = r + [B0[0] - r[0, 0], 0, B0[2] - r[0, 2]]
L = arm(L, r, 'R', {0: ((.38, .36, -.32), (.4, .85, -.35), (.2, -.4, -.9), 1), .08: ((.34, .54, -.18), (.2, 1, -.1), (.1, -.1, -.9), 1), .15: ((.22, .62, -.04), (.05, 1, .05), (-.9, 0, -.1), 1), **{t: ((k[0][0] - .10 * (t < .8), k[0][1], k[0][2]), *k[1:]) for t, k in HIT_R.items()}}, pole={0: (.3, -1, .15), .10: (.8, -.3, .2), .24: (.75, -.6, -.2), 1.1: (.7, -.6, -.4)}); L = arm(L, r, 'L', {0: ((-.06, -.38, .46), (.2, -.5, .85), (.8, -.6, -.1), 1), .15: ((-.22, .02, .44), (.1, .6, .8), (.4, -.6, .6), 1), .26: ((-.38, -.20, .10), (-.4, -.2, .7), (.1, -1, -.2), 1), .36: ((-.42, -.24, -.18), (-.5, -.5, -.5), (0, -.8, -.5), 1), .60: ((-.40, -.18, -.28), (-.5, -.4, -.7), (0, -.8, -.4), 1), 1.0: ((-.3, -.4, .05), (0, -.9, .3), (1, 0, 0), 1)}, pole=(-.8, -.2, -.6))
pl = ([0, 1.2], [0, .05, .25, 1.2]); reach('c_bolt3', L, r, .34, 'RL'); out('c_bolt3', L, r, plant=pl, at=dict(hit=.34))
# ---------------------------------------------------------------- 5 狂风：身子跟着手画大圈（循环）；松手旋身一甩
T = 1.2; D = [0, T]; L, r = src('cmu:120_04', [3.33, 4.40], D, fps=30); L, r = loopify(L, r); n = len(L); T = n / 30; u = np.arange(n) / n; c, s_ = np.cos(2 * np.pi * u), np.sin(2 * np.pi * u); kt = lambda v: {i / 30: v[i] for i in range(n)}
L, r = body(L, r, 30, led=0, yaw=kt(24 * c), lean=kt(5 + 7 * s_), side=kt(-10 * c), hyaw=kt(9 * np.cos(2 * np.pi * u + .5)), wide=5, up=kt(-.085 - .035 * np.sin(4 * np.pi * u)), right=kt(-.07 * c), fwd=kt(.03 * s_)); r = r - [r[:, 0].mean(), 0, 0]; r = center(L, r - (r.mean(0) * [0, 0, 1]), 0, 30); L, r = near(L, r, .62, 12, 30)
def armc(L, r, s, q, fps, pole=None):   # 循环段：关键帧跨过首尾
    n = len(L); off = T; t = sorted(q); L3 = np.concatenate([L, L, L]); r3 = np.concatenate([r, r, r]); q3 = {a + off: v for a, v in q.items()}; return arm(L3, r3, s, q3, fps, pole or (.7 if s == 'R' else -.7, -.5, -.8))[n:2 * n]
def ring(s, ph): a = 2 * np.pi * u + ph; x = 1 if s == 'R' else -1; P = np.stack([.21 * x + .35 * np.cos(a), .18 + .35 * np.sin(a), .32 + .06 * np.sin(a + 1)], 1); f = np.stack([.4 * np.cos(a) + .2 * x, .62 + .45 * np.sin(a), .3 - .3 * np.sin(a)], 1); return {i / 30: (tuple(P[i]), tuple(f[i]), (-.25 * x * np.sin(a[i]), -.25 + .25 * np.sin(a[i]), 1), .9) for i in range(n)}
per3 = lambda q: {t + j * T: v for t, v in q.items() for j in (-1, 0, 1)}; L = armc(L, r, 'R', per3(ring('R', 0.)), 30, (.6, -.6, -.9)); L = armc(L, r, 'L', per3(ring('L', np.pi)), 30, (-.6, -.6, -.9)); out('c_windl', L, r, 30, loop=True)
D = [0, .06, .14, .30, .55, 1.0]; L, r = src('cmu:124_07', [8.40, 8.50, 8.66, 8.97, 9.27, 9.6], D, turn=-20); L, r = body(L, r, wide=5, yaw={0: 34, .06: 26, .14: -4, .26: -20, .55: -12, 1: 0}, hyaw={0: 10, .14: -20, .30: -55, .6: -58, 1: -45}, lean={0: 6, .14: 8, .3: 2, 1: 0}, side={0: -8, .14: 2, .26: 9, .55: 6, 1: 0}, up={0: -.08, .14: -.10, .30: -.06, 1: 0}, right={0: -.06, .14: .02, .3: .06, 1: 0}); L, r = plumb(L, r, 12, 18); r = center(L, r, .14); L, r = near(L, r, .62)
L = arm(L, r, 'R', {0: ((-.12, .02, .44), (-.6, .5, .6), (.4, 0, .9), .9), .06: ((.05, .05, .56), (-.2, .6, .7), (.2, 0, 1), 1), .14: ((.44, .10, .46), (.5, .6, .6), (.1, 0, 1), 1), .26: ((.70, .20, .0), (.85, .5, -.05), (0, -.1, 1), 1), .50: ((.68, .10, -.10), (.9, .3, -.2), (0, -.3, .9), .9), .9: ((.35, -.35, .05), (.2, -.9, .2), (-1, 0, 0), 0)})
L = arm(L, r, 'L', {0: ((-.42, -.05, .25), (-.4, .4, .8), (.3, -.3, .9), .8), .14: ((-.22, -.14, .36), (.1, .5, .8), (.2, -.4, .9), 1), .26: ((-.32, -.20, .14), (-.2, .3, .9), (.2, -.7, .6), 1), .5: ((-.44, -.20, -.12), (-.6, -.4, -.4), (0, -.8, -.5), .8), .9: ((-.3, -.4, .05), (0, -.9, .3), (1, 0, 0), 0)})
pl = ([0, .10, .24, 1.0], [0, .02, .14, 1.0]); L = swing(L, r, pl); out('c_windr', L, r, plant=pl, at=dict(hit=.14))
# ---------------------------------------------------------------- 6 寒潮：反手从左肋横扫到右前方，0.10 过中线，0.32 到头
D = [0, .03, .10, .20, .32, .70, 1.10]; L, r = src('cmu:124_09', [4.45, 4.65, 4.93, 5.10, 5.32, 5.80, 6.3], D, turn=-15); L, r = body(L, r, wide=7, yaw={0: 10, .05: 26, .10: 18, .20: -6, .32: -22, .45: -26, .7: -18, 1.1: 0}, calm=.35, lean={0: 4, .10: 10, .32: 5, .44: 8, .7: 3, 1.1: 0}, hside={0: -2, .2: 0, .38: 2, .7: 1, 1.1: 0}, side={0: -5, .10: -3, .30: 1, .40: 3, .54: 1, .8: 0, 1.1: 0}, up={0: -.03, .06: -.10, .20: -.13, .40: -.10, .7: -.05, 1.1: 0}, right={0: -.05, .10: .02, .32: .05, .7: .03, 1.1: 0}, fwd={0: 0, .2: .04, 1.1: 0}); L, r = plumb(L, r, 7, 12); r = center(L, r, .10); L, r = near(L, r, .62)
# 手从垂着到掌心朝前正好差半圈：指尖先朝前、掌心朝下，再翻上来，六帧里匀着转
L = arm(L, r, 'R', {0: ((.16, -.38, .22), (.0, -.75, .65), (-.95, -.1, .1), .9), .05: ((-.06, -.17, .45), (-.21, .42, .88), (-.38, -.74, .54), 1), .075: ((-.03, -.08, .54), (-.24, .76, .60), (-.17, -.52, .84), 1), .10: ((.02, -.02, .58), (-.22, .93, .28), (.02, -.28, .95), 1), .135: ((.12, .01, .58), (-.1, 1, 0), PF, 1), .20: ((.34, .03, .54), (.05, 1, 0), PF, 1), .32: ((.60, .06, .34), (.5, .85, 0), PF, 1), .45: ((.64, .06, .26), (.6, .78, 0), (.1, 0, 1), 1), .62: ((.56, -.08, .24), (.6, .45, .5), (.0, -.5, .85), 1), .82: ((.36, -.32, .16), (.3, -.6, .7), (-.7, -.6, .2), 1), 1.02: ((.25, -.45, .08), (.0, -.95, .25), (-1, 0, 0), 1)})
L = arm(L, r, 'L', {0: ((-.34, -.30, .05), (0, -.3, .9), (.8, -.6, 0), .8), .10: ((-.36, -.22, .02), (-.3, -.3, .7), (.3, -.9, 0), 1), .30: ((-.44, -.18, -.22), (-.55, -.45, -.55), (.2, -.8, -.4), 1), .42: ((-.43, -.20, -.20), (-.5, -.6, -.4), (.4, -.7, -.5), 1), .60: ((-.36, -.34, -.04), (-.25, -.9, .05), (.85, -.2, -.3), 1), .85: ((-.27, -.43, .06), (0, -.95, .25), (1, 0, 0), 1), 1.0: ((-.25, -.45, .07), (0, -.95, .25), (1, 0, 0), 1)}, pole=(-1, -.15, 0))
out('c_frost', L, r, at=dict(hit=.10, end=.32))
# ---------------------------------------------------------------- 7 火龙卷：两臂一上一下交替往上绞（循环 1.5 秒，右手 0.70 到顶）；收尾一合再分开
T = 1.5; a = src('accad:Male2_E8_UppercutRight', [.25, .45, .72, .95], [0, .30, .70, 1.0], fps=30); b = src('accad:Male2_E7_UppercutLeft', [.25, .55, .95, 1.35], [0, .30, .70, 1.0], fps=30)
pad = lambda c, n0, n1: (np.concatenate([np.repeat(c[0][:1], n0, 0), c[0], np.repeat(c[0][-1:], n1, 0)]), np.concatenate([np.repeat(c[1][:1], n0, 0), c[1], np.repeat(c[1][-1:], n1, 0)]))
n = 46; La, ra = pad(a, 0, n - len(a[0])); Lb, rb = pad(b, 22, max(0, n - 22 - len(b[0]))); L, r = mix((La, ra), (Lb[:n], rb[:n]), {0: 0, .72: 0, .95: 1, 1.5: 1}, 30); L, r = square(L, r, .22, .30, 30); L, r = loopify(L, r); n = len(L); T = n / 30; u = np.arange(n) / n; w = 2 * np.pi * u
L, r = body(L, r, 30, led=0, wide=5, yaw=kt(22 * np.sin(w - .9)), lean=kt(1 - 7 * np.cos(2 * w)), side=kt(-10 * np.sin(w - .7)), hyaw=kt(12 * np.sin(w - .4)), up=kt(-.09 + .05 * np.cos(2 * w)), right=kt(.055 * np.sin(w - .5))); r = center(L, r, 0, 30); L, r = near(L, r, .62, 12, 30)
def climb(s):
    x = 1 if s == 'R' else -1; o = 0 if s == 'R' else T / 2; k = {.0: ((.10, -.44, .32), (-.2, .3, .9), (-.6, .75, -.2)), .22: ((.03, -.22, .40), (-.35, .75, .55), (-.5, .3, -.8)), .45: ((.05, .22, .40), (-.15, 1, .1), (-.4, 0, -.9)), .70: ((.12, .64, .12), (.05, 1, -.1), (-.7, .1, -.6)), .85: ((.32, .52, .10), (.35, .9, .2), (-.9, .2, .1)), 1.1: ((.52, .05, .16), (.7, .3, .6), (-.2, -.9, .4)), 1.32: ((.36, -.34, .22), (.15, -.3, .95), (-.9, -.3, 0))}
    q = {}
    for t, (p, f, m) in k.items():
        for j in (-1, 0, 1): q[t + o + j * T] = ((p[0] * x, p[1], p[2]), (f[0] * x, f[1], f[2]), (m[0] * x, m[1], m[2]), .95)
    return q
L = armc(L, r, 'R', climb('R'), 30); L = armc(L, r, 'L', climb('L'), 30); out('c_firel', L, r, 30, loop=True, at=dict(top=.70))
D = [0, .10, .30, .55, .95]; L, r = src('cmu:120_04', [18.42, 18.58, 19.10, 19.33, 19.5], D); L, r = body(L, r, lean={0: 6, .10: 14, .30: -8, .55: -6, .95: 0}, up={0: -.06, .10: -.12, .30: -.02, .95: 0}, nod={0: 0, .1: 8, .3: -10, .95: 0}); r = center(L, r, 0); L, r = near(L, r, .62)
for s in 'RL':
    x = 1 if s == 'R' else -1; L = arm(L, r, s, {0: ((.16 * x, .12, .40), (-.2 * x, .9, .3), (-1 * x, 0, .2), .9), .10: ((.035 * x, -.02, .36), (0, .95, .3), (-1 * x, 0, 0), 1), .18: ((.22 * x, .04, .50), (.1 * x, .8, .5), (.3 * x, 0, 1), 1), .32: ((.64 * x, .12, .16), (.85 * x, .5, .2), (.2 * x, -.1, 1), 1), .55: ((.64 * x, .02, .06), (.9 * x, .2, .2), (0, -.6, .8), .9), .90: ((.3 * x, -.4, .05), (0, -.9, .3), (-1 * x, 0, 0), 0)})
out('c_firer', L, r, at=dict(hit=.1))
# ---------------------------------------------------------------- 8 冰封碎城：双手缓缓托起停在最高点，猛拍（0.29 双掌贴地）
D = [0, .42, 1.04, 1.35]; L, r = src('cmu:56_02', [20.35, 20.95, 21.8, 22.1], D, fps=30); L, r = body(L, r, 30, lean={0: 6, .20: 18, .45: 4, .75: -8, 1.06: -16, 1.35: -18}, up={0: -.05, .20: -.19, .45: -.13, .80: -.03, 1.06: .025, 1.35: .03}, fwd={0: 0, .20: -.05, 1.06: .05, 1.35: .05}, wide=8, nod={0: 0, .20: 8, .5: -4, 1.06: -20, 1.35: -22}); r = center(L, r, 0, 30); L, r = near(L, r, .62, 12, 30, .11)
for s in 'RL':
    x = 1 if s == 'R' else -1; h = .02 if s == 'R' else -.025; L = arm(L, r, s, {0: ((.30 * x, -.42, .20), (.1 * x, -.4, .9), (-.5 * x, .8, 0), .8), .18: ((.44 * x, -.42, .18), (.5 * x, -.3, .8), (-.1 * x, 1, .1), 1), .32: ((.54 * x, -.24 + h, .16), (.75 * x, .0, .65), (-.05 * x, 1, 0), 1), .55: ((.60 * x, .06 + h, .12), (.85 * x, .3, .4), (-.2 * x, .95, 0), 1), .82: ((.50 * x, .42 + h, .08), (.6 * x, .75, -.05), (-.3 * x, .75, -.3), 1), 1.06: ((.26 * x, .66, .00), (.15 * x, .5, -.8), (0, .9, .4), 1), 1.35: ((.22 * x, .67, -.04), (.1 * x, .4, -.9), (0, .95, .4), 1)}, 30, pole={0: (.8 * x, -.5, -.6), .4: (.3 * x, -1, -.3), .8: (.6 * x, -.7, .2), 1.06: (1 * x, -.1, -.1)})
out('c_lift', L, r, 30)
# 两膝并着一起蹲到底，坐在脚跟上；两臂撑开在身子两边拍地。贴地两拍胯就往上顶：先往后坐、脚跟落平，再展开上身，两臂跟着往外往上掀，掀到头人已经站起一多半，马上放下来。0.58–0.74 秒正赶上命中后的慢镜头（游戏里要看将近一秒），那时已经离开蹲姿、正在站起张臂
L, r = stage(1.45, hips={0: (0, .94, .03, 0, -4, 0), .07: (0, .965, .04, 0, -8, 0), .14: (0, .84, .04, 6, 6, 0), .21: (0, .66, .10, 12, 18, 0), .29: (.0, .44, .165, 18, 32, 0), .37: (.0, .42, .175, 24, 38, 0), .42: (.0, .432, .16, 24, 38, 0), .50: (-.005, .545, .03, 21, 38, 0), .58: (-.015, .655, -.06, 17, 32, 0), .66: (-.015, .735, -.075, 14, 22, 0), .74: (-.01, .79, -.05, 11, 13, 0), .86: (0, .84, -.01, 7, 7, 0), 1.0: (0, .872, .02, 4, 5, 0), 1.22: (0, .895, .03, 2, 3, 0), 1.45: (0, .905, .03, 0, 2, 0)},
    chest={0: (0, -16, 0), .07: (0, -24, 0), .15: (0, 0, 0), .22: (2, 34, 0), .29: (0, 72, -2), .37: (-1, 82, -3), .44: (0, 76, -2), .51: (2, 60, 0), .58: (5, 42, 1), .66: (7, 22, 2), .74: (8, 5, 1), .84: (6, -8, 0), .98: (3, -3, 0), 1.14: (1, 8, 0), 1.3: (0, 6, 0), 1.45: (0, 3, 0)}, nod={0: -20, .10: -22, .20: 0, .29: 4, .37: 10, .50: -14, .68: -18, .90: -12, 1.2: 0},
    fL={0: (-.13, 0, .10, 9, 8), .08: (-.13, 0, .10, 9, 24), .17: (-.11, .06, .12, 14, 40), .26: (-.085, 0, .13, 19, 39), .44: (-.085, 0, .13, 19, 39), .51: (-.085, 0, .13, 19, 18), .57: (-.085, 0, .13, 19, 0), 1.45: (-.085, 0, .13, 10, 0)}, fR={0: (.13, 0, .10, -9, 8), .08: (.13, 0, .10, -9, 24), .17: (.11, .05, .05, 2, 42), .27: (.085, 0, .055, 12, 42), .44: (.085, 0, .055, 12, 42), .52: (.085, 0, .055, 12, 24), .62: (.085, 0, .055, 9, 0), 1.45: (.085, 0, .055, -6, 0)},
    kL={0: (8, 0), .15: (12, 0), .29: (20, -.3), .47: (22, -.2), .62: (22, 0), .95: (14, 0), 1.4: (6, 0)}, kR={0: (-8, 0), .15: (0, 0), .29: (24, -.3), .47: (24, -.2), .62: (18, 0), .95: (4, 0), 1.4: (-6, 0)}); r = center(L, r, 0)
for s in 'RL': L = droop(L, s, {0: 0, .15: 0, .28: 20, .43: 20, .58: 0})
H = {'R': (.40, .50), 'L': (-.45, .47)}; print('  碎城 肩到掌', *[sink(L, r, 'RL', [H['R'], H['L']], t) for t in (.29, .33, .37, .43, .46)])
for s in 'RL':
    x = 1 if s == 'R' else -1; d, u_ = (0, 0) if s == 'R' else (.025, -.05); L = arm(L, r, s, {0: ((.25 * x, .66, -.01), (.13 * x, .45, -.87), (0, .93, .4), 1), .08: ((.17 * x, .64, -.10), (0, .8, -.55), (0, .5, .85), 1), .17: ((.26 * x, .34, .42), (0, .6, .8), (0, -.4, .9), 1), .23: ((.36 * x, -.10, .44), (.2 * x, .3, .9), (0, -.9, .4), 1), **grip(L, r, s, H[s], .29, .43, (.45, .05, .9)), .54: ((.45 * x, -.42, .30), (.6 * x, -.4, .7), (0, -1, .1), 1), .62 + d: ((.52 * x, -.38, .26), (.75 * x, -.35, .55), (0, -1, .2), 1), .71 + d: ((.61 * x, -.16 + u_, .20), (.9 * x, -.05, .4), (0, -.9, .45), 1), .80 + d: ((.64 * x, .08 + u_, .13), (.88 * x, .35, .25), (0, -.4, .9), 1), .87 + d: ((.63 * x, .13 + u_, .09), (.85 * x, .5, .15), (0, -.2, 1), 1), .96 + d: ((.58 * x, .02 + u_, .10), (.8 * x, .25, .4), (-.05 * x, -.5, .85), 1), 1.08 + d: ((.45 * x, -.24, .16), (.5 * x, -.45, .7), (-.3 * x, -.9, .2), 1), 1.34: ((.25 * x, -.45, .09), (0, -.95, .25), (-1 * x, 0, 0), 1)}, pole={0: (.8 * x, -.1, -.7), .43: (.8 * x, -.1, -.7), .72: (.3 * x, -1, -.3), 1.05: (.8 * x, -.5, -.6)})
reach('c_smash', L, r, .32, 'RL')
pl = ([0, .11, .26, 1.45], [0, .10, .27, 1.45]); out('c_smash', L, r, plant=pl, at=dict(hit=.29))
# ---------------------------------------------------------------- 9 陨石：仰身向天抓住，2.05 起整个人往下拽，2.45 拽到底，低头护脸到 3.9
m9 = lambda q: {float(np.interp(t, [0, .25, .30, .70, 1.4, 2.05, 2.22, 2.45, 3.0, 3.9, 4.7], [0, .20, .24, .55, 1.12, 1.62, 1.78, 2.0, 2.45, 3.2, 4.0])): v for t, v in q.items()}   # 原来按 3.9 秒落地排的，整体改到 3.2 秒
L, r = src('cmu:120_04', [11.50, 11.87, 12.13, 12.42, 12.62, 12.93, 13.20, 13.50, 14.5], sorted(m9({0: 0, .30: 0, .70: 0, 2.05: 0, 2.22: 0, 2.45: 0, 3.0: 0, 3.9: 0, 4.7: 0})), fps=30)
L, r = body(L, r, 30, side=m9({0: 0, .25: 0, .7: 3, 1.0: 8, 1.3: -9, 1.56: -2, 1.84: 8, 2.05: 1, 2.45: 0, 2.9: 3, 3.6: -2, 4.7: 0}), yaw=m9({0: 0, .7: 6, 1.1: -8, 1.5: 7, 1.85: -6, 2.08: 0, 2.45: -10, 2.8: -4, 4.7: 0}), right=m9({0: 0, .7: 0, 1.0: .055, 1.3: -.055, 1.56: -.01, 1.84: .05, 2.05: 0, 4.7: 0}), lean=m9({0: 4, .25: 12, .70: -7, .95: -4, 1.2: -11, 1.5: -5, 1.75: -13, 2.05: -17, 2.45: 16, 2.7: 12, 3.6: 14, 3.9: 18, 4.7: 0}), up=m9({0: -.02, .25: -.09, .7: -.01, .95: -.09, 1.2: -.015, 1.5: -.10, 1.75: -.02, 2.02: .02, 2.10: .035, 2.45: -.13, 2.62: -.09, 3.0: -.02, 3.85: -.05, 3.95: -.09, 4.7: 0}), wide=7, fwd=m9({0: 0, .7: .06, 2.05: .11, 2.45: -.08, 3.9: -.04, 4.7: 0}), nod=m9({0: 0, .7: -8, 2.05: -10, 2.45: 8, 2.9: -10, 3.5: 14, 3.95: 24, 4.7: 0}), gaze=.6); r = center(L, r, .55, 30); L, r = near(L, r, .62, 12, 30)
for s in 'RL':
    x = 1 if s == 'R' else -1; g = .03 if s == 'R' else -.02
    L = arm(L, r, s, m9({0: ((.30 * x, -.34, .28), (0, -.2, .95), (-.4 * x, .8, 0), .8), .25: ((.30 * x, -.42, .24), (.1 * x, -.3, .9), (-.2 * x, .95, 0), 1), .50: ((.50 * x, .14 + g, .18), (.6 * x, .6, .4), (-.1 * x, .8, .4), 1), **{t: (((.60 - .52 * h) * x, h, .02 - .04 * t), ((.9 - .9 * h) * x, .88, -.18 - .08 * t), (0, .55, .8), 1) for t, h in zip((.74, 1.0, 1.28, 1.55, 1.84), (.56, .40, .53, .57, .43) if s == 'R' else (.52, .55, .38, .52, .57))}, 2.03: ((.33 * x, .62, -.13), (.2 * x, .9, -.35), (0, .6, .75), 1), 2.12: ((.36 * x, .56, .04), (.1 * x, .95, .1), (-.2 * x, .1, .95), 1), 2.45: ((.20 * x, -.30 + g, .34), (-.1 * x, .3, .95), (-.4 * x, -.9, 0), 1), 2.75: ((.22 * x, -.26 + g, .32), (-.1 * x, .4, .9), (-.5 * x, -.8, 0), 1), 3.4: ((.14 * x, .06 + g, .32), (-.35 * x, .9, .1), (-.2 * x, .1, 1), 1), 3.9: ((.08 * x, .16 + g, .28), (-.5 * x, .85, 0), (-.2 * x, .1, 1), 1), 4.2: ((.14 * x, .02, .30), (-.3 * x, .8, .3), (-.3 * x, 0, .9), .8), 4.65: ((.26 * x, -.4, .1), (0, -.9, .3), (-1 * x, 0, 0), 0)}), 30)
out('c_meteor', L, r, 30, at=dict(grab=1.62, low=2.0, hit=3.2))
if __name__ == '__main__': print('臂长', round(L1 + L2, 3)); pack.save('cast', C)
