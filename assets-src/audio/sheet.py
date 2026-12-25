"""检查图：每个声音一格，上波形下对数频谱。python sheet.py <wav目录> <输出目录> [每页格数]"""
import sys, os, glob, numpy as np, matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from scipy.io import wavfile; from scipy.signal import stft
def draw(axw, axs, x, sr, title):
    x = x.astype(np.float32) / 32768; m = x if x.ndim == 1 else x.mean(1); n = 900; k = max(1, len(m) // n); e = m[:len(m) // k * k].reshape(-1, k); t = np.arange(len(e)) * k / sr
    axw.fill_between(t, e.min(1), e.max(1), lw=0, color='#2563a8'); axw.set_ylim(-1, 1); axw.set_xlim(0, len(m) / sr); axw.set_title(title, fontsize=7); axw.tick_params(labelsize=5, labelbottom=False)
    f, t, Z = stft(m, sr, nperseg=4096, noverlap=4096 - max(256, len(m) // 700), boundary=None, padded=len(m) < 4096); d = 20 * np.log10(np.abs(Z) + 1e-7)
    F = np.geomspace(20, 20000, 160); D = np.stack([d[np.clip(np.searchsorted(f, v), 0, len(f) - 1)] for v in F]); axs.imshow(D[::-1], aspect='auto', cmap='magma', vmin=-90, vmax=-18, extent=[0, len(m) / sr, 0, 3])
    axs.set_yticks([0, .7, 1.7, 2.7]); axs.set_yticklabels(['20', '100', '1k', '10k']); axs.tick_params(labelsize=5)
if __name__ == '__main__':
    A = sorted(glob.glob(sys.argv[1] + '/*.wav')); O = sys.argv[2]; os.makedirs(O, exist_ok=True); N = int(sys.argv[3]) if len(sys.argv) > 3 else 28
    for p in range(0, len(A), N):
        fs = A[p:p + N]; c = 7; r = (len(fs) + c - 1) // c; fig, ax = plt.subplots(r * 2, c, figsize=(c * 3, r * 2.7), squeeze=False, gridspec_kw={'height_ratios': [1, 2] * r})
        for a in ax.flat: a.axis('off')
        for i, f in enumerate(fs):
            sr, x = wavfile.read(f); a, b = ax[i // c * 2][i % c], ax[i // c * 2 + 1][i % c]; a.axis('on'); b.axis('on'); draw(a, b, x, sr, os.path.basename(f)[:-4])
        plt.tight_layout(pad=.3); plt.savefig(f'{O}/s{p // N}.jpg', dpi=90); plt.close()
