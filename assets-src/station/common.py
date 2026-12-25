"""车站三路共用：路径、字形、灯带、扶手、标识、导盲板、存盘。写法照 assets-src/buildings 的 rail.py、kit.py。
用法：from common import *；A = Asset('st_xxx')；A.proto(...)；A.put(...)；save(A)。别的组只加函数，不改已有的。
生成：assets-src/station/build.sh <脚本名> [资产名...]（在 sim 上跑，自动校验、取回）。"""
import json, math, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, '../buildings'))
from bld import *
from big import *
OUT = os.environ.get('CITY_OUT') or os.path.join(ROOT, 'public/assets/station')
PLAN = json.load(open(os.path.join(ROOT, 'src/station/plan.json')))
GLYPH = json.load(open(os.path.join(HERE, 'glyphs.json')))
PAVE = 15
# 常用配色（层号, 种子）：深灰钢、浅灰钢、不锈钢、黄、黑、白
DARK_, LIGHT_, YEL, BLK_, WHT = sd(5), sd(0), sd(5), sd(2), sd(0)   # DARK_、LIGHT_ 给 PAINT 层；YEL、BLK_、WHT 给 PLASTIC 层
GREEN = sd(6)                                                      # PLASTIC 层的绿，往北那条线

# —— 字 ——
def twidth(s, h, gap=0.): return sum(GLYPH[c]['w'] if c in GLYPH else .3 for c in s) * h + gap * max(0, len(s) - 1)
def text(s, h, x=0., y=0., z=0., lay=PLASTIC, seed=sd(2), em=0., align='c', gap=0., sx=1.):
    """平面字，朝 +Z，(x, y) 是整行的中心（align=l/r 是左、右端），h 是字号（一个汉字的方格边长）。贴在表面的薄片，碎的时候跟着裂缝切。
    每个汉字约 20 到 90 个三角形，别用来写小字。"""
    w = twidth(s, h, gap) * sx; u = x - (w / 2 if align == 'c' else w if align == 'r' else 0); fs = []; y -= .38 * h
    for ch in s:
        g = GLYPH.get(ch)
        if not g: u += .3 * h * sx; ch != ' ' and print('缺字', ch); continue
        for t in g['t']: A = mk([(u + g['v'][i][0] * h * sx, y + g['v'][i][1] * h, z) for i in t], (0, 0, 1.), em=em); uvbox(A, np.array([0, 0, 1.]), np.zeros(3)); fs.append(Face(A, lay, seed))
        u += (g['w'] * h + gap) * sx
    c = Comp(fs, False, False); c.thin = True; return c
def text3(s, h, d, x=0., y=0., z=0., lay=BLANK, seed=.5, em=.9, side=PAINT, sseed=DARK_, align='c', gap=0.):
    """立体字：正面在 z+d，背面在 z（不画），侧边另一种材质。每个字返回一个 Comp（可以各自成件）"""
    w = twidth(s, h, gap); u = x - (w / 2 if align == 'c' else w if align == 'r' else 0); out = []; y -= .38 * h
    for ch in s:
        g = GLYPH[ch]; V = [(u + a * h, y + b * h) for a, b in g['v']]; fs = []
        for t in g['t']: A = mk([(*V[i], z + d) for i in t], (0, 0, 1.), em=em); uvbox(A, np.array([0, 0, 1.]), np.zeros(3)); fs.append(Face(A, lay, seed))
        for c in g['c']:
            for i in range(len(c)): p, q = V[c[i - 1]], V[c[i]]; A = mk([(*p, z), (*q, z), (*q, z + d), (*p, z + d)]); uvbox(A, A[0, 3:6], np.zeros(3)); fs.append(Face(A, side, sseed))
        out.append(Comp(fs, False, True)); u += g['w'] * h + gap
    return out

# —— 小件（都返回零件列表，直接塞进 A.proto）——
def battens(l, w=.18, axis='z', em=1.):
    """吸顶日光灯：底朝下，挂在 y=0 下面，长 l"""
    a, b = l / 2, w / 2; e = l / 2 - .03; q = (lambda u, v, y0, y1, L_, **k: box(-v, v, y0, y1, -u, u, L_, **k)) if axis == 'z' else (lambda u, v, y0, y1, L_, **k: box(-u, u, y0, y1, -v, v, L_, **k))
    return [q(a, b, -.05, 0, PAINT, bev=0, seed=LIGHT_, hide='+y'), q(e, b * .55, -.085, -.05, BLANK, bev=0, em=em, hide='+y')]
