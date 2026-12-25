#!/bin/bash
# 多核账本：lab/threads/tools/run.sh <标签> <源码副本> '<spec.json 内容>'   HOST=sim（默认，软件显卡，不排队）或 HOST=bench（测试显卡，排队独占）
#   源码副本用 tools/perf.sh snap .run/w/mc-<名字> 生成。结果取回 .run/out/<标签>/，再跑 split.py 归类。NB=1 不重新打包
#   几份打包轮流比：NB=1 DIST=装着几份打包的目录，spec 里写 "dists":["dist/甲","dist/乙"]；只量载入写 "scenes":[]
set -o pipefail; cd "$HOME/try" || exit 1; L=${1:?标签}; D=${2:?源码副本}; J=${3:-'{}'}; HB=${HOST:-sim}; O=.run/out/$L; X="ssh -F .run/ssh_config"; R=/content/run/$L; mkdir -p "$O"
[ -n "$NB" ] || (cd "$D" && NOPUBLIC=1 OUT=$PWD/dist nice npx vite build --minify false --sourcemap --logLevel error) || exit 2
python3 -c "import json,sys; d=json.loads(sys.argv[1]); d.update({'soft':True,'size':[480,270]} if sys.argv[2]!='bench' else {}); print(json.dumps(d))" "$J" "$HB" > "$O/spec.json" || exit 2
$X $HB "mkdir -p $R /content/public" && rsync -e "$X" -a public/ $HB:/content/public/ && rsync -e "$X" -a --delete --exclude '*.map' "${DIST:-$D/dist}/" $HB:$R/dist/ && rsync -e "$X" -a lab/threads/tools/prof.py tools/perf.py "$O/spec.json" $HB:$R/ || exit 4
$X $HB "cd $R && rm -rf done out && { setsid nohup bash -c '[ -f /content/bin/env.sh ] && . /content/bin/env.sh; timeout ${T:-3000} python3 prof.py dist out spec.json; echo \$? > done' > log 2>&1 < /dev/null & }; echo 开始"
until r=$($X $HB "cat $R/done" 2>/dev/null) && [ -n "$r" ]; do sleep 6; done; $X $HB "tail -40 $R/log"; rsync -e "$X" -a $HB:$R/out/ "$O/"; exit $r
