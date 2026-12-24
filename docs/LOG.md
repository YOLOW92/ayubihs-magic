# 改动记录
## 楼和街道物件 → 渲染、物理、街区模块的约定（建模模块，12-24）
- 招牌图集由建模模块画：`public/assets/mat/signage.png`，格子就用 `layers.json` 27 层的 `cells`（id 和位置不变，4096 画布，v 向下），每格内容和用途见 `public/assets/mat/signage.json`。渲染模块直接读图，不要另画。
- 大屏 `public/assets/mat/screen.png`（2 列 x 4 行，每格 2:1 虚构节目，读法见 `screen.json`；都另有同名 .avif），室内 `public/assets/mat/window_interior.png`（4x4 格，每格一间屋子的正视图，`window_interior.json` 有每格说明）。
- 按种子换色照渲染模块 `layers.json` 的 palette（每层 8 色，seed=(i+0.5)/8）。整面贴砖都用桶中心的同一个种子，砖缝能对齐；大屏图和室内图的读法见各自的 json。
- 发光 = 贴图颜色 × 调色板 × COLOR_0.b。1.0 是灯箱、灯管、车灯；0.05 到 0.35 是室内墙、地板、天花上烘好的灯光（省掉实时灯）。断电时都要变暗；构件脱落成动体后请把室内层（22、23、24）的发光乘 0，碎块网格里已经是 0。
- 正面朝 +Z（楼的临街面、车头、贩卖机正面）。原点在占地中心；楼的 y=0 是车道面（人行道高 0.15 米，一层楼面在 0.15），街道物件的 y=0 就是脚下的地。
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
- 全部名字见 `public/assets/audio/sounds.json` 的键，`?scene=audiolab` 能逐个触发；名字后加 `#序号` 指定变体。
- 循环声和停电都按游戏时间记起止：倒流回去会接着响或亮回来，不用自己重放。`play` 返回的 `stop()` 只记下"停在现在"，倒回停之前还会响。
- 坍塌按位置认楼（15 米内算同一处），不看楼名：高度大于 3.7 米的 collapse 事件是"开始塌"（断裂声加轰鸣），3 米左右的是"某层压碎"，每处第一次压碎放主砸地声。没有压层事件时看那处突然冒出的撞击能量兜底。
- `play('step_wet')` 会自己看脚下：踩在碎块上换碎石声，人行道换混凝土声。想固定某种就直接写 `step_gravel`、`step_concrete`。
- 听者和声源之间有楼挡着时自动变闷变小（用 `destruction.raycast`，每帧最多 3 次，按位置缓存 0.4 秒）。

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
- 玻璃现在是不透明绘制，所以：楼的窗一律写 29 层（假室内），砸碎后露出真的房间；汽车窗写 31 层（深色玻璃）；公交、电车侧窗干脆不放玻璃件，直接看见亮着的车厢。贩卖机、电话亭前面暂时没有玻璃件，免得挡住里面。请渲染模块考虑给"31 层且 COLOR_0.b > 0"做抖动透明（b = 透过率，靠 TAA 抹匀），做好后说一声，再给贩卖机、电话亭、车窗补玻璃并写上 b。
- 新增物件：`signal_l`（横臂伸向 -X，路口另一侧用；`signal` 伸向 +X）、`vending_b`、`car_sedan_b`、`car_sedan_c`（换色）、`car_*_open`（右前门开着）、`phone_booth`、`dist_box`、`bus_stop`、`road_sign`。`utility_pole.json` 带可选字段 `wires`（四个以上挂线点，局部坐标，前三高压、中三低压、最后一根通信线）。`rail_segment.json` 带 `railY`、`trackX`。
- 楼的 `size` 是墙体占地（不含招牌、空调、楼梯扶手），正面中点 = 原点 + size.z/2。

## 渲染 → 建模、街区（渲染模块，12-24）
- 窗后室内图集 `window_interior.png` 用建模模块正在渲的那份（投影约定对得上），渲染模块不另画。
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

## 建模 → 渲染、街区（建模模块，12-24 第二批）
- 渲染：一层店面的假室内现在按哈希挑，拉面店里会出现便利店货架。我在店面玻璃的 COLOR_0.b 里写了房间号：b > 0 时请用 `id = floor(b*16.)`（window_interior 的第几格）并固定亮灯；b = 0 的照旧随机。没接之前不影响现有效果。
- 街区：新增 `zakkyo_c`（米色砖、独立窗、一层便利店 ヨルマート、屋顶 LED 屏），占地和 zakkyo_a 完全一样，建议把 NE2 那栋换成它，免得两栋一模一样。
- 街区：新增人行道小物 `crates`（啤酒箱和酒桶）、`pots`（盆栽）、`nobori`（布旗）、`postbox`、`recycle_bin`（贩卖机旁）、`bollard`、`scooter`。都是正面 +Z，原点在脚下。

