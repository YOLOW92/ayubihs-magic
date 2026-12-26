"""导出用的件表：每件从哪台机器、哪个脚本的哪个网格来。美术定稿后只改这里，再跑 export.sh。
每行：名字 → dict(
  npz   文件名（各脚本都写 v_rest 立裁姿势 / f / vt ft 逐角贴图坐标）；src 数据目录的键（见 SRC）
  mesh  进哪个网格：coat 布 / gear 硬料和安全裤 / skin 皮 / hair 头发
  tri   目标三角数；grid=(每圈点数, 保留哪些行：从上到下的比例) 的规整网格按行抽，不走通用减面；maxlen 减面后最长边（米）
  tex bump   颜色图、高度图（写不带 _c.png 的名字）；color 线性底色（没有颜色图时用）；mul 颜色再乘多少
  cloth 布料号（0 衬衫 1 开衫 2 格子裙 3 袜子 4 蝴蝶结 5 腰头）；rough 粗糙；fuzz 绒
  w     权重规则：torso 抄躯干和上臂 / skirt 裙子 / shorts 只胯和大腿 / leg 小腿脚 / foot 脚掌脚趾 / belt 胯腰 / tie 领带，挂在 yoke 上 / shirt 抄衬衫（钉在衬衫上的小件）/ body 身体本来的 / head 全头
  main=1 只留最大的一块（领带后面藏着的窄尾巴不要，省得戳出来）；shift 整件挪 (x, y, z) 米；sink  往里（朝身体）压多少米；tuck=(y0, y1, 米) 从 y0 到 y1 渐渐往里收，藏在外层底下的上沿用
  trim=(低, 高) 只留这段高度里的面
  dens  贴图里占的密度倍数；split 长条裁成几段放
)"""
from os import environ
SRC = dict(cloth=('sim', environ.get('CLOTH', '/content/gal/work_top/')), hair=('fxb', '/content/gal/work/'), head=('fxb', '/content/head/a/'))      # 机器别名（ssh_config 里的）、目录
BASE = ['body.npz', 'groups.npz']            # 身体必须和衣服是同一版，跟着 cloth 取
LEATHER, SOLE, RUBBER = (.012, .012, .013), (.010, .010, .011), (.02, .02, .022)
HEAD = environ.get('HEAD', 'selunae')       # 头：selunae 定稿（头组接好身体的数据，经 export_sel.py 拆件）；shino 作废的动漫头；dummy 素色假人头 + 旧长发占位；a / b 作废的写实款
HEADFILES = dict(selunae=('bench', '/content/gal/st7n/pack/', ' '.join(['hd_meta.npz', 'hd_hair.npz', 'hd_hair.png', 'hd_skin.png', 'hd_skin_n.png', 'hd_skin_r.png'] + [f'hd_{k}.npz' for k in ('face', 'mouth', 'lash', 'brow', 'eye', 'collar', 'chain', 'stud', 'ear', 'gem')] + [f'hd_{k}.png' for k in ('mouth', 'lash', 'brow', 'eye')])), shino=('fxb', '/content/head/dl/vroid/', 'Sendagaya_Shino.glb'), a=('fxb', '/content/head/a/', 'mh0.npz face.npz uv.npz eyes.npz scene.npz hair.npz x_clip1.npz x_clip2.npz hair_a.png skin_c.png skin_n.png eye_c.png src/loops.py src/asm.py'), b=('fxb', '/content/head/b/w/', 'scene.npz face.npz morph.npz skin_c.png iris.png hairsrc/dense_a.png hairsrc/sparse_a.png'))
ART = environ.get('ART', 'rt')               # 上身：rl = 占位衬衫；rt = 参考图衬衫加蝴蝶结
PARTS = {
    'skirt': dict(npz='w_rl_skirt.npz', mesh='coat', grid=(288, (0, .04, .08, .14, .24, .36, .49, .62, .75, .88, 1)), tex='w_rl_plaid', bump='w_rl_plaid', cloth=2, rough=.82, fuzz=.04, w='skirt', split=3, per=.196, dens=.8, aomin=.55, under_=.005),
    'waist': dict(npz='w_rl_waist.npz', mesh='coat', tri=500, color=(.397, .552, .723), cloth=5, rough=.82, fuzz=.04, w='belt'),
    'sockL': dict(npz='w_rl_sockL.npz', mesh='coat', tri=1500, tex='rib', bump='w_rl_sock', color=(.80, .80, .79), cloth=3, rough=.88, fuzz=.06, w='leg', trim=(.036, 9)),
    'sockR': dict(npz='w_rl_sockR.npz', mesh='coat', tri=1500, tex='rib', bump='w_rl_sock', color=(.80, .80, .79), cloth=3, rough=.88, fuzz=.06, w='leg', trim=(.036, 9)),
    'shorts': dict(npz='w_shorts.npz', mesh='gear', tri=1300, color=(.012, .012, .014), rough=.75, kind=0, w='shorts', tuck=(.90, 1.0, .008), trim=(0, .985)),
    'shoe': dict(npz='w_rl_upper.npz', mesh='gear', tri=5600, bump='w_rl_shoe', color=LEATHER, rough=.24, kind=1, w='foot'),
    'strap': dict(npz='w_rl_strap.npz', mesh='gear', tri=1200, bump='w_rl_shoe', color=LEATHER, rough=.24, kind=1, w='foot'),
    'sole': dict(npz='w_rl_sole.npz', mesh='gear', tri=2200, bump='w_rl_shoe', color=SOLE, rough=.55, kind=2, w='foot'),
    'legs': dict(npz='w_skin_ref_top.npz', mesh='skin', tri=9000, mask='vis', vcol='c', rough=.48, w='body', grow=1),
    'neck': dict(npz='w_dneck.npz', mesh='skin', tri=500, mask='vis', uv='sph', color=(.80, .56, .46), rough=.48, w='body'),
    'head': dict(npz='w_dhead.npz', mesh='skin', tri=2400, uv='sph', color=(.80, .56, .46), rough=.48, w='head'),
    'hair': dict(npz='hair.npz', src='hair', mesh='hair', json='hair.json', body='body.npz', tex='hair.png', w='chain'),
}
if ART == 'rl': PARTS.update({
    'shirt': dict(npz='w_rl_blouse.npz', mesh='coat', tri=9000, tex='w_rl_blouse', bump='w_rl_blouse', cloth=0, rough=.75, fuzz=0, w='torso', maxlen=.05),
    'btn': dict(npz='w_rl_blousebtn.npz', mesh='gear', tri=480, color=(.82, .81, .78), rough=.25, kind=1, w='torso'),
})
else: PARTS.update({
    'shirt': dict(npz='w_rt_shirt.npz', mesh='coat', tri=12000, tex='w_rt_shirt', bump='w_rt_shirt', cloth=0, rough=.75, fuzz=0, w='torso', maxlen=.05, pit=160),
    'cuffL': dict(npz='w_rt_cuffL.npz', mesh='coat', tri=500, tex='w_rt_cuffL', bump='w_rt_cuffL', cloth=0, rough=.75, w='shirt'),
    'cuffR': dict(npz='w_rt_cuffR.npz', mesh='coat', tri=500, tex='w_rt_cuffR', bump='w_rt_cuffR', cloth=0, rough=.75, w='shirt'),
    'pocket': dict(npz='w_rt_pocket.npz', mesh='coat', tri=160, tex='w_rt_pocket', bump='w_rt_pocket', cloth=0, rough=.75, w='shirt'),
    'badge': dict(npz='w_rt_badge.npz', mesh='coat', tri=120, tex='w_rt_badge', bump='w_rt_badge', cloth=4, rough=.55, w='shirt', dens=3),
    'tie': dict(npz='w_rt_tie.npz', mesh='coat', tri=1200, tex='w_rt_tie', bump='w_rt_tie', cloth=4, rough=.55, fuzz=.03, w='tie', dens=1.3, shift=(0, 0, .0035), main=1),
    'knot': dict(npz='w_rt_knot.npz', mesh='coat', tri=400, tex='w_rt_knot', cloth=4, rough=.55, w='chest'),
    'band': dict(npz='w_rt_strap.npz', mesh='coat', tri=300, uv='sph', color=(.0110, .0185, .0612), cloth=4, rough=.55, w='shirt'),
    'btn': dict(npz='w_rt_btn.npz', mesh='gear', tri=480, color=(.84, .83, .80), rough=.30, kind=1, w='shirt'),
})
if HEAD != 'dummy':      # 件由 export_head.py 写好放在 stage/head/ 下；身体别处的肤色调到和脸一样
    for k in ('head', 'hair') + (() if HEAD == 'shino' else ('neck',)): PARTS.pop(k)
    SRC['pack'] = ('head', '/')
    PARTS['hair'] = dict(npz='hd_hair.npz', src='pack', mesh='hair', tri=19000, tex='hd_hair.png', w='strand', solid=HEAD == 'shino')
    if HEAD != 'selunae': PARTS['clips'] = dict(npz='hd_clips.npz', src='pack', mesh='gear', tri=200, color=(.10, .42, .66), rough=.45, kind=1, w='head')
