# 自己从源码编 Rapier

同一个 Rapier（0.36.1，网页包 0.21.0 就是 0.36.0，两者算法代码一样），自己编、自己写接口、打上补丁。物理还是那份物理：真碰撞、真摩擦、真堆叠，动体一个没少，没有一处改成公式。

结论和跑分见最后一节。

## 做了什么，值多少
1. **多线程真的能用。** Rapier 从 0.3x 起自带按颜色分批、多线程走同一条流水线的解算（`parallel` 特性），wasm 上也能编。这里不用 wasm-bindgen：内存共享，`src/lib.rs` 导出十几个 C 函数，工人线程就是十行 JS（`../engines/rapier-src.ts` 里的 `WORKER`）。
2. **分配器必须换。** std 在 wasm 上只有一把全局锁的 dlmalloc，八条线程算接触全堵在锁上：窄相位八线程比两线程还慢（4.2 对 3.1 毫秒）。换成每条线程自己的空闲表（`src/alloc.rs`）后八线程 0.98 毫秒。
3. **一步之内不许涨内存。** V8 里一条线程 `memory.grow` 以后，别的线程要过一会儿才知道新的大小，这之前对新地址做 `memory.copy` 会报越界；工人一崩，主线程就永远等下去。现在开局要足 256 MB（没碰过的页不占真内存），余量不够时只在两步之间涨。改之前 320 次启动崩 11 次（两条线程），改之后 680 次（2 到 8 条线程）一次没崩。**谁写多线程 wasm 都会踩到这个。**
4. **wasm 里没有“让出处理器”。** `thread::yield_now` 是空的，核不够时转圈的线程会饿死干活的。解算的等待改成转一会儿就睡（补丁里的 `sync.rs`），rayon 的闲线程只在一步之内多转几圈（`HOT_ROUNDS`）。
5. **接口成批**：建体、写速度、读回都是一块内存一次调用。整局里“同步给引擎”和“读回”各省掉大半。
6. **四处算法上的改动**（都能单独关掉，见下）：
   - `split`：地面、挡体原来 20 米一块并成组合体，Rapier 每步都得把解算图从头重建；拆成单个盒子就不用。
   - `cluster`：解算按空间分块，一块里的接触由同一条线程连着算，少在核之间倒数据；和地面的接触仍留到最后算（上游也是这个次序，第一版漏了这条，废墟的堆明显变矮，改回来就好了）。
   - `gap`：没挨着的两件，分离轴已经给出间隙，间隙没走完之前不用再算。
   - 每步按刚体的空间次序走接触对，同一条线程每步碰同一批；没醒着的刚体的接触对不用再摸一遍。这条不改结果，没有开关。
7. **没用的**：更新的 SIMD 选项（relaxed-simd）编出来一条都没用上，结果逐位相同，因为源码里没有连乘加；按热点编译（PGO）只快一两个百分点，不值得多一道工序，脚本留在 `pgo.sh`。wasm 的向量最宽 4 路，8 路要 AVX，网页里没有。

## 结果对不对
- **关掉第 6 条的三个开关**（`x=split:0,cluster:0,gap:0,color:32,batch:8`），五个定格场景单线程、三线程的位姿指纹和 npm 上的 Rapier **逐位相同**。说明多线程、分配器、接口、其余补丁一个数都没改。
- **开关都打开**（默认），结果和 npm 不再逐位相同，但**和线程数无关**：1、2、3、5、7、8 条线程、单线程那份 wasm，指纹都一样；Chrome 159 和 node 26 的定格指纹也一样。
- 真实感：现状和它各跑十个种子，见下。

## 用
```
lab/physics/rapier-src/build.sh setup      # phys2 上装 Rust、binaryen，取源码（只要一次）
lab/physics/rapier-src/build.sh st mt      # 编，取回到 ../data/rapier-src/
lab/physics/rapier-src/lab.sh js           # 打包擂台（自己一份，不和别的路线抢）
lab/physics/rapier-src/lab.sh push
lab/physics/rapier-src/lab.sh run full engine=rapier-src scene=rubble threads=8 max=6000 budget=1e9
lab/physics/rapier-src/web.sh 'cmd=snap&engine=rapier-src&scene=clump&reps=1&threads=4' [plain]
```
不想编就用 `wasm/` 里那两份，拷到 `../data/rapier-src/`。源码改动在 `patches/`，对应上游标签写在 `setup.sh`。Rapier、Parry 是 Apache-2.0，rayon-core、dlmalloc 是 MIT/Apache-2.0。

退路：没有 SharedArrayBuffer（网页没带 COOP、COEP）、或者只给一条线程，自动用 `st.wasm`，不要共享内存。两条路结果逐位一样，玩家看不出区别，只是慢。

其余文件：`peak.ts` 看最慢那 5% 的步花在哪；`final.sh` 定稿跑分；`table.py` 出表；`mw.py` 十个种子的秩和检验；`native.sh` 原生版，只用来对照。
