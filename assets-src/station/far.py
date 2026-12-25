"""电车藏身的两座跨线楼（st_portal_s 南、st_portal_n 北，北边另带 56 米直到洞口的高架）。摆放时 static，不可拆；不到 100 米以内看不见它的里头。
原点：x 同高架中线，z 是洞口那一面，楼往 -Z 方向伸 24 米；南边摆放时转 180 度。"""
from common import *
from via import H, D
def tower(A, hh, seed, viaduct):
    W, L_, y0, y1 = 7.5, 24., 5.3, 13.4; o = 5.0; P = A.proto
    wall = lambda x0, x1, y0, y1, z0, z1, lay=TILE_BR, **k: box(x0, x1, y0, y1, z0, z1, lay, 0, seed=seed, **k)
    c = [wall(-W, -o, 0, hh, -L_, 0), wall(o, W, 0, hh, -L_, 0), wall(-o, o, y1, hh, -L_, 0), box(-o, o, 0, y0, -L_ + 1, -.6, ROUGH, 0, seed=sd(6)), box(-o, o, y0, y1, -L_, -L_ + .4, RUBBER, 0)]
    c += [box(-o - .02, -o, y0, y1, -L_, -.05, RUBBER, 0), box(o, o + .02, y0, y1, -L_, -.05, RUBBER, 0), box(-o, o, y1 - .02, y1, -L_, -.05, RUBBER, 0)]   # 洞里全黑
    c += [box(-W - .06, W + .06, hh, hh + .9, -L_ - .06, .06, CON, 0, seed=sd(4)), box(-W - .05, W + .05, y1 + .2, y1 + .55, -.02, .08, PAINT, 0, seed=DARK_)]
    r = np.random.default_rng(int(seed * 100)); ys = np.arange(y1 + 1.5, hh - 2.2, 3.3)
    for y in ys:
        for i in range(5): x = -6.2 + i * 2.8; e = .8 * (r.random() < .55); c.append(box(x, x + 2.0, y, y + 1.7, -.02, .03, ROOM if e else CAR, 0, {}, seed=.1 + .8 * r.random(), hide='-z +x -x +y -y'))
        for s_ in (-1, 1):
            for z in np.arange(-21.5, -2, 4.): c.append(box(s_ * W, s_ * (W + .03), y, y + 1.6, z, z + 2.6, CAR, 0, seed=sd(1), hide='+z -z +y -y'))
    c += [box(-o + .6, o - .6, y1 - .3, y1 - .2, -1.2, -1.1, BLANK, 0, em=.5)]
    P('house', 'core', 'concrete', c, 99., 'box', 0, mass=20000, brk='keep'); A.put('house', anchored=True)
    if viaduct:
        v = [box(-4.8, 4.8, D - .35, D, 0, 56, CON, 0, seed=sd(4))] + [box(s_ * 4.62, s_ * 4.8, D, D + 1.16, 0, 56, CON, 0, seed=sd(6)) for s_ in (-1, 1)] + [box(s_ * 3.1 - .3, s_ * 3.1 + .3, H + .15, D - .3, 0, 56, CON, 0) for s_ in (-1, 1)] + [box(s_ * 1.9 - 1.3, s_ * 1.9 + 1.3, D, D + .4, 0, 56, BROKEN, 0, seed=.9) for s_ in (-1, 1)]
        v += [box(x - .04, x + .04, D + .4, D + .51, 0, 56, RUST, 0, hide='-y +z -z') for x in (-2.465, -1.335, 1.335, 2.465)] + [box(-4.5, 4.5, H, H + .85, z - .45, z + .45, CON, 0) for z in range(4, 56, 8)] + [box(s_ * 3.1 - .45, s_ * 3.1 + .45, 0, H, z - .45, z + .45, CON, 0, hide='+y -y') for z in range(4, 56, 8) for s_ in (-1, 1)]
        v += [box(s_ * 4.4 - .06, s_ * 4.4 + .06, D, 12.6, z - .06, z + .06, GALV, 0, hide='-y') for z in range(12, 56, 16) for s_ in (-1, 1)] + [box(-4.4, 4.4, 12.0, 12.2, z - .05, z + .05, GALV, 0) for z in range(12, 56, 16)]
        P('via', 'beam', 'concrete', v, 99., 'box', 0, mass=20000, brk='keep'); A.put('via', anchored=True)
def st_portal_s(): A = Asset('st_portal_s'); tower(A, 26.4, sd(4), False); return A
def st_portal_n(): A = Asset('st_portal_n'); tower(A, 33., sd(7), True); return A
if __name__ == '__main__': run(dict(st_portal_s=st_portal_s, st_portal_n=st_portal_n))
