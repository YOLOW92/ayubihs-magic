#!/bin/bash
# 在 phys2 上编 Rapier 的单线程 wasm。用法：build_remote.sh <产物名> [rustflags 附加…]
# 环境：NAMES=1 留函数名（采样分析用）；FEAT=逗号分隔的附加 cargo feature；OPT=wasm-opt 的附加参数；PROF_* 直接当 CARGO_PROFILE_RELEASE_* 用
set -eo pipefail; . /content/tune/env.sh; n=$1; shift; cd ${TREE:-/content/tune/rapier}/bindings/typescript/builds/rapier3d-simd; O=/content/tune/pkg/$n; mkdir -p $O
export RUSTFLAGS="-C target-feature=+simd128,+bulk-memory,+nontrapping-fptoint,+sign-ext,+mutable-globals $*" CARGO_PROFILE_RELEASE_STRIP=none CARGO_PROFILE_RELEASE_DEBUG=0 CARGO_TARGET_DIR=/content/tune/target-${TGT:-a}
[ -n "$LTO" ] && export CARGO_PROFILE_RELEASE_LTO=$LTO CARGO_PROFILE_RELEASE_PANIC=abort
nice -n ${NICE:-0} cargo build --release --target wasm32-unknown-unknown ${FEAT:+--features $FEAT} 2>&1 | tail -${TAIL:-3}
wasm-bindgen --target web --keep-debug --out-dir $O $CARGO_TARGET_DIR/wasm32-unknown-unknown/release/rapier_wasm3d.wasm
w=$O/rapier_wasm3d_bg.wasm; F="--enable-simd --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals --enable-reference-types --enable-multivalue --enable-relaxed-simd"
if [ -n "$NAMES" ]; then wasm-opt -O4 -g --dce $F $OPT $w -o $w.o; else wasm-opt -O4 --dce --strip-debug --strip-producers $F $OPT $w -o $w.o; fi; mv $w.o $w; ls -la $w
