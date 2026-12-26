#!/bin/bash
# 物理引擎的自动测试：打包 test.ts 再跑，半分钟以内，退出码 0 过、1 有不过的。
#   lab/physics/custom/test.sh [词]              只跑名字里带这个词的
#   THREADS=1,2,3,4,8,16 …                       换比对哪几种线程数（缺省 1,2,4,8）
#   WASM=目录 …                                  换一份 mt.wasm、st.wasm 来测（缺省是仓库里那份）
#   CLANG=clang-18 …                             现编比对用的编译器；没有 clang 18 就跳过那一项
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/../../.."
O=work/phystest; mkdir -p "$O"
node tools/bundle.mjs lab/physics/custom/test.ts "$O/test.mjs"
WASM=${WASM:-src/destruction/engine} exec node "$O/test.mjs" "$@"
