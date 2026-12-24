"""杂居楼共用的零件：框架、墙板、窗、空调外机、楼梯、家具。尺寸单位米。"""
from kit import *

def hide_side(c, side, lo, hi, ax=1):
    """把某一侧面在 [lo,hi] 之外的部分标成贴合面"""
    for f in c.f:
        if f.tag == side:
            m = f.A[:, ax].mean()
            if m < lo or m > hi: f.hide = True
    return c

def drip(comps, x0, x1, y, ln, amt=.5):
    """窗台、支架下方的流水脏痕（写进脏污通道，烘焙时叠加）"""
    for c in comps:
        for f in c.f:
            if f.tag == '+z':
                for v in f.A:
                    if x0 - .02 < v[0] < x1 + .02 and v[1] <= y + 1e-6: v[9] += amt * max(0, 1 - (y - v[1]) / ln)
    return comps

def panel(w, h, t, op=None, ext=PLASTER, inn=IWALL, seed=.5, bev=.012, flat='+x -x', ends=None, dz=0.):
    """墙板：外面朝 +Z，左下角在原点，厚度向 -Z。op=(x0,x1,y0,y1) 开洞"""
    ends = ext if ends is None else ends; fc = {'+z': ext, '-z': inn, '+x': ends, '-x': ends, '+y': ROUGH, '-y': ROUGH}; o = (0, h, 0); z0, z1 = -t + dz, dz
    if not op:
        c = box(0, w, 0, h, z0, z1, ext, bev, fc, flat=flat, seed=seed, o=o); c.split('x', grid3(0, w, .4)).split('y', grid3(0, h, .3)); return [c]
    x0, x1, y0, y1 = op; r = {'+x': ROUGH, '-x': ROUGH, '+y': ROUGH, '-y': ROUGH}; out = []
    l = box(0, x0, 0, h, z0, z1, ext, bev, {**fc, '+x': ROUGH}, flat='+x -x', seed=seed, o=o).split('y', [y0, y1, .3, h - .3]); hide_side(l, '+x', y0, y1); out.append(l)
    q = box(x1, w, 0, h, z0, z1, ext, bev, {**fc, '-x': ROUGH}, flat='+x -x', seed=seed, o=o).split('y', [y0, y1, .3, h - .3]); hide_side(q, '-x', y0, y1); out.append(q)
    if y0 > 0: out.append(box(x0, x1, 0, y0, z0, z1, ext, bev, {**fc, **r}, hide='+x -x', flat='+y', seed=seed, o=o).split('y', [.3, y0 - .35]))
    if y1 < h: out.append(box(x0, x1, y1, h, z0, z1, ext, bev, {**fc, **r}, hide='+x -x', flat='-y', seed=seed, o=o).split('y', [h - .3]))
    return drip(out, x0 - .1, x1 + .1, y0, .9, .55)

def grid_bars(w, h, z, nx, ny, m=.08):
    b = [((x, m, z), (x, h - m, z)) for x in np.linspace(m * 1.6, w - m * 1.6, nx)]
    return b + [((m, y, z), (w - m, y, z)) for y in np.linspace(m * 1.6, h - m * 1.6, ny)]

