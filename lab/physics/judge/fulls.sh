cd /content/judge; export PHYSLAB=$PWD N=/content/destr/node; mkdir -p out/full; ulimit -c 0
run() { s=$1; e=$2; k=$3; o=out/full/$s@$e@$k; [ -s $o.rec ] && exit 0; x=; t=1; p=; [ $e = tune-all ] && p=t; case $e in jolt|rapier-src) t=2;; islands) t=4; x="x=k:4";; custom) x=x=st:1;; esac; timeout 1500 $N ${p}cli.mjs rec engine=$e threads=$t $x scene=$s seed=$k max=6000 budget=1e9 out=$o.tmp > $o.log 2>&1 && mv $o.tmp $o.rec || echo "坏 $o $(tail -2 $o.log)" >> out/full/bad; }
export -f run
for k in 1 2 3 4; do for s in gravity collapse meteor rubble; do for e in rapier custom jolt rapier-src tune-all islands; do echo $s $e $k; done; done; done | nice xargs -P 9 -L 1 bash -c 'run $0 $1 $2'; echo done > out/full/done