if HEAD == 'shino': PARTS['neck'] = dict(npz='body.npz', make='neck', mesh='skin', tri=900, color=(.80, .56, .46), rough=.55, w='neck', part=0)
if HEAD == 'shino':      # part 部位号：0 皮肤 .75 会转的虹膜 1 睫毛眉；alpha = 贴图带镂空
    for k, dens, part, tri in (('face', 1.6, 0, 9999), ('mouth', .5, 0, 9999), ('white', .8, 0, 9999), ('iris', 2.2, .75, 9999), ('line', 1.6, 1, 9999), ('lash', 1.6, 1, 9999), ('brow', 1.2, 1, 9999)):
        PARTS[k] = dict(npz=f'hd_{k}.npz', src='pack', mesh='skin', tri=tri, tex=f'hd_{k}.png', rough=.30 if k == 'iris' else .55, w='given', dens=dens, part=part, alpha=k not in ('face', 'mouth', 'white'), flat=1, **(dict(tone=1) if k == 'face' else {}))
elif HEAD == 'selunae':      # share 整件共用一块多大（米）的贴图，发丝片互相叠着用；kind 1.6 金属；under 藏在头自带的脖子底下的身体皮肤不要
    PARTS['hair'].update(tri=99999, solid=False, card=.35, inner=.86); PARTS['legs']['under'] = 1; PARTS.pop('band', None);      # 领带绕脖子那圈整条压在领子底下，只有结旁边翘出来一小截，不要了
    G_ = dict(src='pack', w='given')
    PARTS['face'] = dict(npz='hd_face.npz', mesh='skin', tri=7800, tex='hd_skin.png', nmap='hd_skin_n.png', rmap='hd_skin_r.png', rough=.5, dens=2.4, part=0, tone=1, maxlen=.02, nape=.0055, **G_)
    PARTS['mouth'] = dict(npz='hd_mouth.npz', mesh='skin', tri=900, tex='hd_mouth.png', mul=.5, rough=.3, share=(.09, .09), part=0, **G_)
    PARTS['eye'] = dict(npz='hd_eye.npz', mesh='skin', tri=9999, tex='hd_eye.png', rough=.08, share=(.17, .17), part=.75, **G_)
    for k, s in (('lash', .16), ('brow', .12)): PARTS[k] = dict(npz=f'hd_{k}.npz', mesh='skin', tri=9999, tex=f'hd_{k}.png', rough=.6, share=(s, s), part=1, alpha=1, **G_)
    for k, t, c, r, q in (('collar', 500, (.012, .012, .013), .42, 1), ('chain', 1500, (.62, .62, .64), .22, 1.6), ('stud', 1000, (.10, .10, .11), .25, 1.6), ('ear', 700, (.62, .62, .64), .20, 1.6), ('gem', 60, (.55, .40, .50), .12, 1.6)): PARTS[k] = dict(npz=f'hd_{k}.npz', mesh='gear', tri=t, color=c, rough=r, kind=q, **G_)
