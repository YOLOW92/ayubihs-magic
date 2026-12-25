# 拆世界：现有 Rapier 拆成几份，各占一个线程

引擎还是现在那个 Rapier 0.21 SIMD 包，一行没改；拆的是场面。每个线程一份独立的 Rapier（自己的内存），只装自己那一片。接口是 `core/flat.ts` 的 `Flat`，游戏的断裂、停稳、倒流代码不用改。

## 按楼、按岛分不开
先量过：真挨着的动体连成一团，这一团就是最小的可分单位。动体过三百的时刻里，最大一团占全部动体的中位 28% 到 57%，峰值时常到八成（`results/evidence/islands-size.txt`）。废墟堆连成一片，按楼分世界，最忙的时候活还是压在一个线程上。所以改成在平面上切片，切口可以从石堆中间穿过去。

## 跨界怎么算
每个动体有一个作者（世界）。每步开头，每个世界除了自己的体，还装两圈别人的：
- **第一圈**：真挨着我的（斜盒子判断，不是包围盒）。当真动体算，质量、摩擦、受力都是真的，算完扔掉，下一步按作者的结果重放。这样跨界的一推一挡两边都有真反作用。
- **第二圈**：挨着第一圈的。按眼下的速度匀速走、推不动，只负责托住第一圈。
- 切口每 8 步看一次，按接触多少对半分，慢慢挪；换作者时新作者多半已经装着它，不用重建。
- 地面、挡体各世界都有；楼和停稳的碎块，附近有动静才装。

其余的：力场、冲击波由主控统一改速度，不分界。角色碰撞在主线程自己算（`query.ts`），不碰 Rapier。撞击报告两边都会有，只由编号小的体的作者报一次。停稳要问，主控提前点名（`Flat.want`），各线程算完顺手答好。倒流只认主控手里的关键帧，和几个世界无关。

全在共享内存里传，没有消息；每步一次唤醒、一次等齐。没有 SharedArrayBuffer 时自动退回单线程的 Rapier。

## 结果
@@NUM@@

## 像不像
@@REAL@@

## 顺手发现、现在就能用的一处
Rapier 0.21 的 JS 外壳里，`removeRigidBody` 每删一个刚体都要把全世界的碰撞体挨个问一遍（`unmapRemovedColliders`）。游戏里碎块淡出、远处的停稳块拿出去都走这里，几千个碰撞体时一步删几百个就是几十毫秒。`unmap.ts` 的 `quick(world)` 换成只摘自己那几个，**单线程、物理结果逐位不变**（指纹相同），数见 `results/bench.md` 末尾。搬法：`State.newWorld` 里把 `new R.World(…)` 包一层 `quick(…)`。

另试过清掉“停稳的块之间还留着的接触对”（`x=clean:1`、`clean:2`）：引擎那部分省一到两成，重建又花回去，净赚看不出来，默认关。

## 用
```
lab/physics/islands/build.sh && lab/physics/islands/run.sh push
lab/physics/islands/run.sh run full engine=islands scene=rubble max=6000 budget=1e9 threads=8     # 调试
lab/physics/islands/sweep.sh <批次> < 清单       # phys 上排队跑分
lab/physics/islands/quality.sh 8                  # 录像、打分、倒流
lab/physics/islands/web.sh 'cmd=snap&engine=islands&scene=clump&threads=8' [plain]    # 浏览器里跑，plain 不带 COOP/COEP
node tests.mjs cross <定格>|seam|beam k:2|peaks <场景> k:4 <到几秒>|same <场景>|rest|base
```
选项：`k` 固定几个世界，`per` 每个世界大约摊多少动体（默认 60，动体少时自动少开），`ring` 重叠几圈（2；1 和 0 是对照），`band`、`creep`、`stick` 管切口多久挪一次。默认 2 到 15 线程最多开 4 个，16 线程以上最多 8 个。

文件：`engine.ts` 主控和切片，`local.ts` 一个世界，`tables.ts` 共享内存，`worker.ts` 线程，`tests.ts` 找茬，`mw.py` 多种子检验。

## 没做的
@@TODO@@
