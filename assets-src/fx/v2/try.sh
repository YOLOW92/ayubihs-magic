#!/bin/bash
# 旧特效那边的口子还没开之前，各路用它试 fx2=1：已提交的版本 + 工作区里的 src/fx/v2、src/destruction/ruin，自动补上口子（hook.py），不碰别人正在改的文件。
#   assets-src/fx/v2/try.sh <标签> <场景.json>         真显卡，测试显卡，要排队（T=4000 放后台）
#   SW=1 assets-src/fx/v2/try.sh <标签> <场景.json>    sim 上软件渲染，不排队，只看画面对不对
# 场景的 query 里自己写 fx2=1。不给参数只构建、只查类型
cd "$(dirname "$0")/../../.." || exit 1; W=.run/w/fx2; mkdir -p src/destruction/ruin; tools/perf.sh snap $W src/fx/v2 src/destruction/ruin && python3 assets-src/fx/v2/hook.py $W/src/fx/index.ts && (cd $W && npx tsc --noEmit | grep -E "^src/(fx|destruction/ruin)"); (cd $W && NOPUBLIC=1 OUT=$HOME/try/$W/dist npx vite build --logLevel error) || exit 2
[ -n "$1" ] || exit 0; L=$1; [ -n "$SW" ] || exec tools/gpu.sh play $L $2 $W/dist
R=/content/fxt/game; X="ssh -F .run/ssh_config"; mkdir -p .run/out/$L
python3 - $L $R "$2" <<'P'
import sys,json; L,R,J=sys.argv[1:]; s=json.load(open(J)); s['size']=s.get('swsize',[1280,720]); s['ready_ms']=900000; json.dump(s,open(f'.run/{L}.sw.json','w'),ensure_ascii=False)
q=open('tools/runner.py').read(); q=q.replace("alt='/content/public'",f"alt='{R}/public'").replace("'--enable-gpu','--use-gl=angle','--use-angle=gl-egl'","'--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'").replace("quality=90)","quality=90,timeout=600000)").replace("quality=85)","quality=85,timeout=600000)").replace("/tmp/gpu","/tmp/fxgame"); open(f'.run/{L}.runner.py','w').write(q)
P
$X sim "mkdir -p $R/$L $R/public" && rsync -e "$X" -a public/ sim:$R/public/ && rsync -e "$X" -a --delete $W/dist/ sim:$R/$L/dist/ && rsync -e "$X" -a .run/$L.runner.py sim:$R/$L/runner.py && rsync -e "$X" -a .run/$L.sw.json sim:$R/$L/spec.json || exit 4
$X sim "cd $R/$L; rm -rf out; nice -n 5 timeout ${T:-900} python3 runner.py dist out spec.json" > .run/$L.txt 2>&1; echo 退出 $?; rm -f .run/out/$L/*.jpg; rsync -e "$X" -a sim:$R/$L/out/ .run/out/$L/; tail -c 3000 .run/$L.txt
