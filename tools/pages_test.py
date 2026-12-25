#!/usr/bin/env python3
"""核对网页版的多核开关（public/sw.js 和 index.html 开头那段），在云机器上跑，不要在作者电脑上跑。
用法：pages_test.py <打包目录> <输出目录> [只跑哪几段，逗号隔开] [--gpu]   要和 pages.py、serve.py 放在一起
段：first 第一次来和再来  update 发新版  swap 正换 sw.js 时打开  nav 各种刷新  fall 各种开不成的情况  frame 嵌在别的网页里  local 本机小服务器  flash 加载画面闪不闪  net 断点续传和 wasm  play 整局载入（多核和单线程各一遍）
    other 换 Firefox、WebKit 走一遍（要先 playwright install）"""
import json, os, subprocess, sys, threading, time, http.server, shutil, tempfile
from playwright.sync_api import sync_playwright
app, out = map(os.path.abspath, sys.argv[1:3]); GPU = '--gpu' in sys.argv; only = set((sys.argv[3] if len(sys.argv) > 3 and sys.argv[3][0] != '-' else 'first,update,swap,nav,fall,frame,local,flash,net').split(',')); os.makedirs(out, exist_ok=True); here = os.path.dirname(os.path.abspath(__file__)); res = []; bad = 0
ARGS = ['--no-sandbox', '--ignore-gpu-blocklist', '--mute-audio', '--use-gl=angle'] + (['--enable-gpu', '--use-angle=gl-egl'] if GPU else ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']); Q = '?test=1&iso=1&intro=1&phys=new'
def ok(name, good, info=''):
    global bad; bad += not good; res.append([bool(good), name, str(info)]); print('通过' if good else '不过', name, info, flush=True)
port = 20000 + os.getpid() % 2000 * 20  # 两份同时跑也不撞
class Site:
    """一份站点：素材软链过去，index.html 和 sw.js 是自己的，好随便改"""
    def __init__(s, sw=None, server='pages'):
        global port; port += 1; s.port = port; s.dir = tempfile.mkdtemp(prefix='pages-'); s.log = f'{s.dir}.log'
        for n in os.listdir(app): (os.symlink if n == 'assets' else shutil.copy)(f'{app}/{n}', f'{s.dir}/{n}')
        if sw == '': os.unlink(f'{s.dir}/sw.js')
        elif sw: open(f'{s.dir}/sw.js', 'w').write(sw)
        s.p = subprocess.Popen([sys.executable, f'{here}/pages.py', s.dir, '--port', str(port), '--log', s.log] if server == 'pages' else [sys.executable, f'{here}/serve.py', s.dir, '--no-open', '--port', str(port)], stdout=subprocess.PIPE, text=True); s.p.stdout.readline(); s.url = f'http://localhost:{port}/' + ('ayubihs-magic/' if server == 'pages' else '')
    def hits(s): return [json.loads(l) for l in open(s.log)] if os.path.exists(s.log) else []
    def close(s): s.p.kill()
STATE = "({iso:self.crossOriginIsolated,sab:typeof SharedArrayBuffer,ctl:!!(navigator.serviceWorker&&navigator.serviceWorker.controller),sw:navigator.serviceWorker?'有':'没有'})"
BIG = ('/assets/city/', '/assets/fx/', '/assets/mannequin/', '/assets/skyline/', '/assets/audio/', '/assets/character/', '/assets/station/', '/assets/mat/', '/assets/env/', '/worker-', '/load.worker-', '/ui/cover')
class Tab:
    def __init__(s, ctx, url, wait='big', sec=25, keep=None):
        s.g = keep or ctx.new_page(); s.docs = []; s.big = []; s.t0 = time.time(); s.err = []
        s.g.on('request', s.see); s.g.on('pageerror', lambda e: s.err.append(str(e)[:200])); s.g.goto(url, wait_until='commit'); s.until(wait, sec)
    def see(s, r):
        if r.is_navigation_request() and r.frame == s.g.main_frame: s.docs.append(round(time.time() - s.t0, 2))
        elif any(b in r.url for b in BIG): s.big.append((round(time.time() - s.t0, 2), r.url.split('/')[-1]))
    def until(s, w, sec):
        """big：真的开始下素材了，再多看两秒有没有再刷新"""
        end = time.time() + sec
        while time.time() < end:
            s.g.wait_for_timeout(100)
            if w == 'big' and any('heads.json' in b[1] for b in s.big): s.g.wait_for_timeout(2000); return
    def st(s):
        for i in range(40):  # 正赶上换页就等一等
            try: return s.g.evaluate(STATE)
            except Exception: s.g.wait_for_timeout(250)
        return s.g.evaluate(STATE)
    def early(s): return [b for b in s.big if len(s.docs) > 1 and b[0] < s.docs[-1]]
def chrome(p, **k): return p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=ARGS + k.pop('args', []), **k)
def first(p):
    s = Site(); d = tempfile.mkdtemp(); c = p.chromium.launch_persistent_context(d, executable_path='/usr/bin/google-chrome', headless=True, args=ARGS); t = Tab(c, s.url + Q); a = t.st()
    ok('第一次来：刷新一次就隔离', a['iso'] and a['sab'] == 'function' and len(t.docs) == 2, [a, '开页面的时刻', t.docs]); ok('第一次来：刷新前没下素材', not t.early(), t.early()[:5]); h = s.hits(); i = [k for k, x in enumerate(h) if x['path'].startswith('/ayubihs-magic/?')]; ok('第一次来：服务器那头也一样', len(i) == 2 and not [x for x in h[:i[-1]] if any(b in x['path'] for b in BIG)], [f"{x['path'].split('/')[-1][:30]} {x['bytes']}" for x in h[:i[-1]]])
    t.g.close(); t = Tab(c, s.url + Q); a = t.st(); ok('再来：一次不刷就隔离', a['iso'] and len(t.docs) == 1, [a, t.docs]); t.g.close(); c.close()
    c = p.chromium.launch_persistent_context(d, executable_path='/usr/bin/google-chrome', headless=True, args=ARGS); t = Tab(c, s.url + Q); a = t.st(); ok('关掉浏览器重开再来：一次不刷就隔离', a['iso'] and len(t.docs) == 1, [a, t.docs]); t.g.close()
    t = Tab(c, s.url + Q.replace('iso=1', 'iso=0')); a = t.st(); ok('网址 iso=0：单线程，不刷新', not a['iso'] and len(t.docs) == 1, a); c.close(); s.close()
    s = Site(); b = chrome(p); c = b.new_context(); t = Tab(c, s.url[:-1] + Q); a = t.st(); ok('隐私窗口、网址末尾没斜杠：照样隔离', a['iso'], [a, t.docs]); b.close(); s.close()
