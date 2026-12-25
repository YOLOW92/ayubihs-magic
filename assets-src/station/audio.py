"""车站的声音，全部合成，没有外来录音。python3 audio.py [名字前缀...]，产物 public/assets/station/audio/<名>_<序号>.opus 和 sounds.json（格式同声音模块）。
发车旋律是自己写的七个小节动机（五声音阶、4/4 加切分），没有参照任何车站。"""
import json, math, os, subprocess, sys
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt, sosfiltfilt
SR = 48000; H = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.normpath(H + '/../../public/assets/station/audio'); S = {}
db = lambda x: 10 ** (x / 20); T = lambda n: np.arange(int(n * SR)) / SR
def flt(x, f, k, o=2): return sosfilt(butter(o, f, k, fs=SR, output='sos'), x)
hi = lambda x, f, o=2: flt(x, f, 'high', o); lo = lambda x, f, o=2: flt(x, f, 'low', o); bp = lambda x, a, b, o=2: flt(x, [a, b], 'band', o)
noise = lambda n, s: np.random.default_rng(s).standard_normal(int(n * SR)); norm = lambda x, p=1.: x / (np.abs(x).max() + 1e-9) * p
def fade(x, a=.004, b=.05): x = x.copy(); n, m = max(1, int(a * SR)), max(1, int(b * SR)); x[:n] *= np.linspace(0, 1, n); x[-m:] *= np.linspace(1, 0, m) ** 2; return x
def mix(n, *L):
    y = np.zeros(int(n * SR))
    for x, t, g in L: s = int(t * SR); m = min(len(x), len(y) - s); m > 0 and y.__setitem__(slice(s, s + m), y[s:s + m] + x[:m] * db(g))
    return y
def per(n, s, a, b):
    """首尾相接的带通噪声：在频域里造"""
    N = int(n * SR); r = np.random.default_rng(s); f = np.fft.rfftfreq(N, 1 / SR); w = 1 / (1 + (a / np.maximum(f, 1)) ** 4) / (1 + (f / b) ** 4); return norm(np.fft.irfft(w * np.exp(1j * r.uniform(0, 6.283, len(f))), N))
def ringat(fs, d, n=.5): t = T(n); return sum(g * np.sin(2 * np.pi * f * t) * np.exp(-t / (d * k)) for f, g, k in fs)
def snd(name, n=1, loop=False): return lambda f: S.__setitem__(name, (f, n, loop)) or f

@snd('st_run', 1, True)
def _(k):
    # 滚动：低频隆隆 + 轮轨的沙沙 + 每 25 米钢轨接头，两根轴一组"咯噔、咯噔"。按 12 米每秒录，运行时靠 rate 变速
    P = 25 / 12 * 2; t = T(P); y = per(P, 1, 28, 120) * .9 + per(P, 2, 160, 900) * .35 + per(P, 3, 1500, 5200) * .10 * (1 + .3 * np.sin(2 * np.pi * t / P * 3)); th = norm(ringat([(52, 1, 1), (118, .7, .7), (310, .4, .4), (870, .25, .2)], .07, .4) + lo(noise(.4, 5), 700) * np.exp(-T(.4) / .02) * .8)
    for j in range(2):
        for u in (0, 2.1 / 12, 13.7 / 12, 15.8 / 12): s = int(((j * 25 / 12 + u) % P) * SR); y += np.roll(np.r_[th, np.zeros(len(y) - len(th))], s) * (.55 if u in (0, 13.7 / 12) else .45)
    return np.tanh(y * 1.3)
@snd('st_motor', 1, True)
def _(k):
    # 逆变器加齿轮的嗡鸣：整数个周期，首尾接得上
    P = 2.; t = T(P); f = lambda c, h=0: np.sin(2 * np.pi * c * t + h + .6 * np.sin(2 * np.pi * 3 * t)); return norm(f(220) * .5 + f(440, 1) * .5 + f(663, 2) * .28 + f(1326, .5) * .16 + f(1989, 1.4) * .07 + per(P, 9, 300, 2400) * .12)
