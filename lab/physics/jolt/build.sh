#!/bin/bash
# 在 sim 上编 Jolt（JoltPhysics 5.7.0 + emscripten 7.0.5，都在 /content/jolt）。用法：lab/physics/jolt/build.sh [mt st …]   产物取回 lab/physics/jolt/dist/
# 第一次：装 emsdk、取源码、打补丁（patch.sh）。
cd "$(dirname "$0")/../../.."; G="tools/gpu.sh"; D=lab/physics/jolt; J=/content/jolt; H=phys2
$G ssh $H "mkdir -p $J" && $G push $H $D/ $J/wrap/ || exit 1
$G ssh $H "K='${*:-mt st}' bash $J/wrap/make.sh" || exit 1
mkdir -p $D/dist; $G pull $H $J/dist/ $D/dist/; ls -la $D/dist
