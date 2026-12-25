"""移动层要拼装的人在 index.ts 里改的几处（写法同 feel_wire.py，两份都能重复跑）。自测时在副本上打：python3 move_wire.py <src/character 目录>"""
import sys
D = sys.argv[1].rstrip('/') + '/'; s = open(D + 'index.ts').read()
for why, a, b in [
    ('倒流松手：双脚从画面上的位置接着踩', "inert.cut(.12); }", "legs.adopt(pos.x, visY, pos.z); inert.cut(.12); }"),
    ('三层可能改了朝向，胯的位置和倾身轴要用改过的（和 feel_wire.py 是同一处）', "if (layered) relay(dt, stag);", "if (layered) { relay(dt, stag); sh = Math.sin(heading); ch = Math.cos(heading); }"),
    ('同上', "heading = wrap(heading + hv * dt); } const sh = Math.sin(heading), ch = Math.cos(heading);", "if (mv || owned) hv = 0; heading = wrap(heading + hv * dt); } let sh = Math.sin(heading), ch = Math.cos(heading);"),
    ('踉跄计时原来在老的 move() 里减，新层开着时没人减，会一直当成踉跄', "function drive(dt: number, input: boolean) { if (!layered)", "function drive(dt: number, input: boolean) { if (mv && stagT > 0) stagT -= dt; if (!layered)"),
    ('镜头要知道人在空中', "if (!mv) { // 走跑混合", "if (mv) airW = damp(airW, grounded ? 0 : 1, grounded ? 16 : 13, dt); if (!mv) { // 走跑混合"),
]:
    if b in s or (why == '同上' and 'let sh = Math.sin(heading)' in s): continue
    if a not in s: print('没找到，手改：', why); continue
    s = s.replace(a, b)
open(D + 'index.ts', 'w').write(s)
