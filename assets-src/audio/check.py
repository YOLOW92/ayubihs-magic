"""离线检验驱动（sim 上跑）：python check.py <页面目录> <输出目录> [场景…]  渲染 wav、画图、算响度。绝不出声。"""
import sys, os, json, base64, threading, http.server, functools; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy.io import wavfile
from playwright.sync_api import sync_playwright
from dsp import lufs, SR
root, out, want = sys.argv[1], sys.argv[2], sys.argv[3:]; os.makedirs(out, exist_ok=True)
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
H.extensions_map.update({'.js': 'text/javascript', '.opus': 'audio/ogg'}); srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=root)); threading.Thread(target=srv.serve_forever, daemon=True).start()
rep = {}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--no-sandbox', '--mute-audio']); g = b.new_page(); g.on('console', lambda m: print('[页面]', m.text[:300]) if m.type in ('error', 'warning') else None); g.on('pageerror', lambda e: print('[页面错误]', e))
    g.goto(f'http://127.0.0.1:{srv.server_address[1]}/index.html'); g.wait_for_function('window.ready'); print('总线小信号增益 dB', round(g.evaluate('lab.unity()'), 2), g.evaluate('lab.perf()'))
    for n in want or g.evaluate('lab.names'):
        r = g.evaluate('n=>lab.render(n)', n); x = np.frombuffer(base64.b64decode(r['pcm']), np.int16).reshape(-1, 2); wavfile.write(f'{out}/{n}.wav', SR, x); y = x / 32768
        m, i = lufs(y); mono = y.mean(1); P = np.abs(np.fft.rfft(mono)) ** 2; f = np.fft.rfftfreq(len(mono), 1 / SR); d = np.abs(np.diff(y, axis=0)).max(1)
        # 咔哒声：二阶差分的孤立尖峰，和周围 5 毫秒的中位数比
        dd = np.abs(np.diff(mono, 2)); w = 240; q = dd[:len(dd) // w * w].reshape(-1, w); ratio = q.max(1) / (np.median(q, 1) + 2e-4); ck = np.nonzero(ratio > 60)[0]
        r['info'].update({'瞬时最大LUFS': round(float(m), 1), '积分LUFS': round(float(i), 1), '满幅样本': int((np.abs(x) >= 32700).sum()), '低频占比<100Hz': round(float(P[f < 100].sum() / P.sum()), 2), '疑似咔哒秒': [round(k * w / SR, 2) for k in ck[:12]]}); rep[n] = r['info']
        # 起伏：0.4 秒响度；塌落段的标准差、最响一下比前后 1 秒高多少
        h = 2400; L = np.array([lufs(y[k:k + 19200])[0] for k in range(0, len(y) - 19200, h)]); T = np.arange(len(L)) * h / SR + .2; r['info']['L'] = [round(float(v), 1) for v in L]; J = r['info'].pop('起声')
        slam = [e for e in J if e[2] == 'collapse_slam' and not e[4]]; j = lambda a, b: (T >= a) & (T < b)
        if n.startswith('real') and slam: a = 1.3; z = min(11.5, 8 if n == 'real_rew' else 11.5); r['info'].update({'塌落段标准差dB': round(float(L[j(a, z)].std()), 2), '主砸地': [[e[0], round(float(L[j(e[0], e[0] + .5)].max()), 1), '前1秒', round(float(L[j(e[0] - 1.2, e[0] - .2)].mean()), 1), '后1秒', round(float(L[j(e[0] + 1, e[0] + 1.6)].mean()), 1)] for e in slam]})
        json.dump(J, open(f'{out}/{n}.log.json', 'w'), ensure_ascii=False); c = {}
        for e in J: c[e[2] + e[4]] = c.get(e[2] + e[4], 0) + 1
        r['info']['起声次数'] = c; print(json.dumps({k: v for k, v in r['info'].items() if k != 'L'}, ensure_ascii=False), flush=True)
    b.close()
json.dump(rep, open(f'{out}/report.json', 'w'), ensure_ascii=False, indent=1)
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from sheet import draw
for n in rep:
    sr, x = wavfile.read(f'{out}/{n}.wav'); fig, ax = plt.subplots(3, 1, figsize=(17, 9), gridspec_kw={'height_ratios': [2, 3, 1.3]}); draw(ax[0], ax[1], x, sr, f"{n}  peak {rep[n]['peak']:.2f}  int {rep[n]['积分LUFS']} LUFS  max {rep[n]['瞬时最大LUFS']}")
    y = x / 32768; h = 4800; L = [lufs(y[k:k + 19200])[0] for k in range(0, len(y) - 19200, h)]; ax[2].plot(np.arange(len(L)) * h / sr + .2, L, color='#2563a8'); ax[2].set_ylim(-60, 0); ax[2].set_xlim(0, len(y) / sr); ax[2].grid(alpha=.3); ax[2].set_ylabel('LUFS (0.4 s)', fontsize=7); ax[2].tick_params(labelsize=6)
    plt.tight_layout(pad=.4); plt.savefig(f'{out}/{n}.jpg', dpi=80); plt.close()
