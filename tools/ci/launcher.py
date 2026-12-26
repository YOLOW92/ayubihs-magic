"""在真 Windows 上照玩家的做法走一遍：解压、双击 启动.bat、浏览器打开、同时下很多文件、关窗口后端就停。用法：python tools/ci/launcher.py <压缩包>"""
import concurrent.futures as cf, hashlib, os, re, subprocess, sys, time, urllib.request, zipfile
Z = os.path.abspath(sys.argv[1]); bad = []; W = os.path.join(os.environ.get('RUNNER_TEMP', '.'), '试玩 文件夹 (1)'); os.makedirs(W, exist_ok=True)
def ok(n, c, i=''): print('通过' if c else '不过', n, i, flush=True); c or bad.append(n)
subprocess.run(['powershell', '-NoProfile', '-Command', f"Expand-Archive -LiteralPath '{Z}' -DestinationPath '{W}' -Force"], check=True); G = os.path.join(W, 'Ayubihs Magic'); print(os.listdir(G)); ok('自带解压出来的中文文件名没乱', '启动.bat' in os.listdir(G))
print(subprocess.run(['powershell', '-NoProfile', '-Command', '$PSVersionTable.PSVersion.ToString()'], capture_output=True, text=True).stdout.strip())
t = time.time(); p = subprocess.Popen(['cmd', '/c', os.path.join(G, '启动.bat')], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, creationflags=subprocess.CREATE_NEW_PROCESS_GROUP); u = ''
import threading; L = []; threading.Thread(target=lambda: [L.append(x) for x in iter(p.stdout.readline, b'')], daemon=True).start()
while time.time() - t < 40 and not u:
    time.sleep(.2); m = re.search(rb'http://127\.0\.0\.1:(\d+)', b''.join(L)); u = m and m.group(0).decode()
print(b''.join(L).decode('gbk', 'replace')[:900]); ok('启动.bat 开得起来', bool(u), f'{time.time() - t:.1f} 秒 {u}')
if u:
    r = urllib.request.urlopen(u + '/', timeout=20); ok('首页', r.status == 200); ok('多核要的两个头', r.headers.get('Cross-Origin-Opener-Policy') == 'same-origin' and bool(r.headers.get('Cross-Origin-Embedder-Policy')))
    R = os.path.join(G, 'game', 'www'); F = [os.path.relpath(os.path.join(d, f), R).replace('\\', '/') for d, _, fs in os.walk(R) for f in fs]
    def one(f):
        b = urllib.request.urlopen(u + '/' + urllib.request.quote(f), timeout=120).read(); return len(b), b == open(os.path.join(R, f), 'rb').read()
    t = time.time()
    with cf.ThreadPoolExecutor(12) as e: S = list(e.map(one, F))
    n = sum(a for a, _ in S); ok('十二路同时下，每个文件都对', all(b for _, b in S), f'{len(F)} 个，{n / 1e6:.0f} MB，{time.time() - t:.1f} 秒，每秒 {n / 1e6 / (time.time() - t):.0f} MB')
    subprocess.run(['taskkill', '/PID', str(p.pid), '/T'], capture_output=True); time.sleep(3)
    if p.poll() is None: subprocess.run(['taskkill', '/PID', str(p.pid), '/T', '/F'], capture_output=True); time.sleep(2)
    try: urllib.request.urlopen(u + '/', timeout=3); alive = True
    except Exception: alive = False
    ok('窗口关掉，后端跟着停', not alive)
print('不过：' + '、'.join(bad) if bad else '全过'); sys.exit(bool(bad))
