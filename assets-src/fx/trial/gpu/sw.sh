#!/bin/bash
# 同 run.sh，但在 sim 上软件渲染，只看画面对不对：sw.sh <标签> <场景.json>
cd "$(dirname "$0")/../../../.."; D=.run/dist/fxtrial; mkdir -p $D/data .run/out/$1; cp assets-src/fx/trial/gpu/{index.html,main.js} $D/; F="-F .run/ssh_config"; R=/content/fxt/sw
python3 - > $D/sprite.frag <<'P'
import re, subprocess; s = subprocess.check_output(['git', 'show', 'ae8e3bc:src/fx/sprites.ts'], text=True); print(re.search(r'const frag = /\* glsl \*/`(.*?)`;', s, re.S).group(1).strip())
P
python3 - <<P
s=open('tools/runner.py').read()
s=s.replace("'--enable-gpu','--use-gl=angle','--use-angle=gl-egl'","'--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'").replace("quality=90)","quality=90,timeout=300000)").replace("/tmp/gpu","/tmp/fxsw")
open('.run/fxsw.runner.py','w').write(s)
P
ssh $F sim "mkdir -p $R/$1"; rsync -e "ssh $F" -a --delete $D/ sim:$R/dist/; rsync -e "ssh $F" -a .run/fxsw.runner.py sim:$R/runner.py; rsync -e "ssh $F" -a "$2" sim:$R/$1/spec.json
ssh $F sim "cd $R/$1; rm -rf out; timeout ${T:-300} nice -n 5 python3 ../runner.py ../dist out spec.json"; rm -f .run/out/$1/*.jpg; rsync -e "ssh $F" -a sim:$R/$1/out/ .run/out/$1/
