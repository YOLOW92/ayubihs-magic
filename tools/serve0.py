"""早版用的小服务器，只有本机能访问；三小时没有请求就退出。用法：serve0.py 目录 端口"""
import http.server, os, sys, threading, time
last = time.time()
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.avif': 'image/avif', '.webp': 'image/webp', '.ktx2': 'image/ktx2', '.json': 'application/json', '.opus': 'audio/ogg'}
    def __init__(self, *a, **k): super().__init__(*a, directory=sys.argv[1], **k)
    def do_GET(self):
        global last; last = time.time(); super().do_GET()
    def end_headers(self):  # 有这几个头浏览器才放开共享内存（多线程要用）；素材全是自家的，不受影响
        for k, v in (('Cross-Origin-Opener-Policy', 'same-origin'), ('Cross-Origin-Embedder-Policy', 'require-corp'), ('Cross-Origin-Resource-Policy', 'same-origin')): self.send_header(k, v)
        super().end_headers()
    def log_message(self, *a): pass
def idle():
    while time.time() - last < 10800: time.sleep(60)
    os._exit(0)
threading.Thread(target=idle, daemon=True).start()
http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[2])), H).serve_forever()
