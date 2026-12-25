cd /content/judge; export PHYSLAB=$PWD N=/content/destr/node; mkdir -p out/play; ulimit -c 0
run() { s=$1; t=$2; e=$3; x=; th=1; p=; [ $e = tune-all ] && p=t; case $e in jolt|rapier-src) th=2;; islands) th=4; x="x=k:4";; custom) x=x=st:1;; esac; timeout 900 $N ${p}play.mjs scene=$s at=$t engine=$e threads=$th $x > out/play/$s-$t-$e.txt 2>&1 || echo "坏 $s $t $e" >> out/play/bad; }
export -f run; rm -f out/play/*
for q in "collapse 3.5" "meteor 1.2" "gravity 10.5" "gravity 12.6" "rubble 14.6"; do for e in rapier custom jolt rapier-src tune-all islands; do echo $q $e; done; done | nice xargs -P ${P:-7} -L 1 bash -c 'run $0 $1 $2'; echo done > out/play/done
