"""把 sim.py 的产物压成网页直接能传给显卡的 BC7 裸块。python3 pack.py <npz目录> <输出目录> [名字...]
产物：fire.json、v_<名>.fxz（逐帧：BC7 体积、RGBA8 速度）、c_<名>.fxz（A、B 两张带小图的 BC7，再接 RG8 运动矢量）。fxz 就是 gzip，换个后缀是怕服务器自作主张替浏览器解开。
别的几路要加序列图：npz 里给 F（[帧,高,宽,10]，和 bake.render 同一套通道）、times、aspect、loop，名字写进命令行就行，fire.json 会按名字更新，不动别人的。"""
import sys, os, json, gzip, struct, subprocess, tempfile, numpy as np
from PIL import Image
from concurrent.futures import ProcessPoolExecutor
ORG = dict(G1=(0, 0, 0), G2=(0, 0, 0), S=(0, 0, 0), A=(0, .42, 0), W=(-.27, .34, 0)); RDO = os.environ.get('RDO', '2.5'); Q = os.environ.get('Q', '2')
def bc7(img, tmp, mips=1, rdo=RDO):
    """RGBA8 图（第 0 行 = 贴图 v=0）→ 逐级的 BC7 裸块。UASTC 转 BC7 只差一点点，换来 RDO 能压小"""
    p, a, b = (os.path.join(tmp, f'{os.getpid()}.{e}') for e in ('png', 'k', 'l')); Image.fromarray(img, 'RGBA').save(p, compress_level=1)
    subprocess.run(['ktx', 'create', '--format', 'R8G8B8A8_UNORM', '--assign-tf', 'linear', '--assign-primaries', 'bt709', '--levels', str(mips), *(['--generate-mipmap', '--mipmap-filter', 'box'] if mips > 1 else []), '--encode', 'uastc', '--uastc-quality', Q, '--uastc-rdo', '--uastc-rdo-l', str(rdo), '--threads', '4', p, a], check=True, stderr=subprocess.DEVNULL)
    subprocess.run(['ktx', 'transcode', '--target', 'bc7', a, b], check=True); d = open(b, 'rb').read(); n = struct.unpack_from('<I', d, 40)[0]; out = []
    for i in range(n): o, l = struct.unpack_from('<QQ', d, 80+24*i)[:2]; out.append(d[o:o+l])
    return out
def ease(a, s=1.2):
    """噪声坐标用的重心和大小：帧与帧之间不许抖"""
    import scipy.ndimage as nd
    return nd.gaussian_filter1d(a, s, axis=0, mode='nearest')
VN = 16
def half(u):
    """速度场 24 格降到 16 格：只用来在两帧之间挪取样点，看不出差别，省三分之二"""
    import scipy.ndimage as nd
    f = nd.zoom(u.astype(np.float32), (VN/24,)*3+(1,), order=1, grid_mode=True, mode='nearest'); f[..., 3] = 0; return (f+.5).astype(np.uint8)
def frame(q):
    import scipy.ndimage as nd
    v, u, tmp = q; X, Y, Z, _ = v.shape; v = v.copy(); e = nd.maximum_filter(v[..., 0], 5) < 7; v[e] = (0, 90, 200, 0)  # 没烟的地方（着色器本来就跳过）填成一个数，好压；挨着烟的留着，免得边上插出黑圈
    u = u & 0xF8 | 4; b = bc7(np.ascontiguousarray(v.transpose(2, 1, 0, 3)).reshape(Z*Y, X, 4), tmp)[0]; assert len(b) == X*Y*Z; return b+half(u).transpose(2, 1, 0, 3).tobytes()
def vol(src, out, n, ex, tmp):
    z = np.load(f'{src}/{n}.npz'); T = z['times']; box = z['box']; V = [z[f'v{i}'] for i in range(len(T))]; com = []
    for v, b in zip(V, box):
        d = (v[..., 0]/255.)**2; w = d.sum()+1e-6; c = [float((d.sum(tuple(a for a in range(3) if a != i))*(np.arange(d.shape[i])+.5)/d.shape[i]).sum()/w)*(b[3+i]-b[i])+b[i] for i in range(3)]
        g = np.meshgrid(*[(np.arange(d.shape[i])+.5)/d.shape[i]*(b[3+i]-b[i])+b[i]-c[i] for i in range(3)], indexing='ij', sparse=True); com.append(c+[float(np.sqrt((d*(g[0]**2+g[1]**2+g[2]**2)).sum()/w))])
    com = ease(np.array(com)); G = z['glow']; raw = b''.join(ex.map(frame, [(v, u, tmp) for v, u in zip(V, z['vel'])])); f = f'v_{n}.fxz'; open(f'{out}/{f}', 'wb').write(gzip.compress(raw, 9, mtime=0))
    r = lambda a, k=4: [round(float(x), k) for x in a]
    return dict(name=n, times=r(T), dims=[list(v.shape[:3]) for v in V], box=[r(b) for b in box], com=[r(c) for c in com], glow=[[round(float(g[0]/G[:, 0].max()), 5), round(float(g[1]), 3), round(float(g[2]))] for g in G], org=list(ORG[n]), vel=VN, file=f, bytes=len(raw))