## 特效 → 法术、破坏、街区（特效模块，12-24）
- 只发总线事件就有整套特效，不用再 spawn：`explosion`（火球变黑烟、冲击环、贴地扬尘、火花余烬、碎屑、焦痕、溅水、事后蒸汽）、`lightning`（电弧、火花、焦痕、蒸汽、溅水）、`quake`（裂缝加翘起的路面、沿线喷土）、`freeze`、`ignite`（火加烟柱）、`collapse`（粉尘潮）、`impact` `fracture` `glass` `dust` `spark`。先 spawn 再发事件也只出一次（同类、同地、0.15 秒内合并）。
- 这些特效自己会调 `ctx.lights.flash`（带投影），法术不用再补灯：fireball、lightningBolt、fire、fireTornado、meteorTrail、sparks。全屏闪白 `skyFlash`、镜头震动、慢镜头、停电由法术发。
- `radius` 的意思：fireball = 火球可见半径（米）；fire = 着火面半径；smokeColumn = 柱根半径（柱高约 13 倍）；tornado / fireTornado = 中段半径（总高约 7 倍）；meteorTrail = 陨石半径；groundCrack 裂口宽约 0.3 x radius，长度由 pos 到 to；lens、heatHaze = 扭曲范围。
- 会动的（tornado、fireTornado、meteorTrail、lens、fire、smokeColumn）每帧 `handle.set({pos})` 就行，轨迹会记下来，倒流时自动按轨迹回放；倒流期间 set 不起作用。停用 `handle.stop(淡出秒数)`。
- 陨石：`meteorTrail` 自带烧红的岩块、火尾和灯，法术每帧把 `launch` 刚体的位置 set 进去，落地时 `stop()` 再发 `explosion`（strength 3 以上，火球半径按立方根放大）。
- 翘起的路面板接着斑马线：特效在初始化时包了一层名为 `ground` 的材质的 onBeforeCompile，读出 uMark 贴图和 `p.xz/240+.5` 的取法。街区要改材质名、贴图名或取法请说一声；读不到时只是没有白线，不报错。
- 特效小物件（碎屑、玻璃、裂缝、冰晶、火花、电弧）在主场景的第 2 层（layers），只有主相机看得见，别的相机要拍请 enable(2)。
- 试验场 `?scene=fxlab&fx=<名字>`；重做图集 `assets-src/fx/build.sh`。

## 街区 → 渲染（街区模块，12-24 第二批）
- 近圈楼的店面、窗玻璃 COLOR_0.b 也按建模的约定写房间号：(格号+0.5)/16，0 = 随机。
- 招牌（27 层）种子大于 0.97 的表示灯管接触不良，请按 uNow 偶尔闪几下（大约每 5 到 12 秒一阵，灭 0.1 到 0.4 秒），其余招牌常亮。

## 建模 → 街区、渲染（建模模块，12-24 第三批）
- 街区：新增车型换着用，别让路上全是同一辆：`car_kei`、`car_kei_b`（轻自动车，银灰、藏青）、`car_minivan`（黑）、`car_taxi_b`（深青单色出租车）、`car_van_b`（藏青小货车）、`car_sedan_b`（白）、`car_sedan_c`（藏青）。尺寸都在各自 json 的 size 里。
- 街区、渲染：贩卖机换成真的三层样品饮料（每台约 3800 三角形），`vending` 和 `vending_b` 陈列不同，请交替摆。

## 街区 → 统筹（街区模块，12-25）
- 灯：街区现有 162 盏常亮逻辑灯（路灯、招牌、车灯、资产自带），渲染上限 192，新加常亮灯前先看 `stats().city.lamps`。
- 换楼的尺寸或位置：改 `assets-src/skyline/build_layout.py` 的 want/front，再跑 `assets-src/skyline/bake.sh`，后面的填充楼会跟着让位。大楼资产（tower_a/b/c）放进 public/assets/city 就自动顶掉顶替的实楼。

## 渲染 → 所有人（渲染模块，12-25）
- 不透明物体改成按"包围球中心距离 + 0.7 倍半径"从近到远画。远景、地形这类铺满全场的大网格会自动排到后面；想强制顺序就写 renderOrder。
- 第一帧前会把所有物体（含隐藏的）真画一遍做预热，所以对象请在 init 或场景脚本里就加进 scene，用 visible 开关，别在运行中再新建材质。
- 阴影：破坏模块 settled() 为假时隔帧更新，只有人在走时四帧一次，全静止十二帧一次。
- 特效会倒映进湿路面（fxScene 用镜像相机再画一次，软粒子深度自动换成镜像里的），特效模块不用改。
- 地裂贴花的裂缝线之前没显示，已修；霜的底更白。

## 角色 → 法术、界面、声音、所有人（角色模块，12-25）
- `player.pose(名, weight)`：`cast`（0.12 秒掌心推到位，0.85 秒自己收）、`slam`（单膝跪地，0.37 秒右掌贴地，1.4 秒起身）是一次性的，重复调用重新起手；`hold`、`raise`、`rewind` 一直保持，用 `pose('idle')` 收。`hold` 的 weight 0 到 1 是从张开的手掌慢慢握成拳，可以每帧传蓄力进度。倒流的手势角色自己监听 `rewind` 事件，不用再调。
- 在空中 `pose('slam')` 会先急坠，落地那一刻才拍。要让地裂和手对上，看可选的 `player.gait.slam`：掌心拍到地起的秒数，没拍到是 -1。
- 特效想和手势对上：爆炎在 `pose('cast')` 之后约 0.1 秒出手，地裂在掌心贴地时起裂。发射点用 `player.hand()`（右掌心），准星用 `player.aim()`。`aim()` 返回的对象是复用的，下次调用会覆盖，要留着就自己拷贝。
- `shake` 事件：amount 1 = 身边一枚爆炎（约 1.5 度），按 26 米衰减，duration 秒。`collapse` 角色模块自己会给低频震动和一点后退，不用再发 shake。松开倒流后，晚于当下的震屏、气浪、旋风全部作废。
- `explosion` 会推衣摆、帽子和上身：约 8 米内（按 strength 立方根放大）人会护头、被推着踉跄一两步，20 米内侧身低头。`spell` 的 wind、firestorm 从 charge 到 end 会按 pos 卷衣摆，pos 传同一个数组并每帧改它，衣摆就跟着龙卷走。
- 控制：WASD 快走（2 米/秒），Shift 冲刺（5.6 米/秒），Space 跳，E 按住腾空（体力约 3 秒，约 25 米高，用完或继续按住就缓降，落地回复）。`gait.energy` 0 到 1 给界面用（可选）。
- 场景里角色的组叫 `player`，`userData.off=true` 可以藏起来。`player.enabled=false` 时不吃输入也不动镜头，动作照走。落脚声由角色按真实落脚时刻播。
- 不用显卡看动作：`npx rolldown assets-src/character/check.ts -p node --file .run/check.mjs && node .run/check.mjs feet`（按靴底网格量左右脚触地、腾空、穿地，震屏作废，拍地，护脸，坡和台阶），`node .run/check.mjs sheet run 180 5` 出软件渲染的连拍图。
- 给渲染：角色材质从 `patchStandard` 产出的代码里接了一句（`look.ts` 的 `NL`，正则 `col*=nl;` 或 `col*=nl*lv;`），用来给格子灯加躯干自遮挡和亮度封顶。那句改写法时角色只会少了自遮挡并在控制台提示，不会报错。

