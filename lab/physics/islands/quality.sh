#!/bin/bash
# phys2 后台：录像、打分、倒流。用法 quality.sh <世界数>；看结果 quality.sh show
cd "$(dirname "$0")"; if [ "$1" = show ]; then ./run.sh sh 'cat out/q/progress; for f in out/q/*.txt; do echo "== $f"; cat $f; done'; exit; fi
./run.sh sh "mkdir -p out/q; cat > q.sh <<'E'
K=$1; P=/content/physlab/out; : > out/q/progress
for s in $SK collapse meteor gravity rubble; do
 timeout 900 \$N cli.mjs rec engine=islands scene=\$s x=k:\$K threads=\$K out=out/q/\$s.rec > out/q/\$s-rec.log 2>&1; timeout 900 \$N score.mjs \$P/\$s.rec out/q/\$s.rec band=\$P/\$s-seed1.rec,\$P/\$s-seed2.rec,\$P/\$s-seed3.rec,\$P/\$s-seed4.rec > out/q/\$s.txt 2>&1; echo \$s \$? >> out/q/progress
done
for s in collapse gravity; do timeout 900 \$N cli.mjs rewind engine=islands scene=\$s x=k:\$K threads=\$K > out/q/rewind-\$s.txt 2>&1; echo rewind \$s \$? >> out/q/progress; done
for s in collapse meteor clump rubble; do timeout 900 \$N cli.mjs snap engine=islands scene=data/snap/\$s.scene secs=5 x=k:\$K threads=\$K out=out/q/snap-\$s.rec > /dev/null 2>&1;  timeout 900 \$N score.mjs \$P/snap/\$s-reference.rec \$P/snap/\$s-rapier.rec out/q/snap-\$s.rec > out/q/snap-\$s.txt 2>&1; echo snap \$s \$? >> out/q/progress; done
for s in rubble collapse meteor; do timeout 900 \$N cli.mjs rec engine=islands scene=\$s max=6000 budget=1e9 x=k:\$K threads=\$K out=out/q/\$s-nocut.rec > out/q/\$s-nocut-rec.log 2>&1; timeout 900 \$N score.mjs \$P/\$s-nocut.rec out/q/\$s-nocut.rec > out/q/nocut-\$s.txt 2>&1; echo nocut \$s \$? >> out/q/progress; done; echo done >> out/q/progress
E
export N PHYSLAB; (setsid nohup bash q.sh > out/q.log 2>&1 < /dev/null &); sleep .5; ls /content/physlab/out/snap | head -20"
