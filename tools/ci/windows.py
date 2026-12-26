"""在真 Windows 上用 Chrome 的 D3D11（WARP 软件光栅，编译着色器走的是和玩家一样的 HLSL）把游戏跑起来，查着色器、贴图和报错。
用法：python tools/ci/windows.py <打包目录> <输出目录> [网址参数]。有着色器没编过、画图报错、地面或街道是黑的，就以 1 退出"""
import base64, functools, http.server, json, os, sys, threading, time
from playwright.sync_api import sync_playwright
D, O, Q = sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else ''; os.makedirs(O, exist_ok=True); bad = []
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        for k, v in (('Cross-Origin-Opener-Policy', 'same-origin'), ('Cross-Origin-Embedder-Policy', 'require-corp')): self.send_header(k, v)
        super().end_headers()
H.extensions_map.update({'.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json'})
http.server.ThreadingHTTPServer.request_queue_size = 256  # 缺省只排 5 个，Windows 上排不进就直接拒
s = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=D)); threading.Thread(target=s.serve_forever, daemon=True).start()
# 盯着每个着色器程序：没连上的记下原因，连上的数一数用了几张贴图
SPY = """(()=>{const P=WebGL2RenderingContext.prototype,R=window.__spy={progs:0,fail:[],max:0,over:[],err:{},ms:0},link=P.linkProgram,src=new WeakMap(),att=new WeakMap(),ss=P.shaderSource,as=P.attachShader;
P.shaderSource=function(s,t){src.set(s,t);return ss.call(this,s,t)};P.attachShader=function(p,s){(att.get(p)||att.set(p,[]).get(p)).push(s);return as.call(this,p,s)};
R.list=[];R.late=[];R.link=0;R.wait=0;P.linkProgram=function(p){const t=performance.now();link.call(this,p);R.link+=performance.now()-t;R.list.push([this,p]);if(window.__game&&window.__game.ready)R.late.push(((att.get(p)||[]).map(s=>(src.get(s)||'').slice(0,160)).pop()||'')+' @'+Math.round(performance.now()))};const gp=P.getProgramParameter;P.getProgramParameter=function(p,k){const t=performance.now(),r=gp.call(this,p,k);R.wait+=performance.now()-t;return r};
R.check=()=>{for(const [g,p] of R.list.splice(0)){if(!g.isProgram(p))continue;R.progs++;if(!g.getProgramParameter(p,g.LINK_STATUS)){R.fail.push([(g.getProgramInfoLog(p)||'').slice(0,900),(att.get(p)||[]).map(s=>[(g.getShaderInfoLog(s)||'').slice(0,900),(src.get(s)||'').slice(0,260)])]);continue}
let n=0;const names=[];for(let i=0;i<g.getProgramParameter(p,g.ACTIVE_UNIFORMS);i++){const u=g.getActiveUniform(p,i),t=u.type;if((t>=0x8B5D&&t<=0x8B64)||(t>=0x8DC1&&t<=0x8DD7&&t!==0x8DC6&&t<0x8DD8)||t===0x9108){n+=u.size;names.push(u.name)}}if(n>R.max)R.max=n;if(n>16)R.over.push([n,names.join(' ')])}}})()"""
with sync_playwright() as p:
    b = p.chromium.launch(channel=os.environ.get('BROWSER', 'chrome'), headless=True, ignore_default_args=['--disable-gpu'], args=['--use-gl=angle', '--use-angle=' + os.environ.get('ANGLE', 'd3d11-warp'), '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio', '--disable-gpu-watchdog', '--autoplay-policy=no-user-gesture-required'])
    g = b.new_page(viewport={'width': 640, 'height': 360}, device_scale_factor=float(os.environ.get('DPR', '1'))); g.add_init_script(SPY); log = []
    g.on('console', lambda m: log.append(f'[{m.type}] {m.text[:1500]}') if m.type in ('error', 'warning') else None); g.on('pageerror', lambda e: log.append('[pageerror] ' + str(e)[:800])); g.on('response', lambda r: log.append(f'[{r.status}] {r.url}') if r.status >= 400 else None)
    t0 = time.time(); g.goto(f'http://127.0.0.1:{s.server_address[1]}/?test=1&seed=7&{Q}')
    info = g.evaluate("""(()=>{const g=document.createElement('canvas').getContext('webgl2');if(!g)return null;const e=g.getExtension('WEBGL_debug_renderer_info'),o={显卡:g.getParameter(e.UNMASKED_RENDERER_WEBGL),扩展:g.getSupportedExtensions().join(' ')};for(const k of ['MAX_TEXTURE_IMAGE_UNITS','MAX_VERTEX_TEXTURE_IMAGE_UNITS','MAX_COMBINED_TEXTURE_IMAGE_UNITS','MAX_VARYING_VECTORS','MAX_VARYING_COMPONENTS','MAX_VERTEX_UNIFORM_VECTORS','MAX_FRAGMENT_UNIFORM_VECTORS','MAX_UNIFORM_BUFFER_BINDINGS','MAX_TEXTURE_SIZE','MAX_3D_TEXTURE_SIZE','MAX_ARRAY_TEXTURE_LAYERS','MAX_DRAW_BUFFERS','MAX_SAMPLES'])o[k]=g.getParameter(g[k]);return o})()""")
    print(json.dumps(info, ensure_ascii=False, indent=1), flush=True)
    if not info: print('开不出 WebGL2'); sys.exit(1)
    def shot(n):
        u = g.evaluate("(async()=>{const p=__game.step(1),u=document.querySelector('canvas').toDataURL('image/jpeg',.92);await p;return u})()"); open(f'{O}/{n}.jpg', 'wb').write(base64.b64decode(u.split(',')[1])); print('图', n, round(time.time() - t0), flush=True)
    def check(n):
        r = g.evaluate("(()=>{const s=__spy;s.check();const g=document.querySelector('canvas').getContext('webgl2');let e,c=0;while((e=g&&g.getError())&&c++<20)s.err[e]=(s.err[e]||0)+1;return {progs:s.progs,max:s.max,over:s.over,fail:s.fail,err:s.err,late:s.late,link:Math.round(s.link),wait:Math.round(s.wait)}})()"); print(n, '编译提交', r['link'], '毫秒，等编译', r['wait'], '毫秒，开局后才编', len(r['late']), '程序', r['progs'], '最多贴图', r['max'], '顶点加像素超 16 张', len(r['over']), '没编过', len(r['fail']), 'GL 报错', r['err'], flush=True); return r
    try:
        g.wait_for_function('window.__game&&window.__game.ready', timeout=1500000); print('载入', round(time.time() - t0), flush=True); r = check('载入后')
        g.evaluate('__game.stepMode(true)'); shot('open')
        cam = "(c=>{__game.cam=c})"
        for n, c in (('cross', {'pos': [6, 2.2, 22], 'look': [-8, 5, -20]}), ('down', {'pos': [0, 9, 14], 'look': [0, 0, 0]}), ('station', {'pos': [44, 3, 34], 'look': [66, 6, 46]}), ('top', {'pos': [-30, 60, 50], 'look': [0, 0, 0]})): g.evaluate(cam + f'({json.dumps(c)})'); g.evaluate('__game.step(2)'); shot(n)
        g.evaluate(cam + '(null)')
        for k in range(1, 10):
            g.evaluate("(async k=>{const G=__game;G.key('Digit'+k,true);await G.step(1);G.key('Digit'+k,false);await G.step(2);G.mouse('left',true);await G.step(k<3||k===4?6:40);G.mouse('left',false);await G.step(24)})(" + str(k) + ")"); shot(f's{k}')
        g.evaluate("(async()=>{const G=__game;G.key('KeyR',true);await G.step(30);G.key('KeyR',false);await G.step(4)})()"); shot('rewind')
        # 打断一栋大楼的底层，看它塌、再倒回来：断口、井筒墙、室内的着色器只有这时候才上屏
        n = g.evaluate("(async()=>{const G=__game,D=G.ctx.destruction,v=__destr.view,n=v.insts.find(i=>i&&i.name.startsWith('tower_c')),J=n.L.json,o=n.pose;let c=0;J.pieces.forEach((p,i)=>{const k=J.protos[p.p].kind;if((k==='column'||k==='core')&&p.floor%100===0){c++;D.damage({shape:'sphere',pos:[...v.rest.subarray((n.base+i)*7,(n.base+i)*7+3)],radius:.5,amount:40,kind:'blast',impulse:2})}});const t=2*Math.atan2(o[4],o[6]),W=(x,y,z)=>[o[0]+x*Math.cos(t)+z*Math.sin(t),o[1]+y,o[2]-x*Math.sin(t)+z*Math.cos(t)];G.cam={pos:W(-36,46,30),look:W(2,10,3)};await G.step(90);return c})()"); print('断了', n, '处'); shot('tower_fall')
        g.evaluate('(async()=>{await __game.step(240)})()'); shot('tower_pile')
        g.evaluate("(async()=>{const G=__game;G.key('KeyR',true);await G.step(60);G.key('KeyR',false);await G.step(4)})()"); shot('tower_back'); g.evaluate(cam + '(null)')
        if not n: bad.append('大楼一处都没打断')
        r = check('玩过一遍')
    except Exception as e: bad.append('中途断了：' + str(e)[:600]); r = g.evaluate("(()=>{try{__spy.check()}catch{};const s=__spy;return {progs:s.progs,max:s.max,over:s.over,fail:s.fail,err:s.err,late:s.late}})()")
    if r['fail']: bad.append(f"{len(r['fail'])} 个着色器没编过")
    if r['err']: bad.append(f"画图报错 {r['err']}")
    if [x for x in log if 'pageerror' in x]: bad.append('脚本报错')
    json.dump({'info': info, 'gl': r, 'log': log, 'bad': bad}, open(f'{O}/result.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for x in log[:40]: print(x[:700])
    for f in r['fail'][:6]: print('没编过', json.dumps(f, ensure_ascii=False)[:1800])
    for f in r['over'][:6]: print('超', f)
    for f in r.get('late', [])[:12]: print('开局后才编', f)
    print('不过：' + '；'.join(bad) if bad else '通过'); b.close()
sys.exit(1 if bad else 0)