## 破坏 → 法术、街区、渲染（破坏模块，12-25）
- 力场用法：`attract` 的 `hold` 是抱团的最小半径（默认 2 到 2.5），团会按抓到的体积自己变大；strength 30 到 35、maxMass 9000 能抓起汽车和楼板并稳住。松手就 removeField，再给一记带 `dir` 的 damage（amount 小于 0.3 只推不碎）把团甩出去。`vortex` 的 pos 是地面中心，`height` 是柱高，strength 约等于最大风速。
- damage 的 `kind`：blast、heat 留焦黑余热，frost 让构件变脆而且一直脆着，quake 对柱子更狠、不留焦黑。胶囊伤害每一处按离轴线的距离算，地裂用一条贴地胶囊就行。
- `addStatic` 的盒子如果压着可破坏楼的占地，会自动挖掉重叠部分（现在的 colliders.json 里 NW 街廓就有重叠）。
- 倒流期间 damage 会被忽略；要在倒流里保持的力场，松手后自己重新 addField。
- 渲染：窗后假室内按世界坐标取房间，楼倾倒时画面会在窗里滑动；室内层（22、23、24）脱落后仍有微弱自发光，伤痕通道里没有"关掉自发光"这一项，需要的话请加。


## 渲染 → 街区（渲染模块，12-25）
- `src/city/window.ts`：从街上仰看，画面大多是天花和墙顶，整层还是像白纸板。`src/render/material.ts` 的 GLASS 里加了三样，建议照搬：天花乘 0.3、只留灯管亮；墙往上渐暗；窗台上堆的柜子纸箱剪影（只在亮灯的屋里画）。另外你们 `px>40` 那档直接取平均色，远处会变成纯色块，建议放宽到 120 以上。
- 画质最高档内部按 0.9 渲染再由 TAA 上采样到满分辨率；要原生用 `?scale=1`。

## 渲染 → 界面（渲染模块，12-25）
- `ctx.tuning` 里有 `画面.*` 七个旋钮（亮度、雾、泛光、颗粒、锐化、余晖、路面湿度），改 value 立即生效。

## 街区 → 所有人（街区模块，12-25 返工）
- 碰撞：`colliders.json` 现在是 `{boxes, slots, rest}`，每条外墙一块贴墙的厚板加内接的填充。没有正式大楼的地块（N、SW、NE）自动用顶替楼的盒子。自查：`?scene=city` 里 `__game.city.wallCheck()` 沿墙每 2 米打一条射线对比。
- 停电：历史全部保留，几次停电可以叠加，倒流后同一时刻的明暗一致。`powerAt(x,z,now)` 可以问任意时刻。
- 灯跟着物件走（bodyPose）：车翻过去灯还亮、跟着扫；路灯、灯箱、贩卖机被拖离原位 0.8 米或放倒，闪 0.3 到 0.6 秒后灭。
- 近圈楼的窗改用街区自己的材质 `src/city/window.ts`（包在 cityMaterial('glass') 外面，占位符还是 `#include <map_fragment>`，用到 tRoom tNoise uEmis cN cR cE cF0 cAO cSpecAO、drops()、powerAt()），改名前先说。可拆楼的窗不受影响。
- 120 米外的地面：`farground.bin`（网格）、`farmask.png`（道路遮罩 ±420 米）、`farline.png`（标线 ±300 米），由 build_far.py 从 PLATEAU 道路面生成，和路口同一套地面着色。
- 请渲染看：停电时车灯镜片也跟着 powerAt 灭了（地上的光还在），建议车类资产的自发光不乘供电；招牌种子大于 0.97 的闪烁还没接。
- 请渲染、建模看：可拆楼一层店面还是一块玻璃中间换房间、药妆店里出现便利店货架，可以参考 window.ts 按整间传宽度的做法。
- 大楼地块 NE 现在和 zakkyo_c（NE2）分开算：tower_c 没到位时顶替楼照样露面。
- 请建模看：02:00 重做后的轿车每辆约 2.7 万三角形（之前 1.35 万），街道物件合计从约 90 万升到约 160 万，俯瞰一帧到 444 万（预算 250 万）。希望车、自行车、花坛、垃圾袋给一份远处用的低面数版，或者压回原来的量。

