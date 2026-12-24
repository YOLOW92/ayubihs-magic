"""画俯视图核对数据：python3 map.py cache 半径 输出.png"""
import sys, pickle, numpy as np
from PIL import Image, ImageDraw, ImageFont
F = pickle.load(open(sys.argv[1]+'/features.pkl', 'rb')); R = float(sys.argv[2]); W = 1600; s = W/2/R
im = Image.new('RGB', (W, W), (30, 30, 34)); d = ImageDraw.Draw(im); fnt = ImageFont.load_default(13)
P = lambda q: [((x+R)*s, (z+R)*s) for x, z in q]
fr = {}
def tris(o, c):
    T = o['tri'][:, :, [0, 2]]
    if np.abs(T).min(axis=(0, 1)).max() > R*1.2: return
    for t in T: d.polygon(P(t), fill=c)
COL = {'車道部': (70, 74, 82), '歩道部': (150, 140, 120), '車道交差部': (95, 80, 110), '島': (90, 140, 90)}
for o in F:
    if o['kind'] == 'tran3': tris(o, COL.get(o['props'].get('tran:function'), (255, 0, 0)))
seen = {o['id'] for o in F if o['kind'] == 'bldg2'}; lab = []
for o in F:
    if o['kind'] == 'bldg2' or (o['kind'] == 'bldg1' and o['id'] not in seen):
        T = o['tri']; c = T.reshape(-1, 3); m = (c.min(0)+c.max(0))/2
        if abs(m[0]) > R*1.3 or abs(m[2]) > R*1.3: continue
        h = c[:, 1].max()-c[:, 1].min(); g = int(min(230, 60+h*2)); tris(o, (g//3, g//2, g)); lab.append((m, h, o))
for o in F:
    if o['kind'] == 'brid2': tris(o, (170, 90, 60))
    if o['kind'] == 'frn3': tris(o, (255, 230, 60))
for m, h, o in lab:
    if h > 9 and abs(m[0]) < R and abs(m[2]) < R: d.text(((m[0]+R)*s-10, (m[2]+R)*s-6), f"{h:.0f}", fill=(255, 255, 255), font=fnt)
for g in range(-int(R)//20*20, int(R)+1, 20): d.line([((g+R)*s, 0), ((g+R)*s, W)], fill=(60, 60, 60) if g else (255, 0, 0)); d.line([(0, (g+R)*s), (W, (g+R)*s)], fill=(60, 60, 60) if g else (255, 0, 0)); d.text(((g+R)*s+2, 2), str(g), font=fnt); d.text((2, (g+R)*s+2), str(g), font=fnt)
im.save(sys.argv[3])
