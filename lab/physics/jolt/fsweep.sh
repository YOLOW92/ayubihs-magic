#!/bin/bash
# 整局里扫参数看质量：sim 后台跑，fsweep.sh put 名=x参数 …；fsweep.sh get [等几秒]。只看会被看见的几列，和现状四个种子的范围并排
cd "$(dirname "$0")"; c=$1; shift; G=../../../tools/gpu.sh; R=/content/physjolt
[ $c = get ] && { $G ssh phys2 "for i in \$(seq ${1:-1}); do grep -q 完毕 $R/out/fsw.log && break; sleep 1; done; cat $R/out/fsw.log"; exit; }
cat > ${TMPDIR:-/tmp}/pj-fsw.sh <<'X'
cd /content/physjolt; export PHYSLAB=$PWD; N=/content/destr/node; P=../physlab/out; S="collapse gravity rubble meteor"; k=0
for a in "$@"; do n=${a%%=*}; x=${a#*=}; F=; case $x in *+*) F="${x#*+}"; x=${x%%+*};; esac; for s in $S; do $N cli.mjs rec scene=$s engine=jolt threads=2 x=$x $F out=out/z-$n-$s.rec > /dev/null & k=$((k+1)); [ $((k%7)) = 0 ] && wait; done; done; wait
for s in $S; do L=; for a in "$@"; do L="$L out/z-${a%%=*}-$s.rec"; done; $N score.mjs $P/$s.rec $L band=$P/$s-seed1.rec,$P/$s-seed2.rec,$P/$s-seed3.rec,$P/$s-seed4.rec json=out/z-$s.json > /dev/null & done; wait
python3 - "$@" <<'Y'
import json,sys
names=['现状']+[a.split('=')[0] for a in sys.argv[1:]]
K=[('体_动的峰值','峰'),('穿插_该碰的_95分位_毫米','穿95'),('穿插_超过5厘米_每刻对数','穿>5'),('穿过去了_次','穿过'),('掉到地下_体数','地下'),('抖动_中位_毫米每秒','抖中'),('抖动_95分位_毫米每秒','抖95'),('动能_降到百分之一_秒','动能1%'),('停稳_剩百分之五在动_秒','停稳'),('堆_九成高_米','九成高'),('堆_占地_平米','占地'),('坡角_中位_度','坡中'),('散布_中位_米','散中'),('散布_九成_米','散九'),('悬空_停住的','悬空'),('空中加速度_中位','空中g')]
f=lambda v: '—' if v is None else f'{v:.3g}'
for s in 'collapse gravity rubble meteor'.split():
    J=json.load(open(f'out/z-{s}.json')); print(f'== {s}'); print('\t'.join(['']+[k[1] for k in K]))
    print('\t'.join(['种子低']+[f(min((b['score'][k[0]] for b in J['band'] if b['score'][k[0]] is not None),default=None)) for k in K])); print('\t'.join(['种子高']+[f(max((b['score'][k[0]] for b in J['band'] if b['score'][k[0]] is not None),default=None)) for k in K]))
    for n,r in zip(names,J['rows']): print('\t'.join([n]+[f(r['score'][k[0]]) for k in K]))
Y
echo 完毕
X
$G push phys2 ${TMPDIR:-/tmp}/pj-fsw.sh $R/fsw.sh; $G ssh phys2 "rm -f $R/out/fsw.log; (setsid nohup nice bash $R/fsw.sh $(printf '%q ' "$@") > $R/out/fsw.log 2>&1 < /dev/null &); sleep 0.2"
