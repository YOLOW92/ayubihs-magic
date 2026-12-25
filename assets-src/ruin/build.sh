#!/bin/bash
# 断口重做，在 fxb 上跑（要 numba、scikit-image、shapely、embreex、fast_simplification）：build.sh zakkyo_a tower_a ...    环境变量 H 换机器，N 进程数，BITS=1 连小块一起做（bits.py）
# 看新旧对照：DEMO=1 ONLY=slab PICK=slab_c0,slab_c1 build.sh zakkyo_a，再 preview.sh <名> <相机> <看向> <焦距>
cd "$(dirname "$0")/../.." || exit 1; H=${H:-fxb}; W=/content/ruin; X="ssh -F .run/ssh_config"
$X $H "mkdir -p $W/public/assets/city $W/public/assets/mat $W/assets-src" && rsync -e "$X" -a --delete --exclude __pycache__ assets-src/ruin assets-src/buildings $H:$W/assets-src/ && for n in "$@"; do rsync -e "$X" -a public/assets/city/$n.json public/assets/city/$(python3 -c "import json;print(json.load(open('public/assets/city/$n.json'))['glb'].split('/')[-1])") $H:$W/public/assets/city/; done
O=$W/out; [ -n "$TRY" ] || O=$W/public/assets/ruin
$X $H "cd $W; $(env | grep -E '^(DEMO|ONLY|PICK|MAX|TILT|DZ|N)=' | tr '\n' ' ') nice -n 8 timeout ${T:-540} python3 assets-src/ruin/ruin.py $O $*$([ -n "$BITS" ] && echo "; python3 assets-src/ruin/bits.py $O")" 2>&1 | tail -${TAIL:-40}
[ -n "$TRY" ] || { mkdir -p public/assets/ruin; for n in "$@" ${BITS:+bits}; do rsync -e "$X" -a $H:$O/$n.bin public/assets/ruin/; done; ls -la public/assets/ruin; }