def update(p):
    s = Site(); b = chrome(p); c = b.new_context(); t = Tab(c, s.url + Q); sw = open(f'{s.dir}/sw.js').read(); ht = open(f'{s.dir}/index.html').read()
    open(f'{s.dir}/index.html', 'w').write(ht.replace('<title>', '<title>新版 ')); open(f'{s.dir}/sw.js', 'w').write(sw.replace("'same-origin' };", "'same-origin', 'X-Ver': '2' };")); t.g.close(); t = Tab(c, s.url + Q); a = t.st(); ok('发新版：十分钟缓存没过也马上是新页面', '新版' in t.g.title() and a['iso'] and len(t.docs) == 1, [t.g.title(), a, t.docs]); t.g.wait_for_timeout(2500)
    v = t.g.evaluate("fetch(location.href,{method:'GET'}).then(()=>navigator.serviceWorker.getRegistration()).then(r=>({n:!!r.active,w:!!r.waiting}))"); t.g.close(); time.sleep(1); g = c.new_page(); r = g.goto(s.url + Q, wait_until='commit'); ok('发新版：旧页面开着时新的 sw.js 排队，关掉再开就换上', r.headers.get('x-ver') == '2' and v['w'], [r.headers.get('x-ver'), v]); g.close()
    open(f'{s.dir}/sw.js', 'w').write("self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.registration.unregister()))"); g = c.new_page(); g.goto(s.url + 'version.txt' if os.path.exists(f'{s.dir}/version.txt') else s.url + '?iso=0', wait_until='commit'); g.wait_for_timeout(2500); ok('以后想撤掉：换一份自我注销的就没了', g.evaluate("navigator.serviceWorker.getRegistration().then(r=>!r)")); b.close(); s.close()
