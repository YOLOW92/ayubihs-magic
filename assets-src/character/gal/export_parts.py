"""导出用的件表：每件从哪台机器、哪个脚本的哪个网格来。美术定稿后只改这里，再跑 export.sh。
每行：名字 → dict(
  npz   文件名（各脚本都写 v_rest 立裁姿势 / f / vt ft 逐角贴图坐标）；src 数据目录的键（见 SRC）
  mesh  进哪个网格：coat 布 / gear 硬料和安全裤 / skin 皮 / hair 头发
  tri   目标三角数；grid=(每圈点数, 保留几行) 的规整网格按行抽，不走通用减面；maxlen 减面后最长边（米）
  tex bump   颜色图、高度图（写不带 _c.png 的名字）；color 线性底色（没有颜色图时用）；mul 颜色再乘多少
  cloth 布料号（0 衬衫 1 开衫 2 格子裙 3 袜子 4 蝴蝶结 5 腰头）；rough 粗糙；fuzz 绒
  w     权重规则：torso 抄躯干和上臂 / skirt 裙子 / shorts 只胯和大腿 / leg 小腿脚 / foot 脚掌脚趾 / belt 胯腰 / bow 蝴蝶结 / body 身体本来的 / head 全头
  dens  贴图里占的密度倍数；split 长条裁成几段放
)"""
from os import environ
SRC = dict(cloth=('sim', '/content/gal/work/'), hair=('fxb', '/content/gal/work/'), head=('fxb', '/content/head/a/'))      # 机器别名（ssh_config 里的）、目录
BASE = ['body.npz', 'groups.npz']            # 身体必须和衣服是同一版，跟着 cloth 取
LEATHER, SOLE, RUBBER = (.012, .012, .013), (.010, .010, .011), (.02, .02, .022)
ART = environ.get('ART', 'rt')               # 上身：rl = 占位衬衫；rt = 参考图衬衫加蝴蝶结
PARTS = {
    'skirt': dict(npz='w_rl_skirt.npz', mesh='coat', grid=(288, 9), tex='plaid', bump='w_rl_plaid', cloth=2, rough=.82, fuzz=.04, w='skirt', split=3, per=.196, dens=.8),
    'waist': dict(npz='w_rl_waist.npz', mesh='coat', tri=500, color=(.012, .012, .014), cloth=5, rough=.55, fuzz=0, w='belt'),
    'sockL': dict(npz='w_rl_sockL.npz', mesh='coat', tri=1500, tex='rib', bump='w_rl_sock', color=(.80, .80, .79), cloth=3, rough=.88, fuzz=.06, w='leg'),
    'sockR': dict(npz='w_rl_sockR.npz', mesh='coat', tri=1500, tex='rib', bump='w_rl_sock', color=(.80, .80, .79), cloth=3, rough=.88, fuzz=.06, w='leg'),
    'shorts': dict(npz='w_shorts.npz', mesh='gear', tri=1300, color=(.012, .012, .014), rough=.75, kind=0, w='shorts'),
    'shoe': dict(npz='w_rl_upper.npz', mesh='gear', tri=3400, color=LEATHER, rough=.24, kind=1, w='foot'),
    'strap': dict(npz='w_rl_strap.npz', mesh='gear', tri=700, color=LEATHER, rough=.24, kind=1, w='foot'),
    'sole': dict(npz='w_rl_sole.npz', mesh='gear', tri=1500, color=SOLE, rough=.55, kind=2, w='foot'),
    'legs': dict(npz='w_skin_ref_low.npz', mesh='skin', tri=9000, mask='vis', vcol='c', rough=.48, w='body', grow=1),
    'neck': dict(npz='w_dneck.npz', mesh='skin', tri=500, mask='vis', uv='sph', color=(.80, .56, .46), rough=.48, w='body'),
    'head': dict(npz='w_dhead.npz', mesh='skin', tri=2400, uv='sph', color=(.80, .56, .46), rough=.48, w='head'),
    'hair': dict(npz='hair.npz', src='hair', mesh='hair', json='hair.json', body='body.npz', tex='hair.png', w='chain'),
}
if ART == 'rl': PARTS.update({
    'shirt': dict(npz='w_rl_blouse.npz', mesh='coat', tri=9000, tex='w_rl_blouse', bump='w_rl_blouse', cloth=0, rough=.75, fuzz=0, w='torso', maxlen=.05),
    'btn': dict(npz='w_rl_blousebtn.npz', mesh='gear', tri=480, color=(.82, .81, .78), rough=.25, kind=1, w='torso'),
})
else: PARTS.update({
    'shirt': dict(npz='w_rt_shirt.npz', mesh='coat', tri=9000, tex='w_rt_shirt', bump='w_rt_shirt', cloth=0, rough=.75, fuzz=0, w='torso', maxlen=.05),
    'cuffL': dict(npz='w_rt_cuffL.npz', mesh='coat', tri=500, tex='w_rt_cuffL', bump='w_rt_cuffL', cloth=0, rough=.75, w='torso'),
    'cuffR': dict(npz='w_rt_cuffR.npz', mesh='coat', tri=500, tex='w_rt_cuffR', bump='w_rt_cuffR', cloth=0, rough=.75, w='torso'),
    'pocket': dict(npz='w_rt_pocket.npz', mesh='coat', tri=160, tex='w_rt_pocket', bump='w_rt_pocket', cloth=0, rough=.75, w='torso'),
    'badge': dict(npz='w_rt_badge.npz', mesh='coat', tri=120, tex='w_rt_badge', bump='w_rt_badge', cloth=4, rough=.55, w='torso', dens=3),
    'bow': dict(npz='w_rt_bow.npz', mesh='coat', tri=2600, tex='w_rt_bow', bump='w_rt_bow', cloth=4, rough=.5, fuzz=.05, w='bow', dens=1.5),
    'knot': dict(npz='w_rt_knot.npz', mesh='coat', tri=300, uv='sph', color=(.0110, .0185, .0612), cloth=4, rough=.5, w='chest'),
    'bowband': dict(npz='w_rt_strap.npz', mesh='coat', tri=300, uv='sph', color=(.0110, .0185, .0612), cloth=4, rough=.5, w='torso'),
    'btn': dict(npz='w_rt_btn.npz', mesh='gear', tri=480, color=(.84, .83, .80), rough=.22, kind=1, w='torso'),
    'belt': dict(npz='w_rt_belt.npz', mesh='gear', tri=900, color=LEATHER, rough=.35, kind=1, w='belt'),
    'buckle': dict(npz='w_rt_buckle.npz', mesh='gear', tri=300, color=(.55, .55, .56), rough=.24, kind=1, w='belt'),
    'loops': dict(npz='w_rt_loops.npz', mesh='gear', tri=160, color=(.36, .47, .60), rough=.85, kind=0, w='belt'),
})
def files():
    """(机器, 目录, 文件) 一览"""
    o = {(*SRC['cloth'], f) for f in BASE}
    for p in PARTS.values():
        h = SRC[p.get('src', 'cloth')]; o.add((*h, p['npz']))
        for k in ('json', 'body'):
            if k in p: o.add((*h, p[k]))
        for k, e in (('tex', '_c.png'), ('bump', '_h.png')):
            t = p.get(k)
            if t and t.endswith('.png'): o.add((*h, t))
            elif t and t.startswith('w_'): o.add((*h, t + e))
    return sorted(o)
if __name__ == '__main__':
    for h, d, f in files(): print(h, d, f)
