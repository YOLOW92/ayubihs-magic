#!/usr/bin/env python3
"""招牌图集（27 层）和大屏图集（28 层）。店名、电话、节目全部虚构。
格子照 public/assets/mat/layers.json 的 cells；用法说明写进 signage.json。跑法：python3 atlas.py <输出目录>"""
import json, math, os, sys, random
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
HERE = os.path.dirname(os.path.abspath(__file__)); SZ = 4096; SS = 2
FD = '/usr/share/fonts/opentype/noto/'; R = random.Random(11); NR = np.random.default_rng(11)
def font(k, s): return ImageFont.truetype(FD + {'g': 'NotoSansCJK-Bold.ttc', 'r': 'NotoSansCJK-Regular.ttc', 's': 'NotoSerifCJK-Bold.ttc', 't': 'NotoSerifCJK-Regular.ttc'}[k[0]], s, index=0)
def col(c): return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4)) if isinstance(c, str) else tuple(c)

def mask(s, k='g', vert=False, sp=0.):
    """一行字的紧致蒙版。k：g 黑体 s 宋体 r 细黑；后缀 h 加粗 o 圆角 i 斜体"""
    f = font(k, 200)
    if vert:
        cs = []
        for ch in s:
            if ch == ' ': cs.append(None); continue
            m = Image.new('L', (240, 260)); d = ImageDraw.Draw(m); d.text((20, -30), ch, 255, f)
            if ch in 'ー〜～―-（）()': m = Image.new('L', (240, 240)); ImageDraw.Draw(m).text((20, -30), ch, 255, f); m = m.rotate(-90)
            if ch in 'ぁぃぅぇぉっゃゅょァィゥェォッャュョ、。': m = ImageChops.offset(m, 30, -30)
            cs.append(m)
        H = sum(int(206 * (1 + sp)) if c else 90 for c in cs); M = Image.new('L', (240, H + 60)); y = 0
        for c in cs:
            if c is None: y += 90; continue
            M.paste(255, (0, y), c); y += int(206 * (1 + sp))
    else:
        w = int(sum(f.getlength(c) * (1 + sp) for c in s)) + 80; M = Image.new('L', (w, 330)); d = ImageDraw.Draw(M); x = 30
        if sp:
            for c in s: d.text((x, 10), c, 255, f); x += f.getlength(c) * (1 + sp)
        else: d.text((30, 10), s, 255, f)
    if 'h' in k: M = M.filter(ImageFilter.MaxFilter(9))
    if 'o' in k: M = M.filter(ImageFilter.GaussianBlur(9)).point(lambda v: 255 if v > 118 else 0).filter(ImageFilter.GaussianBlur(1.2))
    if 'i' in k: M = M.transform((M.width + 80, M.height), Image.AFFINE, (1, .22, -50, 0, 1, 0), Image.BICUBIC)
    return M.crop(M.getbbox())

