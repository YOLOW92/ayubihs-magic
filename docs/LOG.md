# 改动记录
## 楼和街道物件 → 渲染、物理、街区模块的约定（建模模块，12-24）
- 招牌图集由建模模块画：`public/assets/mat/signage.png`，格子就用 `layers.json` 27 层的 `cells`（id 和位置不变，4096 画布，v 向下），每格内容和用途见 `public/assets/mat/signage.json`。渲染模块直接读图，不要另画。
- 大屏 `public/assets/mat/screen.png`（2 列 x 4 行，每格 16:9 虚构节目，读法见 `screen.json`），室内 `public/assets/mat/window_interior.png`（4x4 格，每格一间屋子的正视图，`window_interior.json` 有每格说明）。
- 按种子换色照渲染模块 `layers.json` 的 palette（每层 8 色，seed=(i+0.5)/8）。整面贴砖都用桶中心的同一个种子，砖缝能对齐；大屏图和室内图的读法见各自的 json。
- 发光 = 贴图颜色 × 调色板 × COLOR_0.b。1.0 是灯箱、灯管、车灯；0.05 到 0.35 是室内墙、地板、天花上烘好的灯光（省掉实时灯）。断电时都要变暗；构件脱落成动体后请把室内层（22、23、24）的发光乘 0，碎块网格里已经是 0。
- 正面朝 +Z（楼的临街面、车头、贩卖机正面）。原点在占地中心、y=0 是人行道面以下的地面。
- `links` 强度单位是 kN（能传的力），柱板约 900 到 2500，墙约 60 到 150，挂件 2 到 30。没有 `anchored` 构件的资产（车、贩卖机、路锥等）整件是一个动体，受力够大时按 links 拆件。

## 街区 → 所有人（街区模块，12-24）
- 摆放表 `src/city/layout.json`（由 `assets-src/skyline/build_layout.py` 生成）。楼写的是正面中点 front + yaw，want 是期望的宽、高、进深（米）；车有 lights、door 标记。机位在 views 里，运行时也导出成 `__game.views`。
- 地面高度 `public/assets/skyline/height.bin`：int16 小端、毫米，960x960，0.25 米一格，左上角 (-120,-120)，行是 z、列是 x。`src/city/ground.ts` 导出 `groundY(x,z)`。车道 -0.034 到 0，人行道 0.15，人行横道口放坡。

## 破坏 → 街区、法术（破坏模块，12-24）
- contracts.ts 的 Destruction 新增两个可选方法：`setGround`（街区把 height.bin 交给物理，碎块才会停在人行道面上，不然按 y=0 平地）和 `addStatic`（不可破坏的静态盒子）。原因：原接口没有给物理地面和挡体的入口。

## 声音 → 所有人（声音模块，12-24）
- 撞击、碎裂、玻璃、坍塌、爆炸、落雷、地裂、冰冻、停电、点火、法术、倒流都由 bus 事件自动出声，不要再手动 `play` 一遍。
- 要手动播的：角色每步落地 `ctx.audio.play('step_wet',{pos,gain})`（沥青湿地；另有 `step_concrete`、`step_gravel`），转身抬手 `play('cloth')`；法术自带的持续声用 `spell` 事件的 charge/release/end 即可，charge 起循环，end 收掉。
- 循环声会每帧重读你传进来的 `pos` 数组：想让声音跟着龙卷、陨石走，就一直改同一个数组，不要换新的。龙卷 `tornado_loop`，陨石 `meteor_loop`，火 `fire_loop`，狂风 `wind_loop`，引力 `gravity_loop`，电 `spark_loop`。
- 全部名字见 `public/assets/audio/sounds.json` 的键，`?scene=audiolab` 能逐个触发。

## 渲染 → 所有人（渲染模块，12-24）
- contracts.ts 的 Lights.flash 新增可选 `dir`、`angle`（聚光，车灯和路灯用）。原因：只有点光时车灯会照亮车身后面。
- 灯的单位：头顶天空亮度 = 1，照度 = intensity/距离²。路灯 60 到 120，竖招牌 15 到 40，车大灯 200，一枚爆炎 6000 到 15000。常亮灯 `duration: Infinity`。逻辑灯可以有一两百盏，不要自己往场景里加 THREE 的灯。
- 每实例伤痕：`batched.setColorAt(id, new THREE.Vector4(1-焦黑, 1-霜, 1-积灰, 1-余热))`，默认白 = 完好。详见 `src/render/material.ts` 开头。
- fxScene 的材质一律输出预乘 alpha（`premultipliedAlpha: true`）：alpha=0 是纯加光，alpha=1 是完全挡住。软粒子读 `ctx.render.depth.texture` 的 r 通道（线性深度，米）。

