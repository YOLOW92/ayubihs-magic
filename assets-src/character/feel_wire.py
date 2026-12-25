"""受力层要拼装的人在 index.ts（和 legs.ts）里改的几处，写成“找到哪句、换成哪句”。拼装时照着改；
自测时用它在副本上打补丁：python3 feel_wire.py <src/character 目录>。找不到原句就报错，说明原文件已经变了，按说明手改。"""
import sys
D = sys.argv[1].rstrip('/') + '/'
def patch(f, todo):
    s = open(D + f).read()
    for why, a, b in todo:
        if b in s: continue
        if a not in s: print('没找到，手改：', f, why); continue
        s = s.replace(a, b)
    open(D + f, 'w').write(s)
patch('index.ts', [
    ('脚按片段走时，步幅缩放用这一层给的，不用老走跑剩下的', "if (mv) { env.resid = O.resid;", "if (mv || O.foot === 2) { env.resid = O.resid;"),
    ('受力层管身体时，转身弹簧不许攒着，否则松手会猛地一拧', "hv = clamp(hv, -11, 11); heading = wrap(heading + hv * dt); } const sh = Math.sin(heading), ch = Math.cos(heading);", "hv = clamp(hv, -11, 11); if (owned) hv = 0; heading = wrap(heading + hv * dt); } let sh = Math.sin(heading), ch = Math.cos(heading);"),
    ('三层可能改了朝向，胯的位置要用改过的', "if (layered) relay(dt, stag);", "if (layered) { relay(dt, stag); sh = Math.sin(heading); ch = Math.cos(heading); }"),
    ('状态里看得到受力层在干什么', "pose: gest.name, cam:", "pose: gest.name, feel: fe?.stats?.() ?? '', cam:"),
    ('挡雨片和帽子照重力修（cape.ts）', "import { Skirt } from './skirt';", "import { Skirt } from './skirt'; import { capeAngles, hoodSag } from './cape'; const capeV = new Float32Array(4), sagV = new Float32Array(2);"),
    ('帽子', "tilt(H.x, H.z, 16)", "hoodSag(rig, sagV); tilt(H.x + sagV[0], H.z + sagV[1], 16)"),
    ('挡雨片', "qaxis(t, 40, rxx, rxy, rxz, Y.o + au * .16 + .02); qaxis(t, 44, t[4], t[5], t[6], -Y.s * .35);", "capeAngles(rig, Y.o, Y.s, au, capeV); qaxis(t, 40, rxx, rxy, rxz, capeV[0]); qaxis(t, 44, t[4], t[5], t[6], -capeV[1] * .35);"),
])
patch('legs.ts', [
    ('胯放低以后回不来（老毛病）：need 只会让 pelvis 往下走，之后一直停在那里，直到离地。够得着时要能升回来', "let low = 0, need = 0;", "let low = 0, need = -9;"),
    ('同上', "this.pelvis - need) : 0;", "need > -9 ? this.pelvis - need : 0) : 0;"),
    ('只在平地上慢慢升回来；坡和台阶照旧，不然两步之间会弹', "goal < this.pelvis ? 30 : 9, dt)", "goal < this.pelvis ? 30 : !gr ? 9 : Math.abs(this.feet[0].g) + Math.abs(this.feet[1].g) + Math.abs(this.feet[0].sx) + Math.abs(this.feet[0].sz) > .04 ? 0 : 2.5, dt)"),
])