class C:
    """一格画布，坐标 0..1"""
    def __init__(s, w, h, bg='ffffff'): s.w, s.h = w * SS, h * SS; s.im = Image.new('RGB', (s.w, s.h), col(bg)); s.d = ImageDraw.Draw(s.im)
    def b(s, r): return [r[0] * s.w, r[1] * s.h, r[2] * s.w, r[3] * s.h]
    def rect(s, r, c, rad=0): s.d.rounded_rectangle(s.b(r), rad * SS, col(c))
    def frame(s, r, c, wd, rad=0): s.d.rounded_rectangle(s.b(r), rad * SS, None, col(c), int(wd * SS))
    def ell(s, r, c, o=None, wd=0): s.d.ellipse(s.b(r), col(c) if c else None, col(o) if o else None, int(wd * SS))
    def circ(s, x, y, r, c, o=None, wd=0): x *= s.w; y *= s.h; r *= min(s.w, s.h); s.d.ellipse([x - r, y - r, x + r, y + r], col(c) if c else None, col(o) if o else None, int(wd * SS))
    def poly(s, p, c): s.d.polygon([(x * s.w, y * s.h) for x, y in p], col(c))
    def line(s, p, c, wd): s.d.line([(x * s.w, y * s.h) for x, y in p], col(c), int(wd * SS), 'curve')
    def grad(s, a, b, r=(0, 0, 1, 1), horiz=False):
        x0, y0, x1, y1 = map(int, s.b(r)); g = Image.linear_gradient('L'); g = g.rotate(90) if horiz else g; s.im.paste(Image.composite(Image.new('RGB', (x1 - x0, y1 - y0), col(b)), Image.new('RGB', (x1 - x0, y1 - y0), col(a)), g.resize((x1 - x0, y1 - y0))), (x0, y0)); s.d = ImageDraw.Draw(s.im)
    def t(s, txt, r, c, k='g', vert=False, sp=0., fit=1.35, al='c', out=None, ow=3, sh=None):
        """把字撑满方框 r；fit 是允许的最大变形比，al 对齐 l c r"""
        M = mask(txt, k, vert, sp); x0, y0, x1, y1 = s.b(r); W, H = x1 - x0, y1 - y0; sx, sy = W / M.width, H / M.height; q = min(sx, sy); sx, sy = min(sx, q * fit), min(sy, q * fit); w, h = max(1, int(M.width * sx)), max(1, int(M.height * sy)); M = M.resize((w, h), Image.LANCZOS)
        x = x0 + {'l': 0, 'c': (W - w) / 2, 'r': W - w}[al]; y = y0 + (H - h) / 2
        if sh: s.im.paste(col(sh), (int(x + 4 * SS), int(y + 4 * SS)), M)
        if out:
            p = int(ow * SS); B = Image.new('L', (w + 2 * p, h + 2 * p)); B.paste(M, (p, p)); s.im.paste(col(out), (int(x - p), int(y - p)), B.filter(ImageFilter.MaxFilter(2 * p - 1 if p % 2 == 0 else 2 * p + 1)).filter(ImageFilter.GaussianBlur(1)))
        s.im.paste(col(c), (int(x), int(y)), M); s.d = ImageDraw.Draw(s.im)
    def neon(s, fn, c, wd=6, glow=.9):
        """fn(draw) 在蒙版上画线，叠出灯管和光晕"""
        M = Image.new('L', s.im.size); fn(ImageDraw.Draw(M), s); a = np.asarray(s.im, np.float32);
        for rad, g in ((26 * SS, .75), (8 * SS, .7)): a = a + np.asarray(M.filter(ImageFilter.GaussianBlur(rad)), np.float32)[..., None] / 255 * np.array(col(c)) * g * glow
        core = np.asarray(M, np.float32)[..., None] / 255; hot = np.array(col(c)) * .45 + 255 * .55; a = a * (1 - core) + hot * core; s.im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)); s.d = ImageDraw.Draw(s.im)
    def ntext(s, txt, r, c, k='g', vert=False, glow=.9):
        M = mask(txt, k, vert); x0, y0, x1, y1 = s.b(r); q = min((x1 - x0) / M.width, (y1 - y0) / M.height); M = M.resize((max(1, int(M.width * q)), max(1, int(M.height * q))), Image.LANCZOS); E = ImageChops.subtract(M.filter(ImageFilter.MaxFilter(5)), M.filter(ImageFilter.MinFilter(5)))
        s.neon(lambda d, z: d._image.paste(255, (int((x0 + x1 - M.width) / 2), int((y0 + y1 - M.height) / 2)), E), c, glow=glow)
    def light(s, tubes=2, horiz=False, edge=.22, dirt=.12, warm=0., dead=None):
        """灯箱的不匀：灯管处亮、边缘暗、发黄、底部积灰"""
        w, h = s.im.size; y, x = np.mgrid[0:h, 0:w].astype(np.float32); x = (x + .5) / w; y = (y + .5) / h; u = y if horiz else x; g = np.zeros_like(u)
        for i in range(tubes): p = (i + .5) / tubes; g += np.exp(-((u - p) / (.34 / tubes)) ** 2) * (.25 if dead == i else 1)
        g = g / g.max(); e = np.minimum(np.minimum(x, 1 - x) * w, np.minimum(y, 1 - y) * h) / (.09 * min(w, h)); k = (1 - edge * .6 + edge * .6 * g) * (1 - edge * np.exp(-e)); k *= 1 - dirt * np.clip((y - .8) / .2, 0, 1) ** 2
        n = np.asarray(Image.fromarray((NR.random((max(2, h // 90), max(2, w // 90))) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC), np.float32) / 255; k *= 1 - .07 * n
        a = np.asarray(s.im, np.float32) * k[..., None]; a *= np.array([1, 1 - .05 * warm, 1 - .16 * warm]); s.im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)); s.d = ImageDraw.Draw(s.im); return s
    def print(s, fade=.12):
        """印刷品：不发光的贴纸海报，轻微褪色起皱"""
        a = np.asarray(s.im, np.float32); h, w = a.shape[:2]; n = np.asarray(Image.fromarray((NR.random((9, 6)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC), np.float32)[..., None] / 255
        a = a * (1 - fade) + 215 * fade; a *= .9 + .12 * n; s.im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)); s.d = ImageDraw.Draw(s.im); return s

def bowl(c, cx, cy, r, sc=1.):
    """拉面碗俯视图"""
    a = s_ = c.h / c.w; e = lambda q, k, dx=0, dy=0: c.d.ellipse([(cx + dx) * c.w - q * c.w, (cy + dy) * c.h - q * c.w * k, (cx + dx) * c.w + q * c.w, (cy + dy) * c.h + q * c.w * k], col(q_[0]))
    for q, k in ((r, '1a1412'), (r * .97, 'a8231a'), (r * .88, '2a1712'), (r * .85, 'b8702c'), (r * .8, 'c98238')): q_ = [k]; e(q, .62)
    rr = random.Random(3); W, H = c.w, c.h
    for i in range(46):  # 面
        x = cx * W + rr.uniform(-.55, .4) * r * W; y = cy * H + rr.uniform(-.3, .32) * r * W; q = [(x + j * r * W * .06, y + math.sin(j * .9 + i) * r * W * .035) for j in range(9)]
        q = [p for p in q if ((p[0] - cx * W) / (r * .76 * W)) ** 2 + ((p[1] - cy * H) / (r * .46 * W)) ** 2 < 1]
        if len(q) > 1: c.d.line(q, col('e8c878' if i % 3 else 'd9b05e'), int(3.2 * SS), 'curve')
    for dx, dy, q in ((-.34, -.12, .27), (-.14, .13, .25)): q_ = ['7a3f22']; e(q * r, .62, dx * r, dy * r * W / H); q_ = ['b87a52']; e(q * r * .88, .62, dx * r, dy * r * W / H); q_ = ['d8a888']; e(q * r * .45, .5, dx * r, dy * r * W / H)
    q_ = ['f4efe2']; e(.2 * r, .7, .28 * r, -.1 * r * W / H); q_ = ['f0a22a']; e(.115 * r, .7, .28 * r, -.1 * r * W / H)
    c.poly([(cx + .42 * r, cy - .62 * r * W / H), (cx + .78 * r, cy - .5 * r * W / H), (cx + .72 * r, cy + .12 * r * W / H), (cx + .4 * r, cy + .02 * r * W / H)], '14231a')
    for i in range(60): x, y = rr.gauss(.12, .2) * r, rr.gauss(.2, .09) * r * W / H; c.circ(cx + x, cy + y, .006, rr.choice(['5f9a3a', '86b84e', '3d7a30']))
def cup(c, cx, cy, r, liq='3a1d10', body='f3efe6'):
    W, H = c.w, c.h; b = lambda x0, y0, x1, y1: [cx * W + x0 * r * W, cy * H + y0 * r * W, cx * W + x1 * r * W, cy * H + y1 * r * W]
    c.d.ellipse(b(-1.1, .55, 1.1, .95), col('c9c2b4')); c.d.arc(b(.45, -.35, 1.15, .45), -100, 110, col(body), int(.13 * r * W)); c.d.chord(b(-.7, -1.1, .7, .8), 0, 180, col(body)); c.d.ellipse(b(-.7, -.38, .7, .1), col('fffaf0')); c.d.ellipse(b(-.62, -.33, .62, .05), col(liq))
    for k in (-.25, .05, .35): c.d.line([(cx * W + (k + .07 * math.sin(i * .9)) * r * W, cy * H - (.55 + i * .11) * r * W) for i in range(9)], col('d8cfc0'), int(.035 * r * W), 'curve')

cells = {}; sheets = {}
def reg(kind, i, name, c, use, city=True): sheets[(kind, i)] = c.im; cells[(kind, i)] = (name, use, city)

# ---------- 竖招牌 1:4 ----------
def vsign(i, name, bg, main, mc, top=None, bot=None, tc=None, k='gh', bar=None, use='袖看板', tub=1, warm=0., tfs=None):
    c = C(256, 1024, bg)
    y0, y1 = .03, .97
    if top: c.rect((0, 0, 1, .17), bar or mc); [c.t(s, (.1, .02 + j * .14 / len(top), .9, .02 + (j + .88) * .14 / len(top)), tc or bg, tfs or 'g') for j, s in enumerate(top)]; y0 = .2
    if bot: c.rect((0, .87, 1, 1), bar or mc); [c.t(s, (.08, .88 + j * .11 / len(bot), .92, .88 + (j + .85) * .11 / len(bot)), tc or bg, 'g') for j, s in enumerate(bot)]; y1 = .845
    c.t(main, (.12, y0, .88, y1), mc, k, True, .03, 1.5); c.light(tub, warm=warm); reg('vertical', i, name, c, use); return c
vsign(0, 'v_ramen', 'a81f18', 'くろがね丸', 'fff6e6', ['麺処'], ['1F', '営業中'], 'a81f18', 'sh', 'fff6e6', '拉面店')
vsign(1, 'v_izakaya', 'f6f1e4', 'よいどれ蛙', '1b1512', ['居酒屋'], ['2F', '炭火と地酒'], 'f6f1e4', 'sh', 'b3231c', '居酒屋')
c = C(256, 1024); c.grad('1f4fb0', 'e0408c'); c.t('カラオケ', (.1, .04, .9, .56), 'fff36a', 'gh', True, out='5a1050', ow=5); c.t('ソラネコ', (.22, .59, .78, .86), 'ffffff', 'gho', True, out='30206a', ow=4); c.rect((.08, .885, .92, .965), 'fff36a', 14); c.t('30分 99円〜', (.12, .895, .88, .955), 'c01060'); c.light(1); reg('vertical', 2, 'v_karaoke', c, '卡拉OK')
vsign(3, 'v_mahjong', '0f5a3c', '天翔堂', 'f7f3e0', ['麻雀'], ['4F', '貸卓・教室'], '0f5a3c', 'sh', 'f7f3e0', '麻将馆')
c = C(256, 1024, 'f7c81e'); c.circ(.5, .115, .42, '151210'); c.t('質', (.22, .06, .78, .17), 'f7c81e', 'sh'); c.t('ねこや', (.18, .23, .82, .64), '151210', 'gh', True, out=None); c.t('買取', (.2, .67, .8, .85), 'c01a12', 'gh', True); c.rect((0, .88, 1, 1), 'c01a12'); c.t('高価査定', (.08, .905, .92, .97), 'ffffff'); c.light(1); reg('vertical', 4, 'v_pawn', c, '当铺')
c = C(256, 1024, '101a38'); c.circ(.5, .12, .36, 'e8662a'); c.t('ゆ', (.24, .055, .76, .185), 'fff2dc', 'sh'); c.t('サウナ', (.14, .23, .86, .55), 'fff2dc', 'gh', True); c.t('湯けむり座', (.26, .58, .74, .9), 'f3a35c', 's', True); c.t('24H', (.2, .915, .8, .97), 'fff2dc', 'gi'); c.light(1); reg('vertical', 5, 'v_sauna', c, '桑拿')
c = C(256, 1024, 'fbfcfa'); c.circ(.5, .11, .34, '2f9e6a'); [c.ell((.5 + .115 * math.cos(a) - .1, .11 + .029 * math.sin(a) - .025, .5 + .115 * math.cos(a) + .1, .11 + .029 * math.sin(a) + .025), 'ffffff') for a in (-math.pi / 2, math.pi / 6, math.pi * 5 / 6)]; c.t('しろつめ歯科', (.2, .22, .8, .83), '1f6e4a', 'go', True); c.rect((0, .87, 1, 1), '2f9e6a'); c.t('5F', (.1, .885, .42, .985), 'ffffff'); c.t('夜8時まで', (.47, .905, .95, .965), 'ffffff'); c.light(1, warm=.2); reg('vertical', 6, 'v_dental', c, '牙科')
c = C(256, 1024, '1c57b8'); c.t('英会話', (.12, .04, .88, .4), 'ffffff', 'gh', True); c.rect((.1, .43, .9, .8), 'ffffff', 30); c.t('ピコット', (.2, .45, .8, .78), 'e0561c', 'gho', True); c.t('初回', (.1, .83, .9, .89), 'ffe14a'); c.t('無料体験', (.06, .9, .94, .96), 'ffe14a'); c.light(1); reg('vertical', 7, 'v_english', c, '英语会话')
c = C(256, 1024, 'fdfdfb'); c.rect((0, 0, 1, .2), 'd0231c'); c.t('薬', (.14, .02, .86, .18), 'ffffff', 'gh'); c.t('ミズナラ薬局', (.18, .23, .82, .85), '14713c', 'gh', True); c.rect((0, .88, 1, 1), '14713c'); c.t('処方せん受付', (.05, .915, .95, .965), 'ffffff'); c.light(1); reg('vertical', 8, 'v_drug', c, '药局')
c = C(256, 1024); c.grad('2a1450', '0c0820'); c.ell((.2, .03, .8, .18), 'f6d878'); c.ell((.34, .02, .92, .165), '2a1450'); c.t('占い', (.2, .22, .8, .43), 'f6d878', 's', True); c.t('月の舟', (.22, .47, .78, .82), 'f1e8ff', 's', True); c.t('3F 電話予約可', (.06, .88, .94, .93), 'f6d878', 's'); c.light(1); reg('vertical', 9, 'v_fortune', c, '占卜')
c = C(256, 1024, 'ffe23a'); c.rect((0, 0, 1, .15), 'd2281e'); c.t('24時間', (.06, .035, .94, .115), 'ffe23a', 'gh'); c.t('まんが喫茶', (.1, .18, .52, .82), 'd2281e', 'gh', True); c.t('ヨムヨム亭', (.55, .24, .92, .82), '1a1a1a', 'gho', True); c.rect((0, .86, 1, 1), '1a1a1a'); c.t('シャワー完備', (.05, .885, .95, .925), 'ffe23a'); c.t('6F', (.3, .94, .7, .985), 'ffffff'); c.light(1); reg('vertical', 10, 'v_manga', c, '漫画咖啡')
c = C(256, 1024, '0a0c12'); c.ntext('BILLIARDS', (.1, .03, .9, .1), '40e0ff'); c.neon(lambda d, s: [d.ellipse([s.w * .5 - r_, s.h * .19 - r_, s.w * .5 + r_, s.h * .19 + r_], None, 255, 7 * SS) for r_ in (90 * SS, 40 * SS)], 'ff4a3a'); c.ntext('8', (.42, .165, .58, .215), 'ff4a3a'); c.ntext('ビリヤード', (.2, .31, .8, .72), 'ffd060', 'g', True); c.ntext('ダーツ', (.3, .75, .7, .93), '40e0ff', 'g', True); reg('vertical', 11, 'v_billiard', c, '台球，霓虹')
c = C(256, 1024, '120d0c'); c.rect((.07, .02, .93, .2), 'b01c14', 10); c.t('炭火', (.14, .035, .86, .185), 'ffffff', 'sh'); c.t('焼肉', (.14, .22, .86, .52), 'ffffff', 'sh', True); c.t('とらつぐみ', (.24, .55, .76, .9), 'e8b04a', 's', True); c.t('地下1階', (.2, .92, .8, .97), 'e8b04a'); c.light(1, edge=.1); reg('vertical', 12, 'v_yakiniku', c, '烤肉')
c = C(256, 1024, 'efe9e2'); c.t('hair', (.16, .04, .84, .12), '3a3230', 'ti'); c.line([(.2, .145), (.8, .145)], '3a3230', 2); c.t('ナギサ号', (.3, .18, .7, .66), '3a3230', 't', True, .15); c.t('CUT 4,400', (.14, .74, .86, .78), '3a3230', 't'); c.t('COLOR 6,600', (.14, .8, .86, .84), '3a3230', 't'); c.t('4F', (.34, .89, .66, .955), 'b0584a', 't'); c.light(1, warm=.6); reg('vertical', 13, 'v_hair', c, '美发')
c = C(256, 1024, '14264e'); c.t('ホテル', (.2, .04, .8, .3), 'ffffff', 'g', True); c.t('鳴神', (.12, .34, .88, .68), 'ffffff', 'sh', True); c.line([(.12, .715), (.88, .715)], 'd8b566', 4); c.t('HOTEL', (.12, .74, .88, .79), 'd8b566', 't'); c.t('NARUKAMI', (.08, .8, .92, .845), 'd8b566', 't'); c.t('空室あり', (.12, .9, .88, .95), '8fe0a0'); c.light(1); reg('vertical', 14, 'v_hotel', c, '旅馆')
c = C(256, 1024, 'f2f4f5'); c.rect((0, 0, .08, 1), 'e87a1c'); c.t('貸会議室', (.24, .05, .86, .55), '26323a', 'g', True); c.t('ムササビ', (.32, .6, .78, .86), 'e87a1c', 'go', True); c.t('7F・8F', (.2, .9, .9, .955), '26323a'); c.light(1, dead=0); reg('vertical', 15, 'v_meeting', c, '出租会议室，灯管半坏')

# ---------- 横招牌 4:1 ----------
c = C(1024, 256); c.grad('e0408c', '3a2a9a', horiz=True); c.t('カラオケ', (.04, .12, .6, .88), 'fff36a', 'gh', out='4a0a4a', ow=6); c.t('ソラネコ', (.63, .16, .97, .55), 'ffffff', 'gho'); c.t('朝5時まで', (.63, .62, .97, .86), 'fff36a'); c.light(1, True); reg('horizontal', 0, 'h_karaoke', c, '卡拉OK 窗贴/横招牌')
c = C(1024, 256, '0f5a3c'); c.t('麻雀', (.03, .1, .33, .9), 'f7f3e0', 'sh'); c.t('天翔堂', (.37, .12, .72, .6), 'f7f3e0', 'sh'); c.t('初心者教室・貸卓', (.37, .68, .72, .88), 'e8d080'); [c.rect((.76 + j * .078, .2, .826 + j * .078, .8), 'fbf7ea', 10) for j in range(3)]; [c.t(s, (.768 + j * .078, .3, .818 + j * .078, .7), q, 'sh') for j, (s, q) in enumerate((('東', '1a1a1a'), ('發', '1a7a3a'), ('中', 'c01a12')))]; c.light(2, True); reg('horizontal', 1, 'h_mahjong', c, '麻将 窗贴')
c = C(1024, 256, 'ffffff'); c.rect((0, .74, 1, 1), '1c57b8'); c.t('英会話 ピコット', (.04, .1, .74, .66), '1c57b8', 'gh'); c.t('平日21時まで / オンライン可 / 駅から2分', (.04, .79, .9, .95), 'ffffff'); c.ell((.79, .06, .98, .68), 'e0561c'); c.t('初回', (.83, .14, .94, .34), 'ffffff'); c.t('無料', (.82, .37, .95, .6), 'ffffff'); c.light(2, True); reg('horizontal', 2, 'h_english', c, '英语会话 窗贴')
c = C(1024, 256, 'f4faf6'); c.circ(.1, .5, .3, '2f9e6a'); c.t('歯', (.055, .3, .145, .7), 'ffffff'); c.t('しろつめ歯科', (.21, .12, .97, .6), '1f6e4a', 'go'); c.t('一般・小児・矯正・ホワイトニング', (.21, .68, .97, .88), '2f9e6a'); c.light(2, True); reg('horizontal', 3, 'h_dental', c, '牙科 窗贴')
c = C(1024, 256, 'f3e6c8'); c.rect((0, 0, .2, 1), '6e8a3a'); c.t('整体', (.03, .12, .17, .88), 'fbf6e6', 'sh', True); c.t('ほぐし庵', (.24, .1, .7, .7), '4a3320', 'sh'); c.t('肩・腰・足つぼ', (.24, .76, .7, .92), '6e8a3a'); c.t('60分', (.74, .12, .97, .4), 'b03a1c'); c.t('3,980円', (.73, .46, .98, .88), 'b03a1c', 'gh'); c.light(2, True, warm=.5); reg('horizontal', 4, 'h_seitai', c, '整体按摩 窗贴')
c = C(1024, 256, 'ffe23a'); c.t('まんが喫茶', (.03, .1, .5, .62), 'd2281e', 'gh'); c.t('ヨムヨム亭', (.53, .1, .97, .62), '1a1a1a', 'gho'); c.rect((0, .7, 1, 1), 'd2281e'); c.t('24時間営業  シャワー  個室  フリードリンク', (.03, .76, .97, .94), 'ffffff'); c.light(2, True); reg('horizontal', 5, 'h_manga', c, '漫画咖啡 窗贴')
c = C(1024, 256, '2a2420'); c.t('LANTERN', (.05, .14, .6, .55), 'e8cf9a', 't', sp=.12); c.t('古着 ランタン通商', (.05, .66, .6, .88), 'e8cf9a'); c.circ(.8, .5, .38, None, 'e8cf9a', 5); c.t('灯', (.735, .26, .865, .74), 'e8cf9a', 's'); c.light(1, True, warm=.5); reg('horizontal', 6, 'h_vintage', c, '古着店')
c = C(1024, 256, '5a2d1a'); c.t('喫茶ミルテ', (.05, .12, .68, .72), 'f6e7c4', 's', sp=.06); c.t('COFFEE & 軽食', (.05, .78, .68, .92), 'e0b878', 't'); cup(c, .84, .58, .075); c.light(2, True, warm=.8); reg('horizontal', 7, 'h_kissa', c, '咖啡馆')
c = C(1024, 256, 'ffffff'); c.frame((.01, .04, .99, .96), 'd0231c', 8); c.t('テナント募集', (.05, .1, .95, .58), 'd0231c', 'gh'); c.t('TEL 03-5555-0142  みどり坂不動産', (.05, .66, .95, .88), '1a1a1a'); c.print(); reg('horizontal', 8, 'h_forrent', c, '招租，不发光')
c = C(1024, 256, '1a4fa0'); c.rect((.02, .08, .23, .92), 'ffffff', 16); c.t('P', (.07, .14, .18, .86), '1a4fa0', 'gh'); c.t('コインパーキング', (.26, .1, .97, .46), 'ffffff', 'gh'); c.t('20分 300円 夜間最大 800円', (.26, .56, .97, .86), 'ffe14a'); c.light(1, True); reg('horizontal', 9, 'h_parking', c, '停车场')
# 10：LED 目的地牌四条
c = C(1024, 256, '000000')
def led(c, r, s, q, sub=None, sc='30e060'):
    x0, y0, x1, y1 = map(int, c.b(r)); im = C(4, 4); im.w, im.h = (x1 - x0), (y1 - y0); im.im = Image.new('RGB', (im.w, im.h), (4, 4, 5)); im.d = ImageDraw.Draw(im.im)
    if sub: im.t(sub, (.02, .12, .2, .88), sc, 'g'); im.t(s, (.24, .1, .97, .9), q, 'g')
    else: im.t(s, (.03, .1, .97, .9), q, 'g')
    p = 6; a = im.im.resize((im.w // p, im.h // p), Image.BOX).resize((im.w, im.h), Image.NEAREST); A = np.asarray(a, np.float32); y, x = np.mgrid[0:im.h, 0:im.w]; dd = ((x % p - (p - 1) / 2) ** 2 + (y % p - (p - 1) / 2) ** 2) < (p * .46) ** 2; A = np.clip(A * 1.25, 0, 255) * dd[..., None] + 5; c.im.paste(Image.fromarray(np.clip(A, 0, 255).astype(np.uint8)), (x0, y0)); c.d = ImageDraw.Draw(c.im)
led(c, (0, 0, .75, .5), '霞ヶ原駅前', 'ffb020', '環07', 'ffb020'); led(c, (.75, 0, 1, .5), '回送', 'ffb020'); led(c, (0, .5, .5, 1), '各停 霞ヶ原', 'ffb020', None); led(c, (.5, .5, 1, 1), '月見台', 'ffb020', '急行', 'ff4030'); reg('horizontal', 10, 'h_led', c, '公交和电车目的地牌，四条拼一格', False)
# 11：车牌八块，另有四块在 h_vend 右半
WP, GP_, YP = ('f4f4f0', '1b6a3c'), ('1b6a3c', 'f4f4f0'), ('f2c81e', '151515')
PLATES = [(WP, '霞原 530', 'さ', '28-14'), (WP, '霞原 301', 'ね', '71-06'), (GP_, '霞原 500', 'か', '・3-52'), (YP, '霞原 581', 'り', '40-19'), (WP, '月見 500', 'ふ', '16-83'), (GP_, '霞原 300', 'え', '・・62'), (WP, '月見 400', 'も', '90-27'), (YP, '霞原 580', 'ぬ', '・7-35'),
          (GP_, '月見 500', 'お', '21-08'), (WP, '月見 330', 'の', '55-01'), (GP_, '霞原 200', 'か', '・・10'), (WP, '霞原 400', 'せ', '63-44'), (GP_, '霞原 500', 'き', '48-27')]
def plate(c, x, y, d):
    (bg, fg), a, b, n = d; c.rect((x + .004, y + .015, x + .246, y + .485), bg, 8); c.frame((x + .009, y + .03, x + .241, y + .47), fg, 2, 6); c.t(a, (x + .06, y + .055, x + .19, y + .17), fg, 'r'); c.t(b, (x + .018, y + .26, x + .05, y + .38), fg, 'r'); c.t(n, (x + .06, y + .2, x + .235, y + .44), fg, 'gh')
c = C(1024, 256, '333333'); [plate(c, (j % 4) * .25, (j // 4) * .5, PLATES[j]) for j in range(8)]
reg('horizontal', 11, 'h_plates', c, '车牌 4x2；8 到 11 号在 h_vend 右半', False)
# 12：路名牌、站名牌
c = C(1024, 256, '1a4fa0'); c.frame((.008, .03, .492, .47), 'ffffff', 3, 10); c.t('霞ヶ原駅前', (.03, .07, .47, .3), 'ffffff'); c.t('Kasumigahara Sta.', (.08, .33, .42, .43), 'ffffff', 'r')
c.rect((.5, 0, 1, .5), 'f4f4f2'); c.t('霞ヶ原', (.6, .04, .9, .24), '1a1a1a'); c.t('かすみがはら', (.65, .26, .85, .33), '1a1a1a', 'r'); c.rect((.5, .36, 1, .43), '3a8a5a'); c.t('月見台', (.52, .44, .6, .49), '1a1a1a'); c.t('東桜木', (.9, .44, .98, .49), '1a1a1a')
c.rect((0, .5, .5, 1), 'e8e4da'); c.t('霞ヶ原 二丁目 7', (.03, .6, .47, .9), '1a3a7a'); c.rect((.5, .5, 1, 1), '1b1b1d'); c.t('頭上注意  桁下 4.5m', (.52, .6, .98, .9), 'f2c81e', 'gh'); c.light(1, True, edge=.05); reg('horizontal', 12, 'h_street', c, '路名、站名、门牌、限高，四条拼一格', False)
# 13：出租车
c = C(1024, 256, '1d4a3a'); c.rect((0, 0, .5, 1), 'fff4d0', 26); c.t('ひばり', (.04, .12, .46, .62), '1d4a3a', 'gh'); c.t('TAXI', (.1, .68, .4, .9), 'c0391c', 'gh', sp=.1); c.t('ひばり交通', (.53, .08, .97, .42), 'f4ecd2', 'g'); led(c, (.53, .5, .75, .94), '空車', 'ff3020'); plate(c, .75, .5, PLATES[12]); reg('horizontal', 13, 'h_taxi', c, '出租车顶灯、门上字、空车牌', False)
c = C(1024, 256, '1f2a44'); c.t('麺処 くろがね丸', (.05, .18, .95, .82), 'f4efe2', 'sh'); c.print(.03); reg('horizontal', 14, 'h_noren', c, '暖帘，布，不发光')
c = C(1024, 256, 'f8f8f6'); c.rect((0, 0, .25, .5), '1c62c0'); c.t('つめた〜い', (.015, .08, .235, .42), 'ffffff', 'go'); c.rect((.25, 0, .5, .5), 'd0281e'); c.t('あったか〜い', (.265, .08, .485, .42), 'ffffff', 'go'); [c.t(s_, (.01 + j * .0825, .62, .0825 + j * .0825, .9), '1a1a1a', 'gh') for j, s_ in enumerate(('130', '160', '180', '120', '150', '200'))]; c.light(1, True); c.rect((.5, 0, 1, 1), '333333'); [plate(c, .5 + (j % 2) * .25, (j // 2) * .5, PLATES[8 + j]) for j in range(4)]; reg('horizontal', 15, 'h_vend', c, '左半贩卖机冷热条和价签，右半 8 到 11 号车牌', False)

# ---------- 方 1:1（袖看板单层箱） ----------
c = C(512, 512, '5a2d1a'); c.t('2F', (.05, .05, .24, .2), 'f0c878', 'gh'); c.t('喫茶', (.3, .06, .94, .32), 'f6e7c4', 's', sp=.1); c.t('ミルテ', (.08, .36, .62, .68), 'f6e7c4', 'sh'); cup(c, .78, .56, .13); c.t('モーニング 7:30〜', (.08, .78, .92, .92), 'f0c878'); c.light(2, warm=.7); reg('square', 0, 's_kissa', c, '袖看板单层：咖啡馆')
c = C(512, 512); c.grad('2a50c0', 'e0408c'); c.t('3F', (.05, .05, .25, .2), 'ffffff', 'gh'); c.t('カラオケ', (.05, .24, .95, .6), 'fff36a', 'gh', out='4a0a4a', ow=6); c.t('ソラネコ', (.16, .66, .84, .92), 'ffffff', 'gho'); c.light(2); reg('square', 1, 's_karaoke', c, '袖看板单层：卡拉OK')
c = C(512, 512, 'fbfcfa'); c.rect((0, 0, 1, .24), '2f9e6a'); c.t('5F', (.05, .05, .25, .19), 'ffffff', 'gh'); c.t('DENTAL', (.36, .06, .95, .18), 'ffffff'); c.t('しろつめ', (.08, .3, .92, .58), '1f6e4a', 'go'); c.t('歯科', (.22, .62, .78, .94), '1f6e4a', 'gh'); c.light(2, warm=.1); reg('square', 2, 's_dental', c, '袖看板单层：牙科')
c = C(512, 512, '0f5a3c'); c.t('4F', (.05, .05, .25, .2), 'f2d060', 'gh'); c.t('麻雀', (.1, .22, .9, .68), 'f7f3e0', 'sh'); c.t('天翔堂', (.2, .74, .8, .94), 'f2d060', 'sh'); c.light(2, dead=1); reg('square', 3, 's_mahjong', c, '袖看板单层：麻将')
c = C(512, 512, '1c57b8'); c.t('6F', (.05, .05, .25, .2), 'ffffff', 'gh'); c.t('英会話', (.3, .05, .95, .3), 'ffffff', 'gh'); c.rect((.06, .36, .94, .74), 'ffffff', 30); c.t('ピコット', (.12, .42, .88, .68), 'e0561c', 'gho'); c.t('初回無料', (.18, .79, .82, .94), 'ffe14a', 'gh'); c.light(2); reg('square', 4, 's_english', c, '袖看板单层：英语')
c = C(512, 512, '14100f'); c.t('B1', (.05, .05, .22, .18), 'c89a4a', 't'); c.ntext('Bar', (.18, .2, .82, .58), 'ff9a50', 't'); c.t('冬虫', (.36, .66, .64, .8), 'e8d8b8', 's', sp=.2); c.t('OPEN 19:00', (.3, .85, .7, .92), 'c89a4a', 't'); reg('square', 5, 's_bar', c, '袖看板单层：酒吧')
c = C(512, 512, 'f3e6c8'); c.rect((0, .76, 1, 1), '6e8a3a'); c.t('整体', (.06, .06, .5, .32), '6e8a3a', 'gh'); c.t('ほぐし庵', (.06, .38, .94, .7), '4a3320', 'sh'); c.t('7F 当日予約OK', (.1, .81, .9, .94), 'ffffff'); c.light(2, warm=.4); reg('square', 6, 's_seitai', c, '袖看板单层：整体')
c = C(512, 512, 'b3231c'); c.t('居酒屋', (.08, .05, .92, .3), 'fff2dc', 'sh'); c.t('よいどれ', (.08, .35, .66, .62), 'fff2dc', 'sh'); c.t('蛙', (.62, .4, .95, .8), 'ffd75a', 'sh'); c.t('2F  17時〜翌3時', (.08, .84, .92, .95), 'fff2dc'); c.light(2, warm=.3); reg('square', 7, 's_izakaya', c, '袖看板单层：居酒屋')
# 屋顶大广告：作者的招牌。黄底灯箱、黑色粗字、下面一条黑带；三道拼缝、边框、雨水冲出来的锈痕和灰，和别的灯箱一样旧。随机数用自己的，不动 NR，别的格子才不变
c = C(1024, 512, 'f6bd1c'); c.grad('fac828', 'eeb014'); c.rect((0, .74, 1, 1), '17130f'); c.rect((0, .725, 1, .74), 'fff3d2')
c.t('YOLOW92', (.055, .15, .945, .65), '17130f', 'gh', sp=.03, fit=1.5); c.t('Ayubihs Magic', (.06, .79, .5, .92), 'fff3d2', 'g', al='l', sp=.04); c.t('魔法、はじめました。', (.56, .79, .94, .92), 'fac828', 'gh', al='r')
c.frame((.004, .008, .996, .992), '2a241c', 7); c.light(4, edge=.2)
def grime(c, seed, seams=()):
    """灯箱面的旧：上沿往下淌的锈水、贴边的灰、面板拼缝和螺钉"""
    r = random.Random(seed); w, h = c.im.size; M = Image.new('L', (w, h)); d = ImageDraw.Draw(M)
    for _ in range(46): x = r.random() * w; q = r.uniform(.05, .34) * h; a = r.uniform(25, 95); [d.line([(x, h * .012 + q * j / 24), (x, h * .012 + q * (j + 1) / 24)], int(a * (1 - j / 24)), r.choice((2, 3, 5))) for j in range(24)]
    k = np.asarray(M.filter(ImageFilter.GaussianBlur(1.6)), np.float32)[..., None] / 255; a = np.asarray(c.im, np.float32); a = a * (1 - k) + np.array([92, 58, 30], np.float32) * k
    y, x = np.mgrid[0:h, 0:w].astype(np.float32); e = np.minimum(np.minimum(x, w - x), np.minimum(y, h - y)) / h; a *= (1 - .3 * np.exp(-e / .03))[..., None]; c.im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)); c.d = ImageDraw.Draw(c.im)
    for u in seams: c.d.line([(u * w, 0), (u * w, h)], (70, 54, 26), 3); c.d.line([(u * w + 3, 0), (u * w + 3, h)], (255, 226, 140), 1); [c.circ(u + o, v, .006, '4a3c22') for o in (-.007, .008) for v in (.03, .35, .68, .97)]
grime(c, 92, (.25, .5, .75))
sheets[('square', 8)] = c.im.crop((0, 0, 1024, 1024)); sheets[('square', 9)] = c.im.crop((1024, 0, 2048, 1024)); cells[('square', 8)] = ('s_bill_l', '屋顶大广告 YOLOW92 左半，和 s_bill_r 拼成 2:1', False); cells[('square', 9)] = ('s_bill_r', '屋顶大广告右半', False)
c = C(512, 512, '26282b')
for x0, nm, T in ((0, 'くろがねビル', (('6F', '英会話 ピコット', '1c57b8'), ('5F', 'しろつめ歯科', '2f9e6a'), ('4F', '麻雀 天翔堂', '0f5a3c'), ('3F', 'カラオケ ソラネコ', 'd0307c'), ('2F', '喫茶 ミルテ', '5a2d1a'), ('1F', '麺処 くろがね丸', 'a81f18'))), (.5, 'ヨルビル', (('6F', '貸会議室 ムササビ', 'e87a1c'), ('5F', 'まんが ヨムヨム亭', 'd2281e'), ('4F', '古着 ランタン', '2a2420'), ('3F', '整体 ほぐし庵', '6e8a3a'), ('2F', 'よいどれ蛙', 'b3231c'), ('1F', 'ヨルマート', '1f8a84')))):
    c.t(nm, (x0 + .06, .03, x0 + .44, .105), 'f0f0ee')
    for j, (f, n, q) in enumerate(T): y = .135 + j * .14; c.rect((x0 + .02, y, x0 + .48, y + .128), 'f6f6f2'); c.rect((x0 + .02, y, x0 + .115, y + .128), q); c.t(f, (x0 + .03, y + .03, x0 + .105, y + .098), 'ffffff'); c.t(n, (x0 + .13, y + .022, x0 + .47, y + .106), '1f1f1f', 'g', al='l')
c.light(2, edge=.06); reg('square', 10, 's_directory', c, '楼层导览牌')
c = C(512, 512, '1a4fa0'); c.t('P', (.1, .06, .52, .64), 'ffffff', 'gh'); c.t('24h', (.56, .2, .95, .5), 'ffe14a', 'gi'); c.rect((0, .7, 1, 1), 'ffffff'); c.t('満車', (.08, .75, .42, .95), 'd0231c', 'gh'); c.t('最大800円', (.48, .77, .96, .93), '1a4fa0'); c.light(2); reg('square', 11, 's_parking', c, '停车场方牌')
c = C(512, 512, '2f7a4a'); c.t('公衆電話', (.05, .06, .95, .26), 'ffffff', 'gh'); c.rect((0, .32, 1, .62), 'f4f4f0'); c.t('TELEPHONE', (.06, .38, .94, .56), '2f7a4a'); c.rect((0, .62, 1, 1), 'c8ccc8'); c.rect((.05, .67, .47, .95), 'f2c81e'); c.t('危険', (.08, .7, .44, .82), '151515', 'gh'); c.t('高電圧', (.08, .84, .44, .93), 'c01a12'); c.rect((.53, .67, .95, .95), 'ffffff'); c.t('霞原 12-7', (.56, .7, .92, .79), '151515'); c.t('東部配電', (.56, .83, .92, .92), '1a4fa0'); c.light(1, True, edge=.05); reg('square', 12, 's_utility', c, '电话亭条、高压警告、电杆号牌', False)
c = C(512, 512, 'c9ccce'); c.circ(.5, .5, .49, '1d6a4a'); c.circ(.5, .5, .455, 'f6f4ea'); c.rect((.045, .36, .955, .64), '1d6a4a'); c.t('霞ヶ原駅前', (.09, .42, .91, .58), 'ffffff', 'gh'); c.t('ひばりバス', (.25, .17, .75, .3), '1d6a4a'); c.t('環07', (.33, .69, .67, .84), 'b5342a', 'gh'); c.light(1, edge=.05); reg('square', 13, 's_busstop', c, '公交站圆牌', False)
c = C(512, 512, 'b9bcbd')  # 交通标志四格
c.circ(.25, .25, .235, 'ffffff'); c.circ(.25, .25, .225, 'c8201a'); c.circ(.25, .25, .175, '1c4ea0'); c.line([(.13, .13), (.37, .37)], 'c8201a', 26)
c.circ(.75, .25, .235, 'ffffff'); c.circ(.75, .25, .225, 'c8201a'); c.circ(.75, .25, .175, 'ffffff'); c.t('30', (.64, .16, .86, .34), '1c4ea0', 'gh')
c.rect((.02, .55, .48, .95), '1c4ea0', 14); c.poly([(.06, .69), (.3, .69), (.3, .61), (.45, .75), (.3, .89), (.3, .81), (.06, .81)], 'ffffff')
c.poly([(.52, .54), (.98, .54), (.75, .97)], 'ffffff'); c.poly([(.545, .555), (.955, .555), (.75, .94)], 'c8201a'); c.t('止まれ', (.63, .6, .87, .7), 'ffffff', 'gh'); reg('square', 14, 's_roadsigns', c, '交通标志 2x2：禁停、限速、单行、停让', False)
c = C(512, 512, '101216')  # 信号灯镜片
def lens(cx, cy, q, off=False):
    x0, y0, x1, y1 = [int(v) for v in c.b((cx - .12, cy - .12, cx + .12, cy + .12))]; w = x1 - x0; y, x = np.mgrid[0:w, 0:w].astype(np.float32); x = (x + .5) / w * 2 - 1; y = (y + .5) / w * 2 - 1; r = np.hypot(x, y); p = 1 / 13; gx, gy = (x / p) % 2 - 1, ((y / p) % 2) - 1; dot = np.exp(-(gx ** 2 + gy ** 2) * 2.4); v = (.32 + .95 * dot) * (1 - .25 * r ** 2) * (r < .95); v = v * (.12 if off else 1); a = np.clip(np.array(col(q)) * v[..., None] + (dot * 70 * (r < .95) * (0 if off else 1))[..., None], 0, 255) + 6; c.im.paste(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)), (x0, y0)); c.d = ImageDraw.Draw(c.im)
for j, q in enumerate(('16d8b0', 'ffc020', 'ff2a18')): lens(.13 + j * .25, .13, q); lens(.13 + j * .25, .38, q, True)
def ped(x, y, q, walk, off):
    f = lambda v: tuple(int(k * (.12 if off else 1)) + 6 for k in col(v)); X = lambda u: (x + u * .22); Y = lambda v: (y + v * .22); c.rect((x, y, x + .22, y + .22), f(q) if not walk or True else '000000', 6); g = f('ffffff'); g = tuple(min(255, k) for k in g)
    c.circ(X(.5), Y(.2), .017, g)
    if walk: c.line([(X(.5), Y(.32)), (X(.48), Y(.58))], g, 13); c.line([(X(.48), Y(.56)), (X(.3), Y(.86))], g, 9); c.line([(X(.49), Y(.56)), (X(.68), Y(.72)), (X(.74), Y(.86))], g, 9); c.line([(X(.5), Y(.36)), (X(.3), Y(.52))], g, 7); c.line([(X(.5), Y(.36)), (X(.72), Y(.5))], g, 7)
    else: c.line([(X(.5), Y(.33)), (X(.5), Y(.6))], g, 19); c.line([(X(.44), Y(.58)), (X(.44), Y(.88))], g, 9); c.line([(X(.56), Y(.58)), (X(.56), Y(.88))], g, 9); c.line([(X(.34), Y(.34)), (X(.34), Y(.6))], g, 7); c.line([(X(.66), Y(.34)), (X(.66), Y(.6))], g, 7)
ped(.02, .52, '0f8f74', True, False); ped(.27, .52, 'c81e14', False, False); ped(.02, .76, '0f8f74', True, True); ped(.27, .76, 'c81e14', False, True)
c.rect((.52, .52, .98, .74), 'f2f2ee', 8); c.t('押ボタン式', (.55, .55, .95, .71), '1a4fa0'); c.rect((.52, .77, .98, .98), 'f2c81e', 6); [c.poly([(.52 + k * .115, .98), (.52 + k * .115 + .058, .98), (.52 + k * .115 + .115, .77), (.52 + k * .115 + .058, .77)], '151515') for k in range(4)]; reg('square', 15, 's_signal', c, '信号灯镜片（亮/灭）、行人灯、按钮牌、虎纹', False)

# ---------- 长横 8:1（一层门头） ----------
c = C(2048, 256, '1a1210'); c.grad('241512', '0e0908'); c.t('麺処', (.02, .2, .1, .8), 'e8b04a', 's', True); c.t('くろがね丸', (.13, .1, .52, .9), 'fff6e6', 'sh', sp=.04); bowl(c, .66, .5, .058); c.t('黒醤油', (.75, .14, .86, .46), 'e8b04a', 's'); c.t('自家製太麺', (.75, .56, .9, .84), 'fff6e6', 's'); c.t('営業中', (.92, .2, .985, .8), 'ff5a3a', 'g'); c.light(1, True, edge=.15); reg('fascia', 0, 'f_ramen', c, '一层门头：拉面')
c = C(2048, 256, 'ffffff'); c.rect((0, 0, 1, .16), 'd0231c'); c.rect((0, .84, 1, 1), '14713c'); c.t('ミズナラ薬局', (.04, .22, .5, .78), '14713c', 'gh'); c.t('くすり・化粧品・日用品', (.54, .26, .8, .5), '333333'); c.t('毎日ポイント2倍', (.54, .56, .8, .76), 'd0231c'); c.circ(.9, .5, .3, 'd0231c'); c.t('薬', (.88, .3, .92, .7), 'ffffff', 'gh'); c.light(1, True); reg('fascia', 1, 'f_drug', c, '一层门头：药妆')
c = C(2048, 256, 'fbfbf8'); c.rect((0, .06, 1, .26), 'e8761c'); c.rect((0, .3, 1, .38), '1d6a6a'); c.rect((0, .8, 1, .94), '1d6a6a'); c.t('ヨルマート', (.03, .42, .3, .77), '1d6a6a', 'gho'); c.t('YORU MART', (.34, .45, .56, .73), 'e8761c', 'gi'); c.t('24時間 / ATM / 宅配便 / お酒', (.62, .47, .97, .7), '444444'); c.light(1, True, edge=.15); reg('fascia', 2, 'f_conbini', c, '一层门头：便利店')
c = C(2048, 256, '20242a'); c.t('純喫茶 ミルテ', (.03, .16, .4, .84), 'f2dcae', 's', sp=.05); c.t('Café Myrte', (.45, .22, .64, .78), 'e8c88a', 'ti'); [c.circ(.7 + k * .035, .5, .05, 'ffcf80') for k in range(8)]; c.light(1, True, warm=.6, edge=.1); reg('fascia', 3, 'f_kissa', c, '一层门头：咖啡馆')

# ---------- 海报 1:2 ----------
def packs(i, name, cols, rows, L_, use):
    """商品包装小图：饮料标签 3x5（绕瓶身半圈一张），药妆盒面 2x7"""
    c = C(256, 512, 'ffffff'); w, h = 1 / cols, 1 / rows
    for j, (bg, fg, ac, a, b) in enumerate(L_):
        x, y = (j % cols) * w, (j // cols) * h; R = lambda u0, v0, u1, v1: (x + w * u0, y + h * v0, x + w * u1, y + h * v1); c.rect(R(0, 0, 1, 1), bg); st = j % 4
        if st == 0: c.rect(R(0, 0, 1, .20), ac); c.rect(R(0, .84, 1, 1), ac)
        elif st == 1: c.ell(R(.12, .06, .88, .94), ac)
        elif st == 2: c.poly([(x, y + h), (x + w, y + h * .62), (x + w, y + h)], ac); c.rect(R(0, 0, 1, .08), ac)
        else: c.rect(R(0, .30, 1, .72), ac)
        c.t(a, R(.08, .28 if st != 2 else .16, .92, .62 if st != 2 else .52), fg, 'gh'); c.t(b, R(.14, .67 if st != 2 else .58, .86, .82 if st != 2 else .74), fg, 'g')
    c.light(1, edge=.02, dirt=.02); reg('poster', i, name, c, use, False)
packs(0, 'p_vend_a', 3, 5, [('f4faf6', '1f6e4a', 'bfe0c8', 'ソヨギ', '緑茶'), ('2a1a12', 'f0d8a8', '5a3420', 'キリノ', '微糖珈琲'), ('f7fbff', '1c57b8', '8cc4e8', '朝露', '天然水'), ('e8661c', 'ffffff', 'c84a10', 'みかん坂', '果汁30%'), ('f2e6c0', '6a4a1a', 'd8b868', '麦のおと', '麦茶'), ('101418', '9ae83a', '2a3a14', 'RAIKO', 'ENERGY'), ('ffffff', 'c8281e', 'f4c8c0', 'ヒバナ', '強炭酸'), ('3a1a5a', 'f0e0ff', '6a3a9a', 'ぶどう園', 'ソーダ'),
      ('1a3a24', 'e8f0d0', '2e6a3c', '濃茶', '玉露入り'), ('6a3a1a', 'fff0d8', '8a5228', 'ココア', 'ホット'), ('f8f8f4', '2a4c8c', 'c8d8f0', '白桃', 'ウォーター'), ('c01a1a', 'ffffff', '8a1010', 'トマト', '食塩無添加'), ('d8b020', '1a1a1a', 'f0d468', 'レモン堂', 'C 1000'), ('0a4a8a', 'ffffff', '1a7ac0', 'スポルト', 'イオン飲料'), ('e8e0d0', '4a2a1a', 'c8a878', '紅茶館', 'ミルクティー')], '饮料标签 3x5')
packs(1, 'p_vend_b', 2, 7, [('ffffff', '1c57b8', 'bcd4f4', 'ズキナオン', '頭痛・生理痛 24錠'), ('fff4e0', 'c04a10', 'f4c890', 'ハラマル', '胃腸薬 30包'), ('ffe23a', 'c01a1a', 'ffffff', 'ビタC', '2000mg 60粒'), ('e8f4fb', '14508a', '8cc4e8', 'シロナル', '衣料用洗剤'), ('2a1a34', 'f0d8f8', '6a3a7a', 'ナギサ', 'シャンプー'), ('eefaf0', '14713c', 'a8dcb8', 'ヒトミズ', '目薬 15ml'), ('f8f8f8', '3a3a3a', 'd8dce0', 'マスク', 'ふつう 50枚'), ('c8281e', 'ffffff', 'e85a3a', 'ポカ助', '貼るカイロ 10個'),
      ('ffffff', '1f8a84', 'b8e4e0', 'シロガ', '薬用歯みがき'), ('f4d8c0', '8a3a1a', 'e8b090', 'ハルタン', '絆創膏 M'), ('1a4a2a', 'f4f8e0', '3a7a4a', 'のどか飴', 'カリン'), ('ffd8e4', 'b02a5a', 'ffffff', 'ふわり', 'ティッシュ 5箱'), ('ffffff', '0a5a9a', 'c0e0f4', 'ヒヤット', '冷感湿布'), ('1a1a1c', 'e8c050', '4a3a14', '黒の泉', '栄養ドリンク')], '药妆盒面 2x7')
c = C(256, 512, '1a1210'); c.t('お品書き', (.12, .03, .88, .12), 'e8b04a', 's'); [(c.t(a, (.08, .16 + j * .098, .64, .22 + j * .098), 'fff6e6', 's', al='l'), c.t(b, (.7, .165 + j * .098, .93, .215 + j * .098), 'e8b04a', 'g', al='r')) for j, (a, b) in enumerate((('黒醤油らーめん', '880'), ('味玉らーめん', '1,000'), ('叉焼めん', '1,180'), ('つけめん', '950'), ('辛味噌', '980'), ('焼き餃子', '420'), ('炒飯', '650'), ('生ビール', '550')))]; c.print(.02); reg('poster', 2, 'p_menu', c, '拉面菜单')
c = C(256, 512, '101830'); c.grad('0a1024', 'e0502a', (0, 0, 1, .75)); c.circ(.5, .5, .3, 'ffd890'); [c.poly([(x, .75), (x + .12, .75 - h), (x + .24, .75)], '0a0c18') for x, h in ((-.05, .16), (.1, .26), (.28, .18), (.42, .3), (.6, .2), (.78, .24))]; c.rect((0, .74, 1, 1), '0a0c18'); c.t('夜の底まで', (.08, .05, .92, .17), 'ffffff', 'sh'); c.t('TO THE BOTTOM OF NIGHT', (.1, .19, .9, .215), 'ffffff', 't'); c.t('2027.1.23 公開', (.15, .84, .85, .9), 'ffd890'); c.print(.04); reg('poster', 3, 'p_movie', c, '虚构电影海报')
c = C(256, 512, 'f2e8d8'); [c.circ(.5 + .3 * math.cos(k * 2.4) * k / 14, .4 + .15 * math.sin(k * 2.4) * k / 14, .05 + .012 * k, q) for k, q in enumerate(['d2482a', '1d5a6a', 'e8b04a', '26323a'] * 4)]; c.t('LIVE', (.1, .68, .9, .82), '26323a', 'gh'); c.t('湿った太鼓 / 夕凪レコード', (.08, .85, .92, .885), '26323a'); c.t('12.29 開場 18:30', (.2, .91, .8, .945), 'd2482a'); c.print(); reg('poster', 4, 'p_live', c, '演出海报')
c = C(256, 512, 'ffe23a'); c.t('急募', (.1, .04, .9, .26), 'd2281e', 'gh'); c.rect((.06, .3, .94, .58), 'ffffff', 10); c.t('時給1,350円〜', (.1, .33, .9, .43), '1a1a1a', 'gh'); c.t('ホール・キッチン', (.12, .46, .88, .53), '1a1a1a'); c.t('週2日からOK', (.1, .62, .9, .7), 'd2281e'); c.t('03-5555-0177', (.08, .78, .92, .87), '1a1a1a', 'gh'); c.print(); reg('poster', 5, 'p_job', c, '招聘')
c = C(256, 512, 'ffffff'); c.rect((0, 0, 1, .07), '1c8a5a'); c.t('賃貸 みどり坂不動産', (.05, .015, .95, .055), 'ffffff')
for j in range(3):
    y = .09 + j * .3; c.frame((.04, y, .96, y + .28), '888888', 1); x0, x1 = .08, .5; c.frame((x0, y + .03, x1, y + .25), '222222', 3); c.line([(x0 + .2, y + .03), (x0 + .2, y + .14), (x1, y + .14)], '222222', 3); c.t(('1K', '1LDK', 'ワンルーム')[j], (.56, y + .03, .92, y + .08), '1a1a1a'); c.t(('7.8万円', '14.2万円', '6.9万円')[j], (.54, y + .1, .94, y + .17), 'd0231c', 'gh'); c.t('駅歩%d分' % (4 + 3 * j), (.58, y + .19, .9, y + .235), '444444')
c.print(.05); reg('poster', 6, 'p_estate', c, '房产中介贴单')
c = C(256, 512, 'e4dad0'); c.grad('efe6dc', 'cdbfb2')
for k in range(46): u = k / 45; c.line([(.5 + (u - .5) * (.25 + 1.1 * t) + .16 * math.sin(t * 4.2 + u * 1.7) * (1 - .3 * t), .02 + .64 * t) for t in [q / 24 for q in range(25)]], ('3a2a24', '5a4036', '7a5a48', '9a7458')[k % 4], 1.6 + 1.3 * math.sin(k * 1.9) ** 2)
c.t('hair ナギサ号', (.1, .7, .9, .78), '3a2a24', 't'); c.t('冬の新色 はじめました', (.12, .82, .88, .86), '3a2a24', 'r'); c.t('4F', (.4, .89, .6, .95), 'b0584a', 't'); c.light(1, edge=.1); reg('poster', 7, 'p_hair', c, '美发灯箱')
c = C(256, 512, 'e8d6ac'); [c.t(s, (.8 - j * .15, .05, .92 - j * .15, .1 + len(s) * .095), '1a1410' if j % 3 else 'a81f18', 's', True) for j, s in enumerate(('刺身盛合せ', 'もつ煮込み', '串焼き五本', '出し巻玉子', '揚げ出し豆腐', '熱燗二合'))]; c.t('よいどれ蛙', (.1, .82, .9, .94), 'a81f18', 'sh'); c.print(.03); reg('poster', 8, 'p_izakaya', c, '居酒屋手写菜单')
c = C(256, 512); c.grad('a8dcf0', 'ffffff'); c.poly([(0, .62), (.3, .3), (.42, .42), (.62, .2), (1, .56), (1, .8), (0, .8)], '4a7a9a'); c.poly([(.52, .31), (.62, .2), (.74, .32), (.66, .3), (.6, .36)], 'ffffff'); c.rect((0, .68, 1, 1), '2a6a4a'); c.t('峠の駅へ。', (.1, .05, .9, .15), '14304a', 's'); c.t('冬のフリーきっぷ', (.1, .74, .9, .82), 'ffffff'); c.t('大人 3,600円', (.2, .86, .8, .93), 'ffe23a'); c.print(.04); reg('poster', 9, 'p_travel', c, '铁路旅行海报')
c = C(256, 512, '2a1a6a'); c.grad('e0408c', '2a1a6a'); c.t('料金表', (.2, .03, .8, .13), 'fff36a', 'gh'); [(c.rect((.06, .17 + j * .15, .94, .3 + j * .15), 'ffffff', 10), c.t(a, (.1, .19 + j * .15, .5, .28 + j * .15), '2a1a6a'), c.t(b, (.54, .185 + j * .15, .9, .285 + j * .15), 'd0231c', 'gh')) for j, (a, b) in enumerate((('昼30分', '99円'), ('夜30分', '390円'), ('深夜', '1,980円'), ('学生割', '-20%')))]; c.t('ワンドリンク制', (.12, .8, .88, .86), 'ffffff'); c.t('3F', (.35, .88, .65, .97), 'fff36a', 'gh'); c.light(1); reg('poster', 10, 'p_karaoke', c, '卡拉OK 价目灯箱')
c = C(256, 512, 'eef0ea'); c.rect((0, 0, 1, .08), '1a4fa0'); c.t('周辺案内図', (.15, .015, .85, .065), 'ffffff'); rr = random.Random(4); [c.rect((x + .02, y + .012, x + .02 + rr.uniform(.1, .2), y + .012 + rr.uniform(.05, .09)), rr.choice(['d8d2c4', 'e4c8b0', 'c8d8c0', 'd0d4dc'])) for x in (0, .25, .5, .75) for y in (.1, .22, .34, .46, .58, .7)]; c.line([(.24, .08), (.24, .84)], 'ffffff', 12); c.line([(0, .45), (1, .45)], 'ffffff', 14); c.line([(0, .74), (1, .3)], '7a7a7a', 5); c.circ(.24, .45, .05, 'd0231c'); c.t('現在地', (.3, .4, .52, .44), 'd0231c'); c.t('霞ヶ原駅 →', (.3, .9, .9, .95), '1a4fa0'); c.print(.02); reg('poster', 11, 'p_map', c, '周边地图')
c = C(256, 512, 'ffffff'); c.rect((0, 0, 1, .12), '1d6a4a'); c.t('霞ヶ原駅前', (.08, .02, .92, .07), 'ffffff'); c.t('環07 月見台ゆき', (.15, .078, .85, .11), 'ffffff')
for j in range(15):
    y = .14 + j * .046; c.rect((.03, y, .15, y + .04), 'd0e4d8'); c.t(str(6 + j), (.05, y + .008, .13, y + .034), '1d6a4a'); [c.t('%02d' % rr.randrange(60), (.18 + k * .1, y + .01, .25 + k * .1, y + .032), '222222', 'r') for k in range(3 + (j % 7 < 4) * 4)]
c.rect((0, .845, 1, 1), 'fbfbf8'); c.rect((0, .845, 1, .878), 'c01a1a'); c.t('取集時刻', (.3, .849, .7, .875), 'ffffff')  # 下面一条是邮筒的收信时间
for j, (a, b, d) in enumerate((('平日', '9:20  13:40  17:30', '手紙・はがき'), ('土曜', '9:20  15:10', '霞原局'), ('休日', '10:30', '〒 000-0127'))): y = .885 + j * .037; c.t(a, (.04, y, .17, y + .03), 'c01a1a'); c.t(b, (.20, y, .66, y + .03), '222222', 'r', al='l'); c.t(d, (.68, y + .004, .97, y + .027), '555555', 'r')
c.print(.02); reg('poster', 12, 'p_timetable', c, '上面公交时刻表，最下 15% 是邮筒收信时间', False)
c = C(256, 512, 'c8cccc'); c.rect((0, 0, 1, .5), '2a62a8'); c.t('ビン・カン', (.08, .06, .92, .18), 'ffffff'); c.circ(.3, .34, .14, '101418'); c.circ(.7, .34, .14, '101418'); c.rect((0, .5, 1, 1), 'e8e8e4'); c.rect((.05, .54, .95, .74), 'c0281e', 8); c.t('ゴミを捨てないで', (.1, .59, .9, .69), 'ffffff'); c.t('防犯カメラ作動中', (.06, .8, .94, .92), 'c01a12', 'gh'); c.print(.04); reg('poster', 13, 'p_recycle', c, '回收箱面、告示', False)
c = C(256, 512); c.grad('f8c848', 'e87a1c'); c.poly([(.24, .3), (.76, .3), (.7, .84), (.3, .84)], 'fff2c0'); c.poly([(.26, .4), (.74, .4), (.695, .82), (.305, .82)], 'f0a020'); [c.circ(rr.uniform(.34, .66), rr.uniform(.44, .8), .012, 'fff6d8') for _ in range(40)]; [c.poly([(x, y), (x + .13, y - .012), (x + .15, y + .06), (x + .02, y + .07)], 'fffdf0') for x, y in ((.32, .42), (.5, .45), (.4, .52))]; c.t('ハイボール', (.07, .05, .93, .15), 'ffffff', 'gh', out='a83a0c', ow=4); c.t('何杯でも290円', (.08, .88, .92, .95), 'a81f18', 'gh'); c.light(1); reg('poster', 14, 'p_highball', c, '酒水灯箱')
c = C(256, 512, 'f6f3ec'); c.rect((0, 0, 1, .18), 'a81f18'); c.t('営業中', (.1, .035, .9, .15), 'ffffff', 'sh'); bowl(c, .5, .36, .42); c.t('黒醤油', (.1, .55, .9, .66), '1a1210', 'sh'); c.t('880円', (.15, .69, .85, .8), 'a81f18', 'gh'); c.t('替え玉 120円', (.15, .86, .85, .92), '1a1210'); c.light(1); reg('poster', 15, 'p_stand', c, '落地招牌面')

lay = json.load(open(os.path.join(HERE, '../../public/assets/mat/layers.json'))); src = lay[27]['cells']; A = Image.new('RGB', (SZ, SZ), (128, 128, 128)); meta = []; cnt = {}
for q in src:
    i = cnt.get(q['kind'], 0); cnt[q['kind']] = i + 1; im = sheets.get((q['kind'], i))
    if im is None: print('空格', q['kind'], i); continue
    x0, y0, x1, y1 = [round(q[k] * SZ) for k in ('u0', 'v0', 'u1', 'v1')]; w, h = x1 - x0, y1 - y0; im = im.resize((w, h), Image.LANCZOS); A.paste(im, (x0, y0))
    e = .5 * 4 / SZ; name, use, city = cells[(q['kind'], i)]; meta.append(dict(id=q['id'], name=name, kind=q['kind'], use=use, city=city, uv=[round(v, 6) for v in (q['u0'] + e, q['v0'] + e, q['u1'] - e, q['v1'] - e)]))
os.makedirs(OUT, exist_ok=True); A.save(f'{OUT}/signage.png', optimize=False, compress_level=9); A.save(f'{OUT}/signage.avif', quality=82, speed=4)
json.dump(dict(note='uv = [左, 上, 右, 下]，v 向下。city=true 的可以给大楼随便挑；false 的是拼格，只给指定物件用', size=SZ, cells=meta), open(f'{OUT}/signage.json', 'w'), ensure_ascii=False, indent=0)

# ---------- 大屏 2x4，每格 2048x1024 按 16:9 内容压进 2:1 格 ----------
def noise2(w, h, oct=5, seed=0):
    r = np.random.default_rng(seed); o = np.zeros((h, w), np.float32); a = 1.
    for k in range(oct): g = r.random((3 * 2 ** k + 1, 5 * 2 ** k + 1)) * 255; o += a * np.asarray(Image.fromarray(g.astype(np.uint8)).resize((w, h), Image.BICUBIC), np.float32) / 255; a *= .5
    return o / 1.94
SW, SH = 1024, 1024; F = []
def frame(): c = C(SW // SS, SH // SS); c.w, c.h = SW, SH; c.im = Image.new('RGB', (SW, SH)); c.d = ImageDraw.Draw(c.im); return c
W2, H2 = 1024, 512
def scr(fn): c = C(W2, H2, '000000'); fn(c); F.append(c.im.resize((W2, H2), Image.LANCZOS)); return c
def arr(c, a): c.im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)); c.d = ImageDraw.Draw(c.im)
def s_drink(c):
    h, w = c.h, c.w; y, x = np.mgrid[0:h, 0:w].astype(np.float32); x /= w; y /= h; n = noise2(w, h, 5, 1); a = np.stack([8 + 30 * n, 60 + 120 * n * (1 - y), 90 + 150 * (1 - y) * n], -1); arr(c, a)
    r = random.Random(2)
    for i in range(150): q = r.random() ** 3 * .03 + .002; px, py = r.random(), r.random(); c.circ(px, py, q, '8fd8e8'); c.circ(px - q * .15, py - q * .3, q * .7, '1a6a80')
    c.rect((.66, .1, .84, .95), 'e4ecee', 40); c.rect((.67, .1, .72, .95), 'ffffff', 30); c.rect((.66, .3, .84, .78), '12706a'); c.t('しずく茶', (.71, .33, .79, .75), 'ffffff', 's', True); c.t('ひと口で、雨上がり。', (.05, .3, .6, .48), 'ffffff', 's'); c.t('しずく茶 冬の新茶', (.05, .56, .42, .66), 'bfeee0', 'g')
def s_news(c):
    a = noise2(c.w, c.h, 6, 4); arr(c, np.stack([20 + 60 * a, 36 + 70 * a, 60 + 110 * a], -1)); c.rect((0, 0, 1, .16), '12264a'); c.t('霞ヶ原ビジョン ニュース', (.03, .03, .5, .13), 'ffffff'); c.t('17:42', (.8, .02, .97, .14), 'ffd860', 'gh'); c.rect((.05, .24, .6, .7), 'dfe6ec', 12)
    for j, (d, t, q) in enumerate((('今夜', '8°', '6a7a8a'), ('あす', '12°', 'f0a020'), ('あさって', '10°', 'f0a020'))): x = .08 + j * .175; c.t(d, (x, .28, x + .13, .35), '223'  and '222a3a'); c.circ(x + .065, .47, .06, q); c.t(t, (x, .57, x + .13, .67), 'c0301c' if j else '1c57b8', 'gh')
    c.t('雨はあがり', (.65, .28, .95, .42), 'ffffff', 'gh'); c.t('夜は冷え込み強まる', (.65, .48, .95, .58), 'cfe0f0'); c.rect((0, .8, 1, 1), 'b0231c'); c.t('環状線は一部区間で徐行運転 ／ 駅前広場の工事は1月末まで', (.03, .85, .97, .95), 'ffffff')
def s_perfume(c):
    y, x = np.mgrid[0:c.h, 0:c.w].astype(np.float32); x = x / c.w; y = y / c.h; n = noise2(c.w, c.h, 4, 9); w = np.sin((x * 5 + y * 3 + n * 6)) * .5 + .5; arr(c, np.stack([40 + 190 * w ** 2, 18 + 70 * w ** 3, 30 + 80 * w], -1)); c.rect((.12, .32, .36, .88), 'f4d8c8', 26); c.rect((.14, .36, .34, .85), 'c8705a', 18); c.rect((.2, .16, .28, .32), 'e8d0a0', 8); c.t('余韻', (.2, .52, .28, .7), 'fff0e0', 's', True); c.t('YOIN', (.46, .3, .92, .54), 'fff0e0', 't', sp=.25); c.t('eau de parfum', (.56, .62, .82, .7), 'fff0e0', 'ti')
def s_sneaker(c):
    c.grad('f2f2ee', 'd8d8d0'); r = random.Random(5); [c.poly([(k * .14 - .2, 1), (k * .14 - .12, 1), (k * .14 + .28, 0), (k * .14 + .2, 0)], 'e8421c' if k % 3 == 0 else 'e6e6de') for k in range(9)]; c.poly([(.3, .62), (.34, .4), (.44, .36), (.52, .46), (.72, .56), (.82, .62), (.82, .7), (.3, .7)], '1a1c20'); c.rect((.29, .69, .83, .77), 'ffffff', 14); [c.line([(.46 + j * .035, .47 + j * .022), (.5 + j * .035, .43 + j * .022)], 'ffffff', 5) for j in range(5)]; c.t('走れ、坂道。', (.05, .06, .6, .24), '1a1c20', 'gh'); c.t('ノボリ 03', (.62, .82, .96, .94), 'e8421c', 'gi')
def s_game(c):
    y, x = np.mgrid[0:c.h, 0:c.w].astype(np.float32); x = x / c.w * 2 - 1; y = y / c.h * 2 - 1; r = np.hypot(x * 1.6, y); th = np.arctan2(y, x * 1.6); v = (np.sin(th * 18 + r * 6) * .5 + .5) * np.exp(-r * .9); arr(c, np.stack([30 + 90 * v + 220 * np.exp(-r * 4), 10 + 200 * v * np.exp(-r), 60 + 190 * v], -1)); c.t('星屑キャラバン', (.08, .3, .92, .58), 'ffffff', 'gh', out='3a1a7a', ow=8); c.t('事前登録 受付中', (.3, .68, .7, .8), 'ffe860')
def s_movie(c):
    n = noise2(c.w, c.h, 6, 12); y = np.linspace(0, 1, c.h)[:, None]; arr(c, np.stack([14 + 210 * np.clip(y - .35, 0, 1) * n * 1.6, 16 + 90 * np.clip(y - .3, 0, 1) * n * 1.6, 34 + 40 * n], -1)); r = random.Random(8); x = 0
    while x < 1: w = r.uniform(.03, .09); h = r.uniform(.15, .45); c.rect((x, 1 - h, x + w, 1), '06070c'); [c.rect((x + .008 + .012 * i, 1 - h + .03 + .035 * j, x + .013 + .012 * i, 1 - h + .045 + .035 * j), 'f0b050') for i in range(int(w / .013)) for j in range(int(h / .04)) if r.random() < .25]; x += w
    c.t('夜の底まで', (.2, .18, .8, .46), 'ffffff', 's', sp=.12); c.t('1月23日 全国公開', (.36, .54, .64, .62), 'ffd890')
def s_abstract(c):
    y, x = np.mgrid[0:c.h, 0:c.w].astype(np.float32); x = x / c.w * 4; y = y / c.h * 2; n = noise2(c.w, c.h, 3, 21) * 3; a = sum(np.exp(-np.abs(np.sin(x * 1.3 + k * .5 + n) * .5 + 1 - y) * 14)[..., None] * np.array(q) for k, q in enumerate(((255, 120, 60), (60, 200, 255), (255, 220, 120), (200, 80, 255)))); arr(c, a + np.array([8, 10, 22])); c.t('YOLOW92', (.17, .30, .83, .62), 'ffffff', 'gh', sp=.06, out='0a0c18', ow=5); c.t('Ayubihs Magic', (.33, .69, .67, .80), 'ffe9b0', 'g', sp=.08); c.t('霞ヶ原ビジョン', (.40, .90, .60, .96), 'c8ccd8')
def s_food(c):
    c.grad('5a0f0a', '1a0806'); bowl(c, .7, .52, .24); c.t('冬季限定', (.05, .1, .26, .22), 'ffd860', 'gh'); c.t('辛味噌', (.05, .28, .44, .6), 'fff4e0', 'sh'); c.t('くろがね丸', (.05, .68, .3, .8), 'e8b04a', 's'); c.t('980円', (.34, .66, .46, .82), 'ff5a3a', 'gh')
for f in (s_drink, s_news, s_perfume, s_sneaker, s_game, s_movie, s_abstract, s_food): scr(f)
B = Image.new('RGB', (2048, 2048))
for i, im in enumerate(F): B.paste(im, ((i % 2) * 1024, (i // 2) * 512))
B.save(f'{OUT}/screen.png', compress_level=9); B.save(f'{OUT}/screen.avif', quality=85, speed=4)
json.dump(dict(note='2 列 x 4 行，每格是一条节目的静帧（内容按 2:1 画）；整屏 uv 0..1 先乘 (0.5,0.25) 再加格子偏移。建议每 6 到 10 秒换一格，换格时横推或淡入', cols=2, rows=4, aspect=2.0, names=['茶饮', '新闻天气', '香水', '球鞋', '手游', '电影', 'YOLOW92', '拉面']), open(f'{OUT}/screen.json', 'w'), ensure_ascii=False, indent=0)
print('图集完成', len(meta))
