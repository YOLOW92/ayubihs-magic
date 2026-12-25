#!/bin/bash
# dev.sh 标签 [编译参数]：在 phys2 编译 → 打包 → 放到 /content/cfix/<标签>.mjs
set -e; TAG=$1; shift; FL="$*"; WT=$(cd "$(dirname "$0")/../../../.." && pwd); SSHC="ssh -F ~/try/.run/ssh_config"; H=phys2; R=/content/cfix; cd $WT
rsync -e "$SSHC" -a --delete lab/physics/custom/src/ $H:$R/src/
timeout 170 $SSHC $H "cd $R && L=/content/custom/llvm && export LD_LIBRARY_PATH=\$L/usr/lib/x86_64-linux-gnu:\$L/usr/lib/llvm-18/lib PATH=\$L/usr/bin:\$L/usr/lib/llvm-18/bin:\$PATH; F='--target=wasm32 -std=c++17 -O3 -nostdlib -fno-exceptions -fno-rtti -fno-math-errno -fno-trapping-math -ffp-contract=off -msimd128 -mbulk-memory -mmutable-globals -Wall -Wno-unused-function $FL -Wl,--no-entry,--import-memory,--export=__stack_pointer,-z,stack-size=262144,--initial-memory=167772160,--max-memory=167772160,--strip-all'
clang \$F -matomics -DTHREADS -Wl,--shared-memory src/main.cpp -o mt.wasm & P=\$!; clang \$F src/main.cpp -o st.wasm & Q=\$!; wait \$P && wait \$Q"
mkdir -p .run/physcustom; rsync -e "$SSHC" -a $H:$R/mt.wasm $H:$R/st.wasm .run/physcustom/
node -e "const f=require('fs'),b=n=>f.readFileSync('.run/physcustom/'+n+'.wasm').toString('base64');f.writeFileSync('lab/physics/custom/wasm.gen.ts','// build.sh 生成，别手改\nexport const MT = \''+b('mt')+'\';\nexport const ST = \''+b('st')+'\';\n')"
lab/physics/custom/bundle.sh cli score tests > /dev/null; rsync -e "$SSHC" -a .run/physcustom/cli.mjs $H:$R/$TAG.mjs; rsync -e "$SSHC" -a .run/physcustom/score.mjs .run/physcustom/tests.mjs $H:$R/; echo ok $TAG
