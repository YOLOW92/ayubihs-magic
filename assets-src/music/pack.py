#!/usr/bin/env python3
"""三首配乐切段压成 opus，给 src/audio/music.ts 用。在云机器上跑：python3 pack.py <放着 dusk/ storm/ glass/ 的目录> <输出目录>
每层切成四小节一段：浏览器一次只解一小段，主线程不会顿。每段前后多带一点（首尾相接地取），opus 起步的失真落在多带的部分里，
拼回去接得上，循环接缝也一样。"""
import sys, os, json, wave, subprocess, numpy as np
SRC, OUT = sys.argv[1], sys.argv[2]; os.makedirs(OUT, exist_ok=True); PRE, POST, SR = 4800, 960, 48000
RATE = os.environ.get('RATE', '75k')
# mode：swap 战斗整轨替换平时层，add 战斗层叠在平时层上。gain：把三首拉到差不多响。noHit：这些小节线上不放收尾一击
SONGS = [dict(name='dusk', label='黄昏', bpm=90, bars=32, mode='swap', gain=1.0, calm='calm', battle='battle_full', hit='hit', hitAt=0, noHit=[]),
         dict(name='storm', label='风暴', bpm=96, bars=32, mode='add', gain=1.2, calm='calm', battle='battle', hit='end', hitAt=.01, noHit=[12, 13, 18, 19]),
         dict(name='glass', label='玻璃', bpm=90, bars=32, mode='add', gain=1.25, calm='calm', battle='combat', hit='hit', hitAt=0, noHit=[])]
def read(p):
    w = wave.open(p); n, c, b = w.getnframes(), w.getnchannels(), w.getsampwidth(); assert w.getframerate() == SR and c == 2
    a = np.frombuffer(w.readframes(n), np.uint8).reshape(-1, b)
    if b == 3: a = (a[:, 0].astype(np.int32) << 8 | a[:, 1].astype(np.int32) << 16 | a[:, 2].astype(np.int32) << 24).astype(np.float32) / 2**31
    else: a = np.frombuffer(a.tobytes(), {2: np.int16, 4: np.int32}[b]).astype(np.float32) / 2 ** (8 * b - 1)
    return a.reshape(-1, 2)
def enc(a, f): subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'libopus', '-b:a', RATE, '-vbr', 'on', '-compression_level', '10', '-application', 'audio', '-map_metadata', '-1', f], input=a.astype('<f4').tobytes(), check=True)
def dec(f): return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-'], capture_output=True, check=True).stdout, '<f4').reshape(-1, 2)
man, total = [], 0
for s in SONGS:
    bar = round(SR * 240 / s['bpm']); L = bar * s['bars']; seg = bar * 4; n = L // seg
    for lay in ('calm', 'battle'):
        a = read(f"{SRC}/{s['name']}/{s[lay]}.wav"); assert len(a) == L, (s['name'], lay, len(a), L); out = np.zeros_like(a); kb = 0
        for k in range(n):
            f = f"{OUT}/{s['name']}_{lay}_{k}.opus"; idx = np.arange(k * seg - PRE, (k + 1) * seg + POST) % L; enc(a[idx], f); d = dec(f); assert len(d) == len(idx), (len(d), len(idx)); out[k * seg:(k + 1) * seg] = d[PRE:PRE + seg]; kb += os.path.getsize(f)
        e = out - a; db = lambda x: 10 * np.log10(np.mean(x ** 2) + 1e-20); j = np.abs(np.diff(e, axis=0)).max(1); joins = [(k * seg - 1) for k in range(1, n)]
        print(s['name'], lay, f'{kb/1024:.0f} KB 误差比信号低 {db(a)-db(e):.1f} dB 接缝处误差跳变 {j[joins].max():.4f}（整条 99.9% 分位 {np.quantile(j, .999):.4f}） 首尾 {np.abs(e[0]-e[-1]).max():.4f}'); total += kb
    h = read(f"{SRC}/{s['name']}/{s['hit']}.wav"); f = f"{OUT}/{s['name']}_hit.opus"; enc(h, f); total += os.path.getsize(f)
    man.append({**{k: s[k] for k in ('name', 'label', 'mode', 'gain', 'hitAt', 'noHit')}, 'bar': bar, 'bars': s['bars'], 'seg': seg})
json.dump({'pre': PRE, 'rate': SR, 'songs': man}, open(f'{OUT}/music.json', 'w'), ensure_ascii=False, separators=(',', ':')); print(f'共 {total/1e6:.2f} MB')
