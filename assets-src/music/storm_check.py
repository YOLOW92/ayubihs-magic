"""storm 的客观检查：没有人听，只能量。用法：python3 storm_check.py <成品目录>  （云服务器上跑）
量的东西：响度和真峰值（ffmpeg 独立再量一遍）、各频段占比、循环接缝、节拍、和声、各声部有没有被盖住、单声道兼容、试听带的倒放。"""
import json, re, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import signal
from storm import BAR, CH, N, NB, S16, SECTION, SR, blocks, lufs, true_peak, THEME, UNISON, bass_bar

D = sys.argv[1]
BANDS = [(20, 40), (40, 80), (80, 160), (160, 320), (320, 640), (640, 1280), (1280, 2560), (2560, 5120), (5120, 10240), (10240, 20000)]
NAMES = "C #C D bE E F #F G #G A bB B".split()


def load(p):
    b = subprocess.run(["ffmpeg", "-v", "error", "-i", p, "-f", "f32le", "-ar", str(SR), "-ac", "2", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(b, "<f4").reshape(-1, 2).astype(np.float64)


def ff(p):
    e = subprocess.run(["ffmpeg", "-nostats", "-i", p, "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr
    e = e[e.rindex("Summary"):]
    g = lambda k: float(re.search(k + r":\s+(-?[\d.]+)", e).group(1))
    return {"I": g("I"), "LRA": g("LRA"), "TP": g("Peak")}


def bands(x):
    P = (np.abs(np.fft.rfft(x, axis=0)) ** 2).sum(1); f = np.fft.rfftfreq(len(x), 1 / SR)
    return [round(float(100 * P[(f >= a) & (f < b)].sum() / P.sum()), 1) for a, b in BANDS]


def spec(x, n=4096, hop=960):
    """环形频谱"""
    m = x.mean(1); m = np.concatenate([m[-n // 2:], m, m[:n]])
    k = len(x) // hop
    i = np.arange(k)[:, None] * hop + np.arange(n)
    return np.abs(np.fft.rfft(m[i] * np.hanning(n), axis=1))


def flux(x):
    L = np.log1p(1000 * spec(x, 1024, 240) / 256)
    return np.maximum(L - np.roll(L, 1, 0), 0).sum(1)  # 200 帧每秒


def tempo(x):
    o = flux(x); o = o - o.mean()
    A = np.fft.irfft(np.abs(np.fft.rfft(o)) ** 2)
    lag = np.arange(60, 260); v = A[lag] / A[0]  # 46 到 200 拍
    top = [lag[i] for i in signal.argrelmax(v, order=4)[0]]
    top = sorted(top, key=lambda l: -A[l])[:4]
    p = o[: NB * 500].reshape(NB, 500)  # 每小节 500 帧
    prof = np.maximum(p.mean(0), 0)
    k = np.round(np.arange(16) * 500 / 16).astype(int)
    grid = np.array([max(prof[(q + j) % 500] for j in range(-3, 6)) for q in k])
    return [(round(float(60 / (l / 200)), 1), round(float(A[l] / A[0]), 2)) for l in top], [round(float(g / grid.max()), 2) for g in grid]


def chroma(x, lo=100, hi=2000):
    n = 16384; w = np.hanning(n); f = np.fft.rfftfreq(n, 1 / SR); u = (f > lo) & (f < hi)
    pc = np.round(69 + 12 * np.log2(f[u] / 440)).astype(int) % 12
    c = np.zeros(12)
    for i in range(0, len(x) - n, n // 2):
        P = np.abs(np.fft.rfft(x[i:i + n].mean(1) * w))[u] ** 2
        pk = (P > np.roll(P, 1)) & (P > np.roll(P, -1))
        c += np.bincount(pc[pk], P[pk] ** .5, 12)
    return c / c.sum()


def seam(x):
    """接缝处的突变和其他小节线比"""
    y = np.concatenate([x[-SR:], x[:SR]])
    d = np.abs(np.diff(y, axis=0)).max(1)
    jump = d[SR - 1]; ref = np.percentile(np.abs(np.diff(x, axis=0)).max(1), 99)
    hf = signal.sosfiltfilt(signal.butter(4, 12000, "high", fs=SR, output="sos"), np.concatenate([x[-SR:], x, x[:SR]]), axis=0)
    e = [np.sqrt((hf[SR + b * BAR - 24:SR + b * BAR + 24] ** 2).mean()) for b in range(NB + 1)]
    lv = lambda a: 10 * np.log10((a ** 2).mean() + 1e-12)
    return {"接缝处一步": round(float(jump), 5), "全曲99分位一步": round(float(ref), 5), "其他小节线一步最大": round(float(max(np.abs(x[b * BAR] - x[b * BAR - 1]).max() for b in range(1, NB))), 5), "接缝高频": round(float(e[0]), 5), "其他小节线高频中位": round(float(np.median(e[1:-1])), 5),
            "前后各50毫秒电平差": round(float(lv(x[:2400]) - lv(x[-2400:])), 1), "其他小节线的电平差中位": round(float(np.median([lv(x[b * BAR:b * BAR + 2400]) - lv(x[b * BAR - 2400:b * BAR]) for b in range(1, NB)])), 1)}


def third(x):
    """1/3 倍频程能量随时间（50 毫秒一格）"""
    S = spec(x, 4096, 2400) ** 2; f = np.fft.rfftfreq(4096, 1 / SR)
    c = 100 * 2 ** (np.arange(0, 21) / 3)
    return np.stack([S[:, (f >= q / 2 ** (1 / 6)) & (f < q * 2 ** (1 / 6))].sum(1) for q in c], 1)


def draw(path, x, title, marks, loud=True):
    W, H, L = 1600, 760, 70
    im = Image.new("RGB", (W + L + 20, H), (14, 16, 22)); dr = ImageDraw.Draw(im)
    try: F = ImageFont.truetype("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", 15)
    except OSError: F = ImageFont.load_default()
    n = 8192; m = np.pad(x.mean(1), n // 2); T = len(x) / SR
    f = np.fft.rfftfreq(n, 1 / SR); ys = np.geomspace(18000, 25, 460)
    cols = []
    for k in range(W):
        i = int(k / W * len(x)); cols.append(np.interp(ys, f, np.abs(np.fft.rfft(m[i:i + n] * np.hanning(n)))))
    d = 20 * np.log10(np.array(cols).T / (n / 4) + 1e-7) + 3 * np.log2(ys / 1000)[:, None]  # 每倍频程加 3 分贝，看着平
    v = np.clip((d + 95) / 70, 0, 1)
    P = np.array([[14, 16, 22], [40, 44, 110], [150, 40, 120], [240, 110, 60], [255, 240, 180]], float)
    rgb = np.stack([np.interp(v, np.linspace(0, 1, 5), P[:, c]) for c in range(3)], 2).astype(np.uint8)
    im.paste(Image.fromarray(rgb), (L, 40))
    dr.text((L, 10), title, (230, 230, 230), F)
    for q in (40, 80, 160, 500, 1000, 4000, 10000):
        y = 40 + int(460 * np.log(18000 / q) / np.log(18000 / 25)); dr.text((8, y - 9), f"{q}Hz", (170, 170, 180), F); dr.line((L - 5, y, L, y), (170, 170, 180))
        if q in (40, 80): dr.line((L, y, L + W, y), (90, 200, 220))
    pk = np.array([np.abs(x[int(k / W * len(x)):int((k + 1) / W * len(x))]).max() for k in range(W)])
    for k, a in enumerate(pk): dr.line((L + k, 560 - 45 * a, L + k, 560 + 45 * a), (120, 150, 200))
    z = -.691 + 10 * np.log10(blocks(x, 1.0, .1) + 1e-9)
    Y = lambda l: 740 - (np.clip(l, -45, -10) + 45) / 35 * 120
    for l in (-40, -30, -24, -18, -12): dr.line((L, Y(l), L + W, Y(l)), (50, 54, 66)); dr.text((8, Y(l) - 9), f"{l}", (170, 170, 180), F)
    dr.line([(L + (i * .1 + .5) / T * W, Y(l)) for i, l in enumerate(z)], (255, 190, 90), 2)
    for t, s in marks: dr.line((L + t / T * W, 40, L + t / T * W, 745), (200, 200, 210)); dr.text((L + t / T * W + 4, 42), s, (255, 255, 255), F)
    im.save(path)


P = {k: load(f"{D}/parts/{k}.wav") for k in "pulse cold bass ost lead wall low high iron".split()}
calm, battle, end, dm = (load(D + "/" + k) for k in ("calm.wav", "battle.wav", "end.wav", "demo.mp3"))
full = calm + battle
R = {"长度": {"calm": len(calm), "battle": len(battle), "应为": N, "demo秒": round(len(dm) / SR, 2)}}
R["响度"] = {k: ff(f"{D}/{k}") for k in ("calm.wav", "battle.wav", "end.wav", "demo.mp3", "full.mp3")}
R["响度"]["两层相加(自算)"] = {"I": round(lufs(full), 2), "TP": round(float(true_peak(full)), 2)}
z = lambda x, w: -.691 + 10 * np.log10(blocks(x, w, .1).max())
R["最响瞬间"] = {"平时": round(z(calm, .4), 1), "战斗": round(z(full, .4), 1), "一击": round(z(end, .4), 1)}
R["每4小节响度"] = {"平时": [round(lufs(calm[i * 4 * BAR:(i + 1) * 4 * BAR]), 1) for i in range(8)], "战斗": [round(lufs(full[i * 4 * BAR:(i + 1) * 4 * BAR]), 1) for i in range(8)]}
R["频段占比%"] = {"段": [f"{a}-{b}" for a, b in BANDS], "平时": bands(calm), "战斗": bands(full), "一击": bands(end), **{k: bands(v) for k, v in P.items()}}
h = signal.sosfilt(signal.butter(4, [40, 80], "band", fs=SR, output="sos"), full, axis=0)
e = np.sqrt((h ** 2).mean(1).reshape(-1, 480).mean(1)); R["战斗 40到80赫兹"] = {"有效值dBFS": round(float(20 * np.log10(np.sqrt((h ** 2).mean()))), 1), "超过-30dBFS的时间%": round(float(100 * (e > 10 ** (-30 / 20)).mean()), 1)}
R["接缝"] = {"平时": seam(calm), "战斗": seam(full)}
R["节拍(拍速,相关)和每小节16格起音"] = {"平时": tempo(calm), "战斗": tempo(full), "大鼓": tempo(P["low"])}
har = []
for c, ch in enumerate(CH):
    s = slice(c * 2 * BAR + BAR // 4, (c * 2 + 2) * BAR - BAR // 4)
    pad = {m % 12 for m in ch[7]} | {ch[1] % 12}; mel = {n[2] % 12 for b in (c * 2, c * 2 + 1) for n in THEME.get(b, UNISON if b % 16 == 15 else [])} | {n[2] % 12 for b in (c * 2, c * 2 + 1) for n in bass_bar(b)}
    row = [ch[0]]
    for k, ok in (("cold", pad), ("pulse", pad), ("lead", mel | pad), ("bass", mel | pad)):
        v = chroma(P[k][s]); row.append(f"{k} {' '.join(NAMES[i] for i in np.argsort(-v)[:4])} 谱内{100 * sum(v[i] for i in ok):.0f}%")
    har.append(row)
R["和声"] = har
err = []  # 低音每个够长的音，量出来的基频和谱子差多少音分
for b in range(NB):
    for s, d, m, v, gr, fall, fif in bass_bar(b):
        if d < 1.5 or fall: continue
        i = b * BAR + int(s * S16) + 1500; x = P["bass"][np.arange(i, i + int(d * S16) - 2200) % N].mean(1)
        F = np.abs(np.fft.rfft(x * np.hanning(len(x)), 1 << 19)); f = np.fft.rfftfreq(1 << 19, 1 / SR); u = (f > 70) & (f < (180 if m < 53 else 300))
        err.append(1200 * np.log2(f[u][F[u].argmax()] / (440 * 2 ** ((m - 69) / 12))))
err = np.array(err); R["低音基频对谱"] = {"音数": len(err), "中位偏差音分": round(float(np.median(np.abs(err))), 1), "偏差超过40音分的": int((np.abs(err) > 40).sum()), "最大": round(float(np.abs(err).max()), 1)}
T3 = {k: third(v) for k, v in P.items()}; tot = sum(T3.values())
R["露头(该声部有声的格子里，至少一个频带不低于其余总和3分贝以下的时间%)"] = {}
for k, v in T3.items():
    on = v.sum(1) > v.sum(1).max() * 1e-3
    cl = (v > .5 * (tot - v)) & (v > v.sum(1, keepdims=True) * .03)
    R["露头(该声部有声的格子里，至少一个频带不低于其余总和3分贝以下的时间%)"][k] = round(float(100 * cl[on].any(1).mean()), 0)
R["立体声"] = {k: {"左右相关": round(float(np.corrcoef(x.T)[0, 1]), 2), "合成单声道掉": round(lufs(np.repeat(x.mean(1, keepdims=True), 2, 1)) - lufs(x), 1), "左右差dB": round(float(10 * np.log10((x[:, 0] ** 2).mean() / (x[:, 1] ** 2).mean())), 2)} for k, x in (("平时", calm), ("战斗", full), ("一击", end))}
def punch(x, t):
    """每一下大鼓：敲下去 40 毫秒里的峰值，比敲之前 60 毫秒的有效值高多少"""
    out = []
    for i in t:
        a = x[np.arange(i - 2880, i - 480) % N]; b = x[np.arange(i - 480, i + 1920) % N]
        out.append(20 * np.log10(np.abs(b).max() / np.sqrt((a ** 2).mean() + 1e-9)))
    return round(float(np.median(out)), 1)


R["鼓点冲击(中位分贝)"] = {"战斗每小节第一下": punch(full, [b * BAR for b in range(NB)]), "战斗第三拍军鼓": punch(full, [b * BAR + 8 * S16 for b in range(NB) if b % 16 != 15 and b != 24])}
R["每小节响度(战斗)"] = [round(lufs(full[b * BAR:(b + 1) * BAR]), 1) for b in range(NB)]
R["每小节响度(平时)"] = [round(lufs(calm[b * BAR:(b + 1) * BAR]), 1) for b in range(NB)]
R["直流"] = [float(f"{q:.1e}") for q in full.mean(0)]
# 试听带：80.3 到 85.7 秒应当是倒着的，每个瞬间往回找
i0 = int(83 * SR); seg = dm[i0:i0 + 9600].mean(1)[::-1]
best = max(((np.max(np.abs(signal.correlate(full[int(74 * SR):int(80 * SR)].mean(1), signal.resample(seg, int(9600 * q)), "valid"))) / 1, q) for q in np.arange(1, 2.2, .02)))
q = best[1]; s2 = signal.resample(seg, int(9600 * q)); a = full[int(74 * SR):int(80 * SR)].mean(1); cc = np.abs(signal.correlate(a, s2, "valid")); j = int(cc.argmax())
R["试听带倒放"] = {"83秒处对到原曲秒": round(74 + j / SR, 2), "倒速": round(float(q), 2), "相关": round(float(cc[j] / np.sqrt((a[j:j + len(s2)] ** 2).sum() * (s2 ** 2).sum())), 2)}
json.dump(R, open(D + "/analysis.json", "w"), ensure_ascii=False, indent=1)
draw(D + "/spectrum_demo.png", dm, "storm demo：平时 → 战斗 → 倒放 → 一击 → 平时（频谱每倍频程加 3dB；青线是 40 和 80 赫兹；下面橙线是 1 秒响度 LUFS）", [(0, "平时"), (40, "战斗"), (80, "倒放"), (86, "一击")])
draw(D + "/spectrum_loop.png", full, "storm 两层相加，32 小节一圈", [(b * 2.5, n) for b, n in SECTION.items()])
draw(D + "/spectrum_calm.png", calm, "storm 平时层，32 小节一圈", [(b * 2.5, n) for b, n in SECTION.items()])
for k, v in R.items():
    print("##", k)
    if isinstance(v, dict): [print("  ", a, b) for a, b in v.items()]
    elif isinstance(v, list) and v and isinstance(v[0], list): [print("  ", " | ".join(r)) for r in v]
    else: print("  ", v)
