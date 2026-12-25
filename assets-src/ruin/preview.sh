#!/bin/bash
# 渲新旧对照图：preview.sh <图名> <相机 x,y,z> <看向 x,y,z> <焦距> [宽x高] [采样]。先跑过 DEMO=1 TRY=1 build.sh
cd "$(dirname "$0")/../.." || exit 1; H=${H:-fxb}; W=/content/ruin; X="ssh -F .run/ssh_config"; mkdir -p .run/out/ruin
rsync -e "$X" -a public/assets/mat/layers.json public/assets/mat/signage.png public/assets/mat/screen.png $H:$W/public/assets/mat/ 
$X $H ". /content/bin/env.sh; cd $W; sed \"s#CITY = ROOT + '/public/assets/city/'#CITY = '$W/out/demo/'#\" assets-src/buildings/preview.py > assets-src/buildings/pv_ruin.py; for t in 1 2 3; do rm -f out/$1.jpg; nice -n 5 timeout 170 blender -b --factory-startup -noaudio -t 8 --python assets-src/buildings/pv_ruin.py -- $W/out/$1.jpg demo $2 $3 $4 ${5:-1600x900} ${6:-40} 2>&1 | grep -E '^Error|Traceback|line [0-9]+, in |Error:' | head -5; [ -f out/$1.jpg ] && break; done"; rsync -e "$X" -a $H:$W/out/$1.jpg .run/out/ruin/ && echo .run/out/ruin/$1.jpg