def edge(n, k): x = np.clip((np.arange(n)+.5)/(k*n), 0, 1); return x*x*(3-2*x)
def card(src, out, n, tmp):
    z = np.load(f'{src}/{n}.npz'); F = z['F'].astype(np.float32); k = int(os.environ.get('SKIP', '1')); F = F[::k]; F[..., 8:10] *= k; times = z['times'][::k]; N, H, W, _ = F.shape; cols = int(os.environ.get('COLS', '0')) or max(1, min(4096//W, int(np.ceil(np.sqrt(N*H/W))))); rows = -(-N//cols)
    win = edge(W, .08)*edge(W, .08)[::-1]*edge(H, .08)[:, None]; F[..., 6] *= win; E = np.clip(F[..., 7]*win**2, 0, 4); C2 = 14388/.62; e = E.sum((1, 2)); y = (E*(1-(np.arange(H)+.5)/H)[None, :, None]).sum((1, 2))/np.maximum(e, 1e-6); km = (E*E).sum((1, 2))/np.maximum(e, 1e-6); hot = e.max() > 50
    if hot:  # 带火的：烟只是陪衬，六向受光抹平了再压，能小三分之一；火舌的边和不透明度不动
        import scipy.ndimage as nd
        for c in range(6): F[..., c] = nd.gaussian_filter(F[..., c], (0, 7, 7))
        F[..., 7] = np.where(E < 2e-3, 0, F[..., 7]); E = np.where(E < 2e-3, 0, E)
    F[..., 7] = np.clip((np.log2(np.maximum(E, 2**-12.))+12)/14, 0, 1); F[..., :6] = np.sqrt(np.clip(F[..., :6], 0, 1)); F[..., 6] = np.clip(F[..., 6], 0, 1); mv = F[..., 8:10]; m = np.maximum(np.percentile(np.abs(mv[F[..., 6] > .05]), 99.7, axis=0), 1e-4); s = 8; mw, mh = W//s*cols, H//s*rows
    A = np.zeros((rows*H, cols*W, 4), np.uint8); B = A.copy(); M = np.full((mh, mw, 2), 128, np.uint8)
    for i in range(N):  # 上下翻过来存：贴图 v=0 是地面，第 0 帧在左下
        r, c = divmod(i, cols); sl = np.s_[r*H:(r+1)*H, c*W:(c+1)*W]; q = np.round(F[i, ::-1]*255).astype(np.uint8); A[sl] = q[..., [0, 1, 2, 6]]; B[sl] = q[..., [3, 4, 5, 7]]; v = np.clip(mv[i, ::-1]/m, -1, 1).reshape(H//s, s, W//s, s, 2).mean((1, 3)); M[r*H//s:(r+1)*H//s, c*W//s:(c+1)*W//s] = np.round((v*.5+.5)*255)
    mips = 5; raw = b''.join(b''.join(bc7(a, tmp, mips, os.environ.get('RDOC', '2.0'))) for a in (A, B))+M.tobytes(); f = f'c_{n}.fxz'; open(f'{out}/{f}', 'wb').write(gzip.compress(raw, 9, mtime=0))
    return dict(name=n, frames=N, cols=cols, cell=[W, H], loop=bool(z['loop']), times=[round(float(t), 4) for t in times], mv=[round(float(v), 5) for v in m], aspect=float(z['aspect']), glow=[[round(float(a/max(e.max(), 1e-6)), 4) if hot else 0, round(float(b), 3), round(float(1/(1/2200-np.log(max(c, 1e-6))/C2))) if hot else 0] for a, b, c in zip(e, y, km)], w=cols*W, h=rows*H, mw=mw, mh=mh, file=f, mips=mips)
if __name__ == '__main__':
    src, out = sys.argv[1:3]; names = sys.argv[3:]; os.makedirs(out, exist_ok=True); p = f'{out}/fire.json'; J = json.load(open(p)) if os.path.exists(p) else dict(vol=[], card=[])
    with tempfile.TemporaryDirectory() as tmp, ProcessPoolExecutor(int(os.environ.get('W', '5'))) as ex:
        for n in names:
            k = 'vol' if n in ORG else 'card'; m = vol(src, out, n, ex, tmp) if k == 'vol' else card(src, out, n, tmp); J[k] = [q for q in J[k] if q['name'] != n]+[m]; J[k].sort(key=lambda q: q['name']); json.dump(J, open(p, 'w'), separators=(',', ':')); print(n, k, f"{os.path.getsize(out+'/'+m['file'])/1e6:.2f} MB", flush=True)
