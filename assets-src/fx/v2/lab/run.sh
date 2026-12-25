#!/bin/bash
# lab/run.sh <标签> <shots.json>：拼好小台子，在处理器机器上软件渲染，图取回 .run/out/<标签>/。shots：[{"n":名字,"cam":[位置,看哪,视角],"js":"L.fire(...)","t":[时刻...]}]
cd "$(dirname "$0")/../../../.." || exit 1; T=${1:?要一个标签}; H=${HOST:-fxa}; X="ssh -F .run/ssh_config"; D=.run/lab/$T; R=/content/fxf/lab/$T; mkdir -p "$D/assets/fx/v2" ".run/out/$T"
npx esbuild assets-src/fx/v2/lab/main.ts --bundle --format=esm --log-level=error --outfile="$D/main.js" || exit 2; cp assets-src/fx/v2/lab/shoot.py "$D/"; cp "$2" "$D/shots.json"; echo '<!doctype html><body style="margin:0"><script type="module" src="main.js"></script>' > "$D/index.html"; cp ${DATA:-public/assets/fx/v2}/{fire.json,*.fxz} public/assets/fx/v2/noise3.bin "$D/assets/fx/v2/"
$X $H "mkdir -p $R" && rsync -e "$X" -a --delete --exclude out "$D/" $H:$R/ && $X $H "cd $R && timeout ${TO:-400} python3 shoot.py"; rsync -e "$X" -a --delete $H:$R/out/ ".run/out/$T/"
