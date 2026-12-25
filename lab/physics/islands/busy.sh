#!/bin/bash
# 只有两个核、还有别人在抢（仿测试显卡 那台）：同样两个核上放两个空转的进程，比单世界和两个世界。放 phys 后台，结果 out/busy.txt。用法 busy.sh ；busy.sh show
cd "$(dirname "$0")"; [ "$1" = show ] && { PH=phys ./run.sh sh 'cat out/busy.txt'; exit; }
cat > ../../../.run/physlab-isl/busy.sh <<'E'
cd /content/physlab-isl; export PHYSLAB=$PWD; N=/content/destr/node; : > out/busy.txt
for hog in 0 2; do for s in clump rubble; do for e in "engine=rapier-flat" "engine=islands x=k:2" "engine=islands x=k:4"; do
 flock /content/physics.lock bash -c "P=; for i in \$(seq $hog); do taskset -c 14,15 $N -e 'for(;;);' & P=\"\$P \$!\"; done; echo \"抢核的 $hog 个 $s $e\"; timeout 300 taskset -c 14,15 $N cli.mjs snap $e scene=data/snap/$s.scene secs=5 reps=5 threads=2; [ -n \"\$P\" ] && kill \$P" >> out/busy.txt 2>&1
done; done; done; echo done >> out/busy.txt
E
(cd ../../..; tools/gpu.sh push phys $PWD/.run/physlab-isl/busy.sh /content/physlab-isl/busy.sh); PH=phys ./run.sh sh '(setsid nohup bash busy.sh > out/busy.log 2>&1 < /dev/null &); sleep .3; echo 已放到后台'
