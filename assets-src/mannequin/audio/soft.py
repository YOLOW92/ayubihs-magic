"""不占测试显卡：在处理器机器上用软件显卡开真游戏（小画面，按固定步长推进），看人偶的真实碰撞出了哪些声。绝不出声。
python soft.py <页面目录> <public 目录> <live.json> <输出目录>。帧时间没有意义，只看声音的条数、时刻、声部。"""
import sys, os, json, threading, http.server, functools, time
from playwright.sync_api import sync_playwright
root, pub, spec, out = sys.argv[1], sys.argv[2], json.load(open(sys.argv[3])), sys.argv[4]; os.makedirs(out, exist_ok=True)
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def translate_path(self, q): f = super().translate_path(q); alt = pub + f[len(os.path.abspath(root)):]; return f if os.path.exists(f) or not os.path.exists(alt) else alt
H.extensions_map.update({'.js': 'text/javascript', '.wasm': 'application/wasm', '.opus': 'audio/ogg', '.json': 'application/json'}); srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=os.path.abspath(root))); threading.Thread(target=srv.serve_forever, daemon=True).start()
res = {'eval': [], 'console': []}; t0 = time.time()
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio', '--autoplay-policy=no-user-gesture-required']); g = b.new_page(viewport={'width': 320, 'height': 180})
    g.on('console', lambda m: res['console'].append(m.text[:300]) if m.type in ('error', 'warning') and len(res['console']) < 40 else None); g.on('pageerror', lambda e: res['console'].append('页面错误 ' + str(e)[:300]))
    q = spec['query'].replace('q=high', 'q=low').replace('&warm=1', ''); g.goto(f'http://127.0.0.1:{srv.server_address[1]}/index.html?test=1&{q}'); g.wait_for_function('window.__game&&window.__game.ready', timeout=900000); print('载入', round(time.time() - t0), '秒', flush=True); down = None
    g.evaluate('__game.ctx.render.render=()=>{};__game.stepMode(true)');  # 不画，软件显卡一帧要好几秒；物理和声音照走
    step = lambda s: [g.evaluate('n=>__game.step(n)', min(15, k)) for k in [15] * (round(s * 60) // 15) + [round(s * 60) % 15] if k]
    for s in spec['steps']:
        if 'wait' in s: step(s['wait'])
        elif 'eval' in s: res['eval'].append(g.evaluate(s['eval']))
        elif 'key' in s: g.evaluate('k=>__game.key(k,true)', s['key']); step(s['hold']); g.evaluate('k=>__game.key(k,false)', s['key'])
        print(round(time.time() - t0), list(s)[0], flush=True)
        json.dump(res, open(f'{out}/result.json', 'w'), ensure_ascii=False)
    b.close()
