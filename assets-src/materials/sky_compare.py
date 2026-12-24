#!/usr/bin/env python3
"""天空选型：下载几张 Poly Haven 纯天空 HDRI 的 2K 版，把上半球按黄昏曝光拼成一张对比图"""
import sys, os, json, urllib.request as U, numpy as np
from PIL import Image, ImageDraw
W = '/content/mat/hdri'; os.makedirs(W, exist_ok=True)
def rgbe(p):
    import cv2; return cv2.imread(p, cv2.IMREAD_UNCHANGED)[..., 2::-1].astype(np.float32)
def fetch(n, res='2k', fmt='hdr'):
    p = f'{W}/{n}_{res}.{fmt}'
    if not os.path.exists(p):
        r = U.Request(f'https://dl.polyhaven.org/file/ph-assets/HDRIs/{fmt}/{res}/{n}_{res}.{fmt}', headers={'User-Agent': 'texture-fetch/1.0'}); open(p, 'wb').write(U.urlopen(r, timeout=120).read())
    return p
if __name__ == '__main__':
    rows = []
    for n in sys.argv[2:]:
        a = rgbe(fetch(n)); h = a.shape[0]; s = a[:h // 2 + 20]; lum = s @ [.2126, .7152, .0722]; k = .18 / np.exp(np.log(lum + 1e-6).mean())
        x = s * k; x = np.clip(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0, 1) ** (1 / 2.2); im = Image.fromarray((x * 255).astype(np.uint8)).resize((1600, 415)); y, xx = np.unravel_index(lum.argmax(), lum.shape)
        ImageDraw.Draw(im).text((6, 6), f'{n} 最亮/均 {lum.max() / np.median(lum):.0f} at u={xx / a.shape[1]:.2f} el={90 - y / h * 180:.0f}', fill='red'); rows.append(im)
    o = Image.new('RGB', (1600, 420 * len(rows))); [o.paste(r, (0, i * 420)) for i, r in enumerate(rows)]; o.save(sys.argv[1], quality=88)
