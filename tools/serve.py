#!/usr/bin/env python3
"""游戏的本地小服务器，只有这台电脑能访问。由 play.sh 调用。
用法：python3 tools/serve.py <目录> [--no-open] [--port 8317]
地址里带一段版本号（/<版本>/），所以浏览器可以把素材长期存着；换了新版版本号就变，不会混用旧文件。"""
import http.server, os, sys, threading, urllib.request, webbrowser, socket
sys.dont_write_bytecode = True
args = sys.argv[1:]; root = os.path.abspath(next(a for a in args if not a.startswith('-') and not a.isdigit()))
want = int(args[args.index('--port') + 1]) if '--port' in args else 8317
def version():
    try:
        with open(os.path.join(root, 'version.txt')) as f: return ''.join(c for c in f.read().strip() if c.isalnum() or c in '-_')[:40] or 'dev'
    except OSError: return 'dev'
VER = version()
# 这两个头让浏览器放开共享内存，物理和载入才能用多线程。素材全是自家的，不受影响；子线程的脚本自己也要带，所以每个回应都发
ISO = (('Cross-Origin-Opener-Policy', 'same-origin'), ('Cross-Origin-Embedder-Policy', 'require-corp'), ('Cross-Origin-Resource-Policy', 'same-origin'))
class H(http.server.SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.ktx2': 'image/ktx2', '.avif': 'image/avif', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.json': 'application/json', '.bin': 'application/octet-stream', '.opus': 'audio/ogg', '.ogg': 'audio/ogg', '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml'}
    def __init__(self, *a, **k): super().__init__(*a, directory=root, **k)
    def log_message(self, *a): pass
    def _route(self):
        # 只认本机的名字，别的网页改了域名指过来也读不到
        if self.headers.get('Host', '').split(':')[0] not in ('127.0.0.1', 'localhost'): self.send_error(403); return False
        self.keep = False; p = self.path
        if p == '/__shibuya':
            b = VER.encode(); self.send_response(200); self.send_header('Content-Type', 'text/plain'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b); return False
        if p.split('?')[0] in ('/', '/index.html'):
            q = p[p.index('?'):] if '?' in p else ''; self.send_response(302); self.send_header('Location', f'/{VER}/{q}'); self.send_header('Content-Length', '0'); self.end_headers(); return False
        pre = f'/{VER}/'
        if not p.startswith(pre): self.send_error(404); return False
        self.path = p[len(pre) - 1:]; self.keep = self.path.split('?')[0] not in ('/', '/index.html'); return True
    def list_directory(self, path): self.send_error(404); return None
    def do_GET(self):
        if self._route(): super().do_GET()
    def do_HEAD(self):
        if self._route(): super().do_HEAD()
    def send_response(self, code, message=None): self.code = code; super().send_response(code, message)
    def end_headers(self):
        for k, v in ISO: self.send_header(k, v)
        self.send_header('Cache-Control', 'public, max-age=31536000, immutable' if getattr(self, 'keep', False) and self.code in (200, 304) else 'no-cache'); super().end_headers()
class S(http.server.ThreadingHTTPServer):
    daemon_threads = True; allow_reuse_address = True; request_queue_size = 128
    def handle_error(self, request, client_address): pass  # 浏览器中途断开连接，不用吓人
def ours(port):
    try:
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/__shibuya', timeout=1) as r: return r.read().decode() == VER
    except Exception: return False
srv = None
for port in range(want, want + 40):
    with socket.socket() as t:
        t.settimeout(.3)
        if t.connect_ex(('127.0.0.1', port)) == 0:
            if ours(port):
                u = f'http://127.0.0.1:{port}/'; print(f'游戏已经开着了：{u}', flush=True)
                if '--no-open' not in args: webbrowser.open(u)
                sys.exit(0)
            continue
    try: srv = S(('127.0.0.1', port), H); break
    except OSError: continue
if not srv: print('找不到能用的端口'); sys.exit(1)
u = f'http://127.0.0.1:{srv.server_address[1]}/'
print(f'游戏地址：{u}\n玩的时候别关这个窗口，关掉（或按 Ctrl+C）游戏就停。', flush=True)
if '--no-open' not in args: threading.Timer(.4, lambda: webbrowser.open(u)).start()
try: srv.serve_forever()
except KeyboardInterrupt: print('\n已停止。')