def rcframe(A, col=.6, bw=.35, bd=.5, st=.16, xs=(), zs=(), f0=.15, h1=3.8, h=3.2, n=6, sx=(), sz=(), beam_tough=2.4):
    """钢筋混凝土框架的原型。返回各层楼面标高"""
    F = [f0, f0 + h1] + [f0 + h1 + h * (i + 1) for i in range(n - 1)]; e = col / 2; b = e - .06
    def column(name, H, tough):
        c = box(-e, e, 0, H, -e, e, CON, .025, {'+y': BROKEN, '-y': BROKEN}).split('y', [.25, H / 2, H - .55]); pts = [(-b, -b), (b, -b), (b, b), (-b, b), (0, -b), (0, b), (-b, 0), (b, 0)]
        A.proto(name, 'column', 'concrete', [c], tough, 'box', 5, [((x, .02, z), (x, H - .02, z)) for x, z in pts], [((x, H - .02, z), (x, H + .3, z)) for x, z in pts[:4]], bar_r=.0125, amp=.07)
    column('col_1f', h1 - st, 3.2); column('col', h - st, 3.)
    def beam(name, ln, ax):
        a, q = ln / 2, bw / 2; R = (lambda u, y, v: (u, y, v)) if ax == 'x' else (lambda u, y, v: (v, y, u)); lo, hi = R(-a, 0, -q), R(a, bd, q); en = ('+x', '-x') if ax == 'x' else ('+z', '-z')
        c = box(lo[0], hi[0], lo[1], hi[1], lo[2], hi[2], CON, .02, {en[0]: BROKEN, en[1]: BROKEN, '+y': ROUGH}, flat='+y').split(ax, grid3(-a, a, .5, False)); bars = [(R(-a + .02, y, v), R(a - .02, y, v)) for y in (.06, bd - .06) for v in (-q + .06, 0, q - .06)]
        A.proto(name, 'beam', 'concrete', [c], beam_tough, 'box', 4, bars, [(R(s_ * (a - .02), y, v), R(s_ * (a + .2), y, v)) for s_ in (-1, 1) for y, v in ((.06, -q + .06), (bd - .06, q - .06))], amp=.06)
    bx = {}; bz = {}
    for v in [xs[i + 1] - xs[i] for i in range(len(xs) - 1)] + [zs[i + 1] - zs[i] for i in range(len(zs) - 1)]: bx.setdefault(round(v - col, 3), 'beam' + str(len(bx) or ''))
    for l, nme in bx.items(): beam(nme, l, 'x')
    W, D = sx[1] - sx[0], sz[1] - sz[0]
    def slab(name, top, t, bot=CON, seed=.5, chunks=7, mass=None, ed=BROKEN):
        c = box(-W / 2, W / 2, -t, 0, -D / 2, D / 2, CON, .012, {'+y': top, '-y': bot, '+x': ed, '-x': ed, '+z': ed, '-z': ed}, flat='+x -x +z -z', seed=seed).split('x', [0]).split('z', [-D / 2 + .6, D / 2 - .6]); m = -t * .55
        bars = [((x, m, -D / 2 + .03), (x, m, D / 2 - .03)) for x in np.linspace(-W / 2 + .2, W / 2 - .2, 6)] + [((-W / 2 + .03, m, z), (W / 2 - .03, m, z)) for z in np.linspace(-D / 2 + .25, D / 2 - .25, 9)]
        A.proto(name, 'slab', 'concrete', [c], 1.7, 'box', chunks, bars, [((x, m, s_ * (D / 2 - .03)), (x, m, s_ * (D / 2 + .1))) for x in (-W / 2 + .4, W / 2 - .4) for s_ in (-1, 1)], amp=.04, bar_r=.008, cells=3)
    slab('slab', IFLOOR, st, seed=sd(2)); slab('slab_roof', ROOF, st); slab('slab_g', IFLOOR, .3, seed=sd(6), chunks=5, ed=CON)
    for k in range(len(sx) - 1):
        for j in range(len(sz) - 1): A.put('slab_g', ((sx[k] + sx[k + 1]) / 2, f0, (sz[j] + sz[j + 1]) / 2), anchored=True)
    for f in range(n):
        top = F[f + 1] - st
        for x in xs:
            for z in zs: A.put('col_1f' if f == 0 else 'col', (x, F[f], z), floor=f)
        for z in zs:
            for i in range(len(xs) - 1): A.put(bx[round(xs[i + 1] - xs[i] - col, 3)], ((xs[i] + xs[i + 1]) / 2, top - bd, z), floor=f)
        for x in xs:
            for i in range(len(zs) - 1): A.put(bx[round(zs[i + 1] - zs[i] - col, 3)], (x, top - bd, (zs[i] + zs[i + 1]) / 2), 90, floor=f)
        for k in range(len(sx) - 1):
            for j in range(len(sz) - 1): A.put('slab_roof' if f == n - 1 else 'slab', ((sx[k] + sx[k + 1]) / 2, F[f + 1], (sz[j] + sz[j + 1]) / 2), floor=f + 1)
    return F

