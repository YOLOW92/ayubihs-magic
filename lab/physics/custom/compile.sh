#!/bin/bash
# 把 src/ 编成两份 wasm（带线程、不带线程），放进 src/destruction/engine/。要 clang 18 以上，带 wasm-ld。
#   lab/physics/custom/compile.sh [输出目录]    CLANG=clang-18 可换编译器，FLAGS="…" 可加参数
set -e; W=$(dirname "$(readlink -f "$0")"); O=$(realpath "${1:-$W/../../../src/destruction/engine}"); C=${CLANG:-clang}
F="--target=wasm32 -std=c++17 -O3 -nostdlib -fno-exceptions -fno-rtti -fno-math-errno -fno-trapping-math -ffp-contract=off -msimd128 -mbulk-memory -mmutable-globals -Wall -Wno-unused-function $FLAGS -Wl,--no-entry,--import-memory,--export=__stack_pointer,-z,stack-size=262144,--initial-memory=167772160,--max-memory=167772160,--strip-all"
$C $F -matomics -DTHREADS -Wl,--shared-memory "$W/src/main.cpp" -o "$O/mt.wasm"; $C $F "$W/src/main.cpp" -o "$O/st.wasm"; ls -l "$O"/*.wasm
