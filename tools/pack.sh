#!/bin/bash
# 载入用的包：tools/pack.sh <源码目录> <打包目录>。没有包游戏照样能开，只是读 GLB、当场转码，慢得多。资产或分层办法改了要重打（打包脚本每次都重打，一两秒）
#   几何：heads.json 和一批 .geo。贴图：两份 BC7；转好的存在 .run/w/mc-bc7，本机没有 ktx 就到处理器机器上转，都不行就不放，照旧用原来的
#   SLIM=1：把已经进了包的 GLB 从打包里删掉
set -e; S=$(realpath "$1"); D=$(realpath "$2"); cd "$(dirname "$(readlink -f "$0")")/.."; I=$(realpath "${PUBLIC:-$S/public}"); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; mkdir -p "$D/assets/city" "$D/assets/fx"
cat > "$T/c.mjs" <<C
export default { root: '$S', base: 'http://x/', publicDir: false, logLevel: 'error', build: { ssr: '$S/tools/bake.ts', outDir: '$T', emptyOutDir: false, target: 'node22', rollupOptions: { output: { entryFileNames: '[name].mjs' } } } };
C
npx vite build -c "$T/c.mjs"; ln -s "$PWD/node_modules" "$T/node_modules"; node "$T/bake.mjs" "$I/assets/city" "$D/assets/city"
for f in a b; do k=.run/w/mc-bc7/$f.$(md5sum < "$I/assets/fx/$f.ktx2" | cut -c1-8).ktx2
  if [ ! -f "$k" ]; then mkdir -p .run/w/mc-bc7; if command -v ktx > /dev/null; then ktx transcode --target bc7 --zstd 18 "$I/assets/fx/$f.ktx2" "$k"; else X="ssh -F .run/ssh_config"; { rsync -e "$X" -a "$I/assets/fx/$f.ktx2" "sim:/tmp/pk-$f.ktx2" && $X sim "nice ktx transcode --target bc7 --zstd 18 /tmp/pk-$f.ktx2 /tmp/pk-$f.bc7.ktx2" && rsync -e "$X" -a "sim:/tmp/pk-$f.bc7.ktx2" "$k"; } || { echo "$f 没转成，这张照旧用原来的"; rm -f "$k"; }; fi; fi
  if [ -f "$k" ]; then cp "$k" "$D/assets/fx/$f.bc7.ktx2"; fi; done
if [ -n "$SLIM" ]; then node -e 'const fs=require("fs"),d=process.argv[1],h=JSON.parse(fs.readFileSync(d+"/heads.json"));for(const f of Object.keys(h.files)){const g=d+"/"+f.replace(/\.geo$/,".glb");if(fs.existsSync(g))fs.rmSync(g);}' "$D/assets/city"; fi; du -sh "$D/assets" | cut -f1
