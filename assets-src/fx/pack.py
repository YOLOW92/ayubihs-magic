"""把各特效的逐帧浮点图拼成图集数组并压缩。用法：python3 pack.py <npz目录> <输出目录>
输出 a.ktx2（右左上+不透明度）、b.ktx2（下后前+自发光）、mv.png（运动矢量，各层竖着排）、atlas.json"""
import sys, os, json, subprocess, numpy as np
from PIL import Image
from concurrent.futures import ProcessPoolExecutor
ORDER = ['fireA', 'fireB', 'dustUpA', 'dustUpB', 'surge', 'column', 'fire', 'firenado', 'tornado', 'steam']; C, G = 256, 8; src, out = sys.argv[1], sys.argv[2]
def border(n, k): x = np.clip((np.arange(n)+.5)/(k*n), 0, 1); return x*x*(3-2*x)
WX = border(C, .10)*border(C, .10)[::-1]; WY = border(C, .09)  # 图像第 0 行是顶：只收顶和两侧，底边贴地不收
def one(name):
    z = np.load(f'{src}/{name}.npz'); F = z['F'].astype(np.float32); n = len(F); wy = border(C, .30) if name in ('firenado', 'tornado') else border(C, .18) if name == 'column' else WY; win = (wy[:, None]*WX[None])[None]
    F[..., 6] *= win; E = np.clip(F[..., 7]*win**2, 0, 2); F[..., 7] = np.clip((np.log2(np.maximum(E, 2**-12.))+12)/13, 0, 1)
    F[..., :6] = np.sqrt(np.clip(F[..., :6], 0, 1)); F[..., 6] = np.clip(F[..., 6], 0, 1); mv = F[..., 8:10]; m = np.maximum(np.percentile(np.abs(mv[F[..., 6] > .05]), 99.7, axis=0), 1e-4); rects = []
    A = np.zeros((G*C, G*C, 4), np.uint8); B = A.copy(); M = np.full((G*64, G*64, 2), 128, np.uint8)
    for i in range(n):
        r, c = divmod(i, G); s = np.s_[r*C:(r+1)*C, c*C:(c+1)*C]; q = np.round(F[i]*255).astype(np.uint8); A[s] = q[..., [0, 1, 2, 6]]; B[s] = q[..., [3, 4, 5, 7]]
        v = np.clip(mv[i]/m, -1, 1).reshape(64, 4, 64, 4, 2).mean((1, 3)); M[r*64:(r+1)*64, c*64:(c+1)*64] = np.round((v*.5+.5)*255)
        on = (F[i, ..., 6] > .012) | (F[i, ..., 7] > .06); ys, xs = np.where(on)
        if len(ys) < 4: rects.append([.4, 0, .6, .2]); continue
        k = 5; rects.append([round(float(v), 4) for v in (max(0, xs.min()-k)/C, max(0, C-1-ys.max()-k)/C, min(C, xs.max()+1+k)/C, min(C, C-ys.min()+k)/C)])
    Image.fromarray(A, 'RGBA').save(f'{out}/_a_{name}.png', compress_level=1); Image.fromarray(B, 'RGBA').save(f'{out}/_b_{name}.png', compress_level=1)
    return dict(name=name, frames=n, loop=bool(z['loop']), aspect=float(z['aspect']), times=[round(float(t), 4) for t in z['times']], mv=[round(float(v), 5) for v in m], rects=rects), M
if __name__ == '__main__':
    os.makedirs(out, exist_ok=True); names = [n for n in ORDER if os.path.exists(f'{src}/{n}.npz')]
    with ProcessPoolExecutor(5) as p: r = list(p.map(one, names))
    Image.fromarray(np.concatenate([np.pad(m, ((0, 0), (0, 0), (0, 1))) for _, m in r], 0), 'RGB').save(f'{out}/mv.png', optimize=True); json.dump({'cell': C, 'grid': G, 'layers': [m for m, _ in r]}, open(f'{out}/atlas.json', 'w'), separators=(',', ':'))
    L = os.environ.get('RDO', '1.5'); q = os.environ.get('Q', '2')
    ps = [subprocess.Popen(['ktx', 'create', '--format', 'R8G8B8A8_UNORM', '--assign-tf', 'linear', '--assign-primaries', 'bt709', '--layers', str(len(names)), '--levels', '6', '--generate-mipmap', '--mipmap-filter', 'box', '--encode', 'uastc', '--uastc-quality', q, *(['--uastc-rdo', '--uastc-rdo-l', L] if L != '0' else []), '--zstd', os.environ.get('ZSTD', '20'), '--threads', '6', *[f'{out}/_{t}_{n}.png' for n in names], f'{out}/{t}.ktx2']) for t in 'ab']
    assert all(p.wait() == 0 for p in ps); [os.remove(f'{out}/_{t}_{n}.png') for t in 'ab' for n in names]; print({f: os.path.getsize(f'{out}/{f}') for f in os.listdir(out)})
