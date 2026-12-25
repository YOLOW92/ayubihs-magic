#!/bin/bash
# lab/threads/pool/game.sh <源码副本>：副本先用 apply.sh 接好池子。在 sim 上用真的 serve.py 开真游戏，打补丁前后各一遍，结果 results/pool-game.json
set -o pipefail; cd "$HOME/try" || exit 1; D=${1:?源码副本}; X="ssh -F .run/ssh_config"; R=/content/run/mc-pool-serve; O=.run/mc-serve; P=lab/threads/pool; mkdir -p $O; cp tools/serve.py $O/old.py; cp tools/serve.py $O/new.py; grep -q Embedder tools/serve.py || patch -s $O/new.py $P/serve.patch || exit 2; cp $P/game.py $O/
(cd "$D" && NOPUBLIC=1 OUT=$PWD/dist nice npx vite build --minify false --logLevel error) || exit 2; echo pooltest > "$D/dist/version.txt"
$X sim "mkdir -p $R/dist /content/public; rm -f $R/done" && rsync -e "$X" -a public/ sim:/content/public/ && rsync -e "$X" -a --delete "$D/dist/" sim:$R/dist/ && rsync -e "$X" -a $O/ sim:$R/ && $X sim "cd $R && rm -rf site && cp -al /content/public site && cp -a dist/. site/ && { setsid nohup bash -c 'timeout 3400 python3 game.py .; echo \$? > done' > log 2>&1 < /dev/null & }" || exit 4
for _ in $(seq 360); do r=$($X sim "cat $R/done" 2>/dev/null) && [ -n "$r" ] && break; sleep 10; done; $X sim "cat $R/log; rm -rf $R/site"; rsync -e "$X" -a sim:$R/game.json lab/threads/results/pool-game.json; exit ${r:-9}
