"""像玩家一样玩一遍，截图并自己判断：打得开、着色器和脚本不报错、画面不黑不白、大楼真塌了也真倒回原位。
用法：python tools/ci/windows_play.py <打包目录> <输出目录> <段> [网址参数，缺省 q=high]
  play   走加载画面、点一下开始；走、左右冲刺、跳、两次翻滚；九个法术各一次；倒流、重来
  towers 三栋大楼各推倒一次再倒回，tower_a 用陨石
Windows 上缺省用 Chrome 的 D3D11 软件光栅；别的系统设 ANGLE=swiftshader。图和 result.json 在输出目录，有一条不过就以 1 退出。
画一帧要一秒多，所以中间大多数帧只算不画，每隔几帧画一次；自动曝光只在画的帧里走，大爆炸后面几张会偏暗，不是毛病。"""
import base64, functools, http.server, json, os, sys, threading, time
from playwright.sync_api import sync_playwright
D, O, SEG = sys.argv[1:4]; Q = sys.argv[4] if len(sys.argv) > 4 else 'q=high'; os.makedirs(O, exist_ok=True)
LIMIT = float(os.environ.get('LIMIT', '800')); T0 = time.time(); bad, log, out = [], [], {'段': SEG, '记录': []}
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        for k, v in (('Cross-Origin-Opener-Policy', 'same-origin'), ('Cross-Origin-Embedder-Policy', 'require-corp')): self.send_header(k, v)
        super().end_headers()
H.extensions_map.update({'.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json'})
class S(http.server.ThreadingHTTPServer):
    request_queue_size = 256
    def handle_error(self, *a): pass
