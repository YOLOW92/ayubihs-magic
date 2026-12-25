#!/bin/bash
# phys 上排队跑分：几个组都在用，排队可能好几分钟，所以放后台，回头取。
#   job.sh put <名> <核数> '<命令>'     命令在 /content/physjolt 里跑，$N 是 node；拿到锁才开始
#   job.sh get <名> [最多等几秒]        等它跑完，打印
#   job.sh sweep <名> <场景> <核数> '线程数@x参数' …     同一把锁里扫一串，一行一个
cd "$(dirname "$0")/../../.."; c=$1; n=$2; R=/content/physjolt; S() { tools/gpu.sh ssh phys "$@"; }
cores() { case $1 in 1) echo 15;; 2) echo 14,15;; 4) echo 12-15;; 6) echo 10-15;; 8) echo 8-15;; *) echo 0-15;; esac; }
case $c in
put) printf 'cd %s; export PHYSLAB=%s N=/content/destr/node; ulimit -c 0\n%s\necho 完毕 $(date +%%T)\n' $R $R "$4" | S "mkdir -p $R/job; cat > $R/job/$n.sh; rm -f $R/job/$n.txt; cd $R/job; (setsid nohup flock /content/physics.lock timeout ${T:-400} taskset -c $(cores $3) bash $n.sh > $n.txt 2>&1 < /dev/null &); sleep 0.2";;
get) S "for i in \$(seq ${3:-100}); do grep -q ^完毕 $R/job/$n.txt 2>/dev/null && break; sleep 1; done; cat $R/job/$n.txt";;
sweep) sc=$3; k=$4; shift 4; L=; for a; do L="$L '$a'"; done; "$PWD/lab/physics/jolt/job.sh" put $n $k "for a in $L; do t=\${a%%@*}; x=\${a#*@}; e=${E:-jolt}; case \$x in rapier*) e=rapier-flat; x=;; esac; case $sc in full:*) W='full scene='\$(echo $sc | cut -d: -f2)' ${FULL}';; *) W='snap scene=data/snap/$sc.scene secs=${SECS:-3}';; esac; \$N cli.mjs \$W engine=\$e reps=${REPS:-2} threads=\$t x=\$x > job/$n.tmp 2>&1; python3 row.py \"\$a\" \$e < job/$n.tmp; done";;
esac