def sash(w, h, d=.07, fr=.045, lay=PAINT, seed=.5, sill=.05, slide=True, mull=1, over=.02):
    """铝窗：外框加推拉扇，正面 +Z，左下角原点。返回 (框, 玻璃面)"""
    k = dict(lay=lay, seed=seed, bev=0); B = [box(0, w, 0, fr, -d, 0, **k), box(0, w, h - fr, h, -d, 0, **k), box(0, fr, fr, h - fr, -d, 0, flat='+y -y', **k), box(w - fr, w, fr, h - fr, -d, 0, flat='+y -y', **k)]
    if sill: B.append(box(-over, w + over, -.03 if over else 0, .012, -d, sill, **k))
    G = []; n = mull + 1; iw = (w - 2 * fr) / n; r = .034
    for i in range(n):
        x0, x1 = fr + i * iw - (.02 if i else 0), fr + (i + 1) * iw + (.02 if i < n - 1 else 0); z = -.018 - (.026 * (i % 2) if slide else 0); q = dict(lay=lay, seed=seed, bev=0)
        B += [box(x0, x0 + r, fr, h - fr, z - .022, z, **q), box(x1 - r, x1, fr, h - fr, z - .022, z, **q), box(x0 + r, x1 - r, fr, fr + r * 1.3, z - .022, z, hide='+x -x', **q), box(x0 + r, x1 - r, h - fr - r, h - fr, z - .022, z, hide='+x -x', **q)]
        G.append(card([(x0 + r, fr + r * 1.3, z - .011), (x1 - r, fr + r * 1.3, z - .011), (x1 - r, h - fr - r, z - .011), (x0 + r, h - fr - r, z - .011)], ROOM, seed=.3 + .4 * i))
    return B, G
def glass_body(G):
    for g in G: g.body = True
    return G

def acunit(seed=sd(6)):
    """空调外机，出风面朝 +Z，底面中心原点，带支架脚"""
    c = [box(-.41, .41, .06, .66, -.15, .15, PAINT, .018, seed=seed)]; cx, cy = -.1, .36
    c.append(lathe([(.245, 0), (.245, .012), (.232, .016)], (cx, cy, .15), 'z', 14, PAINT, seed)); c.append(lathe([(.232, .004, PLASTIC, 0, sd(2)), (.0, .004, PLASTIC, 0, sd(2))], (cx, cy, .15), 'z', 14, PLASTIC, sd(2)))
    for r in (.08, .165): c.append(lathe([(r + .008, 0), (r, .01), (r - .008, 0)], (cx, cy, .156), 'z', 10, PAINT, seed))
    for a in range(0, 180, 45): d = np.array([math.cos(math.radians(a)), math.sin(math.radians(a)), 0]) * .232; c.append(tube([np.array([cx, cy, .166]) - d, np.array([cx, cy, .166]) + d], .004, 3, PAINT, seed, ends=False))
    c += [box(.411, .45, .16, .42, -.1, .1, PLASTIC, .01, seed=sd(7))]
    c.append(tube([(.30, .08, -.10), (.34, -.1, -.17), (.33, -.9, -.18), (.35, -1.5, -.175)], .011, 4, PLASTIC, sd(7), ends=False))
    for y in (.1, .17): c.append(tube([(.43, y + .1, -.04), (.5, y + .06, -.06), (.52, y - .05, -.15)], .016, 4, PLASTIC, sd(0)))
    return c
def bracket(): return [box(x - .02, x + .02, .02, .06, -.2, .22, GALV, 0) for x in (-.3, .3)] + [prism([(.18, .02), (.22, .02), (-.18, -.34), (-.2, -.3)], 'x', x - .012, x + .012, GALV) for x in (-.3, .3)]

def duct(h, w=.38, seed=.5):
    q = w / 2; c = [box(-q, q, 0, h, .06, .06 + w, GALV, .008, seed=seed).split('y', [h * .25, h * .75])]
    for y in (.02, h * .5 + .02): c.append(box(-q - .025, q + .025, y, y + .04, .035, .085 + w, GALV, 0, seed=seed))
    c.append(box(-q - .06, q + .06, h * .25, h * .25 + .05, 0, .06, GALV, 0)); return c
