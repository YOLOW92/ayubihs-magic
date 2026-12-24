#!/usr/bin/env python3
"""在 sim 上把 CC0 实拍材质加工成 32 层：每层一张 2048x1024 AVIF（左：反照率 sRGB；右：法线 xy + 粗糙度），另有一张高度图集。
用法：build_mats.py 输出目录 [只做这些层名...]。浏览器加载时再在显卡上压成 BC7/BC5/BC4，所以下载小、显存也省。"""
import sys, os, io, zipfile, json, numpy as np, cv2, urllib.request as U, concurrent.futures as cf
from PIL import Image
from scipy import ndimage as nd
C = '/content/mat/src_tex'; os.makedirs(C, exist_ok=True); N = 1024; rng = np.random.default_rng(5)
UA = {'User-Agent': 'texture-fetch/1.0'}
def dl(u, p):
    if not os.path.exists(p): t = f'{p}.{os.getpid()}'; open(t, 'wb').write(U.urlopen(U.Request(u, headers=UA), timeout=120).read()); os.rename(t, p)
    return p
def rd(b, gray=False):
    im = cv2.imdecode(np.frombuffer(b, np.uint8), cv2.IMREAD_UNCHANGED); m = 65535. if im.dtype == np.uint16 else 255.
    im = im.astype(np.float32) / m
    if im.ndim == 3: im = im[..., 2::-1]
    return im.mean(-1) if gray and im.ndim == 3 else im
def acg(i):
    z = zipfile.ZipFile(dl(f'https://ambientcg.com/get?file={i}_2K-JPG.zip', f'{C}/{i}.zip')); g = {n.split('_')[-1].split('.')[0]: n for n in z.namelist() if n.endswith('.jpg')}
    R = lambda k, gray=False: rd(z.read(g[k]), gray) if k in g else None
    return dict(c=R('Color'), n=R('NormalGL'), r=R('Roughness', 1), h=R('Displacement', 1))
def ph(i):
    f = json.load(open(dl(f'https://api.polyhaven.com/files/{i}', f'{C}/{i}.json'))); o = {}
    for k, names in dict(c=['Diffuse', 'diff'], n=['nor_gl'], r=['Rough'], h=['Displacement']).items():
        for nm in names:
            if nm in f: u = f[nm]['2k']['jpg']['url']; o[k] = rd(open(dl(u, f'{C}/{i}_{k}.jpg'), 'rb').read(), k in 'rh'); break
    return {k: o.get(k) for k in 'cnrh'}
lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - .055)
W = np.array([.2126, .7152, .0722], np.float32)
def square(t, rep=1):
    """2:1 的图竖着拼两遍成方图；rep 次重复后缩到 N"""
    o = {}
    for k, a in t.items():
        if a is None: o[k] = None; continue
        if k == 'c' and a.ndim == 2: a = np.dstack([a] * 3)
        h, w = a.shape[:2]
        if w >= 2 * h: a = np.concatenate([a] * (w // h), 0)
        elif h >= 2 * w: a = np.concatenate([a] * (h // w), 1)
        if rep > 1: a = np.tile(a, (rep, rep) + (1,) * (a.ndim - 2))
        o[k] = cv2.resize(lin(a) if k == 'c' else a, (N, N), interpolation=cv2.INTER_AREA)
    if o['h'] is None: o['h'] = blur(o['c'] @ W, 2)
    if o['r'] is None: o['r'] = np.full((N, N), .7, np.float32)
    o['h'] = norm(o['h']); return o
blur = lambda a, s: nd.gaussian_filter(a, (s, s) + (0,) * (a.ndim - 2), mode='wrap')
def norm(a): lo, hi = np.percentile(a, [.5, 99.5]); return np.clip((a - lo) / (hi - lo + 1e-6), 0, 1).astype(np.float32)
def grade(c, lum, sat=1., con=1., flat=0.):
    """反照率调到指定平均亮度；flat 去掉大尺度明暗，减轻重复感"""
    y = (c @ W)[..., None]; c = y + (c - y) * sat
    if flat: b = blur(c, 90); c = c * (1 - flat + flat * b.mean((0, 1)) / np.maximum(b, 1e-3))
    m = c.mean((0, 1)); c = np.maximum(m * (np.maximum(c, 1e-4) / m) ** con, 0); return c * lum / max((c @ W).mean(), 1e-4)
def noise(beta, seed, lo=2):
    f = np.fft.fftfreq(N)[:, None] ** 2 + np.fft.rfftfreq(N)[None] ** 2; f[0, 0] = 1; a = np.where(f < (lo / N) ** 2, 0, f ** (-beta / 2))
    g = np.random.default_rng(seed); return norm(np.fft.irfft2(a * np.exp(2j * np.pi * g.random(a.shape)), (N, N)))
def h2n(h, mm, tile_m):
    """高度（0..1 对应 mm 毫米）转法线 xy"""
    p = tile_m * 1000 / N; gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * mm / (2 * p); gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * mm / (2 * p)
    return pack(-gx, gy)
def pack(x, y): l = np.sqrt(x * x + y * y + 1); return np.stack([x / l, y / l], -1) * .5 + .5
def nadd(a, b, k=1.): x = (a[..., 0] - .5) + (b[..., 0] - .5) * k; y = (a[..., 1] - .5) + (b[..., 1] - .5) * k; return np.clip(np.stack([x, y], -1) + .5, 0, 1)
def out(c, n, r, h): return dict(c=np.clip(c, 0, 1), n=n[..., :2], r=np.clip(r, .03, 1), h=np.clip(h, 0, 1))
def photo(t, lum, sat=1., con=1., flat=.5, nk=1., rmin=0., rmul=1., rep=1):
    t = square(t, rep); n = np.clip((t['n'][..., :2] - .5) * nk + .5, 0, 1); return out(grade(t['c'], lum, sat, con, flat), n, np.clip(t['r'] * rmul + rmin, 0, 1), t['h'])
def tiles(cols, rows, joint_mm, tm, lum, jlum, base, bond=.5, vary=.12, rough=.18, seed=1, warp=.25, relief=.0):
    """按日本外墙砖的真实尺寸排砖：圆角釉面、每块深浅和倾角略不同、砖缝积灰、整体叠实拍污渍"""
    g = np.random.default_rng(seed); y, x = np.mgrid[0:N, 0:N] + .5; ry = y / N * rows; iy = ry.astype(int); rx = x / N * cols + (iy % 2) * bond; ix = rx.astype(int) % cols
    w, hh = tm * 1000 / cols, tm * 1000 / rows; dx = (.5 - abs(rx % 1 - .5)) * w - joint_mm / 2; dy = (.5 - abs(ry % 1 - .5)) * hh - joint_mm / 2
    r0 = 3.; ex = np.maximum(r0 - dx, 0); ey = np.maximum(r0 - dy, 0); d = r0 - np.sqrt(ex ** 2 + ey ** 2); body = np.clip(d / 1.2, 0, 1); h = np.where(d > 0, np.sqrt(np.clip(1 - (1 - np.clip(d / r0, 0, 1)) ** 2, 0, 1)), 0) * .85 + .1
    v = g.normal(0, 1, (rows, cols, 5)); v = np.clip(v, -2, 2)[iy, ix]; dirt = norm(square(base)['c'] @ W); fine = noise(1.2, seed + 9, 30)
    col = lum * (1 + vary * v[..., :1] * .5) * (1 + vary * .12 * v[..., 1:4]) * (1 + .1 * (fine[..., None] - .5)); jc = jlum * (.7 + .6 * noise(1.5, seed + 3)[..., None]) * np.array([1.02, 1, .95])
    c = jc * (1 - body[..., None]) + col * body[..., None]; c *= (.82 + .24 * dirt)[..., None]
    c *= 1 - .22 * np.exp(-np.clip(d, 0, 9) / 3)[..., None] * body[..., None]
    n = h2n(blur(h, .8) + relief * fine, 1.6, tm); k = .022 * warp * 4; n = nadd(n, pack(v[..., 3] * k + (noise(2.4, seed + 5, 6) - .5) * .05, v[..., 4] * k + (noise(2.4, seed + 6, 6) - .5) * .05))
    return out(c.astype(np.float32), n.astype(np.float32), (rough + .12 * (1 - dirt) + .06 * abs(v[..., 0])) * body + .85 * (1 - body), h * body)
def seams(t, px, py, gap_mm, tm, depth=1.):
    """金属幕板：在底材上压出板缝"""
    y, x = np.mgrid[0:N, 0:N] + .5; sx = tm * 1000 / px; sy = tm * 1000 / py; ax = abs((x / N * px + .5) % 1 - .5) * sx; ay = abs((y / N * py + .5) % 1 - .5) * sy
    d = np.minimum(ax, ay) - gap_mm / 2; h = np.clip(d / 4, 0, 1); t['c'] = t['c'] * (.12 + .88 * np.clip(d / 1.5, 0, 1))[..., None]; t['n'] = nadd(t['n'], h2n(blur(h, .8), 5 * depth, tm)); t['r'] = np.where(d < 0, .9, t['r']); t['h'] = np.minimum(t['h'], h); return t
def shutter():
    b = photo(acg('Metal053A'), .5, .3, .8, 1., .4); y, x = np.mgrid[0:N, 0:N] + .5; p = y / N * 16 % 1; h = np.where(p < .86, np.clip(np.sin(p / .86 * np.pi), 0, 1) ** .6, 0); d = noise(2, 41)
    b['c'] *= ((.45 + .55 * np.clip(h * 1.6, 0, 1)) * (.8 + .3 * d))[..., None]; b['n'] = nadd(b['n'], h2n(blur(h, .7), 11, 1.2)); b['r'] = np.clip(.38 + .25 * d, 0, 1); b['h'] = h; return b
def rebar():
    b = photo(acg('Rust004'), .1, .55, 1, .5, .6); y, x = np.mgrid[0:N, 0:N] + .5; h = np.clip(np.cos((y / N * 16 + abs((x / N * 4) % 1 - .5) * .9) * 2 * np.pi) * 2 - .8, 0, 1); b['n'] = nadd(b['n'], h2n(blur(h, 3), 2.2, .25)); b['c'] *= (.75 + .45 * h)[..., None]; b['h'] = h; return b
def broken():
    """断面：实拍骨料 + 实拍岩面的大起伏，刷掉黄色"""
    a, r = square(acg('Concrete018')), square(acg('Rock042S')); m = norm(blur(r['h'], 3)); k = np.clip((m - .35) * 3 + (a['h'] - .5), 0, 1)[..., None]; paste = grade(square(acg('Concrete037'))['c'], .4, .5, .9, .5); c = paste * (1 - .55 * k) + grade(a['c'], .34, .35, 1.1, .5) * .55 * k
    c *= (.6 + .5 * m)[..., None]; return out(grade(c, .33, .8), nadd(np.clip((r['n'][..., :2] - .5) * 1.5 + .5, 0, 1), a['n'][..., :2], .8), .82 + .15 * m, m * .7 + a['h'] * .3)
def marking():
    a = photo(acg('Asphalt031'), .085, .3, 1.1, .6); g = noise(1.6, 77, 4); w = np.clip((a['h'] * .55 + g * .75 - .38) * 4, 0, 1); cr = np.clip(1 - abs(noise(1.7, 78, 3) - .5) * 60, 0, 1) * (g < .55); w = np.clip(w - cr * .8, 0, 1)
    p = .62 * (.86 + .22 * noise(1.4, 79, 8))[..., None] * np.array([1, .99, .955]); c = a['c'] * (1 - w[..., None]) + p * w[..., None]; n = np.clip((a['n'] - .5) * (1 - .55 * w[..., None]) + .5, 0, 1); return out(c, n, a['r'] * (1 - w) + .55 * w, a['h'] * .7 + .3 * w)
def flat(lum, rough, seed, grain=.02, peel=0.):
    f = noise(1, seed, 20); s = noise(2.2, seed + 1); return out((lum * (1 + grain * (f - .5) * 2 + .05 * (s - .5)))[..., None] * np.ones(3), h2n(blur(noise(.6, seed + 2, 60), 2), peel, 1.) if peel else np.full((N, N, 2), .5, np.float32), rough + .08 * (s - .5), f)
def roof():
    t = photo(acg('Concrete016'), .2, .6, 1., .3, .8, .05); y, x = np.mgrid[0:N, 0:N] + .5; d = abs((x / N * 3 + .5) % 1 - .5) * 1000; s = np.clip(1 - abs(d - 25) / 6, 0, 1); t['n'] = nadd(t['n'], h2n(blur(s, 1), 2, 3.)); g = noise(2.2, 91); t['c'] = grade(t['c'], .2) * (np.array([.93, 1.02, .97]) * (.75 + .5 * g[..., None])) * (1 - .25 * s[..., None]); return t
SP = {
 'concrete_wall': lambda: photo(acg('Concrete046'), .42, .45, 1.05, .35), 'concrete_rough': lambda: photo(acg('Concrete044C'), .28, .6, .85, .85), 'concrete_broken': broken,
 'tile_white': lambda: tiles(12, 24, 5, 1.2, np.array([.66, .655, .63]), .3, acg('Plaster007'), 0., .1, .14, 11), 'tile_beige': lambda: tiles(12, 24, 6, 1.2, np.array([.47, .39, .29]), .28, acg('Plaster006'), .5, .2, .3, 12, .2, .04),
 'tile_brown': lambda: tiles(5, 18, 7, 1.2, np.array([.17, .105, .075]), .13, acg('Plaster006'), .5, .45, .3, 13, .2, .1), 'brick': lambda: photo(acg('Bricks085'), .17, .8, 1., .4), 'plaster': lambda: photo(ph('painted_plaster_wall'), .58, .4, .9, .6, 1.2),
 'metal_panel': lambda: seams(photo(acg('Metal063'), .5, .15, .5, .9, .35, .0, .75), 2, 2, 12, 2.4), 'metal_galv': lambda: photo(acg('SheetMetal002'), .55, .4, .4, .5, .12, rep=3), 'metal_painted': lambda: photo(acg('Metal053A'), .6, .3, .9, .8, .7), 'metal_rust': lambda: photo(acg('Rust004'), .1, .6, 1, .4),
 'rebar': rebar, 'asphalt': lambda: photo(acg('Asphalt031'), .085, .3, 1.1, .6), 'asphalt_marking': marking, 'paving': lambda: photo(acg('PavingStones109'), .24, .5, 1.05, .4), 'kerb_granite': lambda: photo(ph('granite_tile') if 0 else acg('Concrete003'), .34, .4, 1., .5),
 'roof_membrane': roof, 'wood': lambda: photo(acg('Planks023A'), .16, .9, 1, .4), 'plastic': lambda: photo(acg('Plastic013A'), .62, .2, .8, 1.), 'rubber': lambda: photo(acg('Rubber004'), .028, .2, 1, .8), 'car_paint': lambda: flat(.8, .2, 21, .0, .06),
 'interior_wall': lambda: photo(acg('Plaster002'), .66, .3, .8, .8), 'interior_floor': lambda: photo(acg('WoodFloor051'), .24, .8, .9, .4), 'interior_ceiling': lambda: photo(acg('OfficeCeiling001'), .72, .2, 1, .3), 'shutter': shutter, 'fabric': lambda: photo(acg('Fabric030'), .55, .2, .9, .6),
 'soil': lambda: photo(acg('Ground103'), .1, .8, 1, .4), 'blank': lambda: flat(.5, .7, 31, .03, .02)}
def save(name, o, d):
    L = np.rint(np.clip(srgb(o['c']), 0, 1) * 255); R = np.rint(np.dstack([o['n'], o['r']]) * 255); im = np.concatenate([L, R], 1).clip(0, 255).astype(np.uint8)
    Image.fromarray(im).save(f'{d}/{name}.avif', quality=int(os.environ.get('Q', 72)), subsampling='4:4:4', speed=4); return (o['h'] * 255).astype(np.uint8)
def run(a):
    n, d = a
    try: h = save(n, SP[n](), d); Image.fromarray(h).save(f'/content/mat/h_{n}.png'); return n, 'ok'
    except Exception as e: import traceback; return n, traceback.format_exc()[-500:]
if __name__ == '__main__':
    d = sys.argv[1]; os.makedirs(d, exist_ok=True); names = [l['name'] for l in json.load(open('/content/mat/src/layers.json'))]; todo = [n for n in (sys.argv[2:] or names) if n in SP]
    with cf.ProcessPoolExecutor(8) as ex:
        for n, m in ex.map(run, [(n, d) for n in todo]): print(n, m, flush=True)
    H = Image.new('L', (4096, 2048)); P = Image.new('RGB', (8 * 256, 4 * 2 * 256))
    for i, n in enumerate(names):
        p = f'/content/mat/h_{n}.png'
        if os.path.exists(p): H.paste(Image.open(p).resize((512, 512), Image.BOX), (i % 8 * 512, i // 8 * 512))
        if os.path.exists(f'{d}/{n}.avif'): im = Image.open(f'{d}/{n}.avif'); P.paste(im.crop((0, 0, N, N)).resize((256, 256)), (i % 8 * 256, i // 8 * 512)); P.paste(im.crop((N, 0, 2 * N, N)).resize((256, 256)), (i % 8 * 256, i // 8 * 512 + 256))
    H.save(f'{d}/height.avif', quality=70, speed=4); P.save('/content/mat/sheet/layers.jpg', quality=88); print(sum(os.path.getsize(f'{d}/{f}') for f in os.listdir(d)) / 1e6, 'MB')