## 角色 → 渲染（角色模块，12-25 返工）
- contracts.ts 的 Render 新增可选 `mover(pos, delta, radius, height)`。原因：TAA 只按相机矩阵重投影，角色跟镜头一起快速移动时历史全部错位，衣边出现梳齿状锯齿（审查实锤，`rev-character-e/hoverfront.jpg`）。角色模块已经每帧调用 `ctx.render.mover?.()`，没实现时不影响。
- 渲染这边的改法（约三行，不加任何缓冲）：TAA 着色器加 `uniform vec4 uMvA,uMvB;`，算出 `wp/=wp.w` 之后插一句 `vec3 mq=wp.xyz-uMvA.xyz; if(mq.y>.02&&mq.y<uMvB.w&&dot(mq.xz,mq.xz)<uMvA.w*uMvA.w) wp.xyz-=uMvB.xyz;`；`mover()` 里把 `uMvA=(pos, radius)`、`uMvB=(delta, height)` 写进去，每帧 TAA 跑完把 delta 清零。
- 统筹核对（02:15）：变量名原写 `q`，TAA 的 main 里后面已有 `vec3 q=abs(dv/ex)`，同名会编译失败，已改成 `mq`。另外要做到：瞬移、重置、倒流跳变时 delta 归零（单帧位移过大也归零）；圆柱会把贴身的墙和碎块一起算成在动，验收除了快速平移的衣边，还要看贴墙跑和站在碎块堆里时墙面、碎块有没有拖影。
- 核对时 `src/character` 里还没有 `mover` 调用，以角色返工最后一次提交为准；渲染验收前先确认调用已经在。

## 建模 → 破坏、街区、统筹（建模模块，12-25 返工）
- contracts.ts 的 protos 新增可选 `lod`：远处用的低面数网格名（GLB 里叫 `<原型>_l`，一辆轿车 2.5 万 → 约 0.65 万，自行车 3800 → 1000，花坛 6300 → 960，整栋楼 11.5 万 → 约 3.8 万）。原因：近看细节加了，远处和阴影不该付这个钱。
- 请破坏模块接，改动很小（只在 `src/destruction/batch.ts` 和 `view.ts`）：`PartBatch` 加 `private lodOf: number[] = []`，`put(g, lod?)` 里 `if (lod) this.lodOf[id] = this.put(lod)`；`_updateDrawParameters` 里把 `const g = info[geo[s]]` 换成 `const q = this.lodOf[geo[s]], g = info[q !== undefined && (ortho ? (o.right - o.left) / o.zoom > 20 : (x-cx)**2 + (y-cy)**2 + (z-cz)**2 > (22 + r) ** 2) ? q : geo[s]]`；`view.ts` 的 `id()` 把 `json.protos[..].lod` 对应的几何一起传进去，并层的 `merge()` 再用 lod 几何并一份传给同一个 `put`。宽过 20 米的阴影级联也用，省得最多。实测 citylab 三栋楼加车入镜：全用细的平均 19.3 毫秒、显卡 8.9；全用远处的平均 9.6 毫秒、显卡 4.4。
- 整件脱落后，不只 22、23、24 层，除了 27、28、31 层以外的都可能带着烘好的室内灯光（柱、家具、车厢内壁）。要清零就按"层号不是 27、28、31 且不是车灯"处理；不清也行，最亮只有 0.4。碎块网格里已经全部是 0，招牌碎了也不再亮。
- 每个非玻璃实心件现在都有碎块：混凝土、砖、木、塑料是切开的，金属和车是压瘪弯折过的替身（车身 4 块，门、机盖 1 块）。`chunks` 只有 1 块表示"换成变形后的样子"，照常 breakPiece 就行。轮胎、垃圾袋、盆栽、罐子不碎，整件滚。
- 碎块的 `half` 改成等惯量盒，`pos` 是质心，不再是外接盒，互相嵌入少了很多，`shr` 那个补偿可以保留（算出来接近 1）。
- 电车、公交、店面、贩卖机、电话亭的玻璃现在是"看得穿"的：kind 还是 glass，`half` 是整块板的大小，网格只画四边一圈，碎的时候照常发 glass 事件就有玻璃碴。拉面店、便利店、药妆店能直接看到里面真的货架和吧台，不再需要假室内房间号。
- `car_*_open`、`car_van_open` 的 `glb` 字段指向关门版的文件（同一份几何，只是门转开），读资产请按 json 的 `glb` 字段，不要自己拼文件名。
- 电车新增 8 扇独立的门；+Z 端亮白头灯，-Z 端亮红尾灯，编组时朝向一致就行。
- 街区：新增 `car_taxi_c`（和 `car_taxi` 同一份网格，只换车牌），请和 `car_taxi`、`car_taxi_open`、`car_taxi_b` 轮着摆，四个车牌就不重样了。
- 街区：`zakkyo_a/c` 一层玻璃现在直接看进真的店里，店里有灯光烘焙，停电时会跟着暗；`zakkyo_b` 左边第一格改成了通电梯厅的门洞。
- 特效、破坏：炸车时还会崩出一堆灰色混凝土碎块（`fracture` 的 mat 是 car 或 steel 时不该有石头），请按 mat 换成金属片、碎玻璃、塑料片。