def pipe(h, r=.055, seed=sd(7), lay=PLASTIC): return [cyl((0, 0, r + .05), (0, h, r + .05), r, 10, lay, seed=seed)] + [cyl((0, y, r + .05), (0, y + .03, r + .05), r + .008, 10, GALV) for y in (h * .2, h * .75)] + [box(-.02, .02, y, y + .03, 0, .06, GALV, 0) for y in (h * .2, h * .75)]

def flight(w=.68, rise=1.6, n=8, run=.26, lay=PAINT, seed=sd(5)):
    """钢楼梯一跑：从 z=0 向 -Z 升，左侧 x=0，外侧扶手在 x=w"""
    c = []; L_ = n * run; up = rise / n
    for i in range(n): y = up * (i + 1); c.append(box(.03, w - .03, y - .012, y, -run * (i + 1), -run * i + .02, lay, 0, seed=seed)); c.append(box(.03, w - .03, y - .05, y - .012, -run * i, -run * i + .02, lay, 0, seed=seed))
    for x in (0, w - .03):
        c.append(prism([(.05, -.02), (.05, .14 + up * .4), (-L_, rise + .06), (-L_, rise - .2)], 'x', x, x + .03, lay, seed))
    rl = lambda x, y0, r: tube([(x, y0 + up, .0), (x, y0 + rise + up * .2, -L_ + run * .2)], r, 4, lay, seed)
    for x in (.015, w - .015): c += [rl(x, .85, .019), rl(x, .45, .011)] + [tube([(x, up * (i + .5), -run * i - .05), (x, up * (i + .7) + .88, -run * i - .05)], .012, 3, lay, seed, ends=False) for i in (0, 2, 4, 6, 7)]
    return c
def landing(w, d, h, lay=PAINT, seed=sd(5), rail='z', posts=1):
    """平台：顶面 y=0，x 0..w，z -d..0。rail 里写要栏杆的边；四角立柱向下 h"""
    c = [box(0, w, -.012, 0, -d, 0, lay, 0, seed=seed).split('x', [w / 2])]
    for z in (-d, -.06): c.append(box(0, w, -.13, -.012, z, z + .06, lay, 0, seed=seed))
    for x in (0, w - .06): c.append(box(x, x + .06, -.13, -.012, -d + .06, -.06, lay, 0, seed=seed, hide='+z -z'))
    if posts: c += [box(w - .1, w, -h, -.13, z, z + .1, lay, .008, seed=seed) for z in (-d, -.1)]
    E_ = {'+x': [(w - .02, 0), (w - .02, -d)], '-z': [(0, -d + .02), (w, -d + .02)], '+z': [(0, -.02), (w, -.02)]}
    for k in rail.split():
        (x0, z0), (x1, z1) = E_[k]; n = 5
        for y, r in ((1.08, .021), (.72, .011), (.4, .011), (.1, .011)): c.append(tube([(x0, y, z0), (x1, y, z1)], r, 4, lay, seed))
        for i in range(n + 1): t = i / n; c.append(tube([(x0 + (x1 - x0) * t, 0, z0 + (z1 - z0) * t), (x0 + (x1 - x0) * t, 1.08, z0 + (z1 - z0) * t)], .014, 3, lay, seed, ends=False))
    return c

def signbox(w, h, t, face, em=1., lay=PAINT, seed=sd(7), ax='z', back=None, tr=.03, flick=False):
    """灯箱：中心原点。ax=z 正面 ±Z；ax=x 正面 ±X（袖看板）"""
    a, b, d = w / 2, h / 2, t / 2; s1, s2 = S(face, em), S(back or face, em)
    fs = dict(seed=.985 if flick else .5)  # 27 层种子大于 0.97 = 灯管接触不良，偶尔闪
    if ax == 'z': core = box(-a + tr, a - tr, -b + tr, b - tr, -d, d, BLANK, 0, {'+z': s1, '-z': s2}, **fs); m = lambda x0, x1, y0, y1: box(x0, x1, y0, y1, -d - .012, d + .012, lay, .006, seed=seed)
    else: core = box(-d, d, -b + tr, b - tr, -a + tr, a - tr, BLANK, 0, {'+x': s1, '-x': s2}, **fs); m = lambda x0, x1, y0, y1: box(-d - .012, d + .012, y0, y1, x0, x1, lay, .006, seed=seed)
    return [core, m(-a, a, b - tr, b), m(-a, a, -b, -b + tr), m(-a, -a + tr, -b + tr, b - tr), m(a - tr, a, -b + tr, b - tr)]

