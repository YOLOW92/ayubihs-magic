#!/bin/bash
# lab/threads/load/ab.sh <标签> <spec.json> 名=打包目录…   HOST=phys2（默认）、sim、art16：处理器机器，软件显卡、不真画，先 uptime 挑闲的；真显卡（bench）恢复以后才有。结果 .run/out/<标签>/ab.json
set -o pipefail; cd "$HOME/try" || exit 1; L=${1:?标签}; J=${2:?spec}; shift 2; H=${HOST:-phys2}; X="ssh -F .run/ssh_config"; R=/content/run/$L; P=/content/run/mcl-public; O=.run/out/$L; mkdir -p "$O"
$X $H "mkdir -p $R/dist $P" && rsync -e "$X" -a --delete ${PUBLIC:-public}/ $H:$P/ || exit 4
for p in "$@"; do rsync -e "$X" -a --delete --exclude '*.map' "${p#*=}/" "$H:$R/dist/${p%%=*}/" || exit 4; done; rsync -e "$X" -a lab/threads/load/{ab.py,nop.js,quiet.sh} $H:$R/ && rsync -e "$X" -a "$J" $H:$R/spec.json || exit 4
$X $H "cd $R && rm -rf done out && { setsid nohup bash -c '[ -f /content/bin/env.sh ] && . /content/bin/env.sh; $([ $H = bench ] || echo SOFT=1) PUB=$P timeout -k 20 ${T:-9000} ./quiet.sh ${QUIET:-14} ${WAIT:-1500} python3 ab.py . out; echo \$? > done' > log 2>&1 < /dev/null & }; echo 开始"
n=0; until r=$($X $H "cat $R/done" 2>/dev/null) && [ -n "$r" ]; do sleep 8; n=$((n + 1)); [ $n -gt 1200 ] && { echo 没有回音; exit 5; }; done; $X $H "tail -60 $R/log"; rsync -e "$X" -a $H:$R/out/ "$O/"; exit $r
