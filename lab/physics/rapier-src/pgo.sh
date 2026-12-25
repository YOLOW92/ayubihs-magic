#!/bin/bash
# 云机器上：按热点编译（PGO）。先编插桩的单线程版，跑几段有代表性的，再拿热点数据回来编 st、mt。
#   bash pgo.sh 1   编插桩版并跑，产物 /content/rust/rp.profdata；之后 PGO=1 bash remote.sh st mt 才会用。实测只快一两个百分点，默认不开
export CARGO_HOME=/content/rust/cargo RUSTUP_HOME=/content/rust/rustup PATH=/content/rust/cargo/bin:/content/rust/binaryen/bin:$PATH; set -e -o pipefail; cd /content/rust/rp; bash patch.sh
F="-C link-arg=--export=__stack_pointer -C link-arg=-zstack-size=2097152 -C target-feature=+simd128,+bulk-memory,+nontrapping-fptoint,+sign-ext,+mutable-globals -Cprofile-generate -Zno-profiler-runtime"
CC_wasm32_unknown_unknown=clang RUSTFLAGS="$F" cargo build --release --lib --target wasm32-unknown-unknown -Zbuild-std=std,panic_abort --target-dir ../target-pgo --features pgo 2>&1 | grep -A9 "^error\|Finished"
cp ../target-pgo/wasm32-unknown-unknown/release/rp.wasm /content/rp/data/rapier-src/stp.wasm; rm -f /tmp/rp-*.profraw; cd /content/rp; export PHYSLAB=/content/rp; N=/content/destr/node; o="engine=rapier-src threads=1 x=file:stp reps=1 warm=0"
o2="${o/reps=1/reps=2}"; for s in collapse meteor rubble; do $N cli.mjs full $o2 scene=$s max=6000 budget=1e9 > /dev/null & done; $N cli.mjs full $o2 scene=gravity > /dev/null & for s in clump meteor-nocut; do $N cli.mjs snap $o scene=data/snap/$s.scene secs=4 > /dev/null & done; wait
ls -la /tmp/rp-*.profraw; $(ls -d $RUSTUP_HOME/toolchains/*/lib/rustlib/x86_64-unknown-linux-gnu/bin)/llvm-profdata merge -o /content/rust/rp.profdata /tmp/rp-*.profraw; ls -la /content/rust/rp.profdata
