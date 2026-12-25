#!/bin/bash
# 在 art16 上生成车站资产。build.sh <脚本名> [资产名...]，例如 build.sh via st_via st_end；不写资产名就是脚本里的全部（取回时按脚本打印的名字）
# build.sh shot <名字> <资产[@x,z,yaw,y][+资产...]> 相机 看向 焦距 [宽x高] [采样] [模式]，几张之间用 -- 隔开，图在 .run/out/st-shot/。城里的资产（rail_segment 等）也能写
# 各组共用 art16，默认 NICE=10
cd "$HOME/try"; M=${ON:-art16}; C=.run/ssh_config; W=/content/stn; S() { ssh -F $C art16 "$@"; }; N=${NICE:-10}
S "mkdir -p $W/public/assets/mat $W/public/assets/city $W/public/assets/station $W/src/station $W/shots" && rsync -e "ssh -F $C" -a --exclude cache --exclude __pycache__ assets-src/buildings assets-src/station art16:$W/assets-src/ && rsync -e "ssh -F $C" -a public/assets/mat/{signage.json,signage.png,layers.json,screen.png} art16:$W/public/assets/mat/ && rsync -e "ssh -F $C" -a src/station/plan.json art16:$W/src/station/ || exit 4
case $1 in
shot) shift; J=""; cur=""; L=""; for a in "$@" --; do if [ "$a" = -- ]; then set -- $cur; n=$1; shift; L="$L $n"; J="$J (rm -f shots/$n.jpg; for t in 1 2 3; do nice -n $N blender -b --factory-startup -noaudio -t ${THREADS:-6} --python assets-src/station/preview.py -- shots/$n.jpg $* 2>&1 | grep -E '^Error|Traceback|line [0-9]+, in |Error:' | head -5; [ -f shots/$n.jpg ] && break; done ) &"; cur=""; else cur="$cur $a"; fi; done
  rsync -e "ssh -F $C" -a public/assets/city/{rail_segment,train_car,vending,vending_b}.* art16:$W/public/assets/city/; rsync -e "ssh -F $C" -a --update --exclude audio public/assets/station/ art16:$W/public/assets/station/
  S ". /content/bin/env.sh; cd $W; $J wait"; mkdir -p .run/out/st-shot; for n in $L; do rsync -e "ssh -F $C" -a art16:$W/shots/$n.jpg .run/out/st-shot/ && echo .run/out/st-shot/$n.jpg; done;;
*) t=$1; shift; S "cd $W && if [ -n \"$*\" ]; then for n in $*; do (nice -n $N python3 assets-src/station/$t.py \$n 2>&1 | tail -20) & done; wait; else nice -n $N python3 assets-src/station/$t.py 2>&1 | tail -60; fi" | tee .run/st-$t.log
  L=$(grep -oE '^(st|train)_[a-z_]+:' .run/st-$t.log | tr -d : | tr '\n' ' '); S "cd $W && python3 assets-src/station/check.py $L 2>&1 | tail -${TAIL:-60}"
  for n in $L; do rsync -e "ssh -F $C" -a art16:$W/public/assets/station/$n.* public/assets/station/; done
  uv run --no-project --with numpy --with meshoptimizer python assets-src/station/slim.py;;  # 减碎块的面、并重复顶点：下载和全城批次的容量都靠它，减过的会跳过
esac