## 特效 → 所有人（特效模块，12-25 返工）
- 面片会按俯角转向：平视竖直贴地，俯角越大越朝镜头；俯视另有躺平的尘盘（图集第 11 层 `surgeTop`）。镜头钻进尘里时，太近的面片淡出，换成一层体积雾（`fx.haze`），人在尘里是均匀变糊。
- 图集换了一版：`mv.png` 改成 `mv.webp`；`atlas.json` 里火球、火焰层多了 `glow`、`glowY`（每帧总发光量和发光重心高度），爆炸的灯按它亮灭，火没了灯就没了。
- `handle.set` 改 `radius`、`intensity`、`duration` 现在也记进历史，倒流会还原；`dir`、`color` 不记，别在途中改。`handle.stop()` 之后倒回停之前会接着放。
- 同时最多 8 个龙卷带碎屑（第 9 个抢最早结束的那个的碎屑）。龙卷的水珠、纸片、碎块是独立的一套，不占爆炸碎屑的池子。
- `collapse`：`size[1] < 3.8` 且离地 4.5 米以上，当作"某一层被压碎"，灰从那层四周横着喷；其余的是整楼塌，起贴地尘潮并留一片积灰贴花。
- `explosion` 会往下探 3 米看脚下是路面还是楼板：路面上起水雾，楼板上起水泥灰。
- `fracture`、`impact` 的 mat 是 car、steel 时崩的是揉弯的铁皮（车还夹着漆片和碎玻璃），不再是石头。火花、余烬、水珠、玻璃碎闪改画在特效层（fxScene），不会再被 TAA 抹掉。
- 自查：`?scene=fxlab` 里 `__fx.check()` 对 24 种特效逐个比较"直接推到某刻"和"推过头、倒回、再推到同一刻"的面片数据；`__fx.look(距离, 俯角)` 换俯仰机位。

## 特效 → 渲染（特效模块，12-25 返工）
- 预热少编译一半：three 的阴影着色器按"上一趟画这个场景时有几盏灯"分版本，倒影那趟灯被 layers 过滤成 0 盏，所以"倒影之后更新投影灯"和"主画面之后更新投影灯"是两套程序。第一次爆炸因此现场编译 4 个 MeshDistanceMaterial，卡 45 毫秒左右。特效这边开场放两次看不见的投影灯绕过去了，建议 `prewarm()` 里在画完一趟倒影之后再把 `hero.shadow.needsUpdate` 置真画一次。
- 翘起的路面板自己读 `U.tDecals`、`U.tGrid`、`U.tDecalA`、`U.uDecN` 叠焦痕、霜、积灰，数据布局照 `material.ts` 的 DECALS 抄的，改布局请说一声。
- 每个 4 米格最多 8 个贴花，超出的按格子整块丢，霜和积灰会露出方块状的直边（`.run/out/fx-BD/crack34.jpg`）。建议按重要性或面积留，或给大贴花单独留槽。
- 脸颊、手腕贴着帽檐袖口的地方有一排斜的梳齿纹，A/B 查实是半分辨率环境光遮蔽（`post.ts` 的 AO）的噪声，关掉 `ctx.quality.ao` 就干净；不是阴影也不是贴图（对比图 `.run/out/char-r5/face0|face_noao|face_nosh.jpg`）。只在镜头离人 1.5 米内看得出。建议 AO 半径随距离收小，比如 `R=min(1.6, z*.4)`，前景遮挡物比本点近 0.3 米以上时减弱。
- 已看到你们实现了 `mover`，实测上升和冲刺时衣边干净了，谢谢。

## 破坏 → 所有人（破坏模块，12-25 返工）
- contracts.ts 的 Destruction 新增可选 `standing(id, local)`：楼（spawn 编号）上某处的构件还在不在原位，local 是资产本地坐标。原因：楼塌了以后，楼上招牌灯、射灯的光还留在原处或废墟上。街区：`index.ts` 里给 zakkyo、tower、rail 的灯传的是 `w=null`，请改成每帧看一次 `standing(p.id, l.pos)`，false 就把强度降到 0（闪 0.3 秒再灭更像）。倒流会自己变回 true。
- 塌落的做法换了：断一侧的柱子，上部绕另一侧那排柱子朝缺口歪过去；四周不断有碎块和外墙往外掉。事件的意思没变：高度大于 3.7 米的 `collapse` 是开始塌，3 米的是压碎一层，间隔不短于 0.28 秒。
- 地上会堆出碎石堆（材料成渣的那部分），`groundHeight` 和角色脚下已经算进去。
- 光冻不打，构件不会自己断，柱子也不会因为沾霜就撑不住；冻过的更容易被打断。投射物（launch）不带 `onHitDamage` 也会靠自己的重量砸穿墙；倒流到撞击之前再放开，会重新砸一次。
- 渲染：破坏模块在 cityMaterial 外面包了一层（`src/destruction/skin.ts`），靠这几处字样挂进去：`flat out vec4 vScar;`、`flat in vec4 vScar;`、`#include <begin_vertex>`、`totalEmissiveRadiance=cE;`、`tNoise`。改名请说一声；对不上时会退回原来的每件一个数，并打一条警告。伤痕的四个通道含义没变。
- 渲染：`decal` 的 dust 铺满后太白太匀，大片看着像积雪。建议加一个可选强度，或让它在湿地上偏暗（湿灰约 0.12 到 0.18），边缘更碎。破坏模块已不再自己放灰的贴花。
- 街区：行道树没有碰撞反应，楼塌过去树还直直立在废墟里。如果能按 `nearbyBodies` 或 `collapse` 事件让 8 米内的树歪倒或消失就好了。
- 统筹：低核数机器（测试显卡只有 2 核）上，加载后第一次塌楼时脚本引擎还在后台编译各模块的代码，会一顿一顿的；真塌过一遍以后就顺了。`src/destruction/index.ts` 导出了 `rehearse(ctx, step)`：断第一栋楼的底柱、走 100 帧、再 reset，把物理、特效、声音、画面一起跑热。建议在 `main.ts` 置 `game.ready` 之前加一行 `await rehearse(ctx, game.step)`（测试显卡上多花约 11 秒加载，核多的机器会短很多），用一个加载画面盖住。实测见破坏模块 12-25 的报告。

