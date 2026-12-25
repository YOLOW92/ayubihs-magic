#!/bin/bash
# 火那一路的看图台：已提交的版本 + 工作区里的 src/fx/v2，在处理器机器上软件渲染，不碰显卡。
#   HOST=fxa|sim|art16|phys2|phys assets-src/fx/v2/sw.sh <标签> <场景.json>     HOST=phys 会先排物理组的锁，一次不许超过 170 秒，步骤别带多
#   ONLY="fire" 只带哪几路的 parts（默认只带 fire，别人写到一半的不进来）；ONLY=all 全带
cd "$(dirname "$0")/../../.." || exit 1
L=${1:?要一个标签}; W=.run/w/$L; H=${HOST:-fxa}; O=.run/out/$L; X="ssh -F .run/ssh_config"; R=/content/fxf/sw; mkdir -p "$O" "$W"
P=.run/w/$L.v2/src/fx/v2; mkdir -p "$P/parts"; rsync -a --delete --exclude parts src/fx/v2/ "$P/"
if [ "$ONLY" = all ]; then rsync -a --delete src/fx/v2/parts/ "$P/parts/"; else A=(); for n in ${ONLY:-fire}; do A+=(--include "$n.ts"); done; rsync -a --delete --delete-excluded "${A[@]}" --exclude '*' src/fx/v2/parts/ "$P/parts/"; fi
tools/perf.sh snap "$W" && rsync -a --delete "$P/" "$W/src/fx/v2/" || exit 1
(cd "$W" && NOPUBLIC=1 OUT=$HOME/try/$W/dist npx vite build --logLevel error) || exit 2; [ -d "$W/.pub" ] && rsync -a "$W/.pub/" "$W/dist/"
[ -n "$GPU" ] && exec tools/gpu.sh play "$L" "$2" "$W/dist"   # GPU=1：同一份拼装走真显卡，要排队
python3 - "$L" "$2" "$R" "$H" <<'P'
import sys,json; L,J,R,H=sys.argv[1:]; s=json.load(open(J)); s['size']=s.get('swsize',[1120,630]); s['ready_ms']=600000; json.dump(s,open(f'.run/{L}.sw.json','w'),ensure_ascii=False)
q=open('tools/runner.py').read(); q=q.replace("alt='/content/public'",f"alt='{R}/public'").replace("'--enable-gpu','--use-gl=angle','--use-angle=gl-egl'","'--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'").replace("quality=90)","quality=88,timeout=300000)").replace("quality=85)","quality=85,timeout=300000)").replace("/tmp/gpu","/tmp/fxfsw")
if H=='phys': q=q.replace('/usr/bin/google-chrome','/content/perfcr/chrome/chrome')
open(f'.run/{L}.runner.py','w').write(q)
P
N=out-$(date +%H%M%S)
$X $H "mkdir -p $R/$L $R/public" && rsync -e "$X" -a public/ $H:$R/public/ && rsync -e "$X" -a --delete "$W/dist/" $H:$R/$L/dist/ && rsync -e "$X" -a .run/$L.runner.py $H:$R/$L/runner.py && rsync -e "$X" -a .run/$L.sw.json $H:$R/$L/spec.json || exit 4
PRE="nice -n 5 timeout ${T:-900}"; [ "$H" = phys ] && PRE="env PYTHONPATH=/content/perfcr/py flock -w 3000 /content/physics.lock timeout 168"
$X $H "cd $R/$L && $PRE python3 runner.py dist $N spec.json" > .run/$L.txt 2>&1; echo 退出 $?; rsync -e "$X" -a --delete $H:$R/$L/$N/ "$O/"
python3 - "$O" <<'P'
import json,sys,os
p=sys.argv[1]+'/result.json'
if os.path.exists(p): d=json.load(open(p)); print('载入',d.get('ready_s'),'秒'); print('\n'.join(l[:300] for l in d['console'] if '@渲染' not in l and '慢' not in l)); print(d['eval']); print(d.get('stats',{}).get('fx'))
P