def film(w, h, face, em=.8, z=0): return card([(-w / 2, 0, z), (w / 2, 0, z), (w / 2, h, z), (-w / 2, h, z)], S(face, em))
def thin(w, h, t, faces, **k): return box(-w / 2, w / 2, 0, h, -t, 0, k.pop('lay', BLANK), 0, faces, **k)

def ceiling(w, d, lights=((-1.1, 0), (1.1, 0)), seed=.5):
    """吊顶板带日光灯盘。底面 y=0"""
    cx = .32; c = [box(-w / 2, w / 2, 0, .035, -d / 2 + cx, d / 2 - cx, ICEIL, 0, {'+y': GALV}, seed=seed).split('x', [0])] + [box(-w / 2 + cx, w / 2 - cx, 0, .035, s_ * (d / 2 - cx), s_ * d / 2, ICEIL, 0, {'+y': GALV}, seed=seed) for s_ in (-1, 1)]
    for x, z in lights: c.append(box(x - .15, x + .15, -.02, 0, z - .62, z + .62, PAINT, 0, {'-y': S(None, 1., BLANK, [0, 0, .3, 1.2])}, seed=sd(0)))
    return c
def label(r, em=0.):
    """从招牌图集里随机裁一小块当商品包装"""
    k = sorted(q for q in ATLAS if q[0] in 'sh' and q not in ('h_led', 's_signal', 's_roadsigns', 's_bill_l', 's_bill_r', 'h_plates', 's_directory')); n = k[int(r.integers(len(k)))]; w = r.uniform(.35, .6); h = r.uniform(.5, .9); x, y = r.uniform(0, 1 - w), r.uniform(0, 1 - h); return sub(n, x, y, x + w, y + h, em)
