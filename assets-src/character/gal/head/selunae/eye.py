"""自己画的眼球贴图：等角投影（中心是瞳孔，半径 = 离视轴的角度 / π）。蓝灰虹膜，出 eye_c.png"""
import numpy as np, cv2
O = '/content/gal/sel/'; N = 2048; y, x = (np.mgrid[0:N, 0:N] + .5) / N * 2 - 1; y = -y; r = np.hypot(x, y) * np.pi; t = np.arctan2(y, x); RI = .45; q = r / RI; rng = np.random.default_rng(7)
sm = lambda t: (lambda t: t * t * (3 - 2 * t))(np.clip(t, 0, 1)); mix = lambda a, b, k: a * (1 - k[..., None]) + np.asarray(b) * k[..., None]
def fib(n, seed, wob=.0):      # 从瞳孔往外的丝：角度上的一维噪声，随半径慢慢变
    g = np.random.default_rng(seed); L = 4096; o = np.zeros(t.shape)
    for k in range(3): a = g.normal(size=L); a = np.real(np.fft.ifft(np.fft.fft(a) * np.exp(-(np.fft.fftfreq(L) * L / n) ** 2))); a /= a.std(); u = (t / (2 * np.pi) + wob * np.sin(q * (5 + k * 3) + k) / 60) % 1 * L; i = u.astype(int) % L; o += (a[i] * (1 - u % 1) + a[(i + 1) % L] * (u % 1)) * np.exp(-((q - .35 - .25 * k) / .28) ** 2)
    return o
F1, F2 = fib(260, 1, 1.), fib(70, 2, 1.); base = np.array([.050, .066, .118]); c = np.tile(base, (N, N, 1)); c = mix(c, [.120, .148, .225], .60 * sm(.5 + F1 * .28 + F2 * .16)); c = mix(c, [.135, .160, .220], .45 * np.exp(-((q - .42 - .03 * F2) / .09) ** 2)); c = mix(c, [.018, .028, .060], .50 * sm(-F1 * .35)); c *= (1 - .55 * sm((q - .62) / .30))[..., None]; c = mix(c, [.010, .014, .026], .95 * sm((q - .76) / .17)); PU = .40; c = mix(c, [.003, .003, .004], sm((PU + .025 - q + .008 * F1) / .035))
# 上眼皮盖着的地方烘一道影（下面 up）
s = np.tile([.44, .395, .385], (N, N, 1)); s = mix(s, [.42, .28, .26], .55 * sm((r - .65) / .7)); s = s * (1 - .30 * sm((r - .50) / .55))[..., None]      # 眼白：不纯白，眼角偏红
v = np.zeros((N, N), np.float32)
for i in range(120):      # 细血丝，从外往里，越往里越淡
    a = rng.uniform(-np.pi, np.pi); R = rng.uniform(1.1, 1.5); p = []
    for _ in range(40): p.append((R, a)); R -= .015 * rng.uniform(.5, 1.2); a += rng.normal() * .022
    p = np.array(p); P = np.stack([(p[:, 0] * np.cos(p[:, 1]) / np.pi + 1) / 2 * N, (1 - p[:, 0] * np.sin(p[:, 1]) / np.pi) / 2 * N], 1); cv2.polylines(v, [np.int32(P * 8)], False, rng.uniform(.25, .8), 1, cv2.LINE_AA, 3)
v = cv2.GaussianBlur(v, (0, 0), .8) * sm((r - .62) / .5); s = mix(s, [.50, .16, .14], v * .55); c = mix(c, s, sm((q - .95) / .13)); up = sm((y * np.pi - .22) / .42); c = c * (1 - .62 * up)[..., None]; o = np.where(c < .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055); cv2.imwrite(O + 'eye_c.png', np.uint8(np.clip(o * 255 + .5, 0, 255))[..., ::-1])
