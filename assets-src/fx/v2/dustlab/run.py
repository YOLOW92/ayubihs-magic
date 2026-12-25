"""处理器机器上跑烟尘试验台：python3 run.py <dist> <out> <spec.json>。spec：{"query":"w=960&h=540","steps":[{"eval":..}|{"shot":名}]}"""
import sys, json, time, os, threading, functools, http.server, base64
from playwright.sync_api import sync_playwright
root, out, spec = sys.argv[1], sys.argv[2], json.load(open(sys.argv[3])); os.makedirs(out, exist_ok=True); PUB = os.environ.get('PUB', '/content/public')
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def translate_path(self, q):
        f = super().translate_path(q); alt = PUB + f[len(os.path.abspath(root)):]; return f if os.path.exists(f) or not os.path.exists(alt) else alt
H.extensions_map.update({'.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json'})
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=os.path.abspath(root))); threading.Thread(target=srv.serve_forever, daemon=True).start(); log = []; t0 = time.time(); code = 0
with sync_playwright() as p:
    ex = [q for q in ('/usr/bin/google-chrome',) if os.path.exists(q)]
    b = p.chromium.launch(**(dict(executable_path=ex[0]) if ex else {}), headless=True, args=['--no-sandbox', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio']); g = b.new_page(); g.set_default_timeout(400000)
    g.on('console', lambda m: log.append(f'[{m.type}] {(m.text if len(m.text) < 900 else m.text[:900])}') if m.type in ('error', 'warning') or m.text.startswith('@') else None); g.on('pageerror', lambda e: log.append('[pageerror] ' + str(e)[:800]))
    try:
        g.goto(f"http://127.0.0.1:{srv.server_address[1]}/index.html?{spec.get('query', '')}"); g.wait_for_function('window.__game&&window.__game.ready', timeout=240000); print('载入', round(time.time() - t0, 1))
        for s in spec['steps']:
            if 'eval' in s: r = g.evaluate(s['eval']); print('eval', str(r)[:600]) if r not in (None, 0) else None
            elif 'shot' in s:
                t = time.time(); d = g.evaluate("async n=>{await __game.draw(n);return document.getElementById('c').toDataURL('image/jpeg',.9)}", s.get('n', 6)); open(f"{out}/{s['shot']}.jpg", 'wb').write(base64.b64decode(d.split(',')[1])); print(s['shot'], round(time.time() - t, 1), flush=True)
    except Exception as e: code = 1; log.append('[停] ' + str(e)[:600])
    b.close()
print('\n'.join(dict.fromkeys(log))[:4000]); sys.exit(code)
