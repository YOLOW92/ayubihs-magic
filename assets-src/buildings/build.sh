#!/bin/bash
# 在 sim 上生成本模块的资产。用法：build.sh atlas | rooms | <脚本名>... | shot <场景参数> ；不写参数 = 全部脚本并行
cd "$HOME/try"; C=.run/ssh_config; W=/content/city; S() { ssh -F $C sim "$@"; }
S "mkdir -p $W/public/assets/mat $W/public/assets/city $W/out"
rsync -e "ssh -F $C" -a --delete --exclude cache --exclude __pycache__ assets-src/buildings sim:$W/assets-src/ && rsync -e "ssh -F $C" -a public/assets/mat sim:$W/public/assets/ || exit 4
case $1 in
atlas) S "cd $W && python3 assets-src/buildings/atlas.py out/atlas" && rsync -e "ssh -F $C" -a sim:$W/out/atlas/ public/assets/mat/;;
rooms) # 分四路并行渲 16 间，再拼图集
  S ". /content/bin/env.sh; cd $W && for k in 0 1 2 3; do (NICE=5 blender -b --factory-startup -noaudio -t 4 --python assets-src/buildings/rooms.py -- out/rooms \$((k*4)) \$((k*4+1)) \$((k*4+2)) \$((k*4+3)) 2>&1 | grep -E 'Error|error|Traceback|line |房间') & done; wait; python3 assets-src/buildings/rooms_pack.py out/rooms" && rsync -e "ssh -F $C" -a sim:$W/out/rooms/window_interior.{png,avif,json} public/assets/mat/;;
shot) # shot <名字> <preview.py 其余参数...>，可同时跑几张：参数之间用 -- 隔开
  shift; S "mkdir -p $W/shots"; J=""; cur=""; for a in "$@" --; do if [ "$a" = -- ]; then set -- $cur; n=$1; shift; J="$J (blender -b --factory-startup -noaudio -t ${THREADS:-8} --python assets-src/buildings/preview.py -- $W/shots/$n.jpg $* 2>&1 | grep -E 'Error|error|Traceback|File .*line' ) &"; cur=""; else cur="$cur $a"; fi; done
  S ". /content/bin/env.sh; cd $W; $J wait"; mkdir -p .run/out/bld; rsync -e "ssh -F $C" -a sim:$W/shots/ .run/out/bld/; ls -t .run/out/bld/*.jpg | head -5;;
*) T="$*"; [ -z "$T" ] && T="zakkyo_a zakkyo_b zakkyo_c street vehicles rail"
  S "cd $W && for t in $T; do (python3 assets-src/buildings/\$t.py $ARGS 2>&1 | sed \"s/^/[\$t] /\" | tail -40) & done; wait; python3 assets-src/buildings/check.py public/assets/city $CHK 2>&1 | tail -${TAIL:-60}"; rsync -e "ssh -F $C" -a sim:$W/public/assets/city/ public/assets/city/;;
esac
