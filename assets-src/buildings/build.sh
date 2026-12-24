#!/bin/bash
# 在 sim 上生成本模块的资产。用法：build.sh atlas | rooms | shot <场景参数> | all（默认） | <脚本名> <资产名...>，例如 build.sh cars car_sedan car_taxi、build.sh street trash
cd "$HOME/try"; C=.run/ssh_config; W=/content/city; S() { ssh -F $C sim "$@"; }
S "mkdir -p $W/public/assets/mat $W/public/assets/city $W/out"
rsync -e "ssh -F $C" -a --delete --exclude cache --exclude __pycache__ assets-src/buildings sim:$W/assets-src/ && rsync -e "ssh -F $C" -a public/assets/mat sim:$W/public/assets/ || exit 4
case $1 in
atlas) S "cd $W && python3 assets-src/buildings/atlas.py out/atlas" && rsync -e "ssh -F $C" -a sim:$W/out/atlas/ public/assets/mat/;;
rooms) # 分四路并行渲 16 间，再拼图集
  S ". /content/bin/env.sh; cd $W && for k in 0 1 2 3; do (NICE=5 blender -b --factory-startup -noaudio -t 4 --python assets-src/buildings/rooms.py -- out/rooms \$((k*4)) \$((k*4+1)) \$((k*4+2)) \$((k*4+3)) 2>&1 | grep -E 'Error|error|Traceback|line |房间') & done; wait; python3 assets-src/buildings/rooms_pack.py out/rooms" && rsync -e "ssh -F $C" -a sim:$W/out/rooms/window_interior.{png,avif,json} public/assets/mat/;;
shot) # shot <名字> <preview.py 其余参数...>，可同时渲几张：各张之间用 -- 隔开，图取回 .run/out/bld/。Blender 偶尔起不来，最多试三次
  shift; J=""; cur=""; N=""; for a in "$@" --; do if [ "$a" = -- ]; then set -- $cur; n=$1; shift; N="$N $n"; J="$J (rm -f \$O/$n.jpg; for t in 1 2 3; do blender -b --factory-startup -noaudio -t ${THREADS:-8} --python assets-src/buildings/preview.py -- \$O/$n.jpg $* 2>&1 | grep -E '^Error|Traceback|line [0-9]+, in ' | head -5; [ -f \$O/$n.jpg ] && break; done ) &"; cur=""; else cur="$cur $a"; fi; done
  S ". /content/bin/env.sh; O=$W/bshots; mkdir -p \$O; cd $W; $J wait"; mkdir -p .run/out/bld; for n in $N; do rsync -e "ssh -F $C" -a sim:$W/bshots/$n.jpg .run/out/bld/ && echo .run/out/bld/$n.jpg; done;;
all|"") # 全部资产，十三路并行，约两分钟；开门版和关门版共用 GLB，要排在后面
  S "python3 -c 'import fast_simplification' 2>/dev/null || pip install --break-system-packages -q fast-simplification; cd $W && printf '%s\n' 'zakkyo_a zakkyo_a' 'zakkyo_b zakkyo_b' 'zakkyo_c zakkyo_c' 'rail rail_segment' 'rail train_car' 'big bus' 'big car_van' 'big car_van_b' 'cars car_sedan' 'cars car_sedan_b' 'cars car_sedan_c' 'cars car_taxi' 'cars car_taxi_b' 'cars car_kei' 'cars car_kei_b' 'cars car_minivan' 'street lamp signal signal_l guardrail utility_pole' 'street vending vending_b' 'street trash bicycle cone planter' 'street stand_sign phone_booth dist_box bus_stop road_sign crates' 'street pots nobori postbox recycle_bin bollard scooter' | xargs -P 13 -I{} sh -c 'python3 assets-src/buildings/\$(echo {} | sed \"s/ /.py /\") 2>&1 | tail -12'; python3 assets-src/buildings/big.py car_van_open; python3 assets-src/buildings/cars.py car_sedan_open car_taxi_open; python3 assets-src/buildings/check.py public/assets/city 2>&1 | tail -${TAIL:-80}"; rsync -e "ssh -F $C" -a sim:$W/public/assets/city/ public/assets/city/;;
*) t=$1; shift; S "cd $W && for n in ${*:-$t}; do (python3 assets-src/buildings/$t.py \$n 2>&1 | tail -20) & done; wait; python3 assets-src/buildings/check.py public/assets/city ${*:-$t} 2>&1 | tail -${TAIL:-60}"; for n in ${*:-$t}; do rsync -e "ssh -F $C" -a sim:$W/public/assets/city/$n.* public/assets/city/; done;;
esac
