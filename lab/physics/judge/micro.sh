cd /content/judge; export PHYSLAB=$PWD N=/content/destr/node; python3 gen.py micro; mkdir -p out/micro; ulimit -c 0
run() { e=$1; s=$2;  p=; [ $e = tune-all ] && p=t; x=; t=1; case $e in jolt) t=4;; rapier-src) t=4;; islands) t=4; x="x=k:4";; custom) x=x=st:1;; esac; timeout 200 $N ${p}cli.mjs snap engine=$e threads=$t $x scene=micro/$s.scene out=out/micro/$s@$e.rec > out/micro/$s@$e.log 2>&1 || echo "坏 $e $s: $(tail -2 out/micro/$s@$e.log)"; }
export -f run
for s in ${*:-$(cd micro; ls *.scene | sed 's/.scene//')}; do for e in ${EN:-rapier-flat reference custom rapier-src jolt islands tune-all}; do echo $e $s; done; done | nice xargs -P 10 -L 1 bash -c 'run $0 $1'; ls out/micro/*.rec | wc -l
