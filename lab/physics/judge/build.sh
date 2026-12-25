#!/bin/bash
# 裁判：真实感和倒流。先 build.sh，再在 phys2 的 /content/judge 里跑 micro.sh（有标准答案的小场面）、snaps.sh 见 dyn.py、fulls.sh 加 full.sh（整局四个种子）、plays.sh（倒回去再往前走）、shots.sh（出图）。结果在 results/
# 裁判的打包：所有路线进同一个包，产物 .run/judge/out，传到 phys2 的 /content/judge
set -e; cd "$(dirname "$0")/../../.."; J=$PWD/.run/judge; O=$J/out; T=lab/physics/tune; ref=$(cat lab/physics/REF); rm -rf $J/src; mkdir -p $J/src $O
git archive $ref src/destruction src/core src/city/layout.json | tar -x -C $J/src; cp $T/src/knobs.ts $J/src/src/destruction/sim/knobs.ts
rm -rf $J/tsrc; cp -r $J/src $J/tsrc; (cd $J/tsrc && patch -s -p1 < $OLDPWD/$T/src.patch) # 榨干那条路要改过的游戏代码，单独打一份 t*.mjs
for e in ${@:-cli score isl play}; do p=node; f=lab/physics/tools/$e.ts; [ $e = isl ] && { p=neutral; f=lab/physics/islands/worker.ts; }; [ -f lab/physics/judge/$e.ts ] && f=lab/physics/judge/$e.ts
  for v in src tsrc; do n=$e; [ $v = tsrc ] && n=t$e; SRCV=$v TAG="$ref+judge" P=$p IN=$f npx rolldown -c lab/physics/judge/rolldown.config.mjs -o $O/$n.mjs > $O/build.log 2>&1 || { cat $O/build.log; exit 1; }; done; done
rm -rf $O/jolt $O/pkg; cp -r lab/physics/jolt/dist $O/jolt; cp -r .run/tune/pkg $O/pkg; mkdir -p $O/data; cp -r lab/physics/data/rapier-src $O/data/; cp lab/physics/judge/*.py $O/ 2>/dev/null || true
H=${H:-phys2}; tools/gpu.sh ssh $H "mkdir -p /content/judge/data /content/judge/out; ln -sfn /content/physlab/data/city.pack /content/judge/data/city.pack; ln -sfn /content/physlab/data/snap /content/judge/data/snap"; tools/gpu.sh push $H $O/ /content/judge/
