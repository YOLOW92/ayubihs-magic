"""把楼层破坏（src/destruction/ruin）接进破坏模块的几处小改。破坏方向认可后照这个改正式的；在那之前只对临时副本用（try.sh）。
python3 hook.py <src/destruction 目录>。已经改过的不重复改。不带 fx2=1 时每一处都等于没改。"""
import sys, os
D = sys.argv[1]; done = []
def edit(f, tag, *subs):
    p = os.path.join(D, f); s = open(p).read()
    if tag in s: return
    for a, b in subs: assert s.count(a) == 1, f'{f} 里找不到或不止一处：{a[:90]}'; s = s.replace(a, b)
    open(p, 'w').write(s); done.append(f)
# 一、断口网格（load.ts）：读完一栋楼，把同名碎块换掉；碎块也有远处版
edit('asset.ts', './ruin/load', ("import { testBuilding, testCar } from './testAsset';", "import { testBuilding, testCar } from './testAsset';\nimport { swap } from './ruin/load';\nimport { bitsAsset, isBits } from './ruin/bits';"),
     ("name === 'testcar' ? testCar() : null;", "name === 'testcar' ? testCar() : isBits(name) ? await bitsAsset() : null;"),
     ("  return { json: asset, def: toDef(asset, geo), geo };\n}\n\n/** 统一顶点格式", "  await swap(asset.name, geo); return { json: asset, def: toDef(asset, geo), geo };\n}\n\n/** 统一顶点格式"))
# 二、断茬、磨损、主线程总口
edit('view.ts', './ruin/load',
     ("import { drivePos, type Drive } from './drive';", "import { drivePos, type Drive } from './drive';\nimport { low, on as ruinOn } from './ruin/load';"),
     # 新断口顶点多，缓冲一次开够，免得加载到一半整块搬家
     ("full ? 5800000 : 700000, full ? 9200000 : 1200000", "(full ? 5800000 : 700000) + (ruinOn ? 700000 : 0), (full ? 9200000 : 1200000) + (ruinOn ? 1700000 : 0)"),
     ("json.protos[n].chunks.map(c => id(c.mesh, isGlass[k]))", "json.protos[n].chunks.map(c => id(c.mesh, isGlass[k], low(geo, c.mesh)))"),
     # 每件的磨损：画裂纹、掉皮、露筋。没有坑的件把第四个纹素的 w 写成负的磨损；碎块跟着原来那件
     ("  private dents = new Map<number, Float32Array>();", "  /** 每件的磨损 0..1（fx2 才有值，见 ruin/glsl.ts） */ wear = new Float32Array(0); /** 每帧摆好位置之后、上传之前再加点东西（ruin/） */ extra: (() => void) | null = null;\n  setWear(p: number, v: number) { const was = this.hurt(p); this.wear[p] = v; const c = this.cell[p]; if (c >= 0 && was !== this.hurt(p)) this.dirtyCells.add(c); this.stamp(p); }\n  /** 换一种形状画，-1 是换回原来的 */ private geo0 = new Map<number, number>(); regeo(p: number, g: number) { const o = this.geo0.get(p); if (g < 0) { if (o === undefined) return; g = o; this.geo0.delete(p); } else if (o === undefined) this.geo0.set(p, this.geo[p]); if (this.geo[p] === g) return; this.geo[p] = g; if (this.slot[p] >= 0) { this.showPart(p, false); this.showPart(p, true); const w = this.owner[p]; if (w >= 0) this.dirtyBodies.add(w & ~SINGLE); } }\n  private dents = new Map<number, Float32Array>();"),
     ("return D ? [D, 0, D[3]] : [this.parentOf[p] < 0 ? this.half : undefined, p * 3, 0]; }", "const h = this.parentOf[p]; return D ? [D, 0, D[3]] : [h < 0 ? this.half : undefined, p * 3, h < 0 ? -this.wear[p] : this.hits[p * 4] >= 0 && this.owner[p] === REST ? -0.6 : 0]; }"),
     ("return this.hits[i] >= 0 || S[i]", "return this.hits[i] >= 0 || this.wear[p] > 0.1 || S[i]"),
     ("g('off', Float64Array); this.off.fill(1e9, n0); }", "g('off', Float64Array); g('wear', Float32Array); this.off.fill(1e9, n0); }"),
     ("this.scar.fill(0); this.hits.fill(-1); this.off.fill(1e9);", "this.scar.fill(0); this.wear.fill(0); this.hits.fill(-1); this.off.fill(1e9);"),
     ("this.tremble(this.tA + (this.tB - this.tA) * alpha); this.batch.opaque.upload();", "this.tremble(this.tA + (this.tB - this.tA) * alpha); this.extra?.(); this.batch.opaque.upload();"))
