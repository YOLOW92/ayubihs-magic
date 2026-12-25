#!/bin/bash
# 软件渲染看图（art16，自带一份从 sim 拷来的 Chrome，在 /content/stn/sw）：测试显卡 排队太久时用，只看画面对不对，不看速度。sw.sh <标签> <场景.json> [.run/dist 下的目录名]
# 场景写法同 tools/runner.py；每张一两分钟，带爆炸的很慢
cd ~/try; L=$1; D=${3:-$1}; F="-F .run/ssh_config"; R=/content/stn/sw; S=.run/sw; mkdir -p $S
python3 - <<P
import json
s=json.load(open('$2')); s['size']=s.get('swsize',[1280,720]); s['ready_ms']=1500000; json.dump(s,open('$S/$L.json','w'),ensure_ascii=False)
r=open('tools/runner.py').read()
for a,b in (("alt='/content/public'","alt='$R/public'"),("'--enable-gpu','--use-gl=angle','--use-angle=gl-egl'","'--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'"),("quality=90)","quality=90,timeout=600000)"),("quality=85)","quality=85,timeout=600000)"),("/tmp/gpu","/tmp/stsw"),("/usr/bin/google-chrome","$R/chrome/chrome")): assert a in r,a; r=r.replace(a,b)
open('$S/$L.runner.py','w').write(r)
P
ssh $F art16 "mkdir -p $R/$L; [ -d $R/public ] || { cp -a /content/mqsw/public $R/public; }"; rsync -e "ssh $F" -a public/ art16:$R/public/; rsync -e "ssh $F" -a --delete .run/dist/$D/ art16:$R/$L/dist/; rsync -e "ssh $F" -a $S/$L.runner.py art16:$R/$L/runner.py; rsync -e "ssh $F" -a $S/$L.json art16:$R/$L/spec.json
ssh $F art16 "cd $R/$L; rm -rf out; timeout ${T:-3000} nice -n 5 taskset -c ${CPU:-0-7} python3 runner.py dist out spec.json"; mkdir -p .run/out/$L; rm -f .run/out/$L/*.jpg; rsync -e "ssh $F" -a art16:$R/$L/out/ .run/out/$L/; echo 完
