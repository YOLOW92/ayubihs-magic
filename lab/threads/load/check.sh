#!/bin/bash
# 特效贴图核对：lab/threads/load/check.sh。在 sim 上把两张 KTX2 转成 BC7，再在无头 Chrome（软件显卡）里和现在的结果比。只看对不对，快慢不算数
cd "$HOME/try" || exit 1; X="ssh -F .run/ssh_config"; R=/content/run/mc-ktx; O=.run/w/mc-ktxpage; mkdir -p $O lab/threads/results
cat > .run/w/mc-ktx.config.mjs <<'C'
import { defineConfig } from 'vite';
export default defineConfig({ root: 'lab/threads/load', base: './', publicDir: false, logLevel: 'error', build: { target: 'es2023', outDir: process.cwd() + '/.run/w/mc-ktxpage', emptyOutDir: false, assetsInlineLimit: 0, rollupOptions: { input: 'lab/threads/load/check.html' } }, worker: { format: 'es' } });
C
npx vite build -c .run/w/mc-ktx.config.mjs || exit 2
$X sim "mkdir -p $R/page; ln -sfn /content/public/assets/fx $R/page/old; [ -f $R/a.ktx2 ] || for f in a b; do nice -n 10 ktx transcode --target bc7 --zstd 18 /content/public/assets/fx/\$f.ktx2 $R/\$f.ktx2; done; ln -sfn .. $R/page/new" && rsync -e "$X" -a $O/ sim:$R/page/
$X sim "cat > $R/go.py; . /content/bin/env.sh; cd $R/page && timeout 280 python3 ../go.py" <<'P' | tee lab/threads/results/ktx-check.json
import http.server,threading,json,os
from playwright.sync_api import sync_playwright
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
H.extensions_map.update({'.js':'text/javascript','.wasm':'application/wasm'})
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),H); threading.Thread(target=s.serve_forever,daemon=True).start(); os.sched_setaffinity(0,range(8))
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=True,ignore_default_args=['--disable-gpu'],args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']); g=b.new_page(); L=[]; g.on('console',lambda m:L.append(m.text[:200])); g.goto(f'http://127.0.0.1:{s.server_address[1]}/check.html'); g.wait_for_function('window.R&&R.done',timeout=260000); print(json.dumps({**g.evaluate('R'),'控制台':L[:6]},ensure_ascii=False,indent=1)); b.close()
P
