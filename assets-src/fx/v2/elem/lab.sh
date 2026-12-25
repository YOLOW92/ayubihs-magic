#!/bin/bash
# 小试验台：lab.sh <标签> <场景.json>。HOST=fxb（默认）|phys（排锁，单次不过 170 秒）|phys2
cd "$(dirname "$0")/../../../.." || exit 1; mkdir -p .run/w/elemlab; cat > .run/w/elemlab/vite.config.mjs <<P
export default { root: '$PWD/assets-src/fx/v2/elem/lab', base: './', publicDir: false, cacheDir: '$PWD/.run/w/elemlab/cache', build: { outDir: '$PWD/.run/dist/elemlab', emptyOutDir: true, minify: false, target: 'es2022' } }
P
[ -n "$SKIP" ] || npx vite build --config .run/w/elemlab/vite.config.mjs --logLevel error || exit 2; NOPUB=1 NOBUILD=1 DIST=elemlab HOST=${HOST:-fxb} exec assets-src/fx/v2/elem/sw.sh "$@"