elif HEAD != 'dummy':
    PARTS['face'] = dict(npz='hd_face.npz', src='pack', mesh='skin', tri=7000, tex='hd_skin.png', rough=.46, w='given', dens=2.6, part=0, tone=1, maxlen=.02)
    for s in 'LR':
        PARTS['eye' + s] = dict(npz=f'hd_eye{s}.npz', src='pack', mesh='skin', tri=620, tex='hd_eye.png', rough=.10, w='head', part=.75, dens=4)
        PARTS['lash' + s] = dict(npz=f'hd_lash{s}.npz', src='pack', mesh='skin', tri=700, color=(.012, .008, .008), rough=.5, w='head', part=1, dens=.3, uv='sph')
def files():
    """(机器, 目录, 文件) 一览"""
    o = {(*SRC['cloth'], f) for f in BASE}
    if HEAD != 'dummy': h, d, fs = HEADFILES[HEAD]; o |= {(h, d, f) for f in fs.split()}
    for p in PARTS.values():
        if p.get('src') == 'pack': continue
        h = SRC[p.get('src', 'cloth')]; o.add((*h, p['npz']))
        for k in ('json', 'body'):
            if k in p: o.add((*h, p[k]))
        for k, e in (('tex', '_c.png'), ('bump', '_h.png')):
            t = p.get(k)
            if t and k == 'bump' and p['mesh'] == 'gear': o |= {(*h, t + '_c.png'), (*h, t + '_r.png')}
            if t and t.endswith('.png'): o.add((*h, t))
            elif t and t.startswith('w_'): o.add((*h, t + e))
    return sorted(o)
if __name__ == '__main__':
    for h, d, f in files(): print(h, d, f)