edit('skin.ts', './ruin/glsl', ("import * as THREE from 'three';", "import * as THREE from 'three';\nimport { RUIN, VERT as RUINV, vmain } from './ruin/glsl';\nimport { on as ruinOn } from './ruin/load';"),
     (".replace(M0, WRECK + M0)", ".replace(M0, (ruinOn ? RUIN : WRECK) + M0)"), ("let v = sh.vertexShader.replace(V0, 'vec4 vScar;' + VERT", "let v = sh.vertexShader.replace(V0, 'vec4 vScar;' + (ruinOn ? RUINV : '') + VERT"),
     ("vScar0=vScar;\\n${VMAIN}`", "vScar0=vScar;\\n${ruinOn ? vmain(VMAIN) : VMAIN}`"), ("customProgramCacheKey() + '-destr'", "customProgramCacheKey() + '-destr' + (ruinOn ? '-ruin' : '')"))
edit('index.ts', './ruin', ("import { View } from './view';", "import { View } from './view';\nimport { createRuin, on as ruinOn, POOL, preload, type Ruin } from './ruin';"), ("let view!: View, grit!:", "let ruin: Ruin | null = null, pooled = false, view!: View, grit!:"),
     ("log: ctx.params.has('test') });", "log: ctx.params.has('test'), ruin: ruinOn });"), ("q = new Query(view); heap", "ruin = createRuin(ctx, view); q = new Query(view); heap"),
     ("const i = view.add(L, id, pos, yaw, !!opts?.static); q.index(i);", "const i = view.add(L, id, pos, yaw, !!opts?.static); q.index(i); ruin?.add(i); if (ruin && name !== POOL && i.nP > 200 && !pooled) { pooled = true; await D.spawn(POOL, [0, 0, 0], 0, { static: true }); }"), ("view.consume(s); send(", "view.consume(s); ruin?.eat(s); send("), ("ext.clear(); view.reset();", "ext.clear(); view.reset(); ruin?.reset();"),
     ("...(err ? { error: err } : {}) };", "...(ruin?.stats() ?? {}), ...(err ? { error: err } : {}) };"))
edit('defs.ts', 'ruin?: boolean', ("/** 打印特别慢的步 */ log?: boolean }", "/** 打印特别慢的步 */ log?: boolean; /** 楼层破坏那一套（fx2=1） */ ruin?: boolean }"), ("  /** 成对：[楼号, 发抖程度] */ trem: number[];", "  /** 成对：[楼号, 发抖程度] */ trem: number[];\n  /** 成对：[块号, 磨损 0..1]，fx2 才有 */ wear?: number[]; /** 拉着断板的钢筋，每根 12 个数（ruin/sim.ts），变了才带 */ rope?: number[];"))
edit('worker.ts', 'm.ruin', ("import { mix } from './sim/state';", "import { mix } from './sim/state';\nimport { RuinSim } from './ruin/sim';"), ("sim = new Sim(RAPIER, m.maxBodies, m.seed);", "sim = new Sim(RAPIER, m.maxBodies, m.seed); if (m.ruin) sim.s.ruin = new RuinSim(sim.s);"))
# 三、磨损随快照发给画面。柱子超载的进度也算磨损：断之前先裂、掉皮、露筋
edit('sim/state.ts', 'RuinSim', ("import type { Fall } from './fall';", "import type { Fall } from './fall';\nimport type { RuinSim } from '../ruin/sim';"), ("  setWear(p: number, v: number) { this.log(J.WEAR, p, this.wear[p]); this.wear[p] = v; }", "  /** 楼层破坏那一套开没开（fx2=1） */ ruin: RuinSim | null = null; /** 等着发给画面的磨损，成对 */ wops: number[] = []; private shownWear(p: number) { return Math.max(Math.min(1, this.wear[p]), this.over[p] > 0 ? 0.25 + 0.7 * Math.min(1, this.over[p]) : 0); }\n  private wearOp(p: number) { if (this.ruin) this.wops.push(p, this.shownWear(p)); }\n  setWear(p: number, v: number) { this.log(J.WEAR, p, this.wear[p]); this.wear[p] = v; this.wearOp(p); }"),
     ("this.log(J.OVER, p, this.over[p]); this.over[p] = v; }", "const old = this.over[p]; this.log(J.OVER, p, old); this.over[p] = v; if (Math.floor(old * 16) !== Math.floor(v * 16)) this.wearOp(p); }"),
     ("case J.WEAR: this.wear[i] = old; break;", "case J.WEAR: this.wear[i] = old; this.wearOp(i); break;"), ("case J.OVER: this.over[i] = old; break;", "case J.OVER: this.over[i] = old; this.wearOp(i); break;"),
     ("for (const L of [this.dep, this.dirtyParts,", "for (const L of [this.wops, this.dep, this.dirtyParts,"), ("this.jr.clear(); this.keys.clear();", "this.jr.clear(); this.keys.clear(); this.ruin?.clear();"))
