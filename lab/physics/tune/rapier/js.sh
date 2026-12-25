#!/bin/bash
# 从 phys2 取回 Rapier 的 TS 外壳和 wasm-bindgen 胶水，拼成 .run/tune/rjs（和官方 compat 包的做法一样，只是 wasm 从外面传进来，不内嵌 base64）
#   rapier/js.sh <wasm 变体名>        各变体胶水相同时换 wasm 文件即可
set -e; cd "$(dirname "$0")/../../../.."; G=tools/gpu.sh; O=.run/tune/rjs; rm -rf $O; mkdir -p $O .run/tune/pkg/$1; $G pull phys2 /content/tune/rapier/bindings/typescript/src.ts/ $O/; $G pull phys2 /content/tune/pkg/$1/ .run/tune/pkg/$1/
find $O -name '*.ts' | xargs sed -i '\:#if DIM2:,\:#endif:d'; cp .run/tune/pkg/$1/rapier_wasm3d.js .run/tune/pkg/$1/rapier_wasm3d.d.ts $O/; echo 'export * from "./rapier_wasm3d";' > $O/raw.ts
printf 'import wasmInit from "./rapier_wasm3d";\nexport async function init(bytes: BufferSource) { return wasmInit({ module_or_path: bytes }); }\n' > $O/init.ts; ls $O
