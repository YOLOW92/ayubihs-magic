#!/bin/bash
# 软件渲染看图（sim，16 核，不占测试显卡、不排队；ON=别的机器名 换一台）：sw.sh <标签> <场景.json>。只看画面对不对，不看速度。长段推进先 {"nodraw":1} 再 {"draw":1} 会快很多
cd "$(dirname "$0")/../../../.."; L=$1; ON=${ON:-sim}; H=src/destruction/test/perf; F="-F .run/ssh_config"; R=/content/destrsw
python3 $H/make.py $2 | python3 -c "
import json,sys; s=json.load(sys.stdin); s['size']=s.get('swsize',[1280,720]); s['ready_ms']=900000; json.dump(s,sys.stdout,ensure_ascii=False)" > .run/$L.json
for i in 1 2 3 4 5 6; do NOPUBLIC=1 OUT=$PWD/.run/dist/$L npx vite build --bypass-lock --logLevel error > .run/$L.build 2>&1 && break; tail -3 .run/$L.build; sleep 15; done
python3 - <<P
s=open('tools/runner.py').read()
s=s.replace("alt='/content/public'","alt='$R/public'").replace("'--enable-gpu','--use-gl=angle','--use-angle=gl-egl'","'--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'").replace("quality=90)","quality=90,timeout=600000)").replace("quality=85)","quality=85,timeout=600000)").replace("/tmp/gpu","/tmp/destrsw")
open('.run/$L.runner.py','w').write(s)
P
ssh $F $ON "mkdir -p $R/$L $R/public"; rsync -e "ssh $F" -a public/ $ON:$R/public/; rsync -e "ssh $F" -a --delete .run/dist/$L/ $ON:$R/$L/dist/; rsync -e "ssh $F" -a .run/$L.runner.py $ON:$R/$L/runner.py; rsync -e "ssh $F" -a .run/$L.json $ON:$R/$L/spec.json
ssh $F $ON "cd $R/$L; rm -rf out; timeout ${T:-1500} python3 runner.py dist out spec.json" > .run/$L.txt 2>&1; echo 退出 $?; mkdir -p .run/out/$L; rm -f .run/out/$L/*.jpg; rsync -e "ssh $F" -a $ON:$R/$L/out/ .run/out/$L/; python3 $H/show.py .run/out/$L/result.json 2 | grep -v '@慢' | cut -c1-600
