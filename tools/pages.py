#!/usr/bin/env python3
"""在本机装成 GitHub Pages 的样子，测打包好的网页版：子目录、不带 COOP/COEP 头、大小写敏感、十分钟缓存、该压的压。
用法：python3 tools/pages.py <打包目录> [--port 8420] [--base /ayubihs-magic/] [--log 文件]
行为照着真的 GitHub Pages 抄的（12-25 用 curl 对 threejs.org 看过）：js、json、wasm、glb、bin 等会 gzip，图片、声音、ktx2、gz 不压；没有的文件回 404 网页；目录不带斜杠跳 301。
和真的不一样：这里是 HTTP/1.1 不是 HTTP/2，没有 CDN，下划线或点开头的文件只在有 .nojekyll 时才给（真的用 Actions 发布时不管这条）。"""
import argparse, email.utils, gzip, http.server, json, os, re, sys, threading, time, urllib.parse
A = argparse.ArgumentParser(); A.add_argument('root'); A.add_argument('--port', type=int, default=8420); A.add_argument('--base', default='/ayubihs-magic/'); A.add_argument('--log'); a = A.parse_args()
ROOT = os.path.realpath(a.root); BASE = '/' + a.base.strip('/') + '/' if a.base.strip('/') else '/'; JEKYLL = not os.path.exists(os.path.join(ROOT, '.nojekyll')); LOG = open(a.log, 'a', buffering=1) if a.log else None
TYPE = {'.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.ktx2': 'image/ktx2', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.opus': 'audio/ogg', '.ogg': 'audio/ogg', '.gz': 'application/gzip'}
ZIP = re.compile(r'text/|javascript|json|svg|wasm|gltf-binary|octet-stream'); packed = {}; lock = threading.Lock()
def find(rel):
    """按目录里真正的名字一段一段对，大小写差一个字母就算没有。返回 路径 或 None"""
    p = ROOT
    for s in [x for x in rel.split('/') if x]:
        if s in ('.', '..') or (JEKYLL and s[0] in '_.'): return None
        try:
            if s not in os.listdir(p): return None
        except OSError: return None
        p = os.path.join(p, s)
    return p
def squeeze(p, m):
    with lock: b = packed.get((p, m))
    if b is None:
        with open(p, 'rb') as f: b = gzip.compress(f.read(), 5, mtime=0)
        with lock: packed[p, m] = b
    return b
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def version_string(self): return 'GitHub.com'
    def log_message(self, *x): pass
    def note(self, code, n):
        if LOG: LOG.write(json.dumps({'t': round(time.time(), 3), 'code': code, 'bytes': n, 'path': self.path, 'range': self.headers.get('Range'), 'dest': self.headers.get('Sec-Fetch-Dest'), 'inm': bool(self.headers.get('If-None-Match'))}) + '\n')
    def reply(self, code, head, body=b''):
        self.send_response(code)
        for k, v in {**head, 'Access-Control-Allow-Origin': '*', 'Accept-Ranges': 'bytes', 'Vary': 'Accept-Encoding', **({} if code == 304 else {'Content-Length': str(len(body))})}.items(): self.send_header(k, v)
        self.end_headers(); self.note(code, len(body))
        if self.command != 'HEAD' and code != 304: self.wfile.write(body)
    def do_HEAD(self): self.do_GET()
    def do_GET(self):
        url = urllib.parse.unquote(self.path.split('?')[0]); q = self.path[len(self.path.split('?')[0]):]; fresh = {'Cache-Control': 'max-age=600', 'Expires': email.utils.formatdate(time.time() + 600, usegmt=True)}
        if url + '/' == BASE: return self.reply(301, {'Location': BASE + q, 'Content-Type': 'text/html', **fresh})
        p = find(url[len(BASE):]) if url.startswith(BASE) else None
        if p and os.path.isdir(p):
            if not url.endswith('/'): return self.reply(301, {'Location': url + '/' + q, 'Content-Type': 'text/html', **fresh})
            p = find(url[len(BASE):] + 'index.html')
        elif p and url.endswith('/'): p = None
        if not p: return self.reply(404, {'Content-Type': 'text/html; charset=utf-8'}, b'<!doctype html><title>404</title>File not found')
        st = os.stat(p); kind = TYPE.get(os.path.splitext(p)[1], 'application/octet-stream'); tag = f'"{int(st.st_mtime):x}-{st.st_size:x}"'; head = {'Content-Type': kind, 'Last-Modified': email.utils.formatdate(st.st_mtime, usegmt=True), **fresh}
        if 'gzip' in self.headers.get('Accept-Encoding', '') and ZIP.search(kind): body = squeeze(p, st.st_mtime); head['Content-Encoding'] = 'gzip'; tag = 'W/' + tag
        else:
            with open(p, 'rb') as f: body = f.read()
        head['ETag'] = tag
        if tag.removeprefix('W/') in self.headers.get('If-None-Match', ''): return self.reply(304, head)
        m = re.fullmatch(r'bytes=(\d*)-(\d*)', self.headers.get('Range', '').strip()); n = len(body)
        if m and (m[1] or m[2]):
            i, j = (int(m[1]), min(int(m[2] or n), n - 1)) if m[1] else (max(0, n - int(m[2])), n - 1)
            if i > j: return self.reply(416, {'Content-Range': f'bytes */{n}'})
            return self.reply(206, {**head, 'Content-Range': f'bytes {i}-{j}/{n}'}, body[i:j + 1])
        self.reply(200, head, body)
class S(http.server.ThreadingHTTPServer):
    daemon_threads = True; request_queue_size = 128
    def handle_error(self, *x):
        if not isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)): super().handle_error(*x)
print(f'http://localhost:{a.port}{BASE}', flush=True)
try: S(('127.0.0.1', a.port), H).serve_forever()
except KeyboardInterrupt: pass
