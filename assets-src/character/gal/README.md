# 主角的生成脚本

主角是二十四岁的成年人，原创角色，cosplay 穿搭：粉色短发，白色短袖衬衫放在裙子外面，藏青底细斜条领带，浅蓝格子百褶裙配黑色安全裤，白色及膝袜，黑色粗跟乐福鞋，脖子上一条项圈。

身体用 MakeHuman 底模改比例，衣服由程序裁片、缝合、做布料垂坠，头和头发来自一件 CC0 作品。最后合成一个模型文件，游戏里读的是 `public/assets/character/gal.*` 和 `gal_*.webp`。**只想改代码、玩游戏的话不用跑这里的任何东西**，成品已经在仓库里。

## 要准备什么

- Python 3：`numpy scipy numba scikit-image pillow opencv-python shapely trimesh embreex fast_simplification`；Blender 5.3（取头的网格、出图）；ImageMagick（拼图用 `montage`）；Node（自检用，先 `npm ci`）。
- [MakeHuman](https://github.com/makehumancommunity/makehuman) 的 `data` 目录，放到 `work/char/dl/mh/makehuman/data/`。
- 头的原文件 [Selunae Bust](https://www.blenderkit.com/asset-gallery-detail/0941f2e7-98e9-49a3-8c6a-6a99e7be222d/)，存成 `work/real/a/selunae/s.blend`。同一目录还要两张图：`col.jpg` 是文件里那张脸的底色图，`clean.png` 是把它脸上的纹身和雀斑擦掉以后的样子。擦图这一步没有脚本，要自己做。

所有命令都在仓库根目录敲，中间文件全在 `work/`。

## 从头做一遍

```bash
G=assets-src/character/gal; export GALW=work/gal/work_final/

# 1 身体：底模加变形目标，调成九头身，再分组（头、脖子、手、腿……）
python3 $G/body.py && python3 $G/lib.py
python3 $G/meas.py                      # 量围度，核对骨头名字、腿骨长、胯高，不对会直接报错

# 2 衣服：安全裤 → 裙子 → 衬衫 → 领带、袜子、鞋，一层层算，外层把里层当碰撞体
python3 $G/ref_top.py

# 3 头：取网格 → 接到身体的脖子上 → 底色 → 眼球 → 拆成导出用的小件
mkdir -p work/gal/sel/cloth work/gal/sel/out && cp $GALW/{body,groups,w_skin_ref_top}.npz work/gal/sel/cloth/
blender -b --python $G/head/selunae/dump.py -- work/real/a/selunae/s.blend work/gal/sel/
for s in fit tex eye; do python3 $G/head/selunae/$s.py; done
python3 $G/export_sel.py work/gal/st7n/pack/

# 4 导出：按件表把要用的文件放到一处，减面、烘贴图、写模型
python3 $G/export_parts.py | while read -r d f; do mkdir -p "work/galexp/stage/$d"; cp "$d$f" "work/galexp/stage/$d"; done
ART=rt HEAD=selunae python3 $G/export.py
cp work/galexp/out/gal* public/assets/character/
```

## 自检

```bash
python3 $G/export_view.py stand 0       # 把导出的模型读回来画几格：姿势 rest stand stride reach squat；0 全身 1 上身 2 脚
node tools/bundle.mjs $G/export_anim.ts work/export_anim.mjs
GAL=1 node work/export_anim.mjs dump 3  # 用游戏自己的代码把全套动作跑一遍，每 3 帧存一次骨头矩阵
mkdir -p work/galexp/anim && mv anim.bin anim.json work/galexp/anim/
python3 $G/export_check.py 6            # 每 6 份量一次：哪件从哪件里戳出来、最深多少、在哪个动作
```

## 每个文件

| 文件 | 做什么 |
|---|---|
| `body.py` | 身体。身高、头、围度、四肢粗细在开头的常数里；改了要从第 1 步重来 |
| `lib.py` | 给别的脚本用的接口：`Body`、姿势、分组、权重 |
| `meas.py` | 尺寸核对 |
| `wear.py` | 裁缝铺：平面裁片 → 剖分 → 摆到身上 → 缝合 → 垂坠 → 在裁片上画贴图 |
| `tops.py` `bottoms.py` `shoes.py` `kit.py` `people.py` | 上衣版型；裙子、安全裤、袜子；鞋；格子布、领带等小零件；试衣用的素色假人 |
| `summer.py` | 短袖衬衫、裙子、袜子的夏装底子 |
| `loafer.py` `ref_low.py` `ref_top.py` | 定稿的乐福鞋、下身、上身（直接跑 `ref_top.py` 就是整套） |
| `ref_look.py` | 同一套衣服换自然站姿或冲刺姿势各算一遍，只为出图 |
| `wear_render.py` `gpu.py` | Cycles 出图；有显卡就用显卡 |
| `head/selunae/` | 头：取网格、接脖子、底色、眼球、出图。改动写在里面的 `CREDITS.md` |
| `export_parts.py` | 件表：每件的来源、目标三角数、材质、权重规则。加件减件改这里 |
| `export.py` `export_sel.py` `export_head.py` | 合成、减面、烘贴图；把头拆成件；搬头的件 |
| `export_view.py` `export_anim.ts` `export_check.py` | 自检 |

## 坐标和接口

米；+Y 向上，人朝 +Z，左手在 +X。T 字姿势时 52 根骨头的世界旋转都是单位阵。`v0` 是原站姿，权重和贴合在这里做；`B.pose(...)` 返回摆好的姿势，鞋底落在 y = 0，光脚底在 0.026。

```python
from lib import *
B = Body(); P, R, y = B.pose(rest())    # 关节位置、世界旋转、全部顶点
皮肤 = y[:B.nb]; 三角 = B.tri; 头皮点 = y[B.groups['scalp']]
w = B.weights(x); x2 = B.skin(x, w, stride())    # 任意网格抄身体的权重，跟着摆姿势
```

姿势有 `rest`（立裁，手臂垂下略外张）`tpose stand stride reach squat`，也可以用 `arm()` `leg()` `fingers()` 自己拼。

## 衣服

`w = Wear(名字, h=网格边长)`，`w.add(片名, 边, 摆放函数)` 加裁片，`w.sew(片, 边, 片, 边)` 缝，`w.build()`，再 `w.run([里层…])` 算垂坠。每件存成 `w_名字.npz`，里面 `v_rest` 是立裁姿势、`v` 是站姿，导出只用前者。

夏装：`ref_top.py` 里先 `low_shorts()`，再 `low_skirt()`，再 `top_shirt()`，顺序不能换。只改贴图或外层时，`KEEPW=rl_shorts,rl_skirt,rt_shirt,rt_tie` 能直接用上次的结果。

出图：`blender -b --factory-startup --python $G/wear_render.py -- ref_top.json 图名 --views front,side,back`，选项见文件开头。

## 模型文件

`gal.json` 写骨头、网格和贴图名，`gal.bin` 是顶点数据。

- 162 根骨头：52 根动作骨，`hood`（刘海）、`yoke`（领带），108 个控制点给裙子和头发。`skirt.nodes[左右][列][行]` 的列从后中到前中，行 0–2 归裙子，3–5 归头发，运行时解算。
- 四个网格：`coat` 布，`gear` 鞋、扣子、首饰、安全裤，`skin` 皮肤和脸，`hair` 头发。一共约 7.9 万个三角形。
- 安全裤只跟胯和大腿走，不给裙子控制点的权重，裙子怎么动它都不动。
- 贴图：`gal_c` 布料颜色，`gal_n` 布料法线，`gal_orm` 遮蔽、粗糙、绒光，`gal_skin` `gal_skin_n` 皮肤，`gal_hair` 发丝。
- 脸有四组表情：眨眼、笑、皱眉用力、张嘴；眼球单独转。

## 来源和许可

| 用在哪 | 来源 | 许可 |
|---|---|---|
| 身体底模、变形目标、骨骼、权重 | [MakeHuman](https://github.com/makehumancommunity/makehuman)，MakeHuman Community。只用成年体型的变形目标 | CC0 1.0 |
| 头、短发、项圈、耳坠 | [Selunae Bust](https://www.blenderkit.com/asset-gallery-detail/0941f2e7-98e9-49a3-8c6a-6a99e7be222d/)，Muhammed Ismayil，BlenderKit | CC0 1.0 |
| 衬衫、领带、裙子、安全裤、袜子、鞋、眼球贴图 | 这里的脚本生成 | 见 [LICENSE-ASSETS.md](../../../LICENSE-ASSETS.md) |

原文件里的眼睛材质和黑色上衣没有用。动作的来源见 [CREDITS.md](../../../CREDITS.md)。