def rail_(p, r=.018, lay=CAR, seed=SILV, n=6): return tube(p, r, n, lay, seed)
def handrail(p0, p1, wall=None, posts=0, ext=.6, lay=CAR, seed=SILV):
    """双层扶手（0.85 和 0.65 米）。p0、p1 是踏步鼻线的两头，两端各水平伸出 ext。wall=(dx,dz) 往墙上伸支架；posts>0 立柱"""
    p0, p1 = np.array(p0, float), np.array(p1, float); d = p1 - p0; hd = np.array([d[0], 0, d[2]]); hd /= np.linalg.norm(hd); c = []; L_ = np.linalg.norm(d); up = np.array([0, 1., 0])
    for h, r in ((.85, .019), (.65, .017)): c.append(tube([p0 - hd * ext + up * h, p0 + up * h, p1 + up * h, p1 + hd * ext + up * h], r, 6, lay, seed))
    n = max(2, int(L_ / 1.5) + 1)
    for i in range(n):
        q = p0 + d * (i + .5) / n
        if wall is not None: w = np.array([wall[0], 0, wall[1]], float); c += [tube([q + up * h, q + up * (h - .05) + w], .008, 4, lay, seed, ends=False) for h in (.85, .65)]
        elif posts: c.append(tube([q, q + up * .85], .017, 5, lay, seed, ends=False))
    return c
def tactile(x0, x1, z0, z1, y=0., tile=.3, t=.006, ridge=True):
    """黄色导盲板：每 0.3 米一块、缝 4 毫米。图集的凸点还没到位，先是带倒边的黄板；到位后只改这里。x、z 都按整块给"""
    nx, nz = max(1, round((x1 - x0) / tile)), max(1, round((z1 - z0) / tile)); ax, az = (x1 - x0) / nx, (z1 - z0) / nz; out = []; r = np.random.default_rng(int(abs(x0 * 131 + z0 * 17) * 10) % 9973)
    for i in range(nx):
        for j in range(nz):
            q = [(x0 + ax * i + .003, y + t, z0 + az * (j + 1) - .003), (x0 + ax * (i + 1) - .003, y + t, z0 + az * (j + 1) - .003), (x0 + ax * (i + 1) - .003, y + t, z0 + az * j + .003), (x0 + ax * i + .003, y + t, z0 + az * j + .003)]; c = card(q, PLASTIC, seed=YEL); c.f[0].A[:, 9] = r.uniform(.05, .45); out.append(c)
    return out
def ad(w, h, face, em=.8, t=.10, lay=CAR, seed=SILV, fr=.035):
    """广告灯箱、海报框：正面 +Z，底边 y=0，背面贴墙 z=0"""
    return [box(-w / 2 + fr, w / 2 - fr, fr, h - fr, .0, t - .012, PLASTIC, 0, {'+z': face if isinstance(face, S) else S(face, em)}, seed=WHT, hide='-z +x -x +y -y'), box(-w / 2, w / 2, 0, fr, 0, t, lay, 0, seed=seed, hide='-z'), box(-w / 2, w / 2, h - fr, h, 0, t, lay, 0, seed=seed, hide='-z'), box(-w / 2, -w / 2 + fr, fr, h - fr, 0, t, lay, 0, seed=seed, hide='-z +y -y'), box(w / 2 - fr, w / 2, fr, h - fr, 0, t, lay, 0, seed=seed, hide='-z +y -y')]
def nameplate(north, w=2.4, em=.85):
    """站名牌灯箱正面：图集 h_street 右上格（霞ヶ原，下面左月見台、右東桜木）。原点在牌中心，朝 +Z。
    north='l' 北（月見台）在看的人左手边，直接用整格；'r' 在右手边，下面那条邻站名左右对调（用两小块拼，字不反）"""
    h = w / 4; a, b = w / 2, h / 2; R = lambda x0, y0, x1, y1: sub('h_street', .5 + x0 / 2, y0 / 2, .5 + x1 / 2, y1 / 2, em); q = lambda u0, v0, u1, v1, s: card([(-a + w * u0, b - h * v1, .0), (-a + w * u1, b - h * v1, .0), (-a + w * u1, b - h * v0, .0), (-a + w * u0, b - h * v0, .0)], s)
    if north == 'l': return [q(0, 0, 1, 1, R(0, 0, 1, 1))]
    v = .86; return [q(0, 0, 1, v, R(0, 0, 1, v)), q(0, v, .30, 1, R(.70, v, 1, 1)), q(.30, v, .70, 1, R(.30, v, .70, 1)), q(.70, v, 1, 1, R(0, v, .30, 1))]
def tigerbox(hx, hz, y0=.75, y1=1.55, rows=2):
    """方柱的虎纹护角带"""
    q = sub('s_signal', .53, .78, .97, .97, 0).rect; out = []; dy = (y1 - y0) / rows
    for k, yw in enumerate((0, 90, 180, 270)):
        w, z = (hx, hz) if k % 2 == 0 else (hz, hx)
        for i in range(2):
            u0, u1 = -w + i * w + (.02 if not i else 0), -w + (i + 1) * w - (.02 if i else 0)
            for j in range(rows): out.append(card([(u0, y0 + j * dy, z + .004), (u1, y0 + j * dy, z + .004), (u1, y0 + (j + 1) * dy, z + .004), (u0, y0 + (j + 1) * dy, z + .004)], S(None, .03, SIGN, q)).xf(rot('y', yw)))  # 招牌层不吃实体灯，给一点点自发光，不然桥底下是黑的
    return out
