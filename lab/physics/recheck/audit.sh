#!/bin/bash
# phys2 上跑（不计时）：audit.sh <批次>。每个方案一个进程，三个种子，全部整局场景，结果一行一个 JSON
cd /content/recheck; mkdir -p out/audit; N=/content/destr/node; S=nocut:collapse,nocut:meteor,nocut:rubble,full:collapse,full:meteor,full:gravity,full:rubble
run() { (cd $1; PHYSLAB=$PWD nice -n 5 timeout 3000 $N audit.mjs engine=$2 scenes=$S seeds=$4 threads=$5 x=$6 > ../out/audit/$3-$4.jsonl 2> ../out/audit/$3-$4.err); echo "$(date +%T) $3 $4 $?" >> out/audit/progress; }
: > out/audit/progress
for s in 7 11 23; do run main rapier-flat rapier $s 1 & run main jolt-st jolt $s 1 & run main rapier-src rapier-src $s 1 & run main custom custom $s 1 st:1,timers:1 & run tune tune-all tune-all $s 1 & wait; done
for s in 7 11 23; do run main islands islands $s 8 & run tune tune-npm tune-npm $s 1 & wait; done; echo done >> out/audit/progress
