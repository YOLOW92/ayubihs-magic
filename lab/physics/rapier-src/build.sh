#!/bin/bash
# 在 sim（调试用的 16 核机器）上编译，产物取回 lab/physics/data/rapier-src/{st,mt}.wasm。
#   lab/physics/rapier-src/build.sh setup     装 Rust 和 binaryen，取 Rapier、Parry 源码（都在 /content/rust）
#   lab/physics/rapier-src/build.sh [st|mt]…  st 单线程；mt 多线程（要共享内存）
cd "$(dirname "$0")/../../.."; G=tools/gpu.sh; H=${PH:-phys2}; D=/content/rust
if [ "$1" = setup ]; then $G push $H lab/physics/rapier-src/setup.sh $D.setup.sh; $G ssh $H "bash $D.setup.sh"; exit; fi
$G push $H lab/physics/rapier-src/ $D/rp/; mkdir -p lab/physics/data/rapier-src
$G ssh $H "cd $D/rp && bash remote.sh ${*:-st mt}" || exit 1
$G pull $H $D/out/ lab/physics/data/rapier-src/; ls -la lab/physics/data/rapier-src
