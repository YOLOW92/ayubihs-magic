#!/bin/bash
# 照抄 ../web/run.sh，只换成本方案的包。在 ${WEB:-sim} 的无头 Chrome 里跑一次，只验“浏览器里能跑、结果和 node 一样”，不当成绩（那台没有显卡，还有别人在用）。
#   lab/physics/islands/web.sh 'cmd=snap&engine=islands&scene=clump&reps=2' [plain]
cd "$(dirname "$0")/../../.."; lab/physics/islands/build.sh web isl || exit 1; R=/content/physlab-isl/web; G=tools/gpu.sh; $G ssh ${WEB:-sim} "mkdir -p $R; mkdir -p $R/data/snap"; for f in lab/physics/web/index.html lab/physics/web/serve.py ; do $G push ${WEB:-sim} $f $R/; done; $G push ${WEB:-sim} .run/physlab-isl/web.mjs $R/worker.mjs; $G push ${WEB:-sim} .run/physlab-isl/isl.mjs $R/isl.mjs; $G push ${WEB:-sim} lab/physics/data/snap/clump.scene $R/data/snap/; $G push ${WEB:-sim} lab/physics/data/city.pack $R/data/
$G ssh ${WEB:-sim} "cd $R; P=\$((9200 + RANDOM % 500)); python3 serve.py . \$P $2 & S=\$!; sleep 0.7; D=\$(mktemp -d); timeout ${T:-150} google-chrome --headless=new --no-sandbox --disable-gpu --user-data-dir=\$D --remote-debugging-port=\$((P + 600)) 'http://127.0.0.1:'\$P'/index.html?$1' > /dev/null 2>&1 & C=\$!
python3 - \$((P + 600)) <<'PY'
import json, sys, time, urllib.request
p = sys.argv[1]; t = time.time(); u = None
while time.time() - t < ${T:-150}:
    time.sleep(1)
    try: L = [x for x in json.load(urllib.request.urlopen(f'http://127.0.0.1:{p}/json', timeout=3)) if x['type'] == 'page']
    except Exception: continue
    if L and L[0]['title'] == 'done': u = L[0]['webSocketDebuggerUrl']; break
if not u: print('没等到结果'); sys.exit(1)
import base64, os, socket, struct
h, path = u[5:].split('/', 1); host, port = h.split(':'); s = socket.create_connection((host, int(port))); s.sendall(f'GET /{path} HTTP/1.1\r\nHost: {h}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {base64.b64encode(os.urandom(16)).decode()}\r\nSec-WebSocket-Version: 13\r\n\r\n'.encode()); b = b''
while b'\r\n\r\n' not in b: b += s.recv(4096)
b = b.split(b'\r\n\r\n', 1)[1]; m = json.dumps({'id': 1, 'method': 'Runtime.evaluate', 'params': {'expression': 'JSON.stringify(window.result)', 'returnByValue': True}}).encode(); s.sendall(b'\x81' + (bytes([128 | len(m)]) if len(m) < 126 else b'\xfe' + struct.pack('>H', len(m))) + b'\0\0\0\0' + m)
def need(n):
    global b
    while len(b) < n: b += s.recv(65536)
need(2); n = b[1] & 127; o = 2
if n == 126: need(4); n = struct.unpack('>H', b[2:4])[0]; o = 4
elif n == 127: need(10); n = struct.unpack('>Q', b[2:10])[0]; o = 10
need(o + n); print(json.loads(b[o:o + n])['result']['result']['value'])
PY
kill \$C \$S 2>/dev/null; pkill -P \$C 2>/dev/null; rm -rf \$D"
