#!/bin/bash
# 无界面测试物理核心，在 sim 机器上用 node 跑（ON=bench 换到测试显卡 那台）。A=zakkyo_a 指定真资产，不给就用程序生成的楼。
#   check   全套断言，不过退出码 1      check2  第二组断言：倒的方向、质量守恒、不悬空、远历史、陨石重放、霜、多栋（后面可跟单项名 dir all hang old meteor frost three）
#   hot     塌一栋的逐步耗时，ENVS="GROUND=1" 用真街区的地面和静态盒子（先把 public/assets/skyline 的 height.bin、colliders.json 推到 /content/destr）   shot.sh 另有：塌落形状连拍
#   modes   九种打法各塌一遍     fields  力场、伤害、陨石      assets  所有资产自检
#   prof    每步耗时和堆里的状态        view    主线程那一半耗时     query   射线和角色移动       spike   找慢的那几步   grab 引力抓取
# 浏览器里的断言：tools/gpu.sh play destr-check src/destruction/test/specs/check.json
set -e; cd "$(dirname "$0")/../../.."; n=$1; shift
npx rolldown ./src/destruction/test/$n.ts -o .run/destr/$n.mjs --platform node 2>&1 | grep -iE 'error|cannot|unresolved' || true
mkdir -p .run/destr; tools/gpu.sh ssh ${ON:-sim} "mkdir -p /content/destr/city"; [ $n = assets ] && rsync -e "ssh -F .run/ssh_config" -a --include="*.json" --exclude="*" public/assets/city/ ${ON:-sim}:/content/destr/city/; tools/gpu.sh push ${ON:-sim} .run/destr/$n.mjs /content/destr/$n.mjs; for w in mt st; do tools/gpu.sh push ${ON:-sim} src/destruction/engine/$w.wasm /content/destr/$w.wasm; done; [ "${ON:-sim}" = bench ] && N=/tools/node/bin/node || N=/content/destr/node
[ -n "$A" ] && tools/gpu.sh push ${ON:-sim} public/assets/city/$A.json /content/destr/$A.json
tools/gpu.sh ssh ${ON:-sim} "cd /content/destr && A=$A WASM=. PHYS=${PHYS:-new} $ENVS timeout ${T:-120} $N $NODEFLAGS $n.mjs $*"
