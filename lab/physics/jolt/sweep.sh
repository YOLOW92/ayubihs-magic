#!/bin/bash
# 一组参数对质量的影响：在 sim 上给每组参数录四个定格，对着参照答案打分，挑几列并排。用法：sweep.sh '名=x参数' …   例：sweep.sh 'a=vel:6,pos:1' 'b=vel:4'
T=${TMPDIR:-/tmp}; cd "$(dirname "$0")"; cat > $T/physjolt-sweep.sh <<'X'
S=${SC:-"collapse clump rubble meteor"}; for s in $S; do [ -f out/$s-reference.rec ] || $N cli.mjs snap scene=data/snap/$s.scene engine=reference secs=5 out=out/$s-reference.rec > /dev/null; done
P=0; for a in "$@"; do n=${a%%=*}; x=${a#*=}; for s in $S; do e=jolt; y=$x; [ "$x" = rapier ] && { e=rapier-flat; y=; }; $N cli.mjs snap scene=data/snap/$s.scene engine=$e x=$y secs=5 out=out/w-$n-$s.rec threads=2 > /dev/null & P=$((P+1)); [ $((P%8)) = 0 ] && wait; done; done; wait
for s in $S; do L=; for a in "$@"; do L="$L out/w-${a%%=*}-$s.rec"; done; $N score.mjs out/$s-reference.rec $L json=out/w-$s.json > /dev/null & done; wait
python3 - "$S" "$@" <<'Y'
import json,sys
S=sys.argv[1].split(); names=['参照']+[a.split('=')[0] for a in sys.argv[2:]]
K=[('动能_降到一成_秒','动能1成'),('停稳_剩百分之五在动_秒','停稳'),('结束时还在动','末动'),('凭空多出的能量_比峰值动能','凭空能'),('穿插_该碰的_中位_毫米','穿中'),('穿插_该碰的_95分位_毫米','穿95'),('穿插_超过5厘米_每刻对数','穿>5'),('穿过去了_次','穿过'),('抖动_中位_毫米每秒','抖中'),('抖动_95分位_毫米每秒','抖95'),('堆_九成高_米','九成高'),('堆_占地_平米','占地'),('坡角_中位_度','坡中'),('散布_中位_米','散中')]
for s in S:
    R=json.load(open(f'out/w-{s}.json'))['rows']; print(f'== {s}'); print('\t'.join(['']+[k[1] for k in K]))
    for n,r in zip(names,R): print('\t'.join([n[:8]+'/'+r['meta']['engine'][:6]]+[f"{r['score'].get(k[0]) if r['score'].get(k[0]) is not None else float('inf'):.3g}" for k in K]))
Y
X
../../../tools/gpu.sh push phys2 $T/physjolt-sweep.sh /content/physjolt/sweep.sh; NOGATE=1 ../../../tools/gpu.sh ssh phys2 "cd /content/physjolt; export PHYSLAB=/content/physjolt N=/content/destr/node SC='$SC'; bash sweep.sh $(printf '%q ' "$@")"
