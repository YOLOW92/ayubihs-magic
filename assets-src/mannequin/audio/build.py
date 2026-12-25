"""人偶的声音：按尺寸算的壳体模型（shell.py）叠 CC0 实录。
用法（处理器机器上）：RAW=<录音目录>/ OUT=<输出目录> python build.py [名字前缀…]，一般用 run.sh 一次跑完
产物：<名>_<序号>.opus 和 sounds.json，格式和声音模块的一样。"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shell import *
from dsp import *
import json, subprocess
from multiprocessing import Pool
OUT = os.environ.get('OUT', '/root/mq_audio/out'); S = {}
def snd(name, n):
    def d(f): S[name] = (f, n); return f
    return d
def binhit(k, r=1.0):
    """大塑料桶的真实捶击，挑的是没有连着两下的那几段"""
    a, b = [(.31, .6), (.62, .9), (.92, 1.2), (1.25, 1.52), (1.75, 1.87), (2.14, 2.42)][k % 6]; return src(91040, a, b, r, on=True)
def tap(k):
    """空心塑料件的真实敲击"""
    return [lambda: src(217390, .12, .45, on=True), lambda: src(13955, 0, .35), lambda: src(427390, .17, .6, 1.3, hp=170, on=True), lambda: src(13967, 0, .3, on=True), lambda: src(197472, .16, .42, on=True), lambda: src(272065, 1.0, 1.35, on=True), lambda: src(272065, .02, .3, on=True)][k % 7]()
def snap(k): return [src(82802, .88, 1.05), src(319231, .66, .85), src(183453, .05, .4), src(319231, .66, .85, .8), src(82802, .88, 1.05, 1.25), src(183450, .1, .5)][k % 6]
def bits(n, seed, d, a=(.05, .13), g=(-20, 0)):
    """碎壳片落地：每片自己弹两三下，一下比一下密、比一下轻"""
    R = np.random.default_rng(seed); y = np.zeros(int(n * SR)); t = 0.
    while t < n - .05:
        t += R.exponential(1 / max(.3, d(t))); u = t; dt = R.uniform(.06, .14); v = db(R.uniform(*g)) * np.exp(-t / .7); A = R.uniform(*a)
        for j in range(R.integers(2, 5)):
            c = chip(int(R.integers(1e9)), A, R.uniform(.15, .4)); s = int(u * SR); m = min(len(c), len(y) - s)
            if m <= 0: break
            y[s:s + m] += c[:m] * v; u += dt; dt *= R.uniform(.5, .75); v *= R.uniform(.4, .65)
    return norm(y)

@snd('mq_fall', 7)
def _(k):
    # 整个倒地：肩胯先拍在地上，几十毫秒后头和手甩下来，钢底座翘起再落，插接口跟着哗啦一下
    R = np.random.default_rng(1000 + k); q = R.uniform
    y = mix(1.35, (hit('torso', 1100 + k, q(.8, 1.3), .3), 0, 0), (hit('hips', 1110 + k, q(.8, 1.2)), q(.006, .02), -3), (binhit(k, q(.75, .95)), 0, -4), (hit('leg', 1120 + k, .7), q(.02, .05), -7), (hit('head', 1130 + k, .4, .5), q(.045, .1), -5), (tap(k), q(.05, .1), -12), (hit('arm', 1140 + k, .5), q(.07, .15), -8), (hit('base', 1150 + k, .3, .5, .9), q(.1, .2), -15), (hit('base', 1155 + k, .3, .5, .7), q(.24, .34), -22),
            (hit('torso', 1160 + k, 1.2), q(.19, .27), -14), (hit('leg', 1170 + k, .8), q(.27, .38), -17), (hit('arm', 1180 + k, .5), q(.33, .48), -19), (hit('arm', 1185 + k, .5), q(.5, .62), -25), (fade(src(426266, [2.0, 3.35, 4.5, 4.75, 5.2, 2.0, 4.6][k], [2.6, 3.95, 5.1, 5.35, 5.75, 2.6, 5.2][k], q(.85, 1.1), hp=250), .03, .3), .04, -17))
    return fade(sat(y, 1.25), .0004, .3)
@snd('mq_body', 6)
def _(k):
    # 躯干或胯腿单件：大空壳，低，嗡一下就收
    R = np.random.default_rng(2000 + k); b = ['torso', 'hips'][k % 2]
    return fade(sat(mix(.7, (hit(b, 2100 + k, R.uniform(.6, 1.1)), 0, 0), (binhit(k + 3, R.uniform(.9, 1.15)), 0, -7), (hit(b, 2110 + k, 1), R.uniform(.1, .17), -15), (hit(b, 2120 + k, 1), R.uniform(.2, .27), -23)), 1.2), .0004, .18)
@snd('mq_limb', 8)
def _(k):
    # 手臂、小腿、头：硬，短，"嗒"
    R = np.random.default_rng(3000 + k); b = ['arm', 'arm', 'leg', 'head'][k % 4]
    return fade(sat(mix(.5, (hit(b, 3100 + k, R.uniform(.3, .6), .45, .45), 0, 0), (tap(k), 0, -9), (hit(b, 3110 + k, .5, .4, .3), R.uniform(.075, .13), -13), (hit(b, 3120 + k, .5, .4, .25), R.uniform(.15, .2), -21)), 1.15), .0003, .15)
@snd('mq_chip', 6)
def _(k):
    R = np.random.default_rng(4000 + k); a = R.uniform(.06, .12); t = R.uniform(.05, .09)
    return fade(mix(.38, (chip(4100 + k, a, .25), 0, 0), (chip(4110 + k, a * .9, .2), t, -7), (chip(4120 + k, a, .2), t * 1.7, -13), (chip(4130 + k, a, .2), t * 2.1, -18)), .0003, .1)
@snd('mq_roll', 6)
def _(k):
    # 圆不圆扁不扁的空筒在湿沥青上翻：一圈两三下，越来越慢；底下垫着连续的摩擦声
    R = np.random.default_rng(5000 + k); b = ['arm', 'leg', 'head', 'torso', 'leg', 'arm'][k]; n = 1.25; y = np.zeros(int(n * SR)); t = 0.; dt = R.uniform(.055, .085)
    while t < n - .12:
        h_ = hit(b, int(R.integers(1e9)), R.uniform(.5, 1.0), .5, .35); s = int(t * SR); m = min(len(h_), len(y) - s); y[s:s + m] += h_[:m] * db(R.uniform(-9, 0) if t else 0) * (1 - .55 * t / n); t += dt * R.uniform(.6, 1.5); dt *= 1.09
    m, a, eta = BODY[b]; e = noise(n, 5100 + k) * (.15 + wander(n, 5110 + k, 14) ** 2); rub = ring((m, a), eta, lo(hi(e, 200, 2), 3500, 2), R, n)
    return fade(sat(mix(n, (norm(y), 0, 0), (norm(rub), 0, -13), (norm(hi(e, 2500, 2)), 0, -27)), 1.2) * np.linspace(1, .55, int(n * SR)), .001, .35)
@snd('mq_shatter', 7)
def _(k):
    # 壳体崩开：一声硬裂，里头的空腔"嘭"地泄掉，纤维扯断的噼啪，然后薄片落一地
    R = np.random.default_rng(6000 + k); q = R.uniform
    y = mix(1.5, (crack(6100 + k, .12), 0, 0), (snap(k), 0, -3), (hit(['torso', 'hips'][k % 2], 6110 + k, .3, .7, .4, .15), .001, -2), (binhit(k + 5, q(.95, 1.2)), 0, -7), (crack(6120 + k, .1, 900, 60, .03), q(.03, .07), -8), (crack(6130 + k, .3, 160, 25, .1, (1800, 10000)), q(.08, .13), -14), (snap(k + 2), q(.05, .11), -11), (bits(1.3, 6140 + k, lambda t: 30 * np.exp(-t / .3) + 4), .13, -9), (hit('arm', 6150 + k, .4), q(.3, .5), -17))
    return fade(sat(punch(norm(y), .6, .02), 1.4), .0003, .4)
@snd('mq_pop', 7)
def _(k):
    # 插接口脱开：销子弹一下，圆榫从套筒里拔出来"啵"，空筒带一点余音
    R = np.random.default_rng(7000 + k); q = R.uniform; p = src(*[(431448, .19, .32, 1), (431439, .23, .45, 1), (431439, .48, .62, 1.15), (431448, .19, .32, 1.25), (431439, .23, .45, .85), (431439, 0, .12, 1), (431448, .19, .32, .85)][k], hp=60, on=True)
    pin = norm(ring(([(f * q(.95, 1.05), 1) for f in (2350, 3700, 5200, 7900)], []), .012, push(R, .12, .6), R, .12))
    return fade(sat(mix(.45, (pin, 0, -6), (p, q(.006, .016), 0), (hit(['arm', 'arm', 'leg', 'torso', 'hips', 'arm', 'head'][k], 7100 + k, .5, .3, .4), q(.008, .018), -4), (pin, q(.05, .09), -17)), 1.2), .0003, .14)
@snd('mq_flip', 6)
def _(k):
    # 透明伞翻过去：伞面兜满风"嘭"一声绷直，八根骨子先后弹过头，伞杆颤两下，塑料膜跟着抖
    R = np.random.default_rng(8000 + k); q = R.uniform; n = 1.1
    boom = norm(color(.35, 8100 + k, -1.4, 70, 900) * dec(.35, .16, .004)); film = hi(noise(.05, 8110 + k), 900, 2) * dec(.05, .03, .0006); L = []
    for j in range(8): L.append((norm(ring(([(f * q(.93, 1.07), 1) for f in (1150, 2900, 4600, 6800)], []), .02, push(R, .15, .5), R, .12)), .004 + abs(q(0, .055)), q(-13, -7)))
    t = np.arange(int(n * SR)) / SR; ph = np.cumsum(q(13, 18) * (1 - .4 * t) * wander(n, 8130 + k, 9, (.7, 1.35))) / SR; fl = (.18 + np.maximum(0, np.sin(2 * np.pi * ph)) ** 2.5 * wander(n, 8140 + k, 16, (.35, 1))) * np.exp(-t / .34); flap = norm(lo(hi(noise(n, 8120 + k), 420, 2), 5500, 2) * fl)
    rod = np.sin(2 * np.pi * q(165, 210) * t) * dec(n, .3, .002)
    return fade(sat(mix(n, (boom, 0, 0), (norm(film), 0, -2), (src(389170, .12, .42, q(.75, 1.0)), 0, -5), (norm(rod), .012, -15), (flap, .06, -10), (norm(src(208689, [4.1, 6.2, 8.1, 9.8, 11.3, 14.0][k], [4.9, 7.0, 8.9, 10.6, 12.1, 14.8][k], 1.1, hp=400)), .05, -13), *L), 1.35), .0006, .35)
@snd('mq_crowd', 5)
def _(k):
    # 一大片同时倒：十来个的磕碰攒成一条，密度先高后低。人多的时候用一条顶十条
    R = np.random.default_rng(9000 + k); n = 2.4; y = np.zeros(int(n * SR)); t = 0.; f = [lambda i: S['mq_fall'][0](i % 7), lambda i: S['mq_body'][0](i % 6), lambda i: S['mq_limb'][0](i % 8), lambda i: S['mq_limb'][0](i % 8)]
    while t < n - .5:
        i = R.choice(4, p=[.3, .2, .25, .25]) if t else 0; x = pitch(norm(f[i](int(R.integers(99)))), R.uniform(.88, 1.14)) * db([0, -5, -8, -8][i] + (R.uniform(-9, 0) if t else 1)) * np.exp(-t / 1.1); s = int(t * SR); m = min(len(x), len(y) - s); y[s:s + m] += x[:m]; t += R.exponential(1 / (3 + 17 * np.exp(-t / .55)))
    return fade(sat(norm(y), 1.5), .0005, .6)

def work(a):
    name, k = a; used.clear(); y = S[name][0](k); y = norm(np.nan_to_num(hi(y, 35, 2)), .89); q = np.nonzero(np.abs(y) > db(-62))[0]; y = fade(y[:min(len(y), q[-1] + 480)], 0, .03)
    b = f'{name}_{k}'; wavfile.write(f'{OUT}/wav/{b}.wav', SR, (y * 32767).astype(np.int16)); p = np.abs(np.fft.rfft(y)) ** 2; f = np.fft.rfftfreq(len(y), 1 / SR)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{OUT}/wav/{b}.wav', '-c:a', 'libopus', '-b:a', '80k', '-vbr', 'on', '-application', 'audio', '-map_metadata', '-1', '-fflags', '+bitexact', f'{OUT}/{b}.opus'], check=True); m, i = lufs(y)
    return name, {'d': round(len(y) / SR, 3), 'lv': round(float(m), 1), 'li': round(float(i), 1), 'sub': round(float(p[f < 100].sum() / p.sum()), 2), 'kb': os.path.getsize(f'{OUT}/{b}.opus') // 1024}, sorted(used)
if __name__ == '__main__':
    os.makedirs(OUT + '/wav', exist_ok=True); want = sys.argv[1:]; jobs = [(n, k) for n in S if not want or any(n.startswith(w) for w in want) for k in range(S[n][1])]; F = OUT + '/sounds.json'; mf = json.load(open(F)) if want and os.path.exists(F) else {}; us = set()
    for n in {j[0] for j in jobs}: mf.pop(n, None)
    with Pool(int(os.environ.get('N', 10))) as p:
        for n, info, u in p.imap(work, jobs): mf.setdefault(n, {'v': []})['v'].append(info); us |= set(u)
    json.dump(dict(sorted(mf.items())), open(F, 'w'), separators=(',', ':')); print('用到的录音', sorted(us)); print('总 KB', sum(v['kb'] for e in mf.values() for v in e['v']), '个数', sum(len(e['v']) for e in mf.values()), '总秒', round(sum(v['d'] for e in mf.values() for v in e['v']), 1))