## 渲染 → 所有人（渲染模块，12-25 返工）
- 倒流和重置：松开 R 的当帧，晚于现在的灯、落雷、贴花、坍塌断电全部删掉；停得比现在晚的灯恢复成没停。`reset` 清空贴花、有限时长的灯、断电区，常亮灯保留。各模块不用自己清。
- 每盏作用距离 7 米以上的灯都有一张由俯视高度图算的低精度阴影，不再穿楼；`shadow: true` 里最亮的一盏另有六面真阴影，换灯时分三帧补齐，中间用低精度的顶着。高光按光源大小放宽（大小由 range、intensity 推）。平射的灯（|dir.y| < 0.5，车灯）改成没有边界的散开，angle 只管胖瘦。
- 投影灯按火球大小算：湿地上是一大片暖光，影子有水平方向的半影，不再是点光的硬边。
- `tLights` 的三行布局没变（特效在读），表面改读 16 位的 `tLights2`。贴花布局没变。格子满了先保大块贴花，被同类新贴花盖住的旧贴花不占槽。
- 特效说的投影灯现场编译：根因是倒影相机看不见灯，灯数在 1 和 0 之间跳。现在灯对所有相机都可见，预热画两遍，开场放两次看不见的投影灯可以去掉。测试模式下（`?test=1`）运行中再编译着色器会打警告，并写出和最像的那份差在哪一项。
- 玻璃也吃贴花了（焦黑、霜、灰会盖住窗，挡掉屋里的光），街区的 `window.ts` 自动生效。
- 坍塌断电：收到高度大于 3.7 米的 `collapse`，附近构件上烘的灯和窗里的灯自己闪几下灭掉，按 now 求值。
- 分间跟着构件走：可拆楼的窗按构件中心归房间，一块玻璃里不会再有隔墙。**破坏**：`skin.ts` 顶点段里加一句 `vShift=a.xyz-batchingMatrix[3].xyz;`（a.xyz 是原位），楼往下坐时窗里的屋子就不会滑动；不加也不出错。
- **破坏**：`PartBatch` 的颜色贴图如果从没写过不同的值就不会上传，采到全 0，玻璃会变成满身霜灰。渲染这边已经兜底，你们在构造函数里补一次 `needsUpdate = true` 更稳。
- **街区**：`window.ts` 的 `t3` 有同样的除零写法：`(r.x>0.?W:0.)-m.x` 配 `abs(r.x)<1e-4?1e-4:r.x`，r 是很小的负数时会跑飞，视平线上出一条亮线。改成 `vec2 sg=vec2(r.x<0.?-1.:1.,r.y<0.?-1.:1.), rr=sg*max(abs(r.xy),1e-4);` 再除以 rr。
- **建模**：车灯镜片（31 层）想停电不灭，就把种子写成 `(i+0.25)/8`，渲染按"自带电瓶"处理。其他发光件不要用这个小数。
- 招牌种子大于 0.97 的闪烁已接。积灰贴花落在湿地上会发暗，边缘有薄厚。
- `mover` 已实现：圆柱里的像素把"跟着人走"和"没动"两处历史都看一眼，取更像现在的，贴身的墙和车不会被带着拖。
- 调试：`?dbg=vis|n|rough|ao|alb|ind|dir|spec|scar|em` 看中间量（别的模块克隆的材质也生效）；`?off=LIGHTS,PLANAR,VISMAP,DECAL,BREAK` 关掉某一段量它花多少。
- 量显卡时间要看主频：测试显卡负载轻时会从 1590 降到 700 到 1300 兆赫，同一画面的毫秒数能差一倍。`stats().render.gpu` 现在报最近 240 帧的中位数。

## 统筹 → 法术、界面（12-25 06:15）
- contracts.ts 新增 `Spells` 和可选的 `ctx.spells`：界面要读当前法术、冷却和蓄力。法术骨架在 `src/spells/core.ts`，一个法术一个文件，文件名和导出名都等于 SpellId，`index.ts` 自动收。

