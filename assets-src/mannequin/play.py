#!/usr/bin/env python3
"""真鼠标真键盘把人偶从头玩一遍（不走 __game 注入，只借它读数）：开局、走进人群、撞倒一个、九个法术各打一次人群、每次按 R 倒回、倒流五秒、重置。
由 play.sh 在云上调用：python3 play.py <目录> <出图目录> [网址参数]。环境变量 SOFT=1 走软件渲染：按键鼠标照样是真的，时间改成一步步推，不拍的帧不画，所以没有显卡也能看清每一下；帧时间没有意义。"""
import http.server, functools, threading, time, json, sys, os, math
from collections import Counter
from playwright.sync_api import sync_playwright
R, O = sys.argv[1:3]; Q = sys.argv[3] if len(sys.argv) > 3 else 'dummies=1'; os.makedirs(O, exist_ok=True)
SOFT = os.environ.get('SOFT'); W, H = (960, 540) if SOFT else (1920, 1080); PUB = os.environ.get('PUB', '/content/public')
class S(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def translate_path(self, q):
        f = super().translate_path(q); alt = PUB + f[len(os.path.abspath(R)):]; return f if os.path.exists(f) or not os.path.exists(alt) else alt
S.extensions_map.update({'.js': 'text/javascript', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.json': 'application/json'})
s = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(S, directory=os.path.abspath(R))); threading.Thread(target=s.serve_forever, daemon=True).start()
log, reqs = [], []; T0 = time.time(); P = lambda *a: print(f'{time.time() - T0:6.1f}', *a, flush=True); n_ = [0]
HOLD = {'gravity': 2.4, 'wind': 2.6, 'frost': .6, 'firestorm': 2.4, 'meteor': 1.4, 'shatter': .6}; TAIL = {'meteor': 5, 'shatter': 4, 'gravity': 3, 'wind': 3, 'firestorm': 4}
PROBE = """()=>{ const F=window.__fr={d:[]}; let p=0; const f=t=>{ if(p) F.d.push(t-p); p=t; requestAnimationFrame(f) }; requestAnimationFrame(f);
 const V=()=>__mq.link, P=new Float64Array(8);
 window.__near=(max,min=0)=>{ const p=__game.ctx.player.pos, L=V(), o=[]; for(let d=0;d<L.count;d++){ if(L.state[d]) continue; L.whole(d,P); const h=Math.hypot(P[0]-p.x,P[2]-p.z); if(h<max&&h>=min) o.push([d,P[0],P[1],P[2],h]); } return o.sort((a,b)=>a[4]-b[4]); };
 /* 六米内同伴最多的那一堆，要能从镜头直接看见 */
 window.__crowd=(lo,hi)=>{ const L=V(), c=__game.ctx, T=__destr.THREE, e=c.render.camera.position, all=[]; for(let d=0;d<L.count;d++){ L.whole(d,P); all.push([P[0],P[1],P[2],L.recipe(d).id]); } const p=c.player.pos; let best=null; for(const a of all){ const h=Math.hypot(a[0]-p.x,a[2]-p.z); if(h<lo||h>hi) continue; const v=new T.Vector3(a[0]-e.x,a[1]+1.2-e.y,a[2]-e.z), l=v.length(), hit=c.destruction.raycast(e.clone(),v.normalize(),l-1.2); const n=all.filter(b=>Math.hypot(a[0]-b[0],a[2]-b[2])<6).length-Math.abs(h-(lo+hi)/2)*.1-(hit?4:0); if(!best||n>best[4]) best=[a[0],a[1],a[2],a[3],n]; } return best; };
 window.__st=()=>{ const g=__game, s=__mq.stats(); return {t:+g.ctx.time.now.toFixed(2), 倒或挪:s.moved, 散:s.split, 痕:s.scars, 人偶毫秒:s.ms, 动体:g.stats().destruction.active, 声:window.__mqSound?.stats?.().声, 档:g.ctx.quality.level+g.ctx.quality.scale}; };
 window.__cam=()=>{ const c=__game.ctx.render.camera, e=c.matrixWorld.elements; return {p:[e[12],e[13],e[14]], f:[-e[8],-e[9],-e[10]], fov:c.fov, me:__game.ctx.player.pos.toArray(), yaw:__game.ctx.player.yaw}; }; }"""
wrap = lambda a: (a + math.pi) % (2 * math.pi) - math.pi
with sync_playwright() as p:
    args = ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu'] + (['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] if SOFT else ['--use-gl=angle', '--use-angle=gl-egl']) + ['--mute-audio']
    b = p.chromium.launch(headless=True, executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), ignore_default_args=['--disable-gpu'], args=args); g = b.new_page(viewport={'width': W, 'height': H})
    g.on('console', lambda c: log.append(f'[{c.type}] {c.text[:260]}') if c.type in ('error', 'warning') or c.text.startswith('@') else None); g.on('pageerror', lambda e: log.append('[PAGEERR] ' + str(e)[:400]))
    g.on('requestfailed', lambda r: log.append('[FAIL] ' + r.url[-90:])); g.on('response', lambda r: log.append(f'[{r.status}] {r.url[-90:]}') if r.status >= 400 else None); g.on('request', lambda r: reqs.append(r.url))
    snap = lambda n: g.screenshot(path=f'{O}/{n}.jpg', type='jpeg', quality=88, timeout=120000); ev = g.evaluate; st = lambda: json.dumps(ev('__st()'), ensure_ascii=False); 
    def z(t): # 等这么多秒。软件渲染时推进这么多游戏秒，不画
        if not SOFT: time.sleep(t); return
        k = max(1, round(t * 60)); n_[0] += k; ev('k=>__game.step(k)', k)
    def shot(n):
        if SOFT and n_[0]: ev('async()=>{ const r=__game.ctx.render; r.render=window.__rr; await __game.step(6); r.render=()=>{} }'); n_[0] += 6
        snap(n)
    clock = lambda: n_[0] / 60 if SOFT else time.time()
    pos = [W / 2, H / 2]
    def turn(dx, dy): # 锁着鼠标时只看位移
        n = max(1, int(max(abs(dx), abs(dy)) / 160))
        for i in range(n): pos[0] += dx / n; pos[1] += dy / n; g.mouse.move(*pos); None if SOFT else time.sleep(.012)
    def look(x, y, zz):
        for _ in range(5):
            c = ev('__cam()'); d = [x - c['p'][0], y - c['p'][1], zz - c['p'][2]]; q = .0021 * c['fov'] / 60
            wy = wrap(math.atan2(-d[0], -d[2]) - math.atan2(-c['f'][0], -c['f'][2])); wp = math.atan2(d[1], math.hypot(d[0], d[2])) - math.asin(max(-1, min(1, c['f'][1])))
            if abs(wy) < .012 and abs(wp) < .012: break
            turn(-wy / q, -wp / q); z(.12 if SOFT else .22)
    def walk(x, zz, stop, most=14, run=False): # 按住 W，边走边修方向；顶住了往旁边让半秒
        t = clock(); g.keyboard.down('w'); stuck = 0; last = 1e9; h = 0
        if run: g.keyboard.down('Shift')
        while clock() - t < most:
            c = ev('__cam()'); dx, dz = x - c['me'][0], zz - c['me'][2]; h = math.hypot(dx, dz)
            if h < stop: break
            stuck = stuck + 1 if h > last - .02 else 0; last = h
            if stuck > 8: g.keyboard.down('d'); z(.5); g.keyboard.up('d'); stuck = 0
            turn(-wrap(math.atan2(-dx, -dz) - c['yaw']) / (.0021 * c['fov'] / 60), 0); z(.09)
        g.keyboard.up('w')
        if run: g.keyboard.up('Shift')
        return round(h, 1)
    def fr(tag):
        d = [] if SOFT else sorted(ev('()=>{const d=__fr.d;__fr.d=[];return d}'))
        if d: P(f'   帧 {tag}：{len(d)} 帧 中位 {d[len(d) // 2]:.1f} 99% {d[int(len(d) * .99)]:.1f} 最长 {d[-1]:.1f} 超33：{sum(x > 33.4 for x in d)}')
    def back(most=16): # 按住 R，直到人偶全部回到原样
        g.keyboard.down('r'); t = clock()
        while clock() - t < most:
            q = ev('__st()'); z(.1)
            if q['倒或挪'] + q['散'] + q['痕'] == 0: break
        g.keyboard.up('r'); return round(clock() - t, 1)
    def press(k): g.keyboard.down(k); z(.05); g.keyboard.up(k)
    def cast(hold=.12): g.mouse.down(); z(hold); g.mouse.up(); z(.02)
    def play():
        g.goto(f'http://127.0.0.1:{s.server_address[1]}/?{Q}'); (g.get_by_text('仍然进入').click(timeout=60000) if SOFT else None); g.wait_for_function('window.__game&&window.__game.ready', timeout=1500000 if SOFT else 300000); P('载入好；人偶的请求', sum('mannequin' in u for u in reqs), '全部请求', len(reqs)); only = os.environ.get('ONLY') or 'p123456789e'; time.sleep(1.5); snap('00_load') if 'p' in only else None; g.mouse.click(W / 2, H / 2); time.sleep(2 if SOFT else 4)
        if SOFT: ev('()=>{__game.stepMode(true);const r=__game.ctx.render;window.__rr=r.render;r.render=()=>{}}'); z(.2)
        if 'dummies=1' not in Q: shot('01_start'); P('没有人偶：__mq', ev('typeof window.__mq'), '系统', ev("Object.keys(__game.stats()).join(' ')")); return
        ev(PROBE); P('锁鼠标', ev('!!document.pointerLockElement'), st()); shot('01_start') if 'p' in only else None; fr('开局')
        # 走进人群，撞倒一个
        if 'p' in only: push()
        spells(only)
    def push():
        L = ev('__near(40,4)'); c = next((q for q in L if q[2] < .1), L[0]); P('去撞', c, '走到离它', walk(c[1], c[3], 3.2, run=True)); look(c[1], c[2] + 1, c[3]); shot('10_before'); g.keyboard.down('w'); z(.25)
        for i in range(5 if SOFT else 8): z(.2 if SOFT else .12); shot(f'11_push{i}')
        g.keyboard.up('w'); z(1.2); shot('12_down'); P('撞完', st()); fr('走、撞'); P('倒回用了', back(8), '秒', st()); shot('13_back')
    def spells(only): # 找个能看见一堆人的地方
        if only == 'p': return
        k = ev('__crowd(8,45)'); P('人堆', k, '走到离它', walk(k[0], k[2], 11, run=True)); z(.5); k = ev('__crowd(8,16)') or k; P('对准', k)
        for i, n in enumerate(['blast', 'quake', 'gravity', 'lightning', 'wind', 'frost', 'firestorm', 'shatter', 'meteor'], 1):
            if str(i) not in only: continue
            look(k[0], k[1] + .5, k[2]); press(str(i)); z(.3); fr('空'); shot(f'2{i}_{n}_0'); g.mouse.down(); z(HOLD.get(n, .12))
            if n in ('gravity', 'wind', 'firestorm'): shot(f'2{i}_{n}_1')
            g.mouse.up(); z(.02)
            for j, w in enumerate((.35, .6, TAIL.get(n, 2.2)), 2): z(w); shot(f'2{i}_{n}_{j}')
            P(i, n, st()); fr(n)
            if n == 'frost': press('1'); z(.3); cast(); z(.5); shot('26_frost_5'); z(1.5); shot('26_frost_6'); P('冻了再炸', st()) # 冻透了再来一发爆炎
            if n != 'meteor' and not (SOFT and len(only) < 3 and i % 2 == 0): t = back(); shot(f'2{i}_{n}_9'); P('   倒回用了', t, '秒', st()); fr('倒流'); z(1)
        # 陨石以后：整整倒流五秒，松手看它接着往下走，再炸，再重置
        if 'e' not in only: return
        shot('40_r0'); g.keyboard.down('r'); z(2.5); shot('41_r1'); z(2.5); shot('42_r2'); g.keyboard.up('r'); P('倒流五秒', st()); fr('倒流五秒'); z(1.5); shot('43_go'); P('松手以后', st())
        press('1'); z(.2); cast(); z(1.5); shot('44_again'); P('再炸一发', st()); press('Backspace'); z(1.2); shot('45_reset'); P('重置', st(), ev('__game.stats().ui'))
        walk(k[0], k[2], 9, run=True); look(k[0], k[1] + .8, k[2]); shot('46_after'); fr('重置后')
    CAMS = '''()=>{ const L=__mq.link, P=new Float64Array(8), V=__views; __game.stepMode(true); const by=f=>{ for(let d=0;d<L.count;d++) if(f(L.recipe(d),L.spot(d))) return d; return -1; };
     /* 对着第 d 个人偶：离它 r 米、绕它转 a 弧度、镜头高 h、看 y 高处 */
     window.__at=(d,r,a,h,y,fov=50)=>{ L.whole(d,P); const q=L.spot(d).yaw+a; __game.cam={pos:[P[0]+Math.sin(q)*r,P[1]+h,P[2]+Math.cos(q)*r],look:[P[0],P[1]+y,P[2]],fov}; }; window.__by=by; }'''
    def stills(): # 固定机位：路口两张、伞下的脸、长椅、橱窗、换级前后、倒回前后
        q = b.new_page(viewport={'width': 1280 if SOFT else W, 'height': 720 if SOFT else H}); q.on('console', lambda c: log.append(f'[图 {c.type}] {c.text[:260]}') if c.type in ('error', 'warning') else None); q.on('pageerror', lambda e: log.append('[图 PAGEERR] ' + str(e)[:400]))
        q.goto(f'http://127.0.0.1:{s.server_address[1]}/?test=1&seed=7&q=high&{Q}'); q.wait_for_function('window.__game&&window.__game.ready', timeout=1500000 if SOFT else 300000); q.evaluate('v=>{window.__views=v}', json.load(open('views.json'))); q.evaluate(CAMS); q.add_style_tag(content='#ui{display:none!important}')
        def pic(n, js, k=14): q.evaluate('async()=>{ const d=%s; if(d===-1) return; await __game.step(%d) }' % (js, 6 if SOFT else k)); q.screenshot(path=f'{O}/s_{n}.jpg', type='jpeg', quality=92, timeout=120000)
        for v in ('crossing', 'lowwet', 'street', 'station'): pic(v, f'(__game.cam=__views.{v}||null,0)')
        for r in ('r10', 'r11', 'r18'): pic('umb_' + r, f"(d=>d<0?-1:(__at(d,1.7,.5,1.6,1.5),d))(__by(r=>r.id==='{r}'))")
        for r in ('r01', 'r08', 'r19', 'r12'): pic('near_' + r, f"(d=>d<0?-1:(__at(d,3.1,.6,1.5,.95),d))(__by(r=>r.id==='{r}'))")
        pic('seat', "(d=>d<0?-1:(__at(d,3.4,.7,1.3,.7),d))(__by((r,s)=>s.on==='bench'))"); pic('seat_side', "(d=>d<0?-1:(__at(d,2.6,1.7,.8,.6),d))(__by((r,s)=>s.on==='bench'))"); pic('window', "(d=>d<0?-1:(__at(d,4.2,.1,1.5,1.1),d))(__by((r,s)=>s.zone==='window'))"); pic('foot', "(d=>d<0?-1:(__at(d,1.1,.9,.5,.1),d))(__by(r=>r.id==='r01'))")
        for r in ('r01', 'r12', 'r09'): # 同一机位只换级：9 米处近对中，26 米处中对远
            for l, a, bb, dist, fov in (('9_近', 99, 999, 9, 22), ('9_中', 0, 999, 9, 22), ('26_中', 0, 999, 26, 8), ('26_远', 0, 0, 26, 8)): pic(f'lod_{r}_{l}', f"(d=>d<0?-1:(__mq.LOD.a={a},__mq.LOD.b={bb},__at(d,{dist},.6,1.6,.95,{fov}),d))(__by(r=>r.id==='{r}'))")
        q.evaluate('__mq.LOD.a=9,__mq.LOD.b=26')
        pic('undo_0', "(d=>(__at(d,9,.6,2.2,.8),window.__u=d,window.__t=__game.ctx.time.now,d))(__by((r,s)=>s.zone==='cross'))", 40); t0 = q.evaluate('__game.ctx.time.now')
        q.evaluate("async()=>{ const P=new Float64Array(8); __mq.link.whole(__u,P); __game.ctx.destruction.damage({shape:'sphere',pos:[P[0]+1,P[1]+.6,P[2]],radius:4.8,amount:3.3,kind:'blast',impulse:15,upBias:.5}); await __game.step(150) }"); q.screenshot(path=f'{O}/s_undo_1.jpg', type='jpeg', quality=92, timeout=120000)
        q.evaluate("async t=>{ __game.key('KeyR',true); for(let i=0;i<900&&__game.ctx.time.now>t+1/120;i++) await __game.step(1); await __game.step(1); /* 画面比倒流的指令晚一帧 */ __game.key('KeyR',false); }", t0); q.screenshot(path=f'{O}/s_undo_2.jpg', type='jpeg', quality=92, timeout=120000); P('倒回前后：时刻', t0, q.evaluate('__game.ctx.time.now'), json.dumps(q.evaluate('__mq.stats()'))); q.close()
    try:
        if not os.environ.get('NOPLAY'): play()
        g.close()
        if not os.environ.get('NOSTILL') and 'dummies=1' in Q: P('固定机位'); stills()
    except Exception as e:
        P('出错', str(e)[:600])
        try: shot('error')
        except Exception: pass
    P('控制台')
    for l, n in Counter(log).most_common(40): print('  ', n, 'x', l)
    b.close()
