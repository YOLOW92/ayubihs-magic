#!/bin/bash
# 物理引擎的自动测试：打包 test.ts 再跑，半分钟以内，退出码 0 过、1 有不过的。
#   lab/physics/custom/test.sh [词]              只跑名字里带这个词的
#   THREADS=1,2,3,4,8,16 …                       换比对哪几种线程数（缺省 1,2,4,8）
#   WASM=目录 …                                  换一份 mt.wasm、st.wasm 来测（缺省是仓库里那份）
#   CLANG=clang-18 …                             现编比对用的编译器；没有 clang 18 就跳过那一项
#   PACK=1 …                                     只打包到 .run/phystest/test.mjs，拿去别的机器跑
#   ON=机器 DIR=/content/自己的目录 …            打包后推过去跑（ssh 配置 SSH_CONFIG，缺省 ~/try/.run/ssh_config；NODE 是那边的 node）
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/../../.."
O=.run/phystest; mkdir -p "$O"
node tools/bundle.mjs lab/physics/custom/test.ts "$O/test.mjs"
[ -n "${PACK:-}" ] && exit 0
if [ -n "${ON:-}" ]; then
  D=${DIR:?没给云上的目录}; C=${SSH_CONFIG:-$HOME/try/.run/ssh_config}; N=${NODE:-/content/destr/node}
  ssh -F "${C:?}" "${ON:?}" "mkdir -p '${D:?}'"
  rsync -e "ssh -F ${C:?}" -aR "./$O/test.mjs" ./lab/physics/custom/src ./lab/physics/custom/compile.sh ./src/destruction/engine "${ON:?}:${D:?}/"
  exec ssh -F "${C:?}" "${ON:?}" "cd '${D:?}' && CLANG=${CLANG:-clang-18} THREADS=${THREADS:-1,2,4,8} WASM=${WASM:-src/destruction/engine} timeout ${T:-110} nice -n 10 $N $O/test.mjs $(printf '%q ' "$@")"
fi
WASM=${WASM:-src/destruction/engine} exec node "$O/test.mjs" "$@"
