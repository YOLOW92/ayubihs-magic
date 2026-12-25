#!/bin/bash
# 对照：轮流跑会不会把谁拖慢？差得多的几条改成独占连跑五遍（和各方案自己报数时一样），再用自写方案留在机器上的原程序跑一次
cd /content/recheck; N=/content/destr/node; while ! grep -q ^done out/progress; do sleep 5; done; mkdir -p out/solo
go() { ONLY=$3 flock /content/physics.lock timeout 600 $N driver.mjs $1 $2 out/solo/$3-${2/:/-}-c$1.json > out/solo/$3-${2/:/-}-c$1.txt 2>&1; echo "$(date +%T) solo $3 $2 $1" >> out/progress; }
go 8 nocut:meteor custom; go 2 nocut:meteor custom; go 16 nocut:meteor custom; go 2 nocut:meteor jolt; go 2 nocut:collapse jolt; go 2 nocut:collapse rapier-src; go 8 nocut:collapse islands
cd /content/custom/run; PHYSLAB=/content/physlab flock /content/physics.lock timeout 300 taskset -c 8-15 $N cli.mjs full engine=custom scene=meteor max=6000 budget=1e9 reps=5 threads=8 > /content/recheck/out/solo/own-custom-meteor-c8.txt 2>&1
echo alldone >> /content/recheck/out/progress
