#!/bin/bash
# 在 phys2 上录像打分（结果和机器快慢无关，不排队）。每个变体每个定格录 JN（默认 5）份（起步速度各加一点点不同的扰动），取中位和范围。
#   tune/scores.sh <批名> "场景 …" 名字=开关 …      定格；场景写 full:meteor 就是整局换种子 7、1、2、3、4
cd "$(dirname "$0")/../../.."; b=$1; S=$2; shift 2; f=.run/tune/s-$b.sh
{ echo "cd /content/tune/lab; export PHYSLAB=\$PWD; mkdir -p out/s/$b; rm -f out/s/$b/*; cat > out/s/$b/list <<'Y'"
for s in $S; do for v; do n=${v%%=*}; x=${v#*=}; hz=; case $x in *hz:30*) hz=hz=30; x=${x/,hz:30/};; esac; for j in $(seq ${JN:-5}); do case $s in full:*|nocut:*) k=${s#*:}; seed=$((j == 1 ? 7 : j - 1)); m=; [ ${s%%:*} = nocut ] && m="max=6000 budget=1e9"; echo "$k-${s%%:*}@$n@$j rec scene=$k engine=tune x=$x seed=$seed $m $hz";; *) echo "$s@$n@$j snap scene=data/snap/$s.scene engine=tune x=$x,jit:$j $hz";; esac; done; done; done
echo Y; echo "sed -i 's/ *$//' out/s/$b/list; < out/s/$b/list xargs -P ${P:-10} -L 1 bash -c '/content/destr/node cli.mjs \"\${@:1}\" out=out/s/$b/\$0.rec > /dev/null 2>> out/s/$b/err; /content/destr/node score.mjs out/s/$b/\$0.rec json=out/s/$b/\$0.json > /dev/null 2>> out/s/$b/err; rm -f out/s/$b/\$0.rec'; echo done > out/s/$b/done"; } > $f
tools/gpu.sh push phys2 $f /content/tune/lab/s-$b.sh; tools/gpu.sh ssh phys2 "(setsid nohup bash /content/tune/lab/s-$b.sh > /content/tune/lab/out/s-$b.log 2>&1 < /dev/null &); wc -l < /content/tune/lab/s-$b.sh"