def furniture(A, use):
    pr = lambda n, *a, **k: A.proto(n, *a, **k) if n in use else None
    W, M, P = sd(4), sd(2), sd(0)
    def table(x, z, w=.75, d=.75): return [box(x - w / 2, x + w / 2, .68, .72, z - d / 2, z + d / 2, WOOD, .008, seed=W), cyl((x, .03, z), (x, .68, z), .035, 8, PAINT, seed=sd(5)), cyl((x, 0, z), (x, .03, z), .24, 10, PAINT, seed=sd(5))]
    def chair(x, z, a=0, s=sd(2)): R = rot('y', a); return [k.xf(R, (x, 0, z)) for k in [box(-.2, .2, .4, .45, -.2, .2, FABRIC, 0, seed=s), box(-.2, .2, .45, .84, -.21, -.17, FABRIC, 0, seed=s)] + [box(u * .17 - .015, u * .17 + .015, 0, .4, v * .17 - .015, v * .17 + .015, WOOD, 0, seed=sd(7)) for u in (-1, 1) for v in (-1, 1)]]
    pr('f_table', 'prop', 'wood', [table(0, 0, 1.2), chair(-.3, .62, 180), chair(.3, .62, 180), chair(-.3, -.62), chair(.3, -.62)], .5, mass=34)
    pr('f_desk', 'prop', 'wood', [box(-.7, .7, .68, .72, -.35, .35, PANEL, .006, seed=sd(6)), box(-.7, -.67, 0, .68, -.33, .33, PAINT, 0, seed=sd(7)), box(.3, .68, .05, .68, -.3, .32, PAINT, .006, seed=sd(7)), box(-.3, .3, .82, 1.2, -.16, -.13, PLASTIC, .006, {'+z': S('h_led', .0)} and {}, seed=sd(2)), card([(-.28, .85, -.128), (.28, .85, -.128), (.28, 1.18, -.128), (-.28, 1.18, -.128)], ROOM, [[.02, .02], [.1, .02], [.1, .06], [.02, .06]], em=0.) and None, box(-.03, .03, .72, .85, -.18, -.14, PLASTIC, 0, seed=sd(2)), chair(0, .7, 180, sd(7))], .5, mass=42)
    sh = [box(-.6, .6, y, y + .025, -.16, .16, WOOD, 0, seed=sd(0)) for y in (.08, .5, .92, 1.34, 1.78)] + [box(x, x + .025, 0, 1.8, -.16, .16, WOOD, 0, seed=sd(0)) for x in (-.6, .575)] + [box(-.6, .6, 0, 1.8, -.17, -.16, WOOD, 0, seed=sd(0))]; r = np.random.default_rng(2); x = -.56
    for y in (.105, .525, .945, 1.365):
        x = -.56
        while x < .5: w = r.uniform(.05, .2); sh.append(box(x, x + w, y, y + r.uniform(.16, .34), -.13, r.uniform(.05, .13), PLASTIC, 0, {'+z': label(r)}, seed=sd(int(r.integers(8))))); x += w + r.uniform(.01, .06)
    pr('f_shelf', 'prop', 'wood', sh, .5, mass=55)
    pr('f_counter', 'prop', 'wood', [box(-1.6, 1.6, 0, .95, -.05, .05, WOOD, .01, seed=sd(2)), box(-1.65, 1.65, .95, 1.0, -.3, .3, WOOD, .012, seed=sd(4)), box(-1.6, 1.6, .5, .54, -.4, -.05, GALV, 0)] + [k for x in (-1.2, -.6, 0, .6, 1.2) for k in (cyl((x, .62, .62), (x, .68, .62), .16, 10, FABRIC, seed=sd(2)), cyl((x, .02, .62), (x, .62, .62), .022, 6, GALV), cyl((x, 0, .62), (x, .02, .62), .17, 10, GALV))], .5, mass=120)
    pr('f_sofa', 'prop', 'fabric', [box(-.9, .9, .08, .42, -.35, .4, FABRIC, .04, seed=sd(2)), box(-.9, .9, .42, .86, -.4, -.18, FABRIC, .05, seed=sd(2)), box(-.95, .95, 0, .08, -.4, .38, WOOD, 0, seed=sd(7))], .5, mass=48)

def arc(cx, cz, r0, r1, a0, a1, n, y0, y1, lay, seed=.5, inn=None, split=()):
    """圆弧墙：角度从 +Z 转向 +X（度）。拆成 n 个凸楔块，外皮法线平滑"""
    out = []; th = np.radians(np.linspace(a0, a1, n + 1)); d = lambda t: np.array([math.sin(t), 0, math.cos(t)]); c = np.array([cx, 0, cz])
    for i in range(n):
        q = [c + d(th[i]) * r1, c + d(th[i + 1]) * r1, c + d(th[i + 1]) * r0, c + d(th[i]) * r0]; k = prism([(p[0], p[2]) for p in q], 'y', y0, y1, lay, seed); tm = (th[i] + th[i + 1]) / 2
        for f in k.f:
            nn = unit(newell(f.A[:, :3]))
            if abs(nn[1]) > .5: continue
            s_ = nn @ d(tm)
            if abs(s_) > .9:
                f.tag = 'out' if s_ > 0 else 'inn'
                if s_ < 0 and inn is not None: f.lay = inn
                for v in f.A: t = math.atan2(v[0] - cx, v[2] - cz); v[3:6] = d(t) * s_ / abs(s_); v[6] = t * r1; v[7] = y1 - v[1]
            elif (i > 0 and nn @ (d(th[i] + .1) - d(th[i])) < 0) or (i < n - 1 and nn @ (d(th[i] + .1) - d(th[i])) > 0): f.hide = True
            else: f.lay = BROKEN
        if split: k.split('y', split)
        out.append(k)
    return out
