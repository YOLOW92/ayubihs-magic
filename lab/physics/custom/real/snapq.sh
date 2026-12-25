#!/bin/bash
# snapq.sh 标签 mjs x=…：定格五个场景 8 秒，打分 参照/现状/自写
cd /content/cfix; export PHYSLAB=/content/physlab; N=/content/destr/node; T=$1; M=$2; X=$3; ulimit -c 0
for s in collapse meteor clump rubble meteor-nocut; do ( nice -n 15 $N $M.mjs snap engine=custom threads=1 scene=/content/physlab/data/snap/$s.scene x=st:1,${X#x=} secs=8 out=out/snap/$s@$T.rec > out/snap/$s@$T.log 2>&1; D=/content/physlab/out/snap; $N score.mjs $D/$s-reference.rec $D/$s-rapier.rec out/snap/$s@$T.rec > out/snap/$s@$T.txt 2>&1 ) & done; wait
