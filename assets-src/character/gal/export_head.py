"""把头组接好身体的头（作者 Muhammed Ismayil，BlenderKit，CC0；拆件在 export_sel.py）搬进导出目录。由 export.py 按 HEAD 调用。"""
import os, numpy as np
def head_selunae(B, S, O):
    """头组已经接好身体，export_sel.py 拆成了件，这里只搬过来"""
    import shutil; [shutil.copy(S + n, O + n) for n in os.listdir(S) if n.startswith('hd_')]; return list(np.load(S + 'hd_meta.npz')['eye'])
