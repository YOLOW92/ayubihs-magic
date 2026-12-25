#!/bin/bash
# 把本机 .run/tune/{rapier,parry} 里改过的源码传到 phys2 并后台编译；再把改动存成本目录的 .patch
#   rapier/sync.sh <产物名>（环境变量原样带过去：NAMES LTO FEAT OPT RUSTX TGT）
cd "$(dirname "$0")/../../../.."; for d in rapier parry; do (cd .run/tune/$d && git add -AN . && git diff --no-color HEAD > ../../../lab/physics/tune/rapier/$d.patch); done
G=tools/gpu.sh; $G push phys2 .run/tune/rapier/src/ /content/tune/rapier/src/; $G push phys2 .run/tune/rapier/bindings/typescript/src/ /content/tune/rapier/bindings/typescript/src/; $G push phys2 .run/tune/rapier/bindings/typescript/Cargo.toml /content/tune/rapier/bindings/typescript/; $G push phys2 .run/tune/parry/ /content/tune/parry/; $G push phys2 lab/physics/tune/rapier/build_remote.sh /content/tune/build.sh
[ -n "$1" ] && $G ssh phys2 "cd /content/tune; rm -f log.$1; LTO=$LTO NAMES=$NAMES FEAT=$FEAT OPT='$OPT' TGT=$TGT TAIL=${TAIL:-30} setsid nohup bash build.sh $1 $RUSTX > log.$1.tmp 2>&1 < /dev/null; mv log.$1.tmp log.$1; grep -E '^(error|warning: unused)' -A7 log.$1 | head -${ERR:-60}; tail -2 log.$1"
