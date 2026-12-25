#!/bin/bash
# 楼层破坏试跑：已提交的版本 + 工作区里的 src/destruction/ruin，自动接上口子（hook.py），不碰别人的文件。
#   assets-src/ruin/try.sh <标签> <场景.json>          软件渲染（H=fxb，不排测试显卡 的队），只看画面对不对
#   HW=1 assets-src/ruin/try.sh <标签> <场景.json>     真显卡，要排队，T=4000 放后台
# 不给参数：只构建、查类型。素材用工作区里的 public/
cd "$(dirname "$0")/../.." || exit 1; W=.run/w/ruin${V:-}; export REV=${REV:-HEAD}
if [ -z "$KEEP" ]; then tools/perf.sh snap $W src/destruction/ruin && { [ -n "$NOHOOK" ] || python3 assets-src/ruin/hook.py $W/src/destruction; } && (cd $W && npx tsc --noEmit | grep -E "^src/destruction" ); (cd $W && NOPUBLIC=1 OUT=$HOME/try/$W/dist npx vite build --logLevel error) || exit 2; fi
[ -n "$1" ] || exit 0; L=$1; [ -z "$HW" ] || exec tools/gpu.sh play $L $2 $W/dist
H=${H:-fxb}; R=/content/ruinsw; X="ssh -F .run/ssh_config"; mkdir -p .run/out/$L
python3 - $L $R "$2" <<'P'
import sys,json; L,R,J=sys.argv[1:]; s=json.load(open(J)); s['size']=s.get('swsize',[1280,720]); s['ready_ms']=900000; json.dump(s,open(f'.run/{L}.sw.json','w'),ensure_ascii=False)
q=open('tools/runner.py').read(); q=q.replace("alt='/content/public'",f"alt='{R}/public'").replace("'--enable-gpu','--use-gl=angle','--use-angle=gl-egl'","'--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'").replace("quality=90)","quality=90,timeout=600000)").replace("quality=85)","quality=85,timeout=600000)").replace("/tmp/gpu",f"/tmp/ruin{L}").replace("executable_path='/usr/bin/google-chrome'","executable_path='/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None"); open(f'.run/{L}.runner.py','w').write(q)
P
try() { local i; for i in 1 2 3 4 5 6; do "$@" 2>>.run/ssh.err && return 0; sleep 4; done; return 1; }
try $X $H "mkdir -p $R/$L $R/public" && try rsync -e "$X" -a --delete public/ $H:$R/public/ && try rsync -e "$X" -a --delete $W/dist/ $H:$R/$L/dist/ && try rsync -e "$X" -a .run/$L.runner.py $H:$R/$L/runner.py && try rsync -e "$X" -a .run/$L.sw.json $H:$R/$L/spec.json || exit 4
try $X $H "cd $R/$L; rm -rf out done; (setsid nohup sh -c 'nice -n 5 timeout ${T:-900} python3 runner.py dist out spec.json > log 2>&1; echo \$? > done' >/dev/null 2>&1 </dev/null &)"
n=0; r=; while [ -z "$r" ] && [ $n -lt $((${T:-900} / 6 + 20)) ]; do sleep 6; r=$($X $H "cat $R/$L/done 2>/dev/null" 2>/dev/null); n=$((n + 1)); done
rm -f .run/out/$L/*.jpg; try rsync -e "$X" -a $H:$R/$L/out/ .run/out/$L/; try $X $H "tail -c 2500 $R/$L/log" | cut -c1-500; echo "退出 $r 产物 .run/out/$L"
