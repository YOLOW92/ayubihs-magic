# 改动记录
## 楼和街道物件 → 渲染、物理、街区模块的约定（建模模块，12-24）
- 招牌图集由建模模块画：`public/assets/mat/signage.png`，格子就用 `layers.json` 27 层的 `cells`（id 和位置不变，4096 画布，v 向下），每格内容和用途见 `public/assets/mat/signage.json`。渲染模块直接读图，不要另画。
- 大屏 `public/assets/mat/screen.png`（2 列 x 4 行，每格 16:9 虚构节目，读法见 `screen.json`），室内 `public/assets/mat/window_interior.png`（4x4 格，每格一间屋子的正视图，`window_interior.json` 有每格说明）。
- 按种子换色：`public/assets/mat/palette.json`，颜色 = palette[层号][floor(seed*16)]（8、10、19、21、26 层）；其余层种子只做小幅明暗和错位。整面贴砖用同一个种子，错位请只取 frac(seed*16) 的小数部分且对 3 到 7 层不做错位，否则砖缝对不齐。
- 发光 = 贴图颜色 × 调色板 × COLOR_0.b。1.0 是灯箱、灯管、车灯；0.05 到 0.35 是室内墙、地板、天花上烘好的灯光（省掉实时灯）。断电时都要变暗；构件脱落成动体后请把室内层（22、23、24）的发光乘 0，碎块网格里已经是 0。
- 正面朝 +Z（楼的临街面、车头、贩卖机正面）。原点在占地中心、y=0 是人行道面以下的地面。
- `links` 强度单位是 kN（能传的力），柱板约 900 到 2500，墙约 60 到 150，挂件 2 到 30。没有 `anchored` 构件的资产（车、贩卖机、路锥等）整件是一个动体，受力够大时按 links 拆件。

## 街区 → 所有人（街区模块，12-24）
- 摆放表 `src/city/layout.json`（由 `assets-src/skyline/build_layout.py` 生成）。楼写的是正面中点 front + yaw，want 是期望的宽、高、进深（米）；车有 lights、door 标记。机位在 views 里，运行时也导出成 `__game.views`。
- 地面高度 `public/assets/skyline/height.bin`：int16 小端、毫米，960x960，0.25 米一格，左上角 (-120,-120)，行是 z、列是 x。`src/city/ground.ts` 导出 `groundY(x,z)`。车道 -0.034 到 0，人行道 0.15，人行横道口放坡。

## 破坏 → 街区、法术（破坏模块，12-24）
- contracts.ts 的 Destruction 新增两个可选方法：`setGround`（街区把 height.bin 交给物理，碎块才会停在人行道面上，不然按 y=0 平地）和 `addStatic`（不可破坏的静态盒子）。原因：原接口没有给物理地面和挡体的入口。
