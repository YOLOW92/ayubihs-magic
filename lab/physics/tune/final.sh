#!/bin/bash
# 报成绩用：每条一个独立进程，phys 上独占（flock）、限核、五遍，几个变体挨着跑。放后台。整批握着锁，所以一批别超过六七分钟。
#   tune/final.sh <批名> "核数…" "场景…" 名字=开关 …      场景写法同 ab.ts（collapse、nocut:rubble、snap:clump）
#   tune/final.sh status <批名> ；  tune/final.sh get <批名>
cd "$(dirname "$0")/../../.."; S="env PH=phys lab/physics/tune/run.sh"
case $1 in status) $S sh "tail -${3:-3} out/f/$2/progress"; exit;; get) mkdir -p .run/tune/res/$2; $S pull out/f/$2/ .run/tune/res/$2/ ; exit;; esac
b=$1; C=$2; SC=$3; shift 3; f=.run/tune/f-$b.sh; { echo "cd /content/tune/lab; export PHYSLAB=\$PWD; mkdir -p out/f/$b; : > out/f/$b/progress"
echo "one() { timeout 400 taskset -c \$1 /content/destr/node cli.mjs \"\${@:3}\" json=out/f/$b/\$2.json > out/f/$b/\$2.txt 2>&1; echo \"\$(date +%T) \$2 \$?\" >> out/f/$b/progress; }"
for s in $SC; do for c in $C; do case $c in 2) L=14,15;; 8) L=8-15;; *) L=0-15;; esac; for v; do n=${v%%=*}; x=${v#*=}; hz=; case $x in *hz:30*) hz=hz=30; x=${x/,hz:30/};; esac; case $x in *,mix:*) m=${x##*,mix:}; hz="$hz mix=$m"; x=${x%,mix:*};; esac; k=${s#*:}; case $s in snap:*) a="snap scene=data/snap/$k.scene";; nocut:*) a="full scene=$k max=6000 budget=1e9";; *) a="full scene=$k";; esac; echo "one $L $n@${s/:/-}@c$c $a engine=tune x=$x threads=$c reps=${REPS:-5} $hz"; done; done; done; echo "echo done >> out/f/$b/progress"; } > $f
tools/gpu.sh push phys $f /content/tune/lab/f-$b.sh; tools/gpu.sh ssh phys "cd /content/tune/lab && (setsid nohup flock /content/physics.lock bash f-$b.sh > out/f-$b.log 2>&1 < /dev/null &); grep -c '^one [0-9]' f-$b.sh"
