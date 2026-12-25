cd /content/judge; mkdir -p out/img; B="/opt/blender/blender -b --factory-startup -noaudio -t 4 -P render.py --"; export PYTHONPATH=py
r() { e=$1; s=$2; fr=$3; cam=$4; at=$5; [ -s out/img/$s-$e-${fr%%,*}.png ] || nice $B out/full/$s@$e@1.rec out/img/$s-$e $fr $cam $at > out/img/log-$s-$e 2>&1; }
for e in rapier jolt custom rapier-src; do r $e meteor 90,150,300,839 -5,14,4 -34,5,-27 & r $e gravity 740,765,790,1190 -20,16,12 -20,8,-26 & wait; done
for e in rapier jolt custom rapier-src; do r $e rubble 800,900,1379 -20,22,5 -42,2,-25 & r $e collapse 180,240,839 -18,18,8 -45,4,-27 & wait; done
