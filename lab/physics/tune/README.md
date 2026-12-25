# 把现有的 Rapier 榨干（单线程）

引擎还是 Rapier（npm 的 0.21，源码是 0.36.1，Apache-2.0），线程还是一条。改两处：我们自己的物理线程代码，和重编的 wasm。每一处都是一个开关，默认全关；全关时四个整局场景的位姿指纹和原样逐位相同。

## 跑
```
lab/physics/tune/rapier/sync.sh all          # 可选：在 phys2 上重编 wasm（.run/tune/rapier、parry 是打过补丁的源码树），约一分半
lab/physics/tune/rapier/js.sh all            # 取回 wasm 和胶水
lab/physics/tune/build.sh && lab/physics/tune/run.sh push
lab/physics/tune/run.sh run full scene=collapse engine=tune-all        # 看看，不当成绩
lab/physics/tune/run.sh ab 名 rounds=3 scenes=nocut:meteor a= b=js:1,refix:1   # phys 上排队，同一进程里轮流比
lab/physics/tune/final.sh 名 "2 8 16" "collapse nocut:rubble snap:clump" npm= all=…   # phys 上独占，报成绩
lab/physics/tune/scores.sh 名 "clump full:collapse" base= all=…        # phys2 上录像打分，每个 5 份；pullscores.sh 取回，scoretab.py 出表
lab/physics/tune/web.sh 'cmd=snap&engine=tune-all&scene=clump&reps=1'  # 无头 Chrome 的 Worker 里跑
```
从头搭源码树：把 dimforge/rapier 的 475caa3 和 crates.io 的 parry3d 0.31.1 放到 `.run/tune/rapier`、`.run/tune/parry`，各自 `git apply` `rapier/rapier.patch`、`rapier/parry.patch`，TypeScript 目录里跑 `prepare_builds -d dim3 -f simd`。

引擎名：`tune`（开关全关，自己用 `x=` 开）、`tune-npm`（只改自己的代码，不换 wasm）、`tune-all`（全套）。开关的意思写在 `src/knobs.ts`。

## 要搬回游戏的
不换 wasm 就能改的三处，在 `src.patch` 里搜 `knobs.js`、`knobs.refix`、`knobs.near`：
1. **删刚体**别用 `world.removeRigidBody`。它每删一个就把全世界的碰撞体包装过一遍；一批停稳的一起撤出去时，一步能卡八十多毫秒。
2. **定住的体要拆了重建成不动的**，不能只 `setBodyType(Fixed)`。Rapier 0.36 把动体改成不动的以后，它仍留在“醒着”的名单里，每步照样搬进求解器、更新包围盒、逐对过接触。在动的两三百件时，引擎里醒着一千多件。
3. **谁压在被惊动的地方上面**按 4 米格子找，不全场两两比。结果逐位不变。

换 wasm 的（`rapier/rapier.patch`、`parry.patch`、`fast.ts`）：
- `fast`：姿态和速度一步各进出一次 wasm，建盒子、取撞击报告不造垃圾对象。逐位不变。
- `table`、`gap`、`sat`：接触对“没怎么动”的判断放进一张紧凑表；没碰着的对记下隔多远，没走完这段路不再细算；要细算时先用一次 15 轴并行的分离轴。
- `plane`、`ccdgrid`：防穿透的扫掠先看整段路是不是都在盒子一个面外；静止目标按 4 米格子增量维护，不每步重收。
- `island`：在引擎里改掉上面第 2 条，另外只改了速度的体不再逼着重建整张接触图。
- `ext`：沿用旧接触的判据按两件里小的那件算。原来拿 800 米的地板算，贴地的块稍一转就全部重算。写 2 表示对大件只许挪 2 厘米。

试过不要的：迭代 4 减到 3 或 2、摩擦换库仑、预测距离减半、地面拆成单个盒子、跨包整体优化（LTO）、relaxed SIMD。理由和数在 `results/`。