def swap(p):
    """一次次换 sw.js，正换着的时候打开页面、开线程。写着 skipWaiting 的那版四十次里二十九次有线程永远不回话，整局就卡死在载入中"""
    s = Site(); src = open(f'{s.dir}/sw.js').read(); os.unlink(f'{s.dir}/sw.js'); open(f'{s.dir}/w.js', 'w').write('import "./dep.js";postMessage(1)'); open(f'{s.dir}/dep.js', 'w').write('self.x=1'); hung = []
    open(f'{s.dir}/m.html', 'w').write("<!doctype html><script>got=0;for(const t of [0,30,80,150,300])setTimeout(()=>{for(let i=0;i<4;i++)new Worker('w.js?'+Math.random(),{type:'module'}).onmessage=()=>got++},t);setTimeout(()=>navigator.serviceWorker.getRegistration().then(r=>r&&r.update()),+location.hash.slice(1))</script>")
    b = chrome(p); c = b.new_context()
    for i in range(41):
        open(f'{s.dir}/sw.new', 'w').write(src + '\n//' + 'x' * i); os.replace(f'{s.dir}/sw.new', f'{s.dir}/sw.js'); g = c.new_page(); g.goto(f'{s.url}m.html#{i * 37 % 120}', wait_until='commit')
        if not i: g.evaluate("navigator.serviceWorker.register('sw.js').then(()=>navigator.serviceWorker.ready)"); g.wait_for_timeout(500)
        try: g.wait_for_function('got>=20', timeout=5000)
        except Exception: hung.append(i)
        iso = g.evaluate('crossOriginIsolated'); g.close()
    ok('正换 sw.js 时打开：四十次线程都有回话', not hung and iso, hung); b.close(); s.close()
def nav(p):
    s = Site("self.addEventListener('install',()=>skipWaiting())"); b = chrome(p); c = b.new_context(); t = Tab(c, s.url + Q); t.g.wait_for_timeout(6000); ok('sw.js 在但一直补不上头：等再久也只刷一次', len(t.docs) == 2 and not t.st()['iso'], t.docs); b.close(); s.close()
    s = Site(); b = chrome(p); c = b.new_context(); t = Tab(c, s.url + Q); n = len(t.docs); t.g.reload(wait_until='commit'); t.g.wait_for_timeout(2500); ok('普通刷新：还隔离，不多刷', t.st()['iso'] and len(t.docs) == n + 1, [t.st(), len(t.docs) - n])
    n = len(t.docs); d = c.new_cdp_session(t.g); d.send('Page.reload', {'ignoreCache': True}); t.g.wait_for_timeout(5000); a = t.st(); ok('强制刷新（绕过 sw.js）：自己再刷一次就好', a['iso'] and len(t.docs) - n == 2, [a, len(t.docs) - n])
    for i in range(7): d.send('Page.reload', {'ignoreCache': True}); t.g.wait_for_timeout(4000)
    a = t.st(); n = len(t.docs); t.g.reload(wait_until='commit'); t.g.wait_for_timeout(2500); ok('连着强制刷新很多次：到了上限就单线程，不会自己转起来；普通刷新一次又好了', t.st()['iso'] and len(t.docs) == n + 1, [a, '一共开页面', n, t.st()]); t.g.close()
    c = b.new_context(); g = c.new_page(); d = c.new_cdp_session(g); d.send('Network.enable'); d.send('Network.setBypassServiceWorker', {'bypass': True}); t = Tab(c, s.url + Q, keep=g); t.g.wait_for_timeout(3000); a = t.st(); ok('开发者工具里关掉 service worker：最多刷一次，单线程进游戏', not a['iso'] and len(t.docs) <= 2 and any('heads.json' in x[1] for x in t.big), [a, t.docs]); n = len(t.docs); t.g.reload(wait_until='commit'); t.g.wait_for_timeout(4000); ok('这时手动刷新：不再多刷', len(t.docs) == n + 1, len(t.docs) - n); b.close(); s.close()
