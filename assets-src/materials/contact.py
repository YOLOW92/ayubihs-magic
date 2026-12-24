#!/usr/bin/env python3
"""选材用：按关键词拉 ambientCG / Poly Haven 缩略图拼成带名字的大图。在 sim 上跑：contact.py 出图 关键词[,关键词] ..."""
import json, glob, sys, os, io, re, subprocess, concurrent.futures as cf, urllib.request as U
from PIL import Image, ImageDraw
W = '/content/mat'; os.makedirs(W + '/thumb', exist_ok=True)
def get(u, p):
    if not os.path.exists(p):
        try: open(p, 'wb').write(U.urlopen(U.Request(u, headers={'User-Agent': 'texture-fetch/1.0'}), timeout=30).read())
        except Exception: return None
    return p
def pool():
    o = []
    for f in sorted(glob.glob(W + '/acg_*.json')):
        for a in json.load(open(f))['foundAssets']:
            i = a['assetId']; o.append(('A:' + i, ' '.join(a['tags']) + ' ' + i.lower() + ' ' + a['displayCategory'].lower(), f'https://f003.backblazeb2.com/file/ambientCG-Web/media/surface-preview/{i}/{i}_SQ_Color.jpg', a['popularityScore'], a.get('dimensionX')))
    for f, t in (('ph_tex', 'P:'), ('ph_hdri', 'H:')):
        for k, a in json.load(open(f'{W}/{f}.json')).items():
            o.append((t + k, ' '.join(a['tags'] + a['categories']) + ' ' + k, a['thumbnail_url'].replace('width=256&height=256', 'width=384&height=384'), a['download_count'] / 30000, (a.get('dimensions') or [0])[0] / 10))
    return o
def sheet(out, items, cell=int(os.environ.get('CELL',300)), cols=int(os.environ.get('COLS',6))):
    with cf.ThreadPoolExecutor(24) as ex: ps = list(ex.map(lambda a: get(a[2], f"{W}/thumb/{re.sub('[^A-Za-z0-9_]', '_', a[0])}"), items))
    rows = (len(items) + cols - 1) // cols; im = Image.new('RGB', (cols * cell, rows * (cell + 16))); d = ImageDraw.Draw(im)
    for n, (a, p) in enumerate(zip(items, ps)):
        x, y = n % cols * cell, n // cols * (cell + 16)
        try: t = Image.open(p).convert('RGB'); t.thumbnail((cell - 4, cell - 4)); im.paste(t, (x, y))
        except Exception: pass
        d.text((x + 3, y + cell), f'{a[0]} {a[4] or ""}', fill='white')
    im.save(out, quality=85); print(out, len(items))
if __name__ == '__main__':
    al = pool(); out = sys.argv[1]; n = int(os.environ.get('N', 30)); src = os.environ.get('SRC', 'AP')
    for i, q in enumerate(sys.argv[2:]):
        ws = q.split(','); m = [a for a in al if a[0][0] in src and all(any(v in a[1] for v in w.split('|')) for w in ws)]
        m.sort(key=lambda a: -a[3]); sheet(f'{out}_{i}.jpg', m[:n])
