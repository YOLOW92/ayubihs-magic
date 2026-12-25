#!/bin/bash
# 编译 C++ → wasm（带线程、不带线程两份）→ wasm.gen.ts，再把擂台连同它打包到 .run/physcustom/。编译在 phys2 上做（clang 18 放在 /content/custom/llvm）。
#   custom/build.sh          只编译并打包   FLAGS="…" 可加编译参数   NAME=x 换产物目录
set -e; cd "$(dirname "$0")/../../.."; G=tools/gpu.sh; W=lab/physics/custom; R=/content/custom; H=${H:-phys2}
$G push $H $W/src/ $R/src/
$G ssh $H "cd $R && export LD_LIBRARY_PATH=$R/llvm/usr/lib/x86_64-linux-gnu:$R/llvm/usr/lib/llvm-18/lib PATH=$R/llvm/usr/bin:$R/llvm/usr/lib/llvm-18/bin:\$PATH; F='--target=wasm32 -std=c++17 -O3 -nostdlib -fno-exceptions -fno-rtti -fno-math-errno -fno-trapping-math -ffp-contract=off -msimd128 -mbulk-memory -mmutable-globals -Wall -Wno-unused-function $FLAGS -Wl,--no-entry,--import-memory,--export=__stack_pointer,-z,stack-size=262144,--initial-memory=167772160,--max-memory=167772160,--strip-all'
clang \$F -matomics -DTHREADS -Wl,--shared-memory src/main.cpp -o mt.wasm & P=\$!; clang \$F src/main.cpp -o st.wasm & Q=\$!; wait \$P && wait \$Q && ls -l *.wasm | awk '{print \$5,\$9}'"
mkdir -p .run/physcustom; $G pull $H $R/mt.wasm .run/physcustom/; $G pull $H $R/st.wasm .run/physcustom/
node -e "const f=require('fs'),b=n=>f.readFileSync('.run/physcustom/'+n+'.wasm').toString('base64');f.writeFileSync('$W/wasm.gen.ts','// build.sh 生成，别手改\nexport const MT = \''+b('mt')+'\';\nexport const ST = \''+b('st')+'\';\n')"
[ -n "$ONLY" ] && exit; $W/bundle.sh