@snd('st_brake', 2)
def _(k):
    # 制动末了：闸瓦啸叫，音高慢慢滑下来，越来越弱，最后一声闷响
    n = 3.4; t = T(n); r = np.random.default_rng(40 + k); b = [2480, 2710][k]; f = b * (1 - .07 * (t / n) ** 2) * (1 + .003 * np.sin(2 * np.pi * 5.3 * t)); ph = 2 * np.pi * np.cumsum(f) / SR; a = np.clip(t / .5, 0, 1) * np.clip((n - .5 - t) / 1.2, 0, 1) ** .7 * (1 + .35 * lo(noise(n, 41 + k), 9) * 12)
    sq = (np.sin(ph) + .45 * np.sin(1.503 * ph + 1) + .3 * np.sin(2.01 * ph)) * a; return fade(mix(n, (norm(sq), 0, -9), (norm(bp(noise(n, 43 + k), 500, 5200) * np.clip((n - .4 - t) / 2.6, 0, 1)), 0, -13), (ringat([(46, 1, 1), (91, .6, .7), (240, .3, .3)], .1, .5), n - .62, -7)), .1, .2)
@snd('st_air', 2)
def _(k):
    n = 1.5; t = T(n); return fade(mix(n, (norm(hi(noise(n, 50 + k), 1400) * np.exp(-t / .28) * np.clip(t / .015, 0, 1)), 0, 0), (norm(bp(noise(n, 52 + k), 300, 900) * np.exp(-t / .2)), 0, -10)), .003, .3)
def chime(f, d=.6): t = T(d); return (np.sin(2 * np.pi * f * t) + .22 * np.sin(4 * np.pi * f * t) + .08 * np.sin(6 * np.pi * f * t)) * np.exp(-t / (d * .42)) * np.clip(t / .006, 0, 1)
def slide(n, s, up):
    t = T(n); a = np.clip(t / .12, 0, 1) * np.clip((n - t) / .2, 0, 1); return norm(bp(noise(n, s), 180, 1600) * a + .5 * lo(noise(n, s + 1), 160) * a) + .16 * norm(hi(noise(n, s + 2), 2500)) * a
thud = lambda s, f=62: norm(ringat([(f, 1, 1), (f * 2.3, .6, .6), (f * 6.1, .3, .3)], .07, .4) + bp(noise(.4, s), 300, 3000) * np.exp(-T(.4) / .012) * .7)
@snd('st_door_o', 1)
def _(k): n = 3.6; return fade(mix(n, (S['st_air'][0](0), 0, -5), (chime(1175, .5), .12, -14), (chime(880, .6), .5, -14), (slide(1.9, 60, True), .45, -11), (thud(63), 2.3, -9), (S['st_air'][0](1), 2.35, -16)), .003, .3)
@snd('st_door_c', 1)
def _(k):
    n = 4.2; return fade(mix(n, *[(chime(1397 if j % 2 else 1760, .32), j * .34, -13) for j in range(6)], (slide(1.8, 70, False), 1.2, -10), (thud(73), 2.95, -4), (thud(74, 71), 3.12, -9), (S['st_air'][0](1), 3.2, -11)), .003, .3)
