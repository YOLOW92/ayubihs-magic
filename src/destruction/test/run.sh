#!/bin/bash
# 无界面测试物理核心，在 sim 机器上用 node 跑（ON=bench 换到测试显卡 那台）。A=zakkyo_a 指定真资产，不给就用程序生成的楼。
#   check   全套断言，不过退出码 1      check2  第二组断言：倒的方向、质量守恒、不悬空、远历史、陨石重放、霜、多栋（后面可跟单项名 dir all hang old meteor frost three）
#   hot     塌一栋的逐步耗时，ENVS="GROUND=1" 用真街区的地面和静态盒子（先把 public/assets/skyline 的 height.bin、colliders.json 推到 /content/destr）   shot.sh 另有：塌落形状连拍
#   modes   九种打法各塌一遍     fields  力场、伤害、陨石      assets  所有资产自检
#   replay  物理线程的记带：不给文件就自己录一盘再放（A=zakkyo_a 用真资产）；给浏览器里 __destr.tape() 存下的文件（先推到 /content/destr）就照着重放，逐步比指纹
#   prof    每步耗时和堆里的状态        view    主线程那一半耗时     query   射线和角色移动       spike   找慢的那几步   grab 引力抓取
#   walk    主角在大楼里爬楼梯、穿门洞走不走得通，A=tower_a
#   fell    大楼各种打法各塌一遍，带断言；A=tower_c，或 A=proto_c 用盒子替身（proto.py 在云机器上现拼）；A 写成 proto_a 而打法写 city 就是六栋全塌
#   nine    九个法术轮着拆整个街区一分钟：体号够不够、有没有件因为没号凭空没了、倒不倒得回去；后面跟随机种子
# 浏览器里的断言：tools/gpu.sh play destr-check src/destruction/test/specs/check.json
set -e; cd "$(dirname "$0")/../../.."; n=$1; shift
mkdir -p .run/destr; node tools/bundle.mjs src/destruction/test/$n.ts .run/destr/$n.mjs
mkdir -p .run/destr; tools/gpu.sh ssh ${ON:-sim} "mkdir -p /content/destr/city"; [ $n = assets ] && rsync -e "ssh -F .run/ssh_config" -a --include="*.json" --exclude="*" public/assets/city/ ${ON:-sim}:/content/destr/city/; tools/gpu.sh push ${ON:-sim} .run/destr/$n.mjs /content/destr/$n.mjs; for w in mt st; do tools/gpu.sh push ${ON:-sim} src/destruction/engine/$w.wasm /content/destr/$w.wasm; done; [ "${ON:-sim}" = bench ] && N=/tools/node/bin/node || N=/content/destr/node
if [ $n = fell ] || [ $n = nine ]; then # 旁边的小楼、街区地面、替身的底子（旧大楼的外皮）一起带上；只传有变化的
  mkdir -p .run/destr/in; for t in a b c; do for f in public/assets/city/zakkyo_$t public/assets/city/tower_$t src/destruction/test/old/tower_${t}0; do ln -sf "$PWD/$f.json" .run/destr/in/; done; done; [ $n = nine ] && for f in public/assets/city/*.json; do ln -sf "$PWD/$f" .run/destr/in/; done; ln -sf "$PWD"/public/assets/skyline/{height.bin,colliders.json} "$PWD/src/destruction/test/proto.py" .run/destr/in/
  tools/gpu.sh ssh ${ON:-sim} "cd /content/repo/public/assets/skyline 2>/dev/null && cp -n height.bin colliders.json /content/destr/; true"
  rsync -e "ssh -F .run/ssh_config" -azL .run/destr/in/ ${ON:-sim}:/content/destr/; tools/gpu.sh ssh ${ON:-sim} "cd /content/destr && IN=. OUT=. python3 proto.py"
elif [ -n "$A" ]; then f=public/assets/city/$A.json; [ -f $f ] || f=src/destruction/test/old/$A.json; tools/gpu.sh push ${ON:-sim} $f /content/destr/$A.json; fi
tools/gpu.sh ssh ${ON:-sim} "cd /content/destr && A=$A WASM=. PHYS=${PHYS:-new} $ENVS timeout ${T:-120} nice -n 10 $N $NODEFLAGS $n.mjs $*"
