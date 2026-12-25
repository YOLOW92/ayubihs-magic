#!/bin/bash
# 元素那一路的软件渲染看图：sw.sh <标签> <场景.json>。已提交的版本 + 工作区里自己的文件，不带别路没写完的 parts。
#   HOST=fxb（默认）|phys2|art16|sim   NOBUILD=1 接着用上次的包   ALL=1 连别路的 src/fx/v2 一起带上
cd "$(dirname "$0")/../../../.." || exit 1; L=$1; H=${HOST:-fxb}; X="ssh -F .run/ssh_config"; R=/content/fxelem; W=.run/w/${DIST:-elem}; D=.run/dist/${DIST:-elem}   # DIST=名字：改前改后各留一份包
if [ -z "$NOBUILD" ]; then
  tools/perf.sh snap $W && { [ -n "$ALL" ] && rsync -a src/fx/v2/ $W/src/fx/v2/; mkdir -p $W/src/fx/v2/parts; [ -n "$ALL" ] || rm -f $W/src/fx/v2/parts/*.ts; for f in types index sparks glass litter storm water jet frost frost_glsl flock parts/elem; do cp src/fx/v2/$f.ts $W/src/fx/v2/$f.ts; done; } 2>/dev/null
  [ -n "$FROST" ] && python3 assets-src/fx/v2/elem/frost_patch.py $W/src/render/material.ts
  (cd $W && npx tsc --noEmit | grep -E "^src/fx/v2"); (cd $W && NOPUBLIC=1 OUT=$HOME/try/$D npx vite build --minify false --logLevel error) || exit 2
fi
[ -n "$GPU" ] && { T=${T:-1500} exec tools/gpu.sh play $L "$2" $D; } # GPU=1：真显卡，排队
python3 - $L $R "$2" $H <<'P'
import sys,json; L,R,J,H=sys.argv[1:]; s=json.load(open(J)); s['ready_ms']=900000; json.dump(s,open(f'.run/{L}.sw.json','w'),ensure_ascii=False)
q=open('tools/runner.py').read(); q=q.replace("alt='/content/public'",f"alt='{R}/public'").replace("'--enable-gpu','--use-gl=angle','--use-angle=gl-egl'","'--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'").replace("quality=90)","quality=90,timeout=600000)").replace("quality=85)","quality=85,timeout=600000)").replace("/tmp/gpu","/tmp/fxelem")
if H=='phys': q=q.replace("executable_path='/usr/bin/google-chrome'","executable_path='/content/perfcr/chrome/chrome'")
if H=='phys2': q=q.replace("executable_path='/usr/bin/google-chrome'","executable_path='/root/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome'")
open(f'.run/{L}.runner.py','w').write(q)
P
try() { local i; for i in $(seq 40); do "$@" 2>>.run/ssh.err && return 0; sleep $((3 + RANDOM % 5)); done; echo 连不上; return 1; }
try $X $H "mkdir -p $R/$L $R/public; [ -d $R/public/assets/mat ] || for d in /content/public /content/mqpub /content/stn/sw/public /content/d2sw/public; do [ -d \$d/assets/mat ] && cp -anl \$d/assets $R/public/; done; true" && { [ -n "$NOPUB" ] || try rsync -e "$X" -a public/ $H:$R/public/; } && try rsync -e "$X" -a --delete $D/ $H:$R/$L/dist/ && try rsync -e "$X" -a .run/$L.runner.py $H:$R/$L/runner.py && try rsync -e "$X" -a .run/$L.sw.json $H:$R/$L/spec.json || exit 4
PRE="nice -n 5 taskset -c ${CORES:-0-7} timeout ${T:-1800}"; [ $H = phys ] && PRE="env PYTHONPATH=/content/perfcr/py flock -w 900 /content/physics.lock timeout 168" # 那台归物理跑分：排锁，单次不过 170 秒
# 远端脱离会话跑，隔一阵取一次图，断线不影响
try $X $H "cd $R/$L; rm -rf out done log; (setsid nohup sh -c '$PRE python3 runner.py dist out spec.json; echo \$? > done' > log 2>&1 < /dev/null &)" || exit 4
mkdir -p .run/out/$L; rm -f .run/out/$L/*.jpg; n=0; r=; while [ -z "$r" ] && [ $n -lt $((${T:-1800} / 15 + 8)) ]; do sleep 15; n=$((n + 1)); rsync -e "$X" -a $H:$R/$L/out/ .run/out/$L/ 2>/dev/null; r=$($X $H "cat $R/$L/done 2>/dev/null" 2>/dev/null); done
echo 退出 $r; rsync -e "$X" -a $H:$R/$L/out/ .run/out/$L/; $X $H "tail -c ${TAIL:-1500} $R/$L/log" 2>/dev/null
