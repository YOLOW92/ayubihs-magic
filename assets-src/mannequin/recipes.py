"""姿势、衣服、配件、配方、配色。角度约定见 docs/MANNEQUIN.md 4.2"""
from body import rot, arm, leg, fingers
# 手形：握（提手、伞柄）、托手机、自然垂
CURL = dict(rest=((16, 26, 16), 3.6, (20, 12, 12)), flat=((8, 10, 6), 3.6, (22, 8, 6)), hook=((46, 78, 42), 2.5, (0, 24, 30)), fist=((62, 82, 40), 2.5, (14, 34, 40)), phone=((20, 34, 24), 3.2, (4, 16, 20)), point=((6, 8, 6), 3.6, (8, 20, 20)))
def pose(p):
    """返回 (局部旋转表, 撑地腿, {'pitch': 两脚脚底俯仰（正 = 脚跟抬）, 'solve': 要解膝盖让它也着地的那条腿 或 None}, 手形)。左腿在前"""
    L = {}; T = dict(pitch=dict(L=0, R=0), solve=None, seat=None); up = 'L'; H = dict(L='rest', R='rest')
    def A(s, flex, elbow, **k): L.update(arm(s, flex, elbow, **k))
    def G(s, hip, knee, pitch=0, **k): L.update(leg(s, hip, knee, **k)); T['pitch'][s] = pitch; T.setdefault('hk', {})[s] = (hip, knee)
    def torso(lean=0, twist=0, side=0, head=0, htwist=0, hside=0, hip_twist=0, hip_side=0, bend=0):
        L['hips'] = rot([0, 1, 0], hip_twist) @ rot([0, 0, 1], hip_side) @ rot([1, 0, 0], lean * .5)
        for b, k in (('spine1', .3), ('spine2', .35), ('chest', .35)): L[b] = rot([0, 1, 0], (twist - hip_twist) * k) @ rot([0, 0, 1], (side - hip_side) * k) @ rot([1, 0, 0], (lean * .5 + bend) * k)
        L['neck'] = rot([0, 1, 0], (htwist - twist) * .4) @ rot([0, 0, 1], (hside - side) * .5) @ rot([1, 0, 0], head * .45 - lean * .5); L['head'] = rot([0, 1, 0], (htwist - twist) * .6) @ rot([0, 0, 1], (hside - side) * .5) @ rot([1, 0, 0], head * .55)
    if p == 'W1': torso(3, 5, 0, 1, 0, 0, -5, 1.5); G('L', 26, 5, -17, abd=0); G('R', -20, 14, 33, abd=0); T['solve'] = 'R'; A('L', -18, 12); A('R', 20, 22)
    if p == 'W2': torso(2.5, 1, 1, 3, 0, 0, -1, 2.5); G('L', 1, 4, 0, abd=-1); G('R', 14, 47, 24, abd=0); A('L', -4, 10); A('R', 5, 12)
    if p == 'W3': torso(9, 8, 0, -2, 0, 0, -8, 1.5); G('L', 34, 10, -19, abd=0); G('R', -28, 20, 52, abd=0); T['solve'] = 'R'; A('L', -32, 75, abd=11); A('R', 34, 80, abd=9)
    if p == 'W4': torso(3, 2, 0, 28, -3, 0, -3, 1.2); G('L', 18, 6, -9, abd=0); G('R', -15, 10, 24, abd=0); T['solve'] = 'R'; A('L', -10, 14); A('R', 33, 98, abd=3, twist=24, hand=-62); H['R'] = 'phone'
    if p == 'W5': torso(3, 3, 0, 2, 0, 0, -4, 1.4); G('L', 20, 6, -11, abd=0); G('R', -17, 11, 27, abd=0); T['solve'] = 'R'; A('L', -14, 14); A('R', 26, 98, abd=4, twist=18, hand=0); H['R'] = 'fist'
    if p == 'W6': torso(3, 3, -1.5, 2, 0, 0, -4, 1.4); G('L', 22, 6, -13, abd=0); G('R', -18, 12, 29, abd=0); T['solve'] = 'R'; A('L', -5, 8, abd=9); A('R', 4, 7, abd=9, clav=2); H = dict(L='hook', R='hook')
    if p == 'S1': torso(0, 0, 0, 2); G('L', 0, 1, 0, abd=1.5, turn=7); G('R', 0, 1, 0, abd=1.5, turn=7); A('L', 1, 9); A('R', 1, 9)
    if p in ('S2', 'S3', 'S5', 'S7'):
        hd = 32 if p == 'S3' else 2; torso(0 if p != 'S3' else 2, 0, -1, hd, -6, 1, 5, 4.5); G('L', 0, 1, 0, abd=-3, turn=6); G('R', 9, 16, 0, abd=6, turn=16); T['solve'] = 'R'; A('L', 0, 9, abd=6); A('R', 6, 18, abd=9)
        if p == 'S3': A('L', 22, 88, abd=3, twist=36, hand=-50); A('R', 34, 104, abd=3, twist=24, hand=-62); H['R'] = 'phone'; H['L'] = 'phone'
        if p == 'S5': A('R', 24, 100, abd=4, twist=18); H['R'] = 'fist'
        if p == 'S7': A('R', 80, 12, abd=12); H['R'] = 'point'
    if p == 'S4': torso(0, 0, 0, 4, 8, -8); G('L', 0, 1, 0, abd=1, turn=6); G('R', 3, 6, 0, abd=4, turn=12); T['solve'] = 'R'; A('L', 12, 58, abd=5, twist=40); A('R', 44, 138, abd=26, twist=4, hand=-30); H['R'] = 'phone'
    if p == 'S6': torso(-1, 0, 0, 1); G('L', 0, 1, 0, abd=3, turn=9); G('R', 0, 1, 0, abd=3, turn=9); A('L', 27, 96, abd=10, twist=62, hand=-20); A('R', 21, 99, abd=10, twist=64, hand=-20); H = dict(L='flat', R='flat')
    if p == 'C1': torso(-4, 0, 0, 30, 0, 0, 0, 0, 12); G('L', 94, 80, 0, abd=4, turn=3); G('R', 91, 84, 0, abd=6, turn=7); T['seat'] = .41; A('L', 28, 78, abd=5, twist=36, hand=-50); A('R', 34, 94, abd=4, twist=26, hand=-62); H = dict(L='phone', R='phone')
    if p == 'D1': torso(-1, -6, 0, -2, 14, 0, 6, 4); G('L', 0, 1, 0, abd=-2, turn=8); G('R', 13, 9, 0, abd=4, turn=20); T['solve'] = 'R'; A('L', -8, 88, abd=44, twist=84, hand=-10); A('R', -6, 10, abd=8); H['L'] = 'flat'
    if p == 'D2': torso(-1, 4, 2, -4, 12, 0, -4, 3); G('L', -2, 1, 0, abd=-5, turn=4); G('R', 9, 15, 12, abd=-8, turn=8); T['solve'] = 'R'; A('L', -8, 15, abd=11); A('R', 104, 42, abd=24, hand=20); H['R'] = 'flat'
    for s in 'LR': c, sp, th = CURL[H[s]]; L.update(fingers(s, c, sp, th))
    return L, up, T, H
