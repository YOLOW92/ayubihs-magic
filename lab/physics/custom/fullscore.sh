#!/bin/bash
# 整局录像加打分，和现状换四个种子的波动比（带 * 是出了波动范围）。用法 custom/fullscore.sh [x=选项] [场景…]
cd "$(dirname "$0")/../../.."; X=x=st:1; case $1 in x=*) X=$1,st:1; shift;; esac; L=${*:-collapse meteor gravity rubble}
lab/physics/custom/run.sh sh "for s in $L; do ( \$N cli.mjs rec engine=custom scene=\$s $X out=out/f-\$s${TAG}.rec > out/f-\$s${TAG}.log 2>&1; D=/content/physlab/out; \$N score.mjs \$D/\$s.rec out/f-\$s${TAG}.rec band=\$D/\$s-seed1.rec,\$D/\$s-seed2.rec,\$D/\$s-seed3.rec,\$D/\$s-seed4.rec > out/f-\$s${TAG}.txt 2>&1 ) & done; wait; for s in $L; do echo \"#### \$s\"; grep -v 坏数 out/f-\$s${TAG}.txt | head -${HEAD:-34}; done"
