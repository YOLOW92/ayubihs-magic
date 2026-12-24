#!/bin/bash
# 整个浏览器按线程算真 CPU 时间：主线程、物理线程、显卡进程各占多少。用法：trace.sh <标签> <make.py 的场景.json>
# 场景里 {"trace":"名字","js":"...","seconds":秒} 期间录 chrome trace（含 CPU 采样），在云机器上汇总成文字
set -e; cd "$(dirname "$0")/../../../.."; L=$1; H=src/destruction/test/perf; B=$(cat .run/bench_host 2>/dev/null || echo bench); F="-F .run/ssh_config"
python3 $H/make.py $2 > .run/$L.json; NOPUBLIC=1 OUT=$PWD/.run/dist/$L npx vite build --bypass-lock --logLevel error
python3 - <<P
s=open('tools/runner.py').read()
s=s.replace("            elif 'sheet' in s:","            elif 'trace' in s:\n                import tracesum; tracesum.go(b,g,s,out,res)\n            elif 'sheet' in s:",1).replace("bench=any('bench' in s","bench=any('bench' in s or 'trace' in s")
open('.run/$L.runner.py','w').write(s)
P
ssh $F $B "mkdir -p /content/run/$L/bin"; rsync -e "ssh $F" -a public/ $B:/content/public/; rsync -e "ssh $F" -a --delete .run/dist/$L/ $B:/content/run/$L/dist/; rsync -e "ssh $F" -a .run/$L.runner.py $B:/content/run/$L/bin/runner.py; rsync -e "ssh $F" -a $H/tracesum.py $B:/content/run/$L/bin/tracesum.py; rsync -e "ssh $F" -a .run/$L.json $B:/content/run/$L/spec.json
ssh $F $B ". /content/bin/env.sh; cd /content/run/$L; rm -rf out; timeout ${T:-560} python3 bin/runner.py dist out spec.json" > /dev/null || true
mkdir -p .run/out/$L; rsync -e "ssh $F" -a $B:/content/run/$L/out/ .run/out/$L/; python3 $H/show.py .run/out/$L/result.json ${N:-8} | grep -v '@慢' | cut -c1-360; cat .run/out/$L/*.trace.txt