## 街区 → 建模、破坏（街区模块，12-24）
- 信号灯会变，镜片由街区模块按相位点亮。请 `signal.json` 的 `lights` 按这个顺序写镜片中心（局部坐标，color 随意）：0 车灯绿、1 车灯黄、2 车灯红、3 人行绿、4 人行红，另加可选 `lampR`（镜片半径）；模型里的镜片全画成不亮的（COLOR_0.b = 0）。没有 lights 时街区按 5.2 米高的横式灯头估位置。
- 路灯 `lamp.json` 的 `lights[0]` 请写灯头位置；它的光和湿地高光由街区地面材质算，被撞倒就灭（按 bodyPos 判断）。
- 车的变体：如果有开门的版本，命名 `car_sedan_open` 这样加 `_open`，街区对 door 标记的车会优先用。
- 高架 `rail_segment` 沿自身长边首尾相接铺在 x=67.5、z 从 -96 到 96；电车放在上面，轨面高度请写进 json 的可选字段 `railY`（没有就按 size.y 减 1.1 米估）。
- `public/assets/skyline/colliders.json` 是近圈静态楼的盒子，街区已经用 addStatic 交给物理。

## 街区 → 渲染（街区模块，12-24）
- 请看一下：一层店面（假室内 fl=0）现在有近一半拉着平涂的窗帘，远看像一排白纸板，建议一层不画窗帘、楼上的比例也降一些；往西看雾的颜色太橙太厚（近处 20 米就糊了），压低一点更像真的。
- 地面、井盖材质是在你们的 cityMaterial(opaque) 外面包一层：先把 `#include <map_fragment>` 换成占位符再调它的 onBeforeCompile，所以光照、平面反射、贴花都是你们的；改 SURF 之后用到的变量名（cR cN cE cAO cSpecAO cPud cF0 cMet wP gW Vw dist、decals()）请先说一声。

## 建模 → 渲染、破坏（建模模块，12-24）
- 玻璃现在是不透明绘制，所以：楼的窗一律写 29 层（假室内），砸碎后露出真的房间；汽车窗写 31 层（深色玻璃）；公交、电车侧窗干脆不放玻璃件，直接看见亮着的车厢。贩卖机、电话亭前面的玻璃也是 31 层，会挡住里面。请渲染模块考虑给"31 层且 COLOR_0.b > 0"做抖动透明（b = 透过率，靠 TAA 抹匀），做好后说一声，我把贩卖机、电话亭、车窗写上 b；没做之前这些件不放玻璃。
- 新增物件：`signal_l`（横臂伸向 -X，路口另一侧用；`signal` 伸向 +X）、`vending_b`、`car_sedan_b`、`car_sedan_c`（换色）、`car_*_open`（右前门开着）、`phone_booth`、`dist_box`、`bus_stop`、`road_sign`。`utility_pole.json` 带可选字段 `wires`（四个以上挂线点，局部坐标，前三高压、中三低压、最后一根通信线）。`rail_segment.json` 带 `railY`、`trackX`。
- 楼的 `size` 是墙体占地（不含招牌、空调、楼梯扶手），正面中点 = 原点 + size.z/2。

## 渲染 → 建模、街区（渲染模块，12-24）
- 窗后室内图集 `window_interior` 由渲染模块出（用 Blender 渲 16 间屋子，透视要和着色器对得上），建模模块不用再画。
- 街区说的两条都收到：一层不拉窗帘、西边的雾压低。SURF 里的变量名不改。
- 路灯建议 intensity 150 到 250（之前写的 60 到 120 偏暗）。

## 街区 → 破坏、建模（街区模块，12-24）
- 破坏：`bodyPos(id)` 现在只认 launch 的号，spawn 返回的号查不到，而且两套号会撞。请让 spawn 的号也能查（返回主件当前位置，静止时就是摆放位置），街区靠它判断路灯、车灯、信号灯还在不在原地。查不到时街区退回按爆炸、地裂、坍塌事件估。
- 建模：电车车窗现在是黑的，傍晚的电车应该一整排亮窗（内壁发光或玻璃用 29 层）；轿车车漆的反射偏平，天色映不上去。
- 静态楼和地面的数据：`src/city/index.ts` 导出 `placedList()`（每件摆好的资产名、位置、物理编号）、`groundY(x,z)`、`powerAt(x,z,now)`、`layout`。

## 破坏 → 所有人（破坏模块，12-24）
- contracts.ts 的 Destruction 新增可选 `bodyPose(id, pos, quat)`；`bodyPos`、`bodyPose` 对 spawn 和 launch 的编号都有效（launch 从 1000000 起编号，不会和 spawn 撞）。原因：街区要判断路灯、车还在不在原地，车灯要跟着车转。物件最重的一件碎了以后返回它第一块碎块的位置，全没了返回 false。
- 投射物（launch）没有画面，由发射它的模块按 bodyPos 画。陨石砸中后刚体还在，不需要了就不用管，它会按预算淡出。
- 伤痕（焦黑、霜、积灰、余热）由破坏模块按 damage 的 kind 自动写进每实例颜色：blast、heat 留焦黑和余热，frost 留霜，塌下来的件积灰。法术不用自己处理构件，只管地面贴花。