def hsec(h, b=.25, d=.25, tw=.012, tf=.016, lay=PAINT, seed=DARK_, y0=0.):
    """H 型钢柱，翼缘朝 ±X"""
    return [box(-d / 2, -d / 2 + tf, y0, h, -b / 2, b / 2, lay, 0, seed=seed), box(d / 2 - tf, d / 2, y0, h, -b / 2, b / 2, lay, 0, seed=seed), box(-d / 2 + tf, d / 2 - tf, y0, h, -tw / 2, tw / 2, lay, 0, seed=seed, hide='+x -x')]

def fix_glb(name, glb=None):
    p = os.path.join(OUT, name + '.json'); J = json.load(open(p)); J['glb'] = '..\\station\\' + (glb or name) + '.glb'; json.dump(J, open(p, 'w'), ensure_ascii=False, separators=(',', ':'))
def save_group(L_, seed=6):
    """几件共用一个 GLB（下载只算一次）：第一件的原型优先，后面同名的直接用它的几何和碎块。GLB 名取第一件的"""
    pool = {}; r = np.random.default_rng(seed)
    for A in L_: A.small = True; A.masses(); A.autolink(); A.bake(light=A.light)
    for A in L_:
        for k, p in list(A.protos.items()):
            if k not in {q['p'] for q in A.pieces}: del A.protos[k]; continue
            if k in pool: assert np.allclose(pool[k].half, p.half, atol=1e-3) and np.allclose(pool[k].c, p.c, atol=1e-3), (A.name, k); A.protos[k] = pool[k]; continue
            pool[k] = p; p.nchunk and fracture(p, r); p.low = p.lowf(p) if getattr(p, 'lowf', None) else lod(p) if p.kind != 'glass' else None
    keep = L_[0].protos; L_[0].protos = {**keep, **{k: p for k, p in pool.items() if k not in keep}}
    for i, A in enumerate(L_):
        if i: A.share = L_[0].name
        A.write(OUT); fix_glb(A.name, L_[0].name); len(A.pieces) > 195 and print('   错误', A.name, len(A.pieces), '件，超过 195')
def keep_text(A, hmin=.22):
    """远处版里保住字：减面会把字形揉成乱码，25 米外站名就认不出了。存盘前调一次。字号高于 hmin 米的整字保留，更小的远处直接不画"""
    from types import SimpleNamespace as NS
    def out(f, d): f.A[:, :3] += f.A[0, 3:6] * d; return f  # 字浮出底板：近处多 7 毫米，远处 35 毫米，不然七十米外和底板抢深度，字是花的
    for p in A.protos.values():
        for c in p.comps:
            if c.thin and len(c.f) > 5 and all(len(f.A) == 3 for f in c.f): [out(f, .007) for f in c.f]
    def low(p):
        g = [c for c in p.comps if not c.convex and len(c.f) > 5 and all(len(f.A) == 3 or f.lay == PAINT for f in c.f) and any(len(f.A) == 3 for f in c.f)]; ids = {id(c) for c in g}
        if not g: return lod(p)
        rest = [c for c in p.comps if id(c) not in ids]; q = NS(name=p.name, half=p.half, comps=rest, faces=lambda: [f for c in rest for f in c.f if not f.hide]); o = (lod(q) if rest else None) or [f.copy() for f in q.faces()]
        for c in g:
            P = c.pts()
            if np.sort(P.max(0) - P.min(0))[1] > hmin: o += [out(f.copy(), .035) for f in c.f if len(f.A) == 3]
        return o
    for p in A.protos.values():
        if p.kind != 'glass': p.lowf = low

def save(A, seed=6, floors=(0, 1)):
    """存到 public/assets/station。json 的 glb 写成反斜杠路径，破坏模块不用改就能读到；顺手查几条规矩"""
    A.small = True; n = len(A.pieces); bad = []
    if n > 195: bad.append(f'{n} 件，超过 195')
    f = {q['floor'] for q in A.pieces} - set(floors)
    if f: bad.append(f'楼层号 {f}')
    A.finish(seed, OUT); p = os.path.join(OUT, A.name + '.json'); J = json.load(open(p)); J['glb'] = '..\\station\\' + J['glb']; json.dump(J, open(p, 'w'), ensure_ascii=False, separators=(',', ':'))
    for b in bad: print('   错误', A.name, b)
def run(SETS):
    """if __name__ == '__main__': run(dict(st_xxx=st_xxx, ...))，命令行可以只写几个名字"""
    for n in sys.argv[1:] or SETS: save(SETS[n]())
