#!/bin/bash
# 给一份打包配上预先算好的几何和特效贴图：lab/threads/load/pack.sh <源码目录> <打包目录>
#   几何：heads.json 和 45 份 .geo（本机一秒）。贴图：两份 BC7，本机没有 ktx 就用 .run/w/mc-dists5 里转好的那份，再没有就到 sim 上转
#   SLIM=1：把用不着的 GLB 和老贴图从打包里删掉（正式版用；开发时留着，包对不上还能退回去读 GLB）
set -e; cd "$HOME/try"; I=${PUBLIC:-public}; S=$(realpath "$1"); D=$(realpath "$2"); T=.run/w/mc-bake; mkdir -p "$S/tools" "$D/assets/city" "$D/assets/fx" $T; cp lab/threads/load/bake.ts "$S/tools/"
cat > .run/w/mc-bake.config.mjs <<'C'
import { defineConfig } from 'vite';
const D = process.env.D; export default defineConfig({ root: D, base: 'http://x/', publicDir: false, logLevel: 'error', build: { ssr: D + '/tools/' + process.env.F, outDir: process.cwd() + '/.run/w/mc-bake', emptyOutDir: false, target: 'node22', rollupOptions: { output: { entryFileNames: '[name].mjs' } } } });
C
D=$S F=bake.ts npx vite build -c .run/w/mc-bake.config.mjs; node $T/bake.mjs $I/assets/city "$D/assets/city"
for f in a b; do o="$D/assets/fx/$f.bc7.ktx2"; c=.run/w/mc-bc7/$f.$(md5sum < $I/assets/fx/$f.ktx2 | cut -c1-8).ktx2; if [ ! -f $c ]; then mkdir -p .run/w/mc-bc7; if command -v ktx > /dev/null; then ktx transcode --target bc7 --zstd 18 $I/assets/fx/$f.ktx2 $c; else X="ssh -F .run/ssh_config"; $X sim "nice ktx transcode --target bc7 --zstd 18 /content/public/assets/fx/$f.ktx2 /tmp/mc-$f.ktx2"; rsync -e "$X" -a sim:/tmp/mc-$f.ktx2 $c; fi; fi; cp $c "$o"; done
[ -z "$SLIM" ] || rm -f "$D"/assets/city/*.glb "$D"/assets/fx/{a,b}.ktx2; du -sh "$D/assets" | cut -f1
