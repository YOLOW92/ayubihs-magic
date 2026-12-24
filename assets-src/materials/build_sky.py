#!/usr/bin/env python3
"""天空：Poly Haven 的 industrial_sunset_puresky（CC0）8K → 压掉太阳、调成日落后二十分钟 → 上半球 8192x2048 对数编码 AVIF（加载时在显卡上压 BC7） + 512x256 半浮点环境图（gzip）。
输出 sky.avif / env.bin / sky.json。正西（-X）对准原图太阳方位。单位：头顶云的中位亮度 = 1。"""
import sys, os, gzip, json, numpy as np, cv2
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from sky_compare import rgbe, fetch
from PIL import Image
O = sys.argv[1]; os.makedirs(O, exist_ok=True); a = rgbe(fetch('industrial_sunset_puresky', os.environ.get('RES', '8k'))); H, W = a.shape[:2]; Y = np.array([.2126, .7152, .0722], np.float32)
sm = cv2.GaussianBlur(a[:H // 2] @ Y, (0, 0), 9); _, sx = np.unravel_index(sm.argmax(), sm.shape); a = np.roll(a, -sx, 1)  # 太阳转到 u=0，也就是 -X
s = a[:H // 2].copy(); el = (.5 - (np.arange(H // 2) + .5) / H) * np.pi; az = (np.arange(W) + .5) / W * 2 * np.pi; ca = np.cos(az)[None]; E = el[:, None]
s /= np.median(s[:H // 4] @ Y); l = (s @ Y)[..., None]
s *= (np.where(l > 1, 1 + 1.1 * (1 - np.exp(-(np.maximum(l, 1) - 1) / 1.9)), l) / np.maximum(l, 1e-5))  # 太阳已落山：盘面压平成一片余晖
l = (s @ Y)[..., None]; s = np.maximum(l + (s - l) * .95, 0); s = s.clip(1e-5) ** 1.3  # 云更有层次
w1 = np.exp(-(E / .13) ** 2) * np.clip(.25 + .8 * ca, 0, 1) ** 1.3; w2 = np.exp(-((E - .1) / .32) ** 2) * np.clip(.15 + .85 * ca, 0, 1) ** 1.5  # 贴地的橙光、上面一层粉
l = (s @ Y)[..., None]; blue = np.clip((s[..., 2:] - s[..., :1]) / np.maximum(l, 1e-4), 0, 1.2); s = s * (1 - blue * np.array([-.25, .16, .12], np.float32))  # 青蓝压成暮蓝
vert = 1.25 - .72 * np.clip(E / 1.1, 0, 1) ** .75; east = .62 + .38 * np.clip(.5 + .5 * ca, 0, 1); k = (vert * east)[..., None]
s = s * k * np.array([.66, .9, 1.13], np.float32) * (1 + np.array([2.3, .62, -.5], np.float32) * w1[..., None]) * (1 + np.array([.62, .1, -.12], np.float32) * w2[..., None])
l = (s @ Y)[..., None]; s = l + (s - l) * .9; s = np.maximum(s, 0).astype(np.float32); s /= np.median(s[:H // 4] @ Y)
wr = 48; g = s[:, :wr]; e = s[:, -wr:]; k = np.linspace(.5, 1, wr)[None, :, None]; s[:, :wr] = g * k + e[:, ::-1] * (1 - k); s[:, -wr:] = (e[:, ::-1] * k + g * (1 - k))[:, ::-1]
def tone(x): x = np.clip(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0, 1) ** (1 / 2.2); return (x * 255).astype(np.uint8)
z = cv2.resize(np.roll(s, W // 2, 1), (1800, 450), interpolation=cv2.INTER_AREA); Image.fromarray(np.concatenate([tone(z * .12), tone(z * .28)])).save('/content/mat/sheet/sky_final.jpg', quality=90)
if os.environ.get('PREVIEW'): sys.exit()
LO, HI = -3.0, 4.6  # 对数编码范围（2 的幂），着色器里解回来：exp2(LO + x*(HI-LO))
q = (np.log2(np.maximum(s, 1e-4)) - LO) / (HI - LO); Image.fromarray(np.rint(q.clip(0, 1) * 255).astype(np.uint8)).save(f'{O}/sky.avif', quality=int(os.environ.get('Q', 90)), subsampling='4:4:4', speed=4)
e = np.zeros((256, 512, 3), np.float32); e[:128] = cv2.resize(s, (512, 128), interpolation=cv2.INTER_AREA); up = e[:128] * np.cos((np.arange(128) + .5) / 256 * np.pi - 0)[:, None, None] * 0 + e[:128]
base = up[100:128].mean((0, 1)); fall = np.linspace(0, 1, 128)[:, None, None]; e[128:] = (up[120:128].mean(0, keepdims=True) * .35 * (1 - fall) ** 3 + base * .10)
open(f'{O}/env.bin', 'wb').write(gzip.compress(np.dstack([e, np.ones((256, 512), np.float32)]).astype(np.float16).tobytes(), 9))
wl = s[-256:, np.r_[0:W // 12, -W // 12:0]].mean((0, 1)); zen = s[:H // 8].mean((0, 1))
json.dump(dict(lo=LO, hi=HI, west=[round(float(v), 3) for v in wl], zenith=[round(float(v), 3) for v in zen]), open(f'{O}/sky.json', 'w')); print(os.path.getsize(f'{O}/sky.avif') / 1e6, wl, zen, s.max())
