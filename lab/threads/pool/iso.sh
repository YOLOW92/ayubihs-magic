#!/bin/bash
# lab/threads/pool/iso.sh：在 sim 的无头 Chrome 里验 serve.patch 对各种加载方式的影响，结果 results/pool-iso.json
set -o pipefail; cd "$HOME/try" || exit 1; O=.run/mc-iso; A=$O/site/assets; X="ssh -F .run/ssh_config"; P=lab/threads/pool; rm -rf $O; mkdir -p $A; cp tools/serve.py $O/old.py; cp tools/serve.py $O/new.py; grep -q Embedder tools/serve.py || patch -s $O/new.py $P/serve.patch || exit 2
for e in glb ktx2 json avif webp wasm opus ogg bin png jpg; do f=$(find public/assets node_modules/three/examples/jsm/libs -name "*.$e" -size -900k 2>/dev/null | head -1); [ -n "$f" ] && cp "$f" "$A/f.$e"; done
(cd $A && ls f.* | python3 -c "import sys,json; print(json.dumps(sys.stdin.read().split()))" > list.json); echo 'body{color:#000}' > $A/a.css; echo 'onmessage=()=>postMessage({iso:self.crossOriginIsolated,sab:typeof SharedArrayBuffer!=="undefined"})' > $A/w.js; echo '' > $A/aw.js; cp $P/iso.html $O/site/index.html; echo t1 > $O/site/version.txt; cp $P/iso.py $O/
rsync -e "$X" -a --delete $O/ sim:/content/run/mc-iso/ && $X sim 'cd /content/run/mc-iso && timeout 150 python3 iso.py .' ; rsync -e "$X" -a sim:/content/run/mc-iso/iso.json lab/threads/results/pool-iso.json
