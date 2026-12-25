import json, os, threading, http.server, functools, time, shutil
from playwright.sync_api import sync_playwright
S = json.load(open('shots.json')); shutil.rmtree('out', ignore_errors=True); os.makedirs('out'); H = http.server.SimpleHTTPRequestHandler; H.log_message = lambda *a: None
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory='.')); threading.Thread(target=srv.serve_forever, daemon=True).start(); t0 = time.time()
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']); g = b.new_page(viewport=dict(width=960, height=540))
    g.on('console', lambda m: print('[%s]' % m.type, m.text[:900]) if m.type in ('error', 'warning') else None); g.on('pageerror', lambda e: print('ERR', str(e)[:900])); u = f'http://127.0.0.1:{srv.server_address[1]}/index.html'
    g.set_default_timeout(300000); box = None; g.goto(u)
    for k, s in enumerate(S):
        if k == 0 or s.get('box') != box: box = s.get('box'); g.goto(u+('?box='+json.dumps(box) if box else '')); g.wait_for_function('window.L'); print(g.evaluate('L.init()'), f'{time.time()-t0:.0f}s')
        c = s['cam']; g.evaluate('([c,j])=>{L.clear();L.ctx.time.now=0;L.view(...c);(0,eval)(j)}', [c, s['js']])
        if 'eval' in s: print(s['n'], g.evaluate(s['eval']))
        for t in s['t']: g.evaluate('([t,n])=>L.at(t,n)', [t, s.get('n6', 6)]); g.screenshot(path=f"out/{s['n']}_{t:05.2f}.jpg", type='jpeg', quality=88)
        print(s['n'], f'{time.time()-t0:.0f}s', json.dumps(g.evaluate('L.part.stats()'), ensure_ascii=False))
    b.close()
from PIL import Image
for s in [q for q in S if q['t']]:
    I = [Image.open(f"out/{s['n']}_{t:05.2f}.jpg").resize((640, 360), Image.LANCZOS) for t in s['t']]; c = min(3, len(I)); o = Image.new('RGB', (640*c, 360*-(-len(I)//c)))
    for i, m in enumerate(I): o.paste(m, (i % c*640, i//c*360))
    o.save(f"out/_{s['n']}.jpg", quality=86)
