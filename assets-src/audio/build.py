"""声音构建：CC0 实录（FSD50K 里许可为 CC0 的片段）切片、变调、叠层，加数值合成。
每段来源的说明都人工看过：是别人素材二次混音的一律不用，见 pick.py。
用法（sim 上）：RAW=/root/audio/raw/ OUT=/root/audio/out python -I build.py [名字前缀…]
产物：<名>_<序号>.opus 和 sounds.json（时长、响度、循环点）；wav/ 留给检查图。"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dsp import *
import json, subprocess
from multiprocessing import Pool
OUT = os.environ.get('OUT', '/root/audio/out'); S = {}
def snd(name, n=1, loop=False, peak=.89, kbps=None):
    def d(f): S[name] = (f, n, loop, peak, kbps); return f
    return d
_P = {}
def P(kind):
    """常用碎声池。缓存命中时也要把来源记到当前这个声音名下，CREDITS 才全"""
    if kind not in _P: b = set(used); used.clear(); _P[kind] = (pool(kind), set(used)); used.update(b)
    used.update(_P[kind][1]); return _P[kind][0]
def pool(kind):
    if kind == 'rock': return hits(204110, .15, .12, .35) + hits(245681, .15, .1, .4) + hits(245674, .2, .1, .4) + hits(389692, .2, .1, .3, r=.5)
    if kind == 'chunk': return [src(321143, 0, 1.0, r) for r in (.55, .7, .9)] + [src(403642 + k, 0, None, .5 + .08 * k) for k in range(4)] + hits(422623, .2, .2, .5, r=.55) + hits(183453, .2, .3, .5, r=.5)
    if kind == 'thud': return hits(401126, .2, .8, 1.0) + hits(400997, .2, .8, 1.0) + [src(332661), src(332668), src(332667)]
    if kind == 'glass': return [src(i) for i in (203372, 203373, 203374, 203375, 203377, 203379, 203380)] + [src(371091), src(371092, .05), src(371093, .1)]
    if kind == 'shard': return hits(203379, .1, .05, .25) + hits(203380, .1, .08, .3) + hits(336425, .06, .12, .4)[1:] + hits(171998, .1, .1, .3) + hits(376462, .1, .3, .4)
    if kind == 'ice': return hits(177214, .15, .08, .25) + hits(329744, .12, .1, .3) + hits(262635, .15, .1, .2) + hits(378287, .12, .1, .3) + hits(322415, .1, .1, .3)
    if kind == 'metal': return hits(340494, .2, .2, .5) + hits(400866, .2, .5, .9) + hits(340583, .2, .4, .9) + [src(414848), src(48980), src(209480, 1.35, 2.6)]
    if kind == 'pop': return hits(418274, .1, .06, .12) + hits(422742, .12, .05, .1) + hits(422741, .12, .05, .1)
def rubble(n, seed, d0=60, d1=6, tau=1.2, r=(.45, 1.0)):
    """碎石倾泻：前密后疏，高频随时间收掉"""
    f = lambda t: d1 + (d0 - d1) * np.exp(-t / tau)
    y = grains(n, P('rock'), f, seed, r, (-20, 0)) + .8 * grains(n, P('chunk'), lambda t: f(t) * .16, seed + 1, (.6, 1.1), (-16, -2))
    return y

# ---------- 爆炸 ----------
@snd('explosion_near', 4)
def _(k):
    crack = [src(388329, .02, 2.4, .85, on=True, fo=1.6, t60=2.2), src(245372, .0, 2.7, .9, on=True, fo=1.6, t60=2.2), src(265623, .1, 4.0, .8, fo=2, t60=3), src(392997, .03, 2.3, .62, on=True, fo=1.8, t60=2.6)][k]
    body = [src(i, fo=.8) for i in (434423, 434425, 434426, 434430)][k]
    tail = [src(189778, 4.12, 8.2, .8, on=True, fo=1.5), src(162260, .02, 2.55, .5, fo=2), src(189778, 2.0, 4.02, .5, on=True, fo=1.5), src(162260, 2.97, 5.6, .55, fo=2)][k]  # 真实爆破的尾巴
    deb = [src(367622, 1.6, 5, .85), rubble(4, 60, 60, 4, 1.1), src(367622, 1.8, 5, .75), rubble(4, 63, 45, 5, 1.4, (.35, .8))][k]
    y = mix(5.6, (sat(crack, 2.4), 0, 0), (hi(sat(body, 2.2), 38), .004, -4), (sweep(2.2, 130, 34, .07, 1.0, k), 0, -4), (hi(tail, 45), .02, -8), (norm(color(5, k, -1.0, 90, 2400)) * dec(5, 2.6, .012), .004, -8), (fade(hi(deb, 180), .4, 1.2), .5, -17))
    return fade(sat(punch(norm(y), 1.5, .07), 1.5), .0005, 1.6)
@snd('explosion_mid', 3)
def _(k):
    a = [src(268554), src(418970, 0, 7), src(268556)][k]; b = [src(434424), src(434427), src(434429)][k]
    y = mix(5.5, (lo(a, 5200, 2), 0, -1), (b, .01, -3), (sweep(2, 85, 32, .12, 1.6, 9 + k), .004, -5), (lo(src(184275, [5.95, 8.95, 11.95][k], [8.8, 11.7, 16][k], .85, on=True, fo=1.2), 2200, 2), .05, -5))
    return fade(sat(punch(norm(y), .9, .09), 1.3), .001, 1.8)
@snd('explosion_far', 3)
def _(k):
    a = [src(132861, .08), src(149966), src(434425, 0, None, .8)][k]
    roll = src([397952, 253953, 242013][k], [1.2, 2.5, 1.5][k], [9, 9, 9][k], .9, lp=700)
    return fade(mix(7.5, (lo(a, 900, 2), 0, 0), (fade(roll, .5, 2), .35, -9), (color(6, 40 + k, -2, 28, 260) * dec(6, 5, .12) * wander(6, k, 3, (.4, 1)), .1, -9)), .004, 2.5)
@snd('explosion_huge', 2)
def _(k):
    a = [src(388329, .02, 2.8, .6, on=True, fo=2.5, t60=4), src(245372, 0, 2.7, .55, on=True, fo=2.5, t60=4)][k]
    y = mix(9.5, (sat(a, 2.5), 0, 0), (src(434423 + k * 2, 0, None, .7, fo=1.5), 0, -2), (sweep(3.4, 105, 28, .14, 2.2, 20 + k), 0, -3), (src(189778, [4.12, 0][k], [8.2, 1.95][k], [.5, .4][k], on=True, fo=2.5), .02, -2), (src(195738, .1, 8, .72, lp=1400, fo=4), .1, -6),
            (src(162261, [0, 1.38][k], [1.28, 2.25][k], .3, fo=2), .06, -7), (hi(rubble(7, 70 + k, 45, 5, 1.6), 150), .9, -13), (color(8.5, 60 + k, -2, 24, 200) * dec(8.5, 7, .1), .05, -6))
    return fade(sat(punch(norm(y), 1.3, .12), 1.7), .0005, 3)
@snd('sub_boom', 2)
def _(k): return fade(mix(2.6, (sweep(2.5, [78, 62][k], [27, 24][k], .14, 2.0, k), 0, 0), (color(2.4, 80 + k, -2, 22, 90) * dec(2.4, 1.6, .01), 0, -7)), .002, .7)

# ---------- 混凝土、落地、坍塌 ----------
@snd('concrete_break', 6)
def _(k):
    c = P('chunk'); t = P('thud')
    y = mix(1.9, (c[k % len(c)], 0, -1), (c[(k * 3 + 4) % len(c)], .03 + .02 * k, -4), (hi(t[k % len(t)], 40), 0, -5), (src(109359, 1.0, 1.6, .6), .004, -8), (hi(rubble(1.7, 100 + k, 55, 4, .35), 120), .05, -9))
    return fade(sat(y, 1.4), .001, .4)
@snd('concrete_small', 5)
def _(k): return fade(hi(mix(1.1, (P('rock')[k * 3 % len(P('rock'))], 0, 0), (rubble(1.0, 130 + k, 26, 3, .25, (.7, 1.3)), .02, -3)), 90), .001, .3)
@snd('slab_impact', 5)
def _(k):
    t = P('thud'); c = P('chunk')
    y = mix(3.0, (t[(k * 2) % len(t)], 0, 0), (pitch(t[(k * 2 + 5) % len(t)], .7), .01, -3), (sweep(1.4, 88 - 6 * k, 33, .07, .9, k), 0, -4), (c[(k * 2 + 1) % len(c)], .004, -5), (src(430977, 0, 3, .8), .01, -9), (hi(rubble(2.6, 150 + k, 48, 3, .5), 110), .08, -10), (color(2.5, 160 + k, -1.4, 60, 3500) * dec(2.5, 1.6, .06), .04, -20))
    return fade(sat(y, 1.35), .001, .7)
@snd('collapse_crack', 3)
def _(k):
    # 前奏：柱子一根根断，钢筋呻吟，还没有轰鸣
    R = np.random.default_rng(200 + k); ch, th, mt = P('chunk'), P('thud'), P('metal'); L = [(fade(src([399449, 394673, 429130][k], [0, 5, 3.0][k], [2.4, 8, 5.2][k], [.45, .5, .5][k]), .3, 1.2), .15, -15), (fade(src(399453, 0, 2.2, .55), .4, 1.6), .7, -20)]
    for j in range(6):
        t = .02 + j * .26 + R.uniform(0, .14); L += [(pitch(ch[R.integers(len(ch))], R.uniform(.42, .7)), t, -5 + j * .8), (pitch(th[R.integers(len(th))], R.uniform(.8, 1.1)), t + .004, -10 + j), (sweep(.5, 90, 40, .05, .4, j), t, -12 + j), (pitch(mt[R.integers(len(mt))], R.uniform(.4, .6)), t + .02, -20)]
    L.append((norm(hi(rubble(3, 210 + k, 26, 10, 1.5), 120)), .1, -13)); return fade(sat(norm(mix(3.4, *L)), 1.4), .001, 1.2)
@snd('collapse_slam', 3)
def _(k):
    # 主砸地：几百吨先后 0.2 秒内落到底，空气被挤出来的一声"轰"，然后碎石倾泻收尾
    R = np.random.default_rng(230 + k); ch, th, mt = P('chunk'), P('thud'), P('metal'); L = [(sweep(2.6, [84, 76, 90][k], 26, .11, 1.3, k), 0, 0), (src(430977, 0, 5, [.7, .62, .78][k], fo=2.5, t60=2.6), 0, -3), (src(189778, [4.12, 2.0, 0][k], [6, 3.6, 1.8][k], .45, on=True, fo=1.5, t60=2), .02, -4), (src(162261, [0, 1.38, 0][k], [1.2, 2.25, 1.2][k], .5, fo=.8), .05, -7), (src(78484, [.42, 1.45, 3.52][k], [1.4, 2.7, 4.6][k], .5, fo=1, t60=1.5), .03, -8), (src(321143, 0, 1.6, .45, fo=.8), 0, -4)]
    for j in range(9): t = float(R.uniform(0, .24)); L += [(pitch(th[R.integers(len(th))], R.uniform(.5, .85)), t, R.uniform(-7, -2)), (pitch(ch[R.integers(len(ch))], R.uniform(.4, .7)), t + .01, R.uniform(-9, -4))]
    for j in range(3): L.append((pitch(mt[R.integers(len(mt))], R.uniform(.35, .55)), .05 + j * .16, -15))
    y = punch(norm(mix(6.5, *L)), 1.1, .16); y = mix(6.5, (sat(norm(y), 1.7), 0, 0), (norm(hi(rubble(5.6, 240 + k, 120, 9, 1.5, (.4, 1)), 90)), .12, -10), (color(5, 245 + k, -1.2, 70, 3000) * dec(5, 2.4, .05), .02, -17))
    return fade(norm(y), .001, 2.5)
@snd('floor_slam', 4)
def _(k):
    # 一层被压碎：板拍板，短，前后都留空
    R = np.random.default_rng(260 + k); ch, th, mt = P('chunk'), P('thud'), P('metal')
    L = [(sweep(1.2, 86 - 5 * k, 31, .07, .7, k), 0, -2), (src(430977, 0, 3, .95 - .08 * k, t60=1.2, fo=.8), .004, -7)]
    for j in range(5): t = float(R.uniform(0, .13)); L += [(pitch(th[R.integers(len(th))], R.uniform(.6, 1)), t, R.uniform(-5, 0)), (pitch(ch[R.integers(len(ch))], R.uniform(.45, .8)), t + .006, R.uniform(-7, -2))]
    L += [(pitch(mt[R.integers(len(mt))], R.uniform(.4, .6)), .04, -14), (norm(hi(rubble(2.6, 270 + k, 70, 4, .55), 110)), .06, -10)]
    return fade(sat(punch(norm(mix(3, *L)), .9, .1), 1.5), .001, .9)
@snd('roar_loop', 1, True)
def _(k):
    # 塌落时的持续轰鸣：音量由运行时按真实撞击能量推，这里只管质地。石头互相碾的颗粒为主，低频留给砸地
    n = 14
    def ch(s, a): return mix(n, (loopsrc(391974, n, a, a + 7, .5, 1.5, lp=1800, hp=45), 0, -3), (loopsrc(195738, n, 5, 9.6, .55, 1.5, lp=900, hp=40), 0, -5), (grains(n, P('chunk'), 16, s, (.35, .7), (-18, -4)), 0, -5), (hi(grains(n, P('rock'), 40, s + 1, (.35, .8), (-20, -4)), 120), 0, -10), (color(n, s + 2, -1.4, 45, 900) * wander(n, s, 5, (.5, 1)), 0, -5))
    return loopify(sat(norm(st(ch(280, 6), ch(290, 15))), 1.5), 1.5)
@snd('rubble_loop', 1, True)
def _(k):
    def ch(s): return grains(9, P('rock'), 42, s, (.45, 1.0), (-20, -3)) + .7 * grains(9, P('chunk'), 6, s + 1, (.5, .9), (-16, -4)) + .25 * color(9, s + 2, -1, 90, 3000)
    return loopify(sat(norm(hi(ch(250), 70)), 1.6), 1.0)
@snd('quake', 2)
def _(k):
    n = 9.0; e = np.minimum(1, np.arange(int(n * SR)) / SR / 1.2) * np.exp(-np.maximum(0, np.arange(int(n * SR)) / SR - 4) / 1.6)
    y = mix(n, (norm(src(73538, 0, None, .7)), 0, -1), (src(195738, .4, 9.6, .5, lp=600, fo=4), .1, -3), (src(341331, 8.2, 16, .8, lp=300, fo=3), .5, -4), (color(n, 260 + k, -2, 22, 160) * wander(n, k + 5, 9, (.3, 1)), 0, 0), (src(431390, 0, 2.05, .6, fo=.6), .1, -9), (norm(hi(rubble(n, 270 + k, 14, 9, 4, (.4, .8)), 110)), .3, -14))
    return fade(sat(norm(y * e), 1.4), .15, 2)
@snd('ground_crack', 4)
def _(k):
    c = P('chunk'); a = [src(183453, .05, 1.0, .42, on=True, fo=.6), src(403643, 0, None, .4, on=True, fo=.4), src(109359, .95, 2, .45, on=True, fo=.6), src(164472, .1, None, .33, on=True, fo=.4)][k]
    return fade(sat(mix(2.2, (a, 0, 0), (c[(k * 2) % len(c)], .02, -4), (sweep(1, 75, 32, .06, .7, k), 0, -5), (hi(rubble(2, 280 + k, 40, 3, .4), 110), .06, -11)), 1.6), .001, .5)

# ---------- 玻璃 ----------
@snd('glass_small', 6)
def _(k): return fade(hi(mix(1.3, (P('glass')[k], 0, 0), (P('glass')[(k + 5) % 10], .05, -9), (grains(1.2, P('shard'), 14, 300 + k, (.9, 1.4), (-22, -8)), .08, -4)), 200), .0005, .3)
@snd('glass_pane', 5)
def _(k):
    a = [src(173601, 0, 3), src(173600, 0, 3), src(173559, .08, 3), src(371786, .08), src(336425, 0, 3.4)][k]
    return fade(hi(mix(3.2, (a, 0, 0), (src(118515, 0, .5), 0, -9), (grains(3, P('shard'), lambda t: 22 * np.exp(-t / .9) + 1, 320 + k, (.85, 1.3), (-24, -8)), .25, -5)), 90), .0005, .6)
@snd('glass_facade', 3)
def _(k):
    a = [173611, 173594, 173592][k]; b = [173585, 173604, 173601][k]
    y = mix(6.0, (src(a, .02, 4.5, .92, t60=3.4, fo=1), 0, 0), (src(b, 0, 4, .8, t60=3, fo=1), .28, -4), (src([173608, 173611, 173594][k], .3, 4, 1.06, t60=2.6, fo=1), .8, -5), (src(171996, 0, .9, .7, fo=.4), 0, -6), (P('thud')[k], 0, -9), (grains(5.8, P('shard'), lambda t: 55 * np.exp(-t / 1.5) + 2, 340 + k, (.8, 1.35), (-24, -6)), .4, -5), (grains(5, P('glass'), lambda t: 9 * np.exp(-t / 1.1), 350 + k, (.7, 1.2), (-16, -5)), .2, -5))
    return fade(sat(punch(norm(hi(y, 55)), .9, .12), 1.25), .0005, 1.2)
@snd('glass_loop', 1, True)
def _(k): return loopify(norm(hi(grains(8, P('shard'), 26, 360, (.8, 1.35), (-20, -2)) + .5 * grains(8, P('glass'), 2.5, 361, (.8, 1.2), (-14, -5)), 300)), 1)

# ---------- 金属、车、木头 ----------
@snd('metal_groan', 4)
def _(k):
    a = [src(399449, 0, 2.9, .5), src(399453, .1, 3.2, .5) * wander(6.2, 77, 4, (.12, 1)), src(335752, 0, 2.1, .3), src(214872, 1.5, 4.0, .32)][k]
    b = [src(172407, .3, 5, .33), src(340634, 1, 4.6, .6), src(429130, 3.0, 5.2, .5), src(394673, 5, 9, .4)][k]
    n = min(5.5, max(len(a), len(b)) / SR + .3); return fade(sat(mix(n, (fade(a, .12, .6), 0, 0), (fade(b, .4, 1), .15, -8), (P('metal')[k * 2], .1, -14)), 1.3), .05, .9)
@snd('metal_hit', 5)
def _(k):
    m = P('metal'); a = [src(340566, .09, 1.5, .85, t60=.9, on=True, fo=.4), src(414848, 0, None, .8), m[1], src(209480, 1.35, 2.8, .8), src(48980, .02, None, .75)][k]
    return fade(sat(mix(1.9, (a, 0, 0), (m[(k * 3 + 2) % len(m)], .012, -6), (hi(P('thud')[k], 45), 0, -9)), 1.3), .0005, .4)
@snd('car_crash', 4)
def _(k):
    a = [src(346299, 3.62, 7), src(426021, 1.4, 3.3), src(78484, 1.42, 3.4, .9, t60=2.4, fo=.8), src(340566, .09, 1.6, .7, t60=1.3, on=True, fo=.5)][k]
    y = mix(3.6, (a, 0, 0), (src(118515, 0, .85, fo=.3), .015, -5), (src(177959, .2, 3, .85, fo=.8), .03, -8), (P('thud')[k + 1], 0, -4), (P('metal')[(k * 2) % 8], .05 + .05 * k, -8), (grains(3, P('shard'), lambda t: 20 * np.exp(-t / .7) + .5, 380 + k, (.9, 1.3), (-24, -9)), .15, -7), (fade(src(337520, 1, 3.6, .5), .05, .5), .2, -16))
    return fade(sat(y, 1.5), .0005, .8)
@snd('wood_break', 5)
def _(k):
    a = [src(183453, .05, 1.0, .75), src(183450, .1, 1.1, .7), src(183451, .5, 1.4, .7), src(144945, .3, 1.1, .7), src(109359, .95, 2.0, .75)][k]
    b = hits(349268, .3, .15, .5) + hits(349273, .3, .15, .5)
    return fade(sat(mix(1.6, (a, 0, 0), (src(403642 + k % 4, 0, None, .8), .04, -5), (b[k % len(b)], .02, -6)), 1.3), .0005, .35)

# ---------- 火 ----------
@snd('fire_loop', 1, True)
def _(k):
    def ch(s, a): return mix(12, (src(387924, a, a + 12, 1), 0, 0), (src(234550, 2, 13), .3, -7), (grains(12, P('pop'), 9, s, (.7, 1.3), (-22, -4)), 0, -7), (color(12, s, -1.3, 60, 6000) * wander(12, s, 5, (.35, 1)), 0, -12))
    return loopify(sat(norm(st(ch(400, .5), ch(401, 6.5))), 1.2), 1.5)
@snd('fire_ignite', 2)
def _(k): return fade(sat(mix(2.6, (src(323496, 0, 3, [.7, .55][k]), 0, 0), (src(386379, 0, .3, .6), 0, -5), (color(2.4, 410 + k, -1.2, 60, 3500) * dec(2.4, 1.4, .09), 0, -9), (sweep(.9, 70, 40, .1, .6), .02, -8)), 1.3), .004, .9)

# ---------- 雷 ----------
@snd('thunder_near', 3)
def _(k):
    # 先是撕布一样的密集裂响，再炸开，再滚
    R = np.random.default_rng(420 + k); n = .42; rip = np.zeros(int(n * SR)); t = 0
    while t < n - .02:
        w = int(R.uniform(.0008, .003) * SR); s = int(t * SR); rip[s:s + w] += R.choice([-1, 1]) * np.linspace(1, -1, w) * (.25 + .75 * (t / n) ** 1.5) * R.uniform(.3, 1); t += R.exponential(.0035)
    rip = norm(hi(rip, 350) + .6 * src([221678, 172624, 172625][k], [4.2, 4.0, .8][k], [4.7, 4.5, 1.3][k], .8)[:len(rip)])
    a = src([74892, 424136, 186907][k], [1.42, 0, 5.2][k], [11, 9, 14][k], on=True, fo=2); b = src([2689, 195738, 243778][k], [.65, .05, .7][k], [9, 9, 8][k], fo=1.8, t60=[0, 5, 0][k])
    y = mix(10, (fade(rip, .001, .02), 0, -7), (sat(a, 1.8), .34, 0), (b, .36, -4), (sweep(1.8, 95, 30, .08, 1.5, k), .34, -4), (hi(rip, 1500), .46, -14))
    return fade(sat(norm(y), 1.7), .001, 3)
@snd('thunder_far', 3)
def _(k):
    a = src([397952, 253953, 361772][k], [.4, .8, 8][k], [14, 13, 21][k], [.95, .9, 1][k]); b = src([242013, 243778, 434126][k], [1.2, .6, 2.5][k], [11, 13, 14][k])
    return fade(sat(mix(12, (lo(a, 2600, 2), 0, 0), (lo(b, 1400, 2), .8, -5), (color(11, 430 + k, -2, 26, 180) * wander(11, k + 9, 1.6, (.1, 1)) * dec(11, 14, .6), 0, -8)), 1.1), .03, 4)

# ---------- 风 ----------
def gust(n, s, f0=180, f1=1400):
    """阵风：带通噪声的中心频率跟着风速走，风大时更亮更响"""
    v = wander(n, s, .7) * .65 + wander(n, s + 1, 3) * .35; x = color(n, s + 2, -1, 40, 12000); y = np.zeros_like(x); B = np.geomspace(f0 * .5, f1 * 3, 9); c = np.log(f0) + (np.log(f1) - np.log(f0)) * v
    for a, b in zip(B[:-1], B[1:]): y += norm(bp(x, a, b)) * np.exp(-((np.log(np.sqrt(a * b)) - c) / .75) ** 2)
    return norm(y * (.3 + .7 * v) ** 1.6)
@snd('wind_loop', 1, True)
def _(k):
    def ch(s, a): return mix(14, (gust(14, s), 0, 0), (src(256862, a, a + 14, .9, hp=60), 0, -6), (src(407029, 0, 8, .8), 1, -14), (src(407024, 0, 6.3, .7), 7, -17))
    return loopify(sat(norm(st(ch(440, 1), ch(450, 8))), 1.3), 2)
@snd('tornado_loop', 1, True)
def _(k):
    # 货运列车一样的低吼：低频带按旋转周期起伏，两声道相位错开
    n = 14; t = np.arange(n * SR) / SR; am = lambda p: .62 + .38 * np.sin(2 * np.pi * (t * .857 + p) + .8 * np.sin(2 * np.pi * t * .21))
    def ch(s, p): return mix(n, (gust(n, s, 140, 1900) * am(p), 0, 1), (loopsrc(162417, n, 0, 6.2, .45, 1.5), 0, -5), (loopsrc(237974, n, .2, 7.2, .5, 1.5, lp=500), 0, -4), (color(n, s + 3, -2, 30, 130) * am(p + .5), 0, -6), (norm(hi(grains(n, P('rock') + P('metal'), 7, s + 4, (.5, 1.1), (-24, -8)), 200)) * am(p + .25), 0, -10))
    return loopify(sat(norm(st(ch(460, 0), ch(470, .33))), 1.6), 2)
@snd('whoosh', 4)
def _(k):
    a = [src(60002, 0, None, .45), src(60002, 0, None, .3), src(60016, 0, None, .5), src(60023, 0, None, .4)][k]; n = len(a) / SR + .1; e = np.sin(np.linspace(0, np.pi, int(n * SR))) ** 2
    return fade(mix(n, (a, 0, 0), (color(n, 480 + k, -1.2, 70, 3000) * e, 0, -6)), .02, .25)

# ---------- 冰 ----------
@snd('frost_spread', 3)
def _(k):
    # 细裂声由密到疏往外爬，夹少量玻璃样的共振
    d = lambda t: 75 * np.exp(-((t - .9) / .9) ** 2) + 9 * np.exp(-t / 2.5); R = np.random.default_rng(500 + k); y = grains(4.4, P('ice'), d, 500 + k, (1.0, 2.1), (-24, -3))
    for _ in range(9):
        f = R.uniform(1900, 5200); m = int(.5 * SR); q = np.arange(m) / SR; s = int(R.uniform(.2, 2.8) * SR); y[s:s + m] += .07 * (np.sin(2 * np.pi * f * q) + .5 * np.sin(2 * np.pi * f * 1.51 * q)) * dec(.5, .28, .001)[:m] * R.uniform(.3, 1)
    return fade(hi(norm(y) + .10 * color(4.4, 510 + k, 0, 2500, 11000) * wander(4.4, k, 4, (.2, 1)), 260), .02, 1.2)
@snd('ice_shatter', 4)
def _(k):
    a = [src(267573, .5, 1.6, .8, hp=220, on=True, fo=.6), src(422633, .26, None, .75, fo=.4), src(267573, 5.5, 6.5, .7, hp=220, on=True, fo=.6), src(263905, .7, 1.4, .8, on=True, fo=.4)][k]
    return fade(sat(mix(2.2, (a, 0, 0), (P('glass')[k + 2], .01, -7), (P('chunk')[k + 1], 0, -8), (grains(2, P('ice') + P('shard'), lambda t: 45 * np.exp(-t / .5) + 2, 520 + k, (.8, 1.6), (-20, -4)), .06, -5)), 1.3), .0005, .5)

# ---------- 引力 ----------
@snd('gravity_loop', 1, True)
def _(k):
    n = 12; t = np.arange(n * SR) / SR
    def ch(p):  # 频率取 1/10 赫兹的整数倍附近，接缝由交叉淡化处理
        y = sum(a * np.sin(2 * np.pi * f * t + p * i) for i, (f, a) in enumerate([(34, 1), (34.7, .8), (51, .55), (51.6, .4), (68.3, .3), (85, .16)])); y = norm(y) * (.75 + .25 * np.sin(2 * np.pi * .4 * t + p))
        x = color(n, 540 + int(p * 10), -1.2, 60, 2200); saw = (np.cumsum(wander(n, 546 + int(p * 10), 1.1, (.35, 1.5))) / SR + p / 6.28) % 1  # 一阵阵往里吸的气流
        return y + .30 * norm(x * saw ** 2.5 * np.minimum(1, (1 - saw) * 12)) + .10 * norm(color(n, 545 + int(p * 9), -2, 90, 420))
    return loopify(sat(norm(st(ch(0), ch(1.1))), 1.4), 2)
@snd('gravity_charge', 1)
def _(k):
    n = 2.4; t = np.linspace(0, 1, int(n * SR)); x = src(189778, 4.12, 7.6, 1.2, on=True)[::-1]; y = mix(n, (fade(x, .6, .01)[-int(n * SR):], 0, -3), (color(n, 550, -1.1, 60, 5000) * t ** 2.2, 0, -5), (np.sin(2 * np.pi * np.cumsum(28 + 34 * t ** 2) / SR) * t ** 1.2, 0, -2))
    return fade(sat(norm(y), 1.3), .1, .03)
@snd('gravity_release', 2)
def _(k): return fade(sat(mix(3.0, (sweep(2.4, [110, 95][k], 26, .16, 2.0, k), 0, 0), (src(60016, 0, None, .3, fo=.8), 0, -8), (src(434431, 0, None, .8, fo=.8), 0, -3), (color(2.6, 560 + k, -1.3, 60, 4000) * dec(2.6, 1.1, .02), 0, -9)), 1.4), .001, .9)

# ---------- 陨石 ----------
@snd('meteor_loop', 1, True)
def _(k):
    n = 11
    def ch(s, a): return mix(n, (src(162439, a, a + 10, .55, lp=5000), 0, 0), (loopsrc(237974, n, 0, 7.3, .62, 1.5), 0, -2), (src(387924, a, a + 11, .8), 0, -4), (color(n, s, -2, 26, 160) * wander(n, s, 9, (.4, 1)), 0, -2), (grains(n, P('pop') + P('rock'), 12, s, (.4, 1), (-20, -4)), 0, -10))
    return loopify(sat(norm(st(ch(570, 1), ch(571, 7))), 1.8), 1.5)
@snd('meteor_in', 1)
def _(k):
    # 从远处的低吼到头顶的尖啸，最后 0.1 秒收住，接撞击
    n = 5.0; t = np.linspace(0, 1, int(n * SR)); a = src(251963, 1.2, 6.45, 1.05); b = src(189446, 0, 5, 1.0)
    y = mix(n, (a[-int(n * SR):], 0, -2), (b[-int(n * SR):] * t[-min(len(b), len(t)):], 0, -3), (color(n, 580, -1.6, 28, 700) * t ** 1.6, 0, -2), (color(n, 581, -.6, 400, 9000) * t ** 4, 0, -8))
    return fade(sat(norm(y * (.15 + .85 * t ** 1.4)), 1.7), .3, .08)

# ---------- 电 ----------
@snd('spark', 5)
def _(k):
    R = np.random.default_rng(600 + k); h = hits(396240, .12, .1, .4); y = mix(1.1, (h[(k * 2) % len(h)], 0, 0), (h[(k * 2 + 3) % len(h)], R.uniform(.08, .2), -5)); t = 0
    while t < .5:  # 细小放电
        w = R.integers(8, 40); s = int(t * SR); y[s:s + w] += R.choice([-1, 1]) * np.linspace(1, 0, w) * R.uniform(.1, .7) * np.exp(-t * 5); t += R.exponential(.012)
    return fade(hi(y, 500), .0005, .3)
@snd('spark_loop', 1, True)
def _(k):
    n = 7; t = np.arange(n * SR) / SR; g = np.maximum(0, np.sin(2 * np.pi * 50 * t)) ** 6 + .8 * np.maximum(0, -np.sin(2 * np.pi * 50 * t)) ** 6  # 50 赫兹工频的过零打火
    return loopify(norm(hi(loopsrc(396240, n, 1.6, 4.25, xf=.3) * wander(n, 610, 8, (.1, 1)) + .35 * hi(noise(n, 611), 2500) * g / 3 * wander(n, 612, 6), 220)), 1)
@snd('power_down', 2)
def _(k):
    # 变压器闷响，工频嗡声掉下去，继电器咔嗒
    n = 3.2; t = np.arange(int(n * SR)) / SR; f = 100 * np.exp(-t / 1.5) + 8; ph = 2 * np.pi * np.cumsum(f) / SR; hum = sum(np.sin(ph * h) / h for h in (1, 2, 3, 5)) * np.exp(-t / .75)
    return fade(sat(mix(n, (src(340632, .24, 1.7, [.6, .5][k], fo=1.4, t60=1.6), 0, -2), (P('thud')[3 + k], 0, 0), (sweep(1.4, 72, 30, .1, 1.1, k), 0, -3), (norm(hum), .03, -9), (src(249931, .65, .9, .8), .22, -20), (src(249931, 1.0, 1.3, .7), .47, -23)), 1.3), .001, .9)

# ---------- 车、路口、脚步、衣服 ----------
@snd('car_alarm', 3, peak=.7)
def _(k):
    # 防盗警报：两种合成（扫频、双音）和一段实录
    if k == 2: return fade(src(150981, 0, 9.1), .01, .3)
    n = 9.0; t = np.arange(int(n * SR)) / SR; f = 1250 + 900 * (np.abs(((t * 2.1) % 1) * 2 - 1)) if k == 0 else np.where((t * 3.2) % 1 < .5, 1520, 1180); ph = np.cumsum(f) / SR
    y = np.sign(np.sin(2 * np.pi * ph)) * .5 + .5 * ((ph % 1) * 2 - 1); y = bp(y, 900, 4200, 2) + .5 * bp(y, 1900, 3000, 2)  # 小喇叭的频响
    return fade(hi(sat(norm(y), 1.5), 500) * (1 if k == 0 else .75 + .25 * np.tanh(np.sin(2 * np.pi * 3.2 * t) * 8)), .004, .1)
@snd('crossing', 1, True, peak=.5)
def _(k):
    # 路口提示音：自编的两声短哨，不是任何现成旋律
    n = 6.0; y = np.zeros(int(n * SR))
    for j in range(4):
        for q, f in ((0, 2350), (.17, 1960)):
            m = int(.12 * SR); t = np.arange(m) / SR; s = int((.1 + j * 1.5 + q) * SR); y[s:s + m] += (np.sin(2 * np.pi * (f - 500 * t) * t) + .2 * np.sin(4 * np.pi * f * t)) * np.sin(np.linspace(0, np.pi, m)) ** .7
    p = int(.1 * SR); y = lo(y, 5000, 2); return np.concatenate([y[-p:], y, y[:p]])
@snd('step_wet', 6)
def _(k):
    h = hits(335760, .12, .18, .3); c = hits(418545, .25, .2, .22); w = hits(249930, .15, .15, .25) + hits(404472, .35, .3, .3)
    return fade(hi(mix(.42, (c[k * 2 % len(c)], 0, 0), (h[k % len(h)], .004, -4), (hi(w[k * 2 % len(w)], 900), .012, -9)), 60), .001, .12)
@snd('step_concrete', 6)
def _(k): c = hits(418545, .25, .2, .25); g = hits(422756, .3, .2, .2) + hits(422762, .3, .2, .2); return fade(hi(mix(.36, (c[(k * 3 + 1) % len(c)], 0, 0), (g[k % len(g)], 0, -5)), 60), .001, .1)
@snd('step_gravel', 6)
def _(k): g = hits(364702, .25, .3, .42); h = hits(401346, .3, .25, .4); return fade(hi(mix(.5, (g[k % len(g)], 0, 0), (h[k * 2 % len(h)], .01, -5), (P('rock')[k], .06, -16)), 80), .002, .15)
@snd('cloth', 4)
def _(k):
    a = [src(396429, .6, 1.4), src(97167, 1.0, 1.9), src(172625, .8, 1.6, .8), src(97167, 4.2, 5.2)][k]; n = len(a) / SR
    return fade(lo(hi(a, 350, 2), 7000, 2) * (np.sin(np.linspace(0, np.pi, len(a))) ** .8), .03, .2)

# ---------- 环境 ----------
@snd('amb_city', 1, True, peak=.5)
def _(k):
    def ch(a, b, c, s): return mix(26, (lo(src(319184, 0, 26), 1800, 2), 0, -4), (loopsrc(251960, 26, a, a + 18, xf=3, lp=1500), 0, -4), (loopsrc(274563, 26, b + 1, b + 22, .9, 3, hp=60, lp=900), 0, -8), (bp(loopsrc(396489, 26, c, c + 14, 1, 3), 300, 3200, 1), 0, -15), (color(26, s, -1.7, 40, 1200) * wander(26, s, .3, (.6, 1)), 0, -8))
    l = ch(1, .5, .3, 700); r = np.roll(ch(2, 1, 1, 701), 9 * SR); return loopify(fade(hi(norm(st(l, r)), 35), 0, 0), 4)
@snd('amb_drip', 1, True, peak=.6)
def _(k):
    d = hits(420221, .08, .07, .22) + hits(371830, .15, .2, .3)[:8] + hits(166958, .1, .1, .22) + hits(351623, .12, .15, .3)
    return loopify(norm(st(grains(18, d, 3.0, 710, (.7, 1.25), (-26, -2)), grains(18, d, 3.0, 711, (.7, 1.25), (-26, -2)))), .5)

# ---------- 倒流 ----------
@snd('rewind_start', 1)
def _(k):
    n = 1.3; t = np.linspace(0, 1, int(n * SR)); return fade(sat(mix(n, (fade(src(434431, 0, 1.2)[::-1], .3, .005), 0, -2), (color(n, 720, -1, 80, 7000) * t ** 3, 0, -6), (np.sin(2 * np.pi * np.cumsum(38 + 60 * t ** 2) / SR) * t, 0, -6)), 1.2), .05, .02)
@snd('rewind_loop', 1, True)
def _(k):
    # 倒放的碎石、玻璃、低吼，叠上一层往回抽的气流；每个颗粒都是先涨后断
    n = 12; rev = lambda p: [x[::-1] for x in p]
    def ch(s, ph):
        t = np.arange(n * SR) / SR; sw = ((t * .5 + ph) % 1); return mix(n, (norm(grains(n, rev(P('chunk') + P('rock')), 10, s, (.5, 1), (-18, -3))), 0, -5), (norm(grains(n, rev(P('glass') + P('shard')), 5, s + 1, (.6, 1.1), (-22, -6))), 0, -13), (loopsrc(195738, n, 4.6, 9.8, xf=1.2, lp=900)[::-1], 0, -8), (src(189778, 4.12, 8.2, .6, on=True)[::-1], .3, -4), (src(162260, 2.97, 5.6, .55)[::-1], 6.9, -6), (color(n, s + 2, -1.2, 70, 4500) * sw ** 3 * np.minimum(1, (1 - sw) * 14), 0, -7), (np.sin(2 * np.pi * 41 * t + ph) * (.6 + .4 * np.sin(2 * np.pi * .5 * t)), 0, -11))
    return loopify(sat(norm(st(ch(730, 0), ch(740, .37))), 1.3), 2)
@snd('rewind_end', 1)
def _(k): return fade(sat(mix(1.8, (P('thud')[4], 0, 0), (sweep(1.2, 80, 32, .08, .9), 0, -3), (src(434431, 0, None, .9), 0, -8), (color(1.6, 750, -1.2, 80, 2500) * dec(1.6, .7, .004), 0, -14)), 1.2), .001, .5)

def work(a):
    name, k = a; f, n, loop, peak, kbps = S[name]; used.clear(); y = f(k); y = hi(y, 20, 2) if not loop else y; y = norm(np.nan_to_num(y), peak)
    if not loop:  # 去掉听不见的尾巴
        e = np.abs(y).max(1) if y.ndim > 1 else np.abs(y); q = np.nonzero(e > db(-66))[0]; y = fade(y[:min(len(y), q[-1] + 480)], 0, .03)
    b = f'{name}_{k}'; wavfile.write(f'{OUT}/wav/{b}.wav', SR, (y * 32767).astype(np.int16))
    lo_ = (y if y.ndim == 1 else y.mean(1)); p = np.abs(np.fft.rfft(lo_)) ** 2; fr = np.fft.rfftfreq(len(lo_), 1 / SR); bright = p[fr > 1500].sum() / p.sum()
    br = kbps or (128 if y.ndim > 1 else 64 if bright < .002 else 96)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{OUT}/wav/{b}.wav', '-c:a', 'libopus', '-b:a', f'{br}k', '-vbr', 'on', '-application', 'audio', '-map_metadata', '-1', '-fflags', '+bitexact', f'{OUT}/{b}.opus'], check=True)
    m, i = lufs(y); hf = p[fr > 9000].sum() / p.sum()
    return name, k, {**({'lo': 1} if hf < 2e-6 else {}), 'd': round(len(y) / SR, 3), 'lv': round(float(m), 1), 'li': round(float(i), 1), 'sub': round(float(p[fr < 100].sum() / p.sum()), 2), 'kb': os.path.getsize(f'{OUT}/{b}.opus') // 1024}, loop, sorted(used), y.ndim
if __name__ == '__main__':
    os.makedirs(OUT + '/wav', exist_ok=True); want = sys.argv[1:]; jobs = [(n, k) for n in S if not want or any(n.startswith(w) for w in want) for k in range(S[n][1])]
    mf = json.load(open(OUT + '/sounds.json')) if want and os.path.exists(OUT + '/sounds.json') else {}; us = json.load(open(OUT + '/used.json')) if want and os.path.exists(OUT + '/used.json') else {}
    for n in {j[0] for j in jobs}: mf.pop(n, None); us.pop(n, None)
    with Pool(int(os.environ.get('N', 12))) as p:
        for n, k, info, loop, u, nd in p.imap(work, jobs):
            e = mf.setdefault(n, {'v': []}); e['v'].append(info); us[n] = sorted(set(us.get(n, [])) | set(u))
            if loop: e['loop'] = [.1, round(info['d'] - .1, 3)]
            if nd > 1: e['st'] = 1
            print(f"{n}_{k}", info, flush=True)
    json.dump(dict(sorted(mf.items())), open(OUT + '/sounds.json', 'w'), separators=(',', ':')); json.dump(us, open(OUT + '/used.json', 'w'))
    print('总体积 KB', sum(v['kb'] for e in mf.values() for v in e['v']), '个数', sum(len(e['v']) for e in mf.values()))