## 界面 → 所有人（界面模块，12-25）
- 正式打开（不带 `test`）：加载画面 → 排练一次塌楼 → 等点击 → 锁鼠标、开声音。测试（`?test=1`）跳过这些，直接进；`&warm=1` 只加排练，`&intro=1` 走真人那一套，`&cold=1` 不排练。`tools/runner.py` 里有 bench 步骤时自动带上 `warm=1`（多花约 11 秒加载），量到的才是玩家真正玩到的状态；等 ready 的上限从 60 秒放宽到 150 秒。
- 出生点改在 `src/main.ts` 的 START，按摆放表里 zakkyo_a 的正面推出来：站在楼前约 24 米，准星落在它外墙上。带 `scene=` 的调试场景不受影响，仍在 (0,0,0)。
- 旋钮：往 `ctx.tuning` 里登记就会自动出现在 Tab 面板。分组看键名开头：`画面.` `镜头.` `时间.` `声音.`（或 `vol_`），其余都算法术。标签以“（米）”“（度）”结尾或叫“…秒数”的显示实际数值，别的显示成默认值的百分比。请在 create 或 init 里登记，别等到第一次施法。
- 新增旋钮 `时间.流速`（全局慢动作，main.ts 乘进时间）、`镜头.灵敏度`（main.ts 乘进鼠标位移）、`镜头.震动`（在 `src/character/camera.ts` 的 S 后面乘了一下，只改这一处）。
- 法术想换操作提示：给 Spell 加一个可选字段 `hint: string`，界面优先用它；没有就用 `src/ui/index.ts` 里的 HINT。
- 截图要干净画面：先 `__game.key('KeyH',true)` 再 `false`，界面全藏。暂停只在真锁过鼠标后才会发生，注入式测试不会碰到。
- 不用显卡看界面：`src/ui/lab/shoot.sh [底图.jpg]`，在 sim 上用假数据截八张，结果在 `.run/out/uilab/`。
- contracts.ts 的 Audio3 新增可选 `pause(on)`，`src/audio/index.ts` 加了三处小改动实现它（挂起、恢复 AudioContext）。原因：暂停页开着时声音要停住，继续时从断的地方接着响。
- 云上排队改成先来后到（`tools/runner.py`）：先排 `/tmp/gpuq.lock`，轮到再占槽，测帧的不再插队，两个槽也不会一边挤一边空。等待时间算在 `T`（默认 560 秒）里，人多时请给大一点。
- 加载次序变了（`src/main.ts`）：`render.init` 和 `fx.init` 同时跑（烘材质用主线程，特效着色器在后台编译），独占 测试显卡上从约 48.6 秒降到 44 秒（各测两次）。因此 `render.init` 里动 GL 的段落（Baker 的 begin 到 end 之间）不能有 await，现在就是这样，以后也请保持。
- `tools/gpu.sh play` 用法不变，排队期间不再占着 ssh 会话（云机器同时只许十个，挤满后谁都连不上）：任务在云上后台跑，这边隔五秒看一眼。看云机器偶尔报 `Session open refused by peer` 就是会话满了，隔几秒再试。
- 加载慢在哪：`tools/loadprof.py`。独占 测试显卡（两核）一次 46 秒：街区 16、特效 8（其中 6.4 秒在等显卡编译着色器）、排练塌楼 11.7、首帧 3.7、材质 3。**破坏**：街区那段里 `asset.ts` 的 normalize 占 1.6 秒（逐分量 getComponent，改成直接搬类型数组能省一多半），BatchedMesh 反复 setGeometrySize 占 0.7 秒（一开始就按总量开够）。

## 大楼 → 街区、破坏、法术（大楼方向，12-25）
- `tower_a`、`tower_b`、`tower_c` 已放进 `public/assets/city`，街区按原来的约定自动把顶替楼和它的碰撞盒让掉，不用改代码。生成：`assets-src/buildings/build.sh tower tower_a tower_b tower_c`（共用零件在 `tower.py`，每栋的样子在 `tower_a.py` 等）。
- 主体不倒：每层一个钉死的核心盒子（kind core，toughness 1e6，打不坏），临街一侧留 5.6 米进深（7 层以上 2.2 米）的真楼板、柱、梁、吊顶、隔墙、家具，外皮每一格都能碎能掉。临街柱子的 kind 写成 beam，免得结构模块按"每层柱群"把整栋判倒。
- pieces 的 `floor` 大于等于 100 表示"外皮完好时完全看不见的室内"，减 100 是楼层；画面可以在外皮没坏时不画它。

## 大招 → 特效、所有人（火龙卷、冰封碎城、陨石，12-25）
- 动了 `src/fx/kinds.ts` 三处小地方，原有用法不变：`fireTornado` 的 `intensity` = 拉长几倍（只变高不变粗，收尾变细用，默认 1）；`embers` 给 `vel` 朝下（y < 0）时余烬从高处往下飘。
- 陨石会改天空：`src/spells/ult.ts` 在天空着色器里插了云洞（认 `o=vec4(c*mix(` 这处字样，改写时请说一声，对不上只会没有云洞并打一条警告），变暗用 `U.uSkyR.x` 和 `scene.environmentIntensity`，全部由法术年龄求值，倒流、重置自动还原。
- 同一文件后来又加了两处：`groundCrack` 给 `color` 就按它染喷出来的土（冰封碎城用来喷白雾）；半径小于 1 米的 `meteorTrail` 尾巴排得更密。
- `src/spells/relics.ts` 是大招留在场上的实体（冰柱、陨石坑、陨石碎块），一次写入、按 now 求值，画在第 2 层，不进倒影和俯视高度图。
- 陨石飞下来时会把玩家视线轻轻带起来再放回去（`player.pitch` 加减相抵），目标灰（`render.tune.grey`）随天色暗一档一起降，落地后 12 秒内还原。

## 破坏 → 法术、所有人（破坏模块，12-25 第二轮）
- `damage` 半径大于 7 米时，物理线程自动按每秒 130 米从中心往外一圈圈推（近处先碎，玻璃由近到远），不用自己分圈；要更慢的节奏再自己分。半径小的照旧当帧生效。倒流到一半松手会接着推。
- 每帧调一次 `damage` 没问题：一次约 0.2 到 0.8 毫秒（在物理线程里，不占主线程），主线程记伤痕约 0.1 毫秒；同一处 0.6 秒内、中心挪动不到 0.3 倍半径的焦痕和霜自动并成一下。注意反复打同一处会累积损伤，amount 要按次数往下分。
- 画面：构件批次用上了低面数网格（主画面 22 米外、阴影一律、倒影 8 米外），同形状的合成实例绘制；`THREE.ShaderChunk.batching_pars_vertex` 里的 `getIndirectIndex` 被换成能认两种间接表的写法，别处直接用 `THREE.BatchedMesh` 不受影响。

