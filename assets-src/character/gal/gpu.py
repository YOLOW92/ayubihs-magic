"""有显卡就让 Cycles 用显卡渲（OPTIX 优先，再 CUDA），没有照旧用处理器。在设好 CYCLES 引擎之后调一次 use(sc)。"""
def use(sc):
    import bpy
    p = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA'):
        try: p.compute_device_type = kind; p.refresh_devices()
        except Exception: continue
        d = [x for x in p.devices if x.type == kind]
        if d:
            for x in p.devices: x.use = x.type == kind
            sc.cycles.device = 'GPU'; print('显卡渲', kind, d[0].name); return True
    print('处理器渲'); return False
