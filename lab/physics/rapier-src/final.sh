#!/bin/bash
# 定稿跑分。先把程序和 wasm 冻成一份（/content/rp/final），以后再改源码也不影响排队中的活。一组一次拿锁。
#   final.sh go | status | get
cd "$(dirname "$0")/../../.."; G=tools/gpu.sh; F=/content/rp/final
case $1 in status) $G ssh phys "tail -4 $F/out/progress; wc -l < $F/out/progress"; exit;; get) mkdir -p lab/physics/results/raw/rapier-src; $G pull phys $F/out/ lab/physics/results/raw/rapier-src/; exit;; go) ;; *) sed -n 2,4p "$0"; exit 1;; esac
cat > .run/rp/final/lib.sh <<Y
cd $F; export PHYSLAB=$F N=/content/destr/node; mkdir -p out
# one 名 核 参数…
one() { local n=\$1 c=\$2 L; shift 2; case \$c in 2) L=14,15;; 8) L=8-15;; *) L=0-15;; esac; timeout 400 taskset -c \$L \$N cli.mjs "\$@" json=out/\$n.json > out/\$n.txt 2>&1; echo "\$(date +%T) \$n \$?" >> out/progress; }
all() { # 引擎名 引擎参数 线程 核
  for s in collapse meteor rubble; do one \$1-nocut-\$s-c\$4 \$4 full engine=\$2 threads=\$3 scene=\$s max=6000 budget=1e9 reps=5; done
  for s in collapse meteor gravity rubble; do one \$1-full-\$s-c\$4 \$4 full engine=\$2 threads=\$3 scene=\$s reps=5; done
  for s in collapse meteor clump rubble meteor-nocut; do one \$1-snap-\$s-c\$4 \$4 snap engine=\$2 threads=\$3 scene=data/snap/\$s.scene secs=5 reps=5; done; }
Y
cat > .run/rp/final/c8.sh <<'Y'
. ./lib.sh; all mt rapier-src 8 8
Y
cat > .run/rp/final/c2.sh <<'Y'
. ./lib.sh; all mt rapier-src 2 2
Y
cat > .run/rp/final/c16.sh <<'Y'
. ./lib.sh; all mt rapier-src 16 16; for t in 6 12; do one mt-t$t-nocut-rubble-c16 16 full engine=rapier-src threads=$t scene=rubble max=6000 budget=1e9 reps=3; done
Y
cat > .run/rp/final/st.sh <<'Y'
. ./lib.sh; all st rapier-src 1 2
Y
cat > .run/rp/final/ref.sh <<'Y'
. ./lib.sh; for s in meteor rubble; do one old-nocut-$s-c8 8 full engine=rapier scene=$s max=6000 budget=1e9 reps=5; done; one old-snap-meteor-nocut-c8 8 snap engine=rapier-flat scene=data/snap/meteor-nocut.scene secs=5 reps=5
# 冷启动：一遍都没热过
for k in 1 2 3 4 5; do for s in collapse meteor; do one cold$k-old-$s-c8 8 full engine=rapier scene=$s reps=1 warm=0; one cold$k-mt-$s-c8 8 full engine=rapier-src threads=8 scene=$s reps=1 warm=0; done; done
Y
cat > .run/rp/final/busy.sh <<'Y'
. ./lib.sh; # 两个核，其中还有一个别的进程在死转：像那台测试显卡
taskset -c 14,15 $N -e 'for(;;);' & H=$!
for s in collapse meteor; do one busy-old-nocut-$s-c2 2 full engine=rapier scene=$s max=6000 budget=1e9 reps=3; one busy-st-nocut-$s-c2 2 full engine=rapier-src threads=1 scene=$s max=6000 budget=1e9 reps=3; one busy-mt-nocut-$s-c2 2 full engine=rapier-src threads=2 scene=$s max=6000 budget=1e9 reps=3; done; kill $H
Y
$G ssh phys "mkdir -p $F/data $F/out; : > $F/out/progress; cp -r /content/rp/data/snap /content/rp/data/city.pack $F/data/"; $G push phys .run/rp/final/ $F/; $G push phys .run/rp/cli.mjs $F/; $G push phys lab/physics/data/rapier-src $F/data/
$G ssh phys "cd $F; for g in c8 c2 c16 ref st busy; do (setsid nohup flock /content/physics.lock timeout 900 bash \$g.sh > out/\$g.log 2>&1 < /dev/null &); sleep 0.3; done; ps aux | grep flock | grep -v grep | wc -l"