@snd('st_melody', 1)
def _(k):
    # 自己写的：D 大调五声，先抬后落再悬着，最后停在五度上。钟琴似的音色加一层柔的低音
    B = 60 / 132; m = [(0, 74), (.5, 78), (1, 81), (1.75, 83), (2.5, 81), (3, 78), (3.5, 76), (4, 78), (4.75, 85), (5.5, 83), (6, 81), (7, 76), (7.5, 78), (8, 74), (8.75, 78), (9.5, 83), (10, 86), (11, 85), (11.5, 81), (12, 83), (13, 81)]; bass = [(0, 50), (2, 57), (4, 55), (6, 57), (8, 47), (10, 55), (12, 57)]; L = []; hz = lambda p: 440 * 2 ** ((p - 69) / 12)
    for b, p in m: t = T(1.6); f = hz(p); L.append(((np.sin(2 * np.pi * f * t + 1.2 * np.exp(-t / .07) * np.sin(2 * np.pi * 3.01 * f * t)) + .18 * np.sin(2 * np.pi * 2 * f * t)) * np.exp(-t / .5) * np.clip(t / .004, 0, 1), b * B, -8))
    for b, p in bass: t = T(1.4); f = hz(p); L.append(((np.sin(2 * np.pi * f * t) + .3 * np.sin(4 * np.pi * f * t)) * np.exp(-t / .6) * np.clip(t / .012, 0, 1), b * B, -13))
    y = mix(7.6, *L); return fade(np.tanh(bp(y, 240, 6200) * 1.5), .003, .9)   # 站台喇叭的窄带
@snd('st_gate', 2)
def _(k): return fade(mix(.5, *( [(chime(2093, .16), 0, -4)] if k == 0 else [(chime(2093, .12), 0, -4), (chime(2093, .12), .14, -4)]), (thud(80, 180), .05, -20)), .002, .1)
@snd('st_hum', 1, True)
def _(k):
    P = 4.; t = T(P); return norm(per(P, 90, 60, 420) * .7 + .25 * np.sin(2 * np.pi * 100 * t) + .12 * np.sin(2 * np.pi * 200 * t) + .05 * np.sin(2 * np.pi * 300 * t) + per(P, 91, 900, 3000) * .06)

def lufs(y):
    """粗略的 K 计权：400 毫秒窗，最响的一段和整体"""
    x = hi(y, 60); x = x + .58 * hi(y, 1700, 1); w = int(.4 * SR); c = np.r_[0, np.cumsum(x ** 2)]; e = ((c[w:] - c[:-w]) / w)[::w // 4] if len(x) > w else np.array([np.mean(x ** 2)]); L = -.691 + 10 * np.log10(e + 1e-12); return L.max(), -.691 + 10 * np.log10(e[L > L.max() - 20].mean())
if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); want = sys.argv[1:]; F = OUT + '/sounds.json'; J = json.load(open(F)) if want and os.path.exists(F) else {}; W = os.environ.get('WAV', '/tmp')
    for n, (f, c, loop) in S.items():
        if want and not any(n.startswith(w) for w in want): continue
        J[n] = dict(v=[])
        for k in range(c):
            y = norm(np.nan_to_num(f(k)), .89); q = int(.3 * SR)
            if loop: J[n]['loop'] = [.3, round(.3 + len(y) / SR, 4)]; y = np.r_[y[-q:], y, y[:q]]
            else: e = np.nonzero(np.abs(y) > db(-60))[0]; y = fade(y[:min(len(y), e[-1] + 480)], 0, .03)
            b = f'{n}_{k}'; wavfile.write(f'{W}/{b}.wav', SR, (y * 32767).astype(np.int16)); p = np.abs(np.fft.rfft(y)) ** 2; fr = np.fft.rfftfreq(len(y), 1 / SR); m, i = lufs(y)
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{W}/{b}.wav', '-c:a', 'libopus', '-b:a', '64k', '-map_metadata', '-1', '-fflags', '+bitexact', f'{OUT}/{b}.opus'], check=True); os.remove(f'{W}/{b}.wav')
            J[n]['v'].append(dict(d=round(len(y) / SR, 3), lv=round(float(m), 1), li=round(float(i), 1), sub=round(float(p[fr < 100].sum() / p.sum()), 2), kb=os.path.getsize(f'{OUT}/{b}.opus') // 1024)); print(b, J[n]['v'][-1])
    json.dump(dict(sorted(J.items())), open(F, 'w'), separators=(',', ':'))
