#!/bin/bash
# build.sh 推到云机器上跑的那半截。
export CARGO_HOME=/content/rust/cargo RUSTUP_HOME=/content/rust/rustup PATH=/content/rust/cargo/bin:/content/rust/binaryen/bin:$PATH; set -e -o pipefail; cd /content/rust/rp; mkdir -p ../out; bash patch.sh
X="-C link-arg=--export=__stack_pointer -C link-arg=-zstack-size=2097152 -C target-feature=+simd128,+bulk-memory,+nontrapping-fptoint,+sign-ext,+mutable-globals"
MT="-C target-feature=+atomics -C link-arg=--shared-memory -C link-arg=--import-memory -C link-arg=--max-memory=1073741824 -C link-arg=--export=__wasm_init_tls -C link-arg=--export=__tls_size -C link-arg=--export=__tls_align"
W="-O4 --enable-simd --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals"
[ "$PGO" = 1 ] && [ -f /content/rust/rp.profdata ] && { EXTRA="$EXTRA -Cprofile-use=/content/rust/rp.profdata -Cllvm-args=-pgo-warn-missing-function=0"; echo 用热点数据; }
for v in "$@"; do case $v in
st) F="$X $EXTRA"; A=""; O="$W";; mt) F="$X $MT $EXTRA"; A="--features mt"; O="$W --enable-threads";; esac
  RUSTFLAGS="$F" cargo build --release --lib --target wasm32-unknown-unknown -Zbuild-std=std,panic_abort --target-dir ../target-$v $A 2>&1 | grep -vE "^ *(Compiling|Downloaded|Downloading)" | tail -${TAIL:-40}
  f=../target-$v/wasm32-unknown-unknown/release/rp.wasm; wasm-opt $O $f -o ../out/$v.wasm; cp $f ../out/$v.raw.wasm 2>/dev/null; ls -la $f ../out/$v.wasm
done; rm -f ../out/*.raw.wasm
