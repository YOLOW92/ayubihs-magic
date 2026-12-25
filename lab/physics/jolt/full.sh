#!/bin/bash
# 整局质量：在 sim 上录八局（四个现状设置、三个不缩减）、和现状换四个种子的波动范围比，再跑倒流检查。结果 out/fs-*.txt
cd "$(dirname "$0")"; cat > ${TMPDIR:-/tmp}/pj-full.sh <<'X'
cd /content/physjolt; export PHYSLAB=$PWD; N=/content/destr/node; P=../physlab/out; X=${1:-}
for s in collapse meteor gravity rubble; do $N cli.mjs rec scene=$s engine=jolt threads=3 x=$X out=out/f-$s.rec > /dev/null & done; for s in collapse meteor rubble; do $N cli.mjs rec scene=$s engine=jolt threads=3 x=$X max=6000 budget=1e9 out=out/fn-$s.rec > /dev/null & done; wait
for s in collapse meteor gravity rubble; do $N score.mjs $P/$s.rec out/f-$s.rec band=$P/$s-seed1.rec,$P/$s-seed2.rec,$P/$s-seed3.rec,$P/$s-seed4.rec > out/fs-$s.txt & done; for s in collapse meteor rubble; do $N score.mjs $P/$s-nocut.rec out/fn-$s.rec > out/fsn-$s.txt & done; wait; echo 完毕 > out/full.done
X
../../../tools/gpu.sh push phys2 ${TMPDIR:-/tmp}/pj-full.sh /content/physjolt/full.sh; ../../../tools/gpu.sh ssh phys2 "rm -f /content/physjolt/out/full.done; (setsid nohup bash /content/physjolt/full.sh '$1' > /content/physjolt/out/full.log 2>&1 < /dev/null &); sleep 0.2"; ../../../tools/gpu.sh ssh phys2 'for i in $(seq 110); do [ -f /content/physjolt/out/full.done ] && break; sleep 1; done; cd /content/physjolt/out; cat full.log full.done; for s in fs-collapse fs-meteor fs-gravity fs-rubble; do grep -c "\*  \|\* *$" $s.txt | tr "\n" " "; done; grep "波动的" fs-*.txt; for s in fs-collapse fs-meteor fs-gravity fs-rubble; do echo "== $s"; head -39 $s.txt | awk "/\*/" ; done'
