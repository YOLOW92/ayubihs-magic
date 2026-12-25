#!/bin/bash
# 一批变体一起量，放到 phys 后台。每批四条同时跑、各占一个物理核（0-1、4-5、8-9、12-13 号处理器），整批握着 /content/physics.lock。
# 只用来比变体之间的快慢（四条互相抢三级缓存和内存，绝对值会比独占的慢）；报成绩用 final.sh。
#   tune/matrix.sh <批名> < 变体表      每行：名字<空白>cli 参数（full 或 snap 开头）
#   tune/matrix.sh status <批名> ；  tune/matrix.sh get <批名>
cd "$(dirname "$0")/../../.."; S="env PH=phys lab/physics/tune/run.sh"
case $1 in status) $S sh "tail -${3:-2} out/m/$2/progress"; exit;; get) mkdir -p .run/tune/res/$2; $S pull out/m/$2/ .run/tune/res/$2/; exit;; esac
B=$1; f=.run/tune/m-$B.sh; { echo "cd /content/tune/lab; export PHYSLAB=\$PWD N=/content/destr/node; mkdir -p out/m/$B; : > out/m/$B/progress; CP=(0,1 4,5 8,9 12,13)"
echo "one() { taskset -c \$1 timeout 580 \$N cli.mjs \"\${@:3}\" threads=1 reps=\${REPS:-3} json=out/m/$B/\$2.json > out/m/$B/\$2.txt 2>&1; echo \"\$(date +%T) \$2 \$?\" >> out/m/$B/progress; }"
echo 'exec 9>/content/physics.lock'
i=0; while read -r n a; do [ -z "$n" ] && continue; [ $((i % 4)) = 0 ] && echo 'flock 9'; echo "one \${CP[$((i % 4))]} $n $a 9>&- &"; i=$((i + 1)); [ $((i % 4)) = 0 ] && echo 'wait; flock -u 9; sleep 0.5'; done; echo 'wait; flock -u 9'; echo "echo done >> out/m/$B/progress"; } > $f
tools/gpu.sh push phys $f /content/tune/lab/m-$B.sh; tools/gpu.sh ssh phys "cd /content/tune/lab && (REPS=${REPS:-3} setsid nohup bash m-$B.sh > out/m-$B.log 2>&1 < /dev/null &); echo 已放到后台"