def fall(p):
    PASS = "self.addEventListener('install',()=>skipWaiting());self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(fetch(e.request))})"
    def go(name, sw=None, docs=1, init=None, big=True, url=None, sec=25, args=(), **k):
        s = Site(sw); b = chrome(p, args=list(args)); c = b.new_context(**k); init and c.add_init_script(init); t = Tab(c, url(s) if url else s.url + Q, sec=sec); a = t.st(); w = [x[0] for x in t.big if 'heads.json' in x[1]]; ok(name, not a['iso'] and len(t.docs) == docs and (not big or w) and not t.err, [a, '开页面', t.docs, '开始下素材', w[:1], t.err]); b.close(); s.close()
    go('sw.js 没有（404）', ''); go('sw.js 写坏了', 'syntax error here('); go('sw.js 装好了但补不上头：只刷一次', PASS, 2); go('sw.js 装不完（一直等）：五秒后进游戏', "self.addEventListener('install',e=>e.waitUntil(new Promise(()=>{})))")
    go('浏览器没有 service worker', init="delete Navigator.prototype.serviceWorker"); go('注册被拒绝', init="ServiceWorkerContainer.prototype.register=()=>Promise.reject(new Error('不许'))"); go('注册没有回音', init="ServiceWorkerContainer.prototype.register=()=>new Promise(()=>{})"); go('不让存东西', init="Object.defineProperty(window,'sessionStorage',{get(){throw new DOMException('x','SecurityError')}});Object.defineProperty(window,'localStorage',{get(){throw new DOMException('x','SecurityError')}})")
    go('不是 https 也不是 localhost', url=lambda s: f'http://play.example:{s.port}/ayubihs-magic/{Q}', args=['--host-resolver-rules=MAP play.example 127.0.0.1']); go('测试网址缺省不装', url=lambda s: s.url + '?test=1&intro=1')
    # 浏览器设置里禁掉全部 cookie（service worker 和存储一起没）
    s = Site(); d = tempfile.mkdtemp(); os.makedirs(f'{d}/Default'); json.dump({'profile': {'default_content_setting_values': {'cookies': 2}}}, open(f'{d}/Default/Preferences', 'w')); c = p.chromium.launch_persistent_context(d, executable_path='/usr/bin/google-chrome', headless=True, args=ARGS); t = Tab(c, s.url + Q); blocked = t.g.evaluate("(()=>{try{sessionStorage.length;return false}catch{return true}})()"); a = t.st(); ok('浏览器设置禁掉存储', blocked and len(t.docs) == 1 and not a['iso'] and any('heads.json' in x[1] for x in t.big), [a, '真禁了', blocked, t.docs, t.err]); c.close(); s.close()
    b = chrome(p); g = b.new_page(); g.goto(f'file://{app}/index.html'); g.wait_for_timeout(1500); ok('file:// 双击打开：照旧给提示', '不能直接双击' in g.inner_text('#boot'), g.inner_text('#boot .say')); b.close()
def frame(p):
    s = Site(); o = Site(); open(f'{o.dir}/host.html', 'w').write(f'<!doctype html><iframe id=f allow="autoplay; fullscreen" style="width:960px;height:540px" src="{s.url}{Q}"></iframe>'); open(f'{s.dir}/host.html', 'w').write(f'<!doctype html><iframe id=f style="width:960px;height:540px" src="./{Q}"></iframe>'); b = chrome(p); c = b.new_context()
    for name, u in (('别人的网页', o.url), ('同一个站的网页', s.url)):
        t = Tab(c, u + 'host.html'); f = t.g.frames[1]; a = f.evaluate(STATE); ok(f'嵌在{name}里：不装不刷，单线程', not a['iso'] and any('heads.json' in x[1] for x in t.big) and f.evaluate("navigator.serviceWorker.getRegistrations().then(r=>r.length)") == 0, a); t.g.close()
    Tab(c, s.url + Q).g.close(); t = Tab(c, u + 'host.html'); f = t.g.frames[1]; ok('直接玩过以后再嵌：也能进', any('heads.json' in x[1] for x in t.big) and not t.err, [f.evaluate(STATE), t.err]); b.close(); s.close(); o.close()
def local(p):
    s = Site(server='local'); b = chrome(p); c = b.new_context(); t = Tab(c, s.url + Q); a = t.st(); n = t.g.evaluate("navigator.serviceWorker.getRegistrations().then(r=>r.length)"); ok('本机小服务器：本来就隔离，没装 sw.js，没刷新', a['iso'] and not n and len(t.docs) <= 2 and not a['ctl'], [a, '装了', n, '跳转加打开', len(t.docs)]); b.close(); s.close()
