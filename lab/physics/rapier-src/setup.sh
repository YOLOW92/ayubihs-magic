#!/bin/bash
# 云机器上装工具。全是官方来源：rustup、GitHub 上的 dimforge/rapier、dimforge/parry、WebAssembly/binaryen。
set -e; export CARGO_HOME=/content/rust/cargo RUSTUP_HOME=/content/rust/rustup; mkdir -p /content/rust; cd /content/rust
[ -x cargo/bin/rustup ] || { curl -sSf https://sh.rustup.rs -o rustup-init.sh; sh rustup-init.sh -y --no-modify-path --profile minimal --default-toolchain nightly-2026-12-25 -c rust-src -t wasm32-unknown-unknown; }
[ -d rapier ] || git clone -q --filter=blob:none https://github.com/dimforge/rapier
[ -d parry ] || git clone -q --filter=blob:none https://github.com/dimforge/parry
(cd rapier; git checkout -q v0.36.1); (cd parry; git checkout -q v0.31.1)
[ -d binaryen ] || { V=$(curl -sI https://github.com/WebAssembly/binaryen/releases/latest | grep -i ^location | sed 's/.*version_//' | tr -d '\r'); curl -sL https://github.com/WebAssembly/binaryen/releases/download/version_$V/binaryen-version_$V-x86_64-linux.tar.gz | tar xz; mv binaryen-version_$V binaryen; }
binaryen/bin/wasm-opt --version; cargo/bin/rustc -V