R = lambda id, body, pose, outfit, props=(), mirror=False, hair=None, face='egg', acc=(): dict(id=id, body=body, pose=pose, outfit=outfit, props=props, mirror=mirror, hair=hair, face=face, acc=acc)
RECIPES = [
    R('r01', 'm', 'W1', 'O1', [('L', 'briefcase')], hair='short', face='relief'), R('r02', 'f', 'W1', 'O2', [('L', 'tote')], hair='bob'), R('r03', 'm', 'W1', 'O4', acc=['backpack'], hair='short2'), R('r04', 'f', 'W2', 'O5', [('L', 'paperbag')], hair='pony', face='relief'),
    R('r05', 'm', 'W2', 'O3', acc=['cap']), R('r06', 'f', 'W3', 'O1', [('L', 'tote')], hair='bun', face='relief'), R('r07', 'm', 'W3', 'O7', acc=['backpack'], hair='short'), R('r08', 'f', 'W4', 'O3', [('R', 'phone')], hair='bob', face='relief'),
    R('r09', 'm', 'W4', 'O6', [('L', 'briefcase'), ('R', 'phone')], hair='short2'), R('r10', 'f', 'W5', 'O9', [('R', 'umbrella')], hair='pony'), R('r11', 'm', 'W5', 'O8', [('R', 'umbrella')], face='relief'), R('r12', 'f', 'W6', 'O9', [('L', 'paperbag'), ('R', 'paperbag')], hair='bob'),
    R('r13', 'm', 'S3', 'O4', [('R', 'phone')], hair='short', acc=['headphones']), R('r14', 'f', 'S3', 'O10', [('R', 'phone')], hair='bun', face='relief', acc=['mask']), R('r15', 'm', 'S1', 'O1', [('L', 'briefcase')], hair='short2', face='relief', acc=['glasses']), R('r16', 'f', 'S2', 'O2', [('L', 'folded')], hair='pony', face='relief'),
    R('r17', 'm', 'S4', 'O6', [('R', 'phone')], hair='short', face='relief'), R('r18', 'f', 'S5', 'O5', [('R', 'umbrella')], hair='bob', face='relief'), R('r19', 'm', 'S6', 'O7', acc=['beanie'], face='relief'), R('r20', 'f', 'S7', 'O4', [('L', 'phone')], hair='bun'),
    R('r21', 'f', 'C1', 'O10', [('R', 'phone')], hair='bob'), R('r22', 'm', 'C1', 'O4', [('R', 'phone')], hair='short2', face='relief'), R('r23', 'f', 'D1', 'O2', face='relief'), R('r24', 'f', 'D2', 'O5', hair='bun'),
    R('r25', 'm', 'D1', 'O1', face='egg'), R('r26', 'm', 'S2', 'O9', hair='short', face='relief')]
BY = {r['id']: r for r in RECIPES}
def mir(a, b, **k): r = dict(BY[a]); r.update(id=b, mirror=True, of=a, **k); RECIPES.append(r); BY[b] = r
for a, b in (('r01', 'r27'), ('r02', 'r28'), ('r04', 'r29'), ('r08', 'r30'), ('r10', 'r31')): mir(a, b)
mir('r12', 'r32', props=[('L', 'paperbag')])
SURF = dict(plain=0, denim=1, wool=2, knit=3, nylon=4, leather=5, frp=6, fibre=7, metal=8, screen=9, clear=10)
ZONE = dict(paint=0, hair=1, top=2, inner=3, bottom=4, shoes=5, prop=6, metal=7, raw=8, edge=9, screen=10, trim=11)
PART = dict(base=0, hips=1, leg=2, torso=3, head=4, armL=5, armR=6, propL=7, propR=8)
