#!/bin/bash
# phys 上的整套：每个（核数，场景）拿一次锁，几个方案轮流跑五遍。放后台：batch.sh；进度在 out/progress
cd /content/recheck; mkdir -p out; : > out/progress; N=/content/destr/node
go() { flock /content/physics.lock timeout 900 $N driver.mjs $1 $2 out/$3.json $4 > out/$3.txt 2>&1; echo "$(date +%T) $3 $?" >> out/progress; }
for s in nocut:rubble nocut:meteor nocut:collapse snap:meteor-nocut snap:clump; do for c in 8 2 16; do go $c $s ${s/:/-}-c$c; done; done
for s in nocut:rubble nocut:meteor nocut:collapse snap:clump snap:meteor-nocut; do go 8 $s st-${s/:/-}-c8 st; done
for s in full:collapse full:meteor full:gravity full:rubble snap:collapse snap:meteor snap:rubble; do for c in 8 2 16; do go $c $s ${s/:/-}-c$c; done; done
echo done >> out/progress
