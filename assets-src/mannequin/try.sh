#!/bin/bash
# 从"已提交的版本 + 工作区里的 src/mannequin"构建一份带人偶的（不受别的组半成品干扰），拿去跑场景：
#   assets-src/mannequin/try.sh <标签> <场景.json>         真显卡，测试显卡，要排队
#   SW=1 assets-src/mannequin/try.sh <标签> <场景.json>    sim 上软件渲染，不排队，只看画面对不对；场景里 {"nodraw":1} {"draw":0.2} 跳过中间不画
#   不给参数只构建到 .run/w/mq/dist
cd "$(dirname "$0")/../.." || exit 1; W=.run/w/mq${SW:+sw}; tools/perf.sh snap $W src/mannequin
grep -q "'./mannequin'" $W/src/main.ts || sed -i "s#^const cost: Record#if (params.get('dummies') === '1') systems.splice(4, 0, (await import('./mannequin')).create(ctx));\n&#" $W/src/main.ts
(cd $W && NOPUBLIC=1 OUT=$HOME/try/$W/dist npx vite build --logLevel error) || exit 2
[ -z "$AIM" ] || cat $AIM >> $W/dist/index.html
[ -n "$1" ] || exit 0; L=$1; mkdir -p .run/mq .run/out/$L; python3 src/destruction/test/perf/make.py $2 > .run/mq/$L.spec.json
[ -n "$SW" ] || { exec tools/gpu.sh play $L .run/mq/$L.spec.json $W/dist; }
R=/content/mqsw; X="ssh -F .run/ssh_config"
python3 - $L $R <<'P'
import sys,json; L,R=sys.argv[1:]; s=json.load(open(f'.run/mq/{L}.spec.json')); s['size']=s.get('swsize',[1280,720]); s['ready_ms']=900000; json.dump(s,open(f'.run/mq/{L}.spec.json','w'),ensure_ascii=False)
q=open('tools/runner.py').read(); q=q.replace("alt='/content/public'",f"alt='{R}/public'").replace("'--enable-gpu','--use-gl=angle','--use-angle=gl-egl'","'--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'").replace("quality=90)","quality=90,timeout=600000)").replace("quality=85)","quality=85,timeout=600000)").replace("/tmp/gpu","/tmp/mqsw"); open('.run/mq/runner.py','w').write(q)
P
$X sim "mkdir -p $R/$L $R/public" && rsync -e "$X" -a public/ sim:$R/public/ && rsync -e "$X" -a --delete $W/dist/ sim:$R/$L/dist/ && rsync -e "$X" -a .run/mq/runner.py sim:$R/$L/runner.py && rsync -e "$X" -a .run/mq/$L.spec.json sim:$R/$L/spec.json || exit 4
$X sim "cd $R/$L; rm -rf out; nice taskset -c 8-15 timeout ${T:-560} python3 runner.py dist out spec.json" > .run/mq/$L.txt 2>&1; echo 退出 $?; rm -f .run/out/$L/*.jpg; rsync -e "$X" -a sim:$R/$L/out/ .run/out/$L/; cut -c1-6000 .run/mq/$L.txt