s = S(('127.0.0.1', 0), functools.partial(H, directory=D)); threading.Thread(target=s.serve_forever, daemon=True).start()
# 记下每个着色器程序，过后查有没有连上
SPY = """(()=>{const P=WebGL2RenderingContext.prototype,R=window.__spy={progs:0,fail:[],err:{},list:[]},att=new WeakMap(),as=P.attachShader,link=P.linkProgram;
P.attachShader=function(p,s){(att.get(p)||att.set(p,[]).get(p)).push(s);return as.call(this,p,s)};P.linkProgram=function(p){link.call(this,p);R.list.push([this,p])};
R.check=()=>{for(const [g,p] of R.list.splice(0)){if(!g.isProgram(p))continue;R.progs++;if(!g.getProgramParameter(p,g.LINK_STATUS))R.fail.push([(g.getProgramInfoLog(p)||'').slice(0,900),(att.get(p)||[]).map(s=>[(g.getShaderInfoLog(s)||'').slice(0,900),(g.getShaderSource(s)||'').slice(0,260)])])}
const g=window.__game&&__game.ctx.render.renderer.getContext();let e,c=0;while(g&&(e=g.getError())&&c++<20)R.err[e]=(R.err[e]||0)+1;return {progs:R.progs,fail:R.fail,err:R.err,lost:!!g&&g.isContextLost()}}})()"""
KIT = r"""(()=>{const G=__game,C=G.ctx,D=C.destruction,v=__destr.view,R=C.render,draw=R.render,P=[0,0,0,0,0,0,0,0];G.stepMode(true);const W=window.__w={seen:{},cast:{}};
C.bus.on('spell',e=>{if(e.phase==='release')W.cast[e.id]=(W.cast[e.id]||0)+1});
// 走 n 帧，每 every 帧画一次；顺手记下角色做过哪些动作
W.run=async(n,every)=>{for(let i=1;i<=n;i++){R.render=i%every?()=>{}:draw;await G.step(1);const m=String(C.player.stats().move).split(' ');W.seen[m[0]+(m[0]==='走跑'?'':' '+m[1])]=1}R.render=draw};
W.where=()=>{const p=C.player.pos;return [p.x,p.y,p.z].map(x=>+x.toFixed(2))};
W.shot=async()=>{await W.run(3,1);const p=G.step(1),c=R.renderer.domElement,u=c.toDataURL('image/jpeg',.9),t=document.createElement('canvas');t.width=64;t.height=36;const x=t.getContext('2d');x.drawImage(c,0,0,64,36);await p;const d=x.getImageData(0,0,64,36).data;let a=0,b=0;for(let i=0;i<d.length;i+=4){const l=.3*d[i]+.59*d[i+1]+.11*d[i+2];a+=l;b+=l*l}a/=2304;return {u,亮:+a.toFixed(1),散:+Math.sqrt(Math.max(0,b/2304-a*a)).toFixed(1)}};
const inst=W.inst=a=>v.insts.find(i=>i&&i.name.startsWith(a));
W.at=(a,x,y,z)=>{const o=inst(a).pose,t=2*Math.atan2(o[4],o[6]);return [o[0]+x*Math.cos(t)+z*Math.sin(t),o[1]+y,o[2]-x*Math.sin(t)+z*Math.cos(t)]};
W.cam=(a,p,l,fov)=>{G.cam={pos:W.at(a,...p),look:W.at(a,...l),fov}};
W.cut=a=>{const n=inst(a),J=n.L.json;let c=0;J.pieces.forEach((p,i)=>{const k=J.protos[p.p].kind;if((k==='column'||k==='core')&&p.floor%100===0){c++;D.damage({shape:'sphere',pos:[...v.rest.subarray((n.base+i)*7,(n.base+i)*7+3)],radius:.5,amount:40,kind:'blast',impulse:2})}});return c};
// 数构件（玻璃不算，碎了本来就没有）：away 离原位一米以上或已经碎开的，off 不在原位的，nan 坏数
W.count=a=>{const n=inst(a),J=n.L.json;let all=0,away=0,off=0,nan=0,top=0;J.pieces.forEach((p,i)=>{if(J.protos[p.p].kind==='glass')return;all++;const k=n.base+i,w=v.owner[k],r=v.rest;if(w!==-1)off++;if(!D.partPose(n.id,i,P)){away++;return}if(!P.every(Number.isFinite)){nan++;return}const m=Math.hypot(P[0]-r[k*7],P[1]-r[k*7+1],P[2]-r[k*7+2]);if(m>1)away++;if(w===-1&&m>.01)off++;top=Math.max(top,P[1])});return {all,away,off,nan,top:+top.toFixed(1),active:__destr.last?.active}};
W.audit=()=>v.audit();return 1})()"""
FAR = {'eye': ([26, 1.7, 24], [0, 14, 0], 72), 'high': ([-36, 46, 30], [2, 10, 3], 56)}
def say(*a): print(f'[{time.time() - T0:.0f} 秒]', *a, flush=True); out['记录'].append(' '.join(str(x) for x in a))
def ok(name, good, info=''): say('通过' if good else '不过', name, info); good or bad.append(f'{name} {info}')
with sync_playwright() as p:
    A = os.environ.get('ANGLE', 'd3d11-warp'); X = ['--no-sandbox', '--enable-unsafe-swiftshader'] if A == 'swiftshader' else []
    b = p.chromium.launch(channel=os.environ.get('BROWSER', 'chrome'), headless=True, ignore_default_args=['--disable-gpu'], args=['--use-gl=angle', '--use-angle=' + A, '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio', '--disable-gpu-watchdog', '--autoplay-policy=no-user-gesture-required'] + X)
    g = b.new_page(viewport={'width': 640, 'height': 360}); g.add_init_script(SPY)
    g.on('console', lambda m: log.append(f'[{m.type}] {m.text[:1200]}') if m.type in ('error', 'warning') else None); g.on('pageerror', lambda e: log.append('[pageerror] ' + str(e)[:800])); g.on('response', lambda r: log.append(f'[{r.status}] {r.url}') if r.status >= 400 else None)
    ev = g.evaluate; js = lambda x: json.dumps(x)
    def run(n, every=30):  # 分小段走，超时能停得下来
        while n > 0:
            if time.time() - T0 > LIMIT: raise RuntimeError(f'{LIMIT:.0f} 秒没跑完')
            k = min(n, 30); ev(f'__w.run({k},{every})'); n -= k
    def shot(n):
        r = ev('__w.shot()'); open(f'{O}/{SEG}_{n}.jpg', 'wb').write(base64.b64decode(r['u'].split(',')[1])); ok(f'图 {n} 不黑不白', 6 < r['亮'] < 245 and r['散'] > 3, f"亮 {r['亮']} 散 {r['散']}")
    def audit(n): a = ev('__w.audit()'); ok(f'{n} 自检', not (a['bad'] or a['lost'] or a['over'] or a['book']), js(a))
    def keys(*ks, down=True):
        for k in ks: (g.keyboard.down if down else g.keyboard.up)(k)
    def back(t):  # 按住 R 倒到 t 时刻
        keys('KeyR'); n = 0
        while ev('[__game.ctx.time.now,__game.ctx.destruction.rewindDepth]') > [t, .03] and n < 1500:
            if ev('__game.ctx.destruction.rewindDepth') < .03: break
            run(6, 60); n += 6
        keys('KeyR', down=False); run(6, 6); say('倒回到', round(ev('__game.ctx.time.now'), 2), '要到', round(t, 2))
    try:
        g.goto(f'http://127.0.0.1:{s.server_address[1]}/?test=1&seed=7&{"intro=1&cold=1&" if SEG == "play" else ""}{Q}', wait_until='commit', timeout=120000)
        g.wait_for_function('window.__game&&window.__game.ready', timeout=LIMIT * 1000); say('载入好了')
        if SEG == 'play':
            g.mouse.click(320, 180); g.wait_for_timeout(2500)
            try: g.screenshot(path=f'{O}/{SEG}_open_page.jpg', type='jpeg', timeout=90000)
            except Exception as e: say('整页截图没拍成', str(e)[:100])
        ev(KIT); say('显卡', ev("(()=>{const g=__game.ctx.render.renderer.getContext();return g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)})()"))
        run(20, 10); shot('open'); audit('开局')
        if SEG == 'play':
            a = ev('__w.where()')
            for n, ks, tap, t in (('walk', ['KeyW'], '', 50), ('sprint_left', ['KeyA', 'ShiftLeft'], '', 60), ('stop', [], '', 25), ('sprint_right', ['KeyD', 'ShiftLeft'], '', 60), ('jump', ['KeyW'], 'Space', 18), ('roll_forward', ['KeyW'], 'KeyQ', 16), ('rest', [], '', 40), ('roll_left', ['KeyA'], 'KeyQ', 16)):
                keys(*ks); run(4 if tap else 1, 30)
                if tap: keys(tap); run(1); keys(tap, down=False)
                run(t, 15)
                if n not in ('stop', 'rest'): shot(n); say(n, ev('__w.where()'), ev('__game.ctx.player.stats().move'))
                keys(*ks, down=False)
                if tap: run(45, 15)
            c = ev('__w.where()'); seen = sorted(ev('__w.seen')); ok('人动了，也没掉出地图', sum((x - y) ** 2 for x, y in zip(a, c)) ** .5 > 1 and max(map(abs, c)) < 200 and c[1] > -3, f'{a} → {c} {seen}')
            ids = ['blast', 'quake', 'gravity', 'lightning', 'wind', 'frost', 'firestorm', 'shatter', 'meteor']; t = ev('__game.ctx.time.now')
            for k, n in enumerate(ids, 1):
                keys(f'Digit{k}'); run(1); keys(f'Digit{k}', down=False); run(2); now = ev('__game.ctx.spells.current'); ev("__game.mouse('left',true)"); run(6 if k in (1, 2, 4) else 45, 15); ev("__game.mouse('left',false)")
                run({9: 215}.get(k, 22), 15); shot(f'spell{k}_{n}'); now == n or bad.append(f'按 {k} 选到的是 {now}'); run(40, 20)
            cast = ev('__w.cast'); ok('九个法术都放出去了', all(cast.get(n) for n in ids), js(cast)); audit('九个法术之后')
            back(max(t, ev('__game.ctx.time.now-__game.ctx.destruction.rewindDepth'))); shot('rewind'); audit('倒流后')
            keys('Backspace'); run(1); keys('Backspace', down=False); run(20, 10); shot('reset'); audit('重来后')
        else:
            for k in ('tower_c', 'tower_b', 'tower_a'):
                a0 = ev(f'__w.count("{k}")'); ok(f'{k} 开始时完好', a0['off'] == 0 and a0['nan'] == 0, js(a0)); t = ev('__game.ctx.time.now')
                if k == 'tower_a':
                    # 站到楼前二十五米，准星压在一楼上，放陨石
                    ev(f"""(()=>{{const p=__w.at('{k}',0,0,25),q=__w.at('{k}',0,0,0);__game.cam=null;p[1]=__game.ctx.destruction.groundHeight(p[0],p[2]);__game.ctx.player.warp(p,Math.atan2(p[0]-q[0],p[2]-q[2]),.05)}})()"""); run(20, 10)
                    say('准星', ev("(()=>{const h=__game.ctx.player.aim(200);return [h.point.x,h.point.y,h.point.z].map(x=>+x.toFixed(1)).concat(h.hit?h.hit.kind:'')})()")); keys('Digit9'); run(1); keys('Digit9', down=False); run(2)
                    ev("__game.mouse('left',true)"); run(40, 20); ev("__game.mouse('left',false)"); run(100, 10); shot(f'{k}_meteor'); run(90, 15)
                else: say(k, '打断底层', ev(f'__w.cut("{k}")'), '处')
                c = lambda n: ev(f'__w.cam({js(k)},...{js(FAR[n])})')
                c('high'); run(110, 22); shot(f'{k}_fall'); run(560, 80); shot(f'{k}_down'); c('eye'); shot(f'{k}_down_eye')
                a1 = ev(f'__w.count("{k}")'); ok(f'{k} 塌了', a1['away'] > .6 * a1['all'] and a1['nan'] == 0, js(a1)); audit(f'{k} 塌完')
                back(t - .05); run(30, 15); a2 = ev(f'__w.count("{k}")'); ok(f'{k} 回到原位', a2['off'] == 0 and a2['nan'] == 0, js(a2)); c('high'); shot(f'{k}_back'); audit(f'{k} 倒回后')
    except Exception as e: bad.append('中途断了：' + str(e)[:600])
    try: r = ev('__spy.check()')
    except Exception as e: r = {'progs': 0, 'fail': [], 'err': {}, 'lost': True}; bad.append('页面没了：' + str(e)[:200])
    ok('着色器都编过', r['progs'] > 20 and not r['fail'], f"{r['progs']} 个，没编过 {len(r['fail'])}"); ok('画图不报错', not r['err'] and not r['lost'], js(r['err'])); E = [x for x in log if x.startswith(('[pageerror]', '[error]')) and 'Failed to load resource' not in x]; ok('脚本不报错', not E, ' | '.join(E)[:600])
    out.update(gl=r, log=log, bad=bad, 秒=round(time.time() - T0)); json.dump(out, open(f'{O}/result.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for x in log[:30]: print(x[:500])
    for f in r['fail'][:6]: print('没编过', json.dumps(f, ensure_ascii=False)[:1500])
    print('不过：\n  ' + '\n  '.join(bad) if bad else '通过', out['秒'], '秒', flush=True); b.close()
sys.exit(1 if bad else 0)
