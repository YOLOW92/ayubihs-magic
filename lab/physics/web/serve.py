#!/usr/bin/env python3
"""擂台网页的小服务器，只听本机。python3 serve.py 目录 端口 [plain]。默认带 COOP、COEP 两个头（多线程 wasm 要用 SharedArrayBuffer）；加 plain 就不带，用来验退路。"""
import http.server, sys
root, port, plain = sys.argv[1], int(sys.argv[2]), 'plain' in sys.argv
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.mjs': 'text/javascript', '.wasm': 'application/wasm'}
    def __init__(s, *a): super().__init__(*a, directory=root)
    def end_headers(s):
        if not plain: s.send_header('Cross-Origin-Opener-Policy', 'same-origin'); s.send_header('Cross-Origin-Embedder-Policy', 'require-corp')
        s.send_header('Cache-Control', 'no-store'); super().end_headers()
    def log_message(s, *a): pass
http.server.ThreadingHTTPServer(('127.0.0.1', port), H).serve_forever()
