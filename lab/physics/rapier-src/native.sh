#!/bin/bash
# 原生版（只作参照，网页里用不了）：build.sh 推上去以后，bash native.sh 在 sim 上编，产物 /content/rust/out/native
export CARGO_HOME=/content/rust/cargo RUSTUP_HOME=/content/rust/rustup PATH=/content/rust/cargo/bin:$PATH; set -e; cd /content/rust/rp; bash patch.sh
RUSTFLAGS="-C target-cpu=${CPU:-x86-64-v3} -g -C force-frame-pointers=yes" nice -n 5 cargo build --release --bin native --features native,mt --target-dir ../target-native 2>&1 | grep -v Compiling | tail -20; cp ../target-native/release/native ../out/native; ls -la ../out
