cd /content/judge; export PHYSLAB=$PWD; N=/content/destr/node; mkdir -p out/snap; ulimit -c 0
run() { e=$1; s=$2; x=; t=1; case $e in jolt) t=4;; rapier-src) t=4;; islands) t=4; x="x=k:4";; custom) x=x=st:1;; esac; $N cli.mjs snap engine=$e threads=$t $x scene=data/snap/$s.scene secs=8 out=out/snap/$s@$e.rec 2>&1 | tail -1; }
export -f run; export N
for s in collapse meteor clump rubble meteor-nocut; do for e in rapier-flat reference custom rapier-src jolt islands tune-npm tune-all; do echo $e $s; done; done | nice xargs -P 8 -L 1 bash -c 'run $0 $1'
