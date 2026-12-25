"""把 lab 页的场景渲染成 wav、量数、画图（处理器机器上跑）：python check.py <页面目录> <输出目录> [场景…]。绝不出声。"""
import sys, os, json, base64, threading, http.server, functools; H0 = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(H0, '../../audio'))
import numpy as np, matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from scipy.io import wavfile
from playwright.sync_api import sync_playwright
from dsp import lufs, SR
from sheet import draw
root, out, want = sys.argv[1], sys.argv[2], sys.argv[3:]; os.makedirs(out, exist_ok=True)
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
H.extensions_map.update({'.js': 'text/javascript', '.opus': 'audio/ogg'}); srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=root)); threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=next((f for f in ['/usr/bin/google-chrome'] if os.path.exists(f)), None), headless=True, args=['--no-sandbox', '--mute-audio']); g = b.new_page(); g.on('console', lambda m: print('[页面]', m.text[:300]) if m.type in ('error', 'warning') else None); g.on('pageerror', lambda e: print('[页面错误]', e))
    g.goto(f'http://127.0.0.1:{srv.server_address[1]}/index.html'); g.wait_for_function('window.ready')
    for n in want or g.evaluate('lab.names'):
        r = g.evaluate('n=>lab.render(n)', n); x = np.frombuffer(base64.b64decode(r['pcm']), np.int16).reshape(-1, 2); wavfile.write(f'{out}/{n}.wav', SR, x); y = x / 32768; J = r['info'].pop('起声'); m, i = lufs(y); T = lambda t, w=.5: round(float(lufs(y[int(t * SR):int((t + w) * SR)])[0]), 1)
        c = {}
        for e in J: c[e[1] + e[6]] = c.get(e[1] + e[6], 0) + 1
        print(f'== {n} 最响 {m:.1f} LUFS', json.dumps(r['info'], ensure_ascii=False), '起声', c, flush=True); json.dump(J, open(f'{out}/{n}.log.json', 'w'), ensure_ascii=False)
        if n in ('each', 'far', 'energy', 'rewind'): print('   ', ' | '.join(f'{e[0]}s {e[1]}#{e[2]}{e[6]} 音量{e[3]} 速{e[4]} → {T(e[0])}' for e in J), '| 开头底噪', T(.4))
        fig, ax = plt.subplots(2, 1, figsize=(15, 5)); draw(ax[0], ax[1], x, SR, f'{n}  {m:.1f} LUFS'); plt.tight_layout(pad=.4); plt.savefig(f'{out}/{n}.jpg', dpi=75); plt.close()
    b.close()