def flash(p):
    import base64
    s = Site(); b = chrome(p); c = b.new_context(viewport={'width': 960, 'height': 540}); g = c.new_page(); d = c.new_cdp_session(g); d.send('Network.enable'); d.send('Network.emulateNetworkConditions', {'offline': False, 'latency': 120, 'downloadThroughput': 2500000, 'uploadThroughput': 500000}); fr = []; d.on('Page.screencastFrame', lambda e: (fr.append((time.time(), e['data'])), d.send('Page.screencastFrameAck', {'sessionId': e['sessionId']}))); g.goto('about:blank'); g.evaluate("document.body.style.background='#07090c'"); d.send('Page.startScreencast', {'format': 'png', 'everyNthFrame': 1}); t = Tab(c, s.url + Q, keep=g, sec=30); d.send('Page.stopScreencast')
    from PIL import Image, ImageStat; import io
    L = []
    for i, (w, x) in enumerate(fr):
        m = Image.open(io.BytesIO(base64.b64decode(x))).convert('L'); k = m.crop((0, int(m.height * .7), m.width // 2, m.height)); L.append((round(w - t.t0, 2), round(ImageStat.Stat(m).mean[0], 1), k.getextrema()[1]))
        if i < 60: m.save(f'{out}/flash{i:02}.png')
    f = [i for i, x in enumerate(L) if x[2] > 150]; gone = [L[i] for i in range(f[0], len(L)) if L[i][2] < 150] if f else L; ok('加载画面：字出来以后没再消失，也没有白屏', f and not gone and max(x[1] for x in L) < 120 and len(t.docs) == 2, [t.docs, '时刻、平均亮度、字的亮度', L[:40]]); b.close(); s.close()
def net(p):
    s = Site(); b = chrome(p); c = b.new_context(); t = Tab(c, s.url + Q, sec=30); A = f'{app}/assets'; w = next(x for x in os.listdir(A) if x.startswith('basis_transcoder') and x.endswith('.wasm')); op = 'assets/audio/' + sorted(x for x in os.listdir(f'{A}/audio') if x.endswith('.opus'))[0]
    r = t.g.evaluate("""async([w,op])=>{const R=await fetch(op,{headers:{Range:'bytes=100-199'}}),b=await R.arrayBuffer(),full=new Uint8Array(await(await fetch(op)).arrayBuffer());const m=await WebAssembly.compileStreaming(fetch('assets/'+w));const a=new Audio(op);a.preload='auto';const au=await new Promise(r=>{a.onloadedmetadata=()=>r(a.duration);a.onerror=()=>r(-1);setTimeout(()=>r(-2),5000)});const g=await fetch('assets/skyline/near.bin.gz').then(async r=>[r.headers.get('content-type'),[...new Uint8Array(await r.arrayBuffer()).slice(0,2)]]);return{iso:crossOriginIsolated,code:R.status,cr:R.headers.get('content-range'),same:[...new Uint8Array(b)].every((v,i)=>v===full[100+i]),n:b.byteLength,wasm:WebAssembly.Module.exports(m).length,au,g,caches:(await caches.keys()).length}}""", [w, op]); ok('断点续传 206，内容对得上', r['iso'] and r['code'] == 206 and r['same'] and r['n'] == 100, r); ok('wasm 边下边编译、声音、gz 原样', r['wasm'] > 0 and r['au'] > 0 and r['g'][1] == [31, 139], ''); ok('没往自己的缓存里塞东西', r['caches'] == 0)
    ok('服务器上没有缺的文件', not [x for x in s.hits() if x['code'] >= 400], sorted({x['path'] for x in s.hits() if x['code'] >= 400})[:20]); b.close(); s.close()
def play(p):
    # 没有真显卡就不排练，不然软件渲染要好几分钟
    T = Q if GPU else Q.replace('&intro=1', '')
    for name, q in (('多核', T), ('单线程', T.replace('iso=1', 'iso=0'))):
        s = Site(); b = chrome(p); c = b.new_context(viewport={'width': 960, 'height': 540}); con = []; g = c.new_page(); g.on('console', lambda m: con.append(f'[{m.type}] {m.text[:300]}')); t = Tab(c, s.url + q, keep=g); ready = True
        try: g.wait_for_function('window.__game&&window.__game.ready', timeout=150000)
        except Exception as e: ready = False
        x = ready and g.evaluate("(()=>{const d=__game.stats().destruction;return{phys:d.phys,err:d.error,load:JSON.parse(localStorage.getItem('shibuya.load.1')),jobs:(window.__pool||[]).length}})()"); th = {}
        for w in g.workers:
            try: k = w.url.split('/')[-1].split('-')[0]; th[k] = th.get(k, 0) + 1
            except Exception: pass
        if not ready: ok(f'{name}：载入完', False, [t.st(), g.inner_text('#boot'), con[-8:], th]); g.screenshot(path=f'{out}/stuck.jpg', type='jpeg'); b.close(); s.close(); continue
        a = t.st(); hc = g.evaluate('navigator.hardwareConcurrency'); ok(f'{name}：载入完能点开始', ready and a['iso'] == (name == '多核') and x['phys'] and (('x1' not in x['phys']) == (name == '多核')), [a, x, '核', hc, '还开着的线程', th, '开页面', t.docs]); 
        if GPU: g.mouse.click(480, 270); g.wait_for_timeout(2500); g.keyboard.press('1'); g.mouse.down(); g.wait_for_timeout(200); g.mouse.up(); g.wait_for_timeout(1500)
        else: g.evaluate("(async()=>{const G=__game;G.stepMode(true);G.key('Digit1',true);await G.step(2,1/30);G.key('Digit1',false);G.mouse('left',true);await G.step(4,1/30);G.mouse('left',false);await G.step(26,1/30)})()")
        if GPU: g.screenshot(path=f'{out}/play-{name}.jpg', type='jpeg', quality=85)
        y = g.evaluate("(()=>{const s=__game.stats(),d=s.destruction;return{ui:s.ui['状态'],now:s.now,d,phys:d.phys,err:d.error}})()"); d = y.pop('d'); ok(f'{name}：放一炮，碎块真在动', not y['err'] and d['active'] > 0 and (y['ui'] == '玩' or not GPU), [y, {k: d[k] for k in d if k in ('active', 'settled', 'underrun', 'guessed') or 'ms' in k or 'step' in k}])
        E = [m for m in con if m.startswith(('[error', '[warning')) or '物理' in m]; print('   下载', round(sum(h['bytes'] for h in s.hits()) / 1e6, 1), '兆，控制台', len(con), E[:12], '缺的文件', sorted({h['path'] for h in s.hits() if h['code'] >= 400})[:10], flush=True); b.close(); s.close()
def other(p):
    for name in ('firefox', 'webkit'):
        try: b = getattr(p, name).launch(headless=True)
        except Exception as e: ok(name + ' 起不来', False, str(e)[:200]); continue
        s = Site(); c = b.new_context(); t = Tab(c, s.url + Q, sec=40); a = t.st(); w = t.g.evaluate("""(async u=>{const src=URL.createObjectURL(new Blob([''])),r=await fetch(u);return r.status})('sw.js')"""); ok(f'{name} {b.version}：第一次来刷新一次就隔离', a['iso'] and len(t.docs) == 2, [a, t.docs, '开始下素材', bool(t.big), t.err[:3]]); ok(f'{name}：刷新前没下素材', not t.early(), t.early()[:4]); t.g.close(); t = Tab(c, s.url + Q, sec=40); a = t.st(); ok(f'{name}：再来不刷', a['iso'] and len(t.docs) == 1, [a, t.docs])
        k = t.g.evaluate("""async()=>{const f=performance.getEntriesByType('resource').map(e=>e.name).find(n=>/worker-/.test(n));if(!f)return'没找到线程脚本';return new Promise(r=>{const w=new Worker(f,{type:'module'});w.onerror=e=>r('线程起不来 '+e.message);w.onmessage=()=>r('有回话');setTimeout(()=>r('没报错'),3000)})}"""); ok(f'{name}：隔离页里线程脚本放行', '起不来' not in k, k); b.close(); s.close()
with sync_playwright() as p:
    for f in (first, update, swap, nav, fall, frame, local, flash, net, play, other):
        if f.__name__ in only:
            try: f(p)
            except Exception as e: ok(f.__name__ + ' 这段自己出错', False, f'{type(e).__name__}: {str(e)[:600]}')
json.dump(res, open(f'{out}/result.json', 'w'), ensure_ascii=False, indent=1); print(f'共 {len(res)} 项，{bad} 项不过'); sys.exit(bool(bad))