edit('sim/sim.ts', 's.wops', ("reset, trem, drv: rides(s),", "reset, trem, ...(s.ruin ? { wear: s.wops.splice(0), rope: s.ruin.out(this.rewinding) } : {}), drv: rides(s),"),
     # 四、钢筋约束：刚体同步完、解算之前
     ("if (s.drives.size) stepDrives(s, h);", "if (s.drives.size) stepDrives(s, h); s.ruin?.step();"), ("rewindFalls(s); for (const [b, o] of s.shot)", "rewindFalls(s); s.ruin?.release(); for (const [b, o] of s.shot)"),
     ("private resting(b: number) { const s = this.s, r = s.rb[b]; if (!r) return false;", "private resting(b: number) { const s = this.s, r = s.rb[b]; if (!r) return false; if (s.ruin?.hung(b)) return true;"),
     ("initStructure(s, b); s.keep(b, n); }", "initStructure(s, b); s.keep(b, n); s.ruin?.stock(); }"))
edit('sim/damage.ts', 's.ruin', ("if (b < 0) { s.setOwner(p, HIDDEN); return -1; } s.setOwner(p, b); return b;", "if (b < 0) { s.setOwner(p, HIDDEN); return -1; } s.setOwner(p, b); s.ruin?.left(p, b, from); return b;"))
# 五、碎块摔狠了再碎一次；六、柱子超载时掉渣
edit('sim/impact.ts', 's.ruin', ("  if (!s.chunkN[p] || s.t - s.born[b] < 0.05) return;", "  if (s.ruin?.shatter(p, b, dv)) return; if (!s.chunkN[p] || s.t - s.born[b] < 0.05) return;"))
edit('sim/structure.ts', 's.ruin', ("tre = Math.max(tre, 0.25 + 0.75 * Math.min(1, o));", "s.ruin?.warn(p, Math.min(1, o)); tre = Math.max(tre, 0.25 + 0.75 * Math.min(1, o));"),
     # 七、整层歪过去之前撑零点几秒
     ("      if (tip) { topple(", "      if (tip && s.ruin && !s.ruin.brink(b, st.cols, f, alive)) tre = Math.max(tre, 0.9); else if (tip) { topple("))
# 八、碎石子换形状：不再是光滑的多面体
edit('grit.ts', './ruin/bits', ("import type { View } from './view';", "import type { View } from './view';\nimport { pebble } from './ruin/bits';"), *[(f'new Pile(lump({a}', f'new Pile(pebble({i}) ?? lump({a}') for i, a in enumerate(('1, 0.5', '2, 0.42', '3, 0.6', '11, 0.5', '12, 0.34', '13, 0.62', '14, 0.24'))])
print('接上：', ' '.join(done) or '（都已经接过）')