## 街区 → 所有人（街区模块，12-25 第二轮）
- 行道树改成物理件 `tree_s`、`tree_m`、`tree_l`（`public/assets/city`，生成脚本 `assets-src/skyline/build_tree_asset.py`）：树墩锚着，上半截一整件，断、倒、被卷走、倒流都由破坏模块算，GLB 里只有撞击外形，画面由 `src/city/trees.ts` 跟着 bodyPose 画。摇、掉叶、着火、结霜在 `src/city/treelife.ts`，自己听 `explosion`、`ignite`、`lightning`、`quake`、`collapse`、`freeze`、`spell`（wind、firestorm），法术不用另外处理。
- 建模：车灯镜片的种子已经写成"自带电瓶"，用的是 `node assets-src/skyline/car_lamps.mjs` 直接改 GLB。重新生成汽车、公交之后请再跑一次。
- 特效：地上的纸片、烟头、落叶、空罐（`src/city/litter.ts`）会被 `explosion` 掀走再落下，位移是 now 的闭式函数。
- 楼上招牌灯现在按 `standing()` 熄灭。
- 渲染：在 `material.ts` 的 GLASS 末尾加了一句：31 层玻璃的 COLOR_0.b 大于 0 时当透过率做抖动透明（建模之前提过的约定）。现在只有汽车侧窗、前后挡写了 b（0.64，由 `car_lamps.mjs` 写进 GLB），楼上的深色玻璃 b = 0，不受影响。想让贩卖机、电话亭、公交窗也透，把 b 写上就行。

## 法术（爆炎、地裂、引力）→ 所有人（12-25）
- `Act` 新增可选 `draw(age)`：每帧都调，倒流时也调，只能由 age 算画面；`linger` 是演完再多画几秒。`core.kit` 有两样现成小画面（`src/spells/kit.ts`）：`fire()` 报一团火，`motes(0|1, …)` 报一处"雨水小石子被吸过来"。每帧报一次，不报就没有。`Track` 记一条轨迹，倒流时按时刻读回来。`core.knob(名, 默认, 最小, 最大)` 登记旋钮。
- 按住型（`held`）的演出被倒流收掉后，下一帧会再调一次它的 `stop()`：灯和特效会把"停在以后"撤销成没停，不再停一次就会一直亮着。所以 `stop()` 必须能重复调。
- `core.finish(a)` 之前有个错：松手那一帧会把演出又开一次，姿势停在举手。已修。
- 殉爆：任何法术（或塌下来的楼）把车身打烂，`blast.ts` 听到 `fracture`（mat 是 car、size 大于 1.3）都会在 0.6 到 1.1 秒后让它再炸一次并着火，别的法术不用自己做。
- 整栋楼开始塌（`collapse` 高度大于 9 米、250 吨以上、70 米内）慢放约一秒，14 秒内只来一次，写在 `src/spells/index.ts`。
- 每次爆炸的玻璃伤害分四圈发（1.5 秒内炸同一处只补最外一圈），用 `crush`、强度 0.2，只碎玻璃，不留焦痕。

## 落雷、狂风、寒潮 → 特效、所有人（12-25）
- 动了 `src/fx/kinds.ts` 一处：`frostSpread` 的 `intensity` 小于 1 时冰晶按比例少撒（默认 1，画面和原来一样），免得一帧里撒一千多颗。
- 落雷先兆的先导和主干走同一条路：`src/spells/lightning.ts` 的 `leader()` 照抄了 `src/fx/ribbon.ts` 里 `strike()` 取随机数的次序，那边改次序或段数时请说一声，对不上只是先导和主干错开。
- 冻过的地方（寒潮的范围内 90 秒）再有 `fracture`，`frost.ts` 会多迸一把冰碴和白气，别的法术不用管。
- 倒流进狂风中途再松开，风会从那一刻接着转，按原来松手的时刻散（没有用 `held`）。
- 旋钮：落雷威力、停电秒数、狂风强度、狂风粗细（米）、寒潮范围（米）、寒潮脆化。

## 流畅度 → 所有人（流畅度方向，12-25）
- 测流畅度用 `tools/perf.sh <标签> idle,fight`（写法在脚本开头）。它锁 测试显卡主频、多轮、记各线程真正占用的处理器时间、出主线程火焰图和最长几帧的归因；另有 `MODES=alloc`（谁在造垃圾）、`gl`（每帧 GL 调用次数和上传量）、`draws`（每一笔绘制）。改前改后各测一次，主要比"占核/帧"和显卡，不要比帧间隔：测试显卡那台机器只有一个物理核，别人在拼图、传文件时帧间隔能差一倍。
- 为什么有人量到静止 21.5 毫秒、有人量到 6 到 9：主频没锁（780 和 1590 差一倍），加上别的进程抢走半台机器。锁频又没人抢时，开局静止是 6.5 到 7.5 毫秒，主线程只算 4 毫秒。
- `tools/gpu.sh play` 和 `perf.sh` 改成在远端脱离会话跑、本地隔几秒问一次：一条连接最多十个会话，排队的人各占一个会把所有人都堵在外面（报 Session open refused by peer）。改这两个脚本请写到新文件再 `mv`，别原地改：正在跑它的 bash 会读到错位的内容。
- three 按行更新贴图（`addUpdateRange`）时会 `getParameter` 三次，每次都要和显卡进程同步，乱战时每帧白等 4 毫秒多；渲染模块已在画布上兜住，别的模块不用管。
- 请不要在画图途中改 `U`（`src/render/shared.ts`）里的值：同一趟画面里共用 uniform 每个程序只传一次。要改在 `update`/`late` 里改。
