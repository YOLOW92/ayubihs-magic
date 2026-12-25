#!/usr/bin/env python3
"""把每帧线程池接进一份源码：apply.py <源码目录>（里面有 src/）。先抄 core、frame 到 src/threads，再逐处改。
每处改动 = 找到一段原文、换掉；找不到或不止一处就报出来，一个字都不写。源码是超长行，git 补丁一碰就冲突，这样反而经得起别人改别处。
这份清单就是接入说明：每组前面写了为什么这么改。"""
import sys,os,re,shutil
D=sys.argv[1]; H=os.path.dirname(os.path.abspath(__file__)); S=os.path.join(D,'src/'); files={}; bad=[]
def read(p):
    if p not in files: files[p]=open(S+p).read()
    return files[p]
def sub(p,a,b):
    s=read(p); n=s.count(a)
    if n!=1: bad.append(f'{p}: 有 {n} 处「{a[:90]}」'); return
    files[p]=s.replace(a,b)
def cut(p,a,z,b):
    """从 a 开头到 z 之前整段换成 b"""
    s=read(p); i=s.find(a); j=s.find(z,i+1)
    if i<0 or j<0: bad.append(f'{p}: 找不到「{a[:60]}」到「{z[:40]}」'); return
    files[p]=s[:i]+b+s[j:]

# ---- 一、雨衣下摆：骨架算完就发，skel.update（three 头一次要传骨架时）才收。不多一帧
p='character/skirt.ts'
sub(p,"  reset() { this.warm = false; this.owe = 0; this.body.fill(0); }","""  /** 上次发给线程以后又被重置过 */ redo = false; reset() { this.warm = false; this.owe = 0; this.body.fill(0); this.redo = true; }
  /** 布的全部状态存进表、从表里取（计算线程用，见 threads/frame/cloth.ts）。别的数组每一步都重算，不用存。以后加了跨帧的状态，这里也要加 */
  save(o: { p: F32; v: F32; s: Float64Array }) { o.p.set(this.p); o.v.set(this.v); const s = o.s; s[0] = this.time; s[1] = this.loose; s[2] = this.wave; s[3] = this.quiet; s[4] = this.wf; s[5] = this.warm ? 1 : 0; s[6] = this.owe; s.set(this.body, 7); s[13] = this.lie; s[14] = this.lap[0]; s[15] = this.lap[1]; s[16] = this.kb[0]; s[17] = this.kb[1]; }
  load(o: { p: F32; v: F32; s: Float64Array }) { this.p.set(o.p); this.v.set(o.v); const s = o.s; this.time = s[0]; this.loose = s[1]; this.wave = s[2]; this.quiet = s[3]; this.wf = s[4]; this.warm = s[5] > 0; this.owe = s[6]; for (let k = 0; k < 6; k++) this.body[k] = s[7 + k]; this.lie = s[13]; this.lap[0] = s[14]; this.lap[1] = s[15]; this.kb[0] = s[16]; this.kb[1] = s[17]; }""")
p='character/react.ts'
sub(p,"  /** 每步调一次。返回这一步新到达的气浪反应","""  /** 把这一刻还在起作用的气浪和风写进布的输入表，挑法和次序跟 gust 里一样 */
  pack(I: Float64Array, blast: number, wind: number, counts: number) {
    const now = this.ctx.time.now; let n = 0, m = 0; for (const b of this.blasts) { const a = now - b.birth; if (a < 0 || a > 1.4) continue; const i = blast + n++ * 5; I[i] = b.x; I[i + 1] = b.y; I[i + 2] = b.z; I[i + 3] = b.birth; I[i + 4] = b.s; }
    for (const w of this.winds) { if (now < w.birth || now > w.end + .8) continue; const i = wind + m++ * 5; I[i] = w.pos[0]; I[i + 1] = w.pos[2]; I[i + 2] = w.birth; I[i + 3] = w.end; I[i + 4] = w.strong; } I[counts] = n; I[counts + 1] = m;
  }
  /** 每步调一次。返回这一步新到达的气浪反应""")
p='character/index.ts'
sub(p,"import { Skirt } from './skirt';","import { Skirt } from './skirt';\nimport { ClothLink } from '../threads/frame/parts';")
sub(p,"  let rig: Rig, legs","  let hem: ClothLink | null = null, model: ModelJson, rig: Rig, legs")
sub(p,"skirt = new Skirt(mj,","model = mj; skirt = new Skirt(mj,")
sub(p,"skel.update = () => { skel.boneTexture","skel.update = () => { hem?.join(); skel.boneTexture")
sub(p,"  function cloth(dt: number) {\n","  /** far：下摆发给计算线程，画的时候才收；预热、调试照旧当场算 */\n  function cloth(dt: number, far = false) {\n")
sub(p,"skirt.step(dt, pos.x, visY, pos.z, wind, heading, react.gust, B.grounded ? 0 : vel.y, Math.max(0, O.x[32]));","{ const vy = B.grounded ? 0 : vel.y, kn = Math.max(0, O.x[32]); if (far) (hem ??= new ClothLink(model, rig, skirt, mats, iHood + 2)).send(dt, pos.x, visY, pos.z, wind, heading, vy, kn, ctx.time.now, react); else hem?.join(), skirt.step(dt, pos.x, visY, pos.z, wind, heading, react.gust, vy, kn); }")
sub(p,"    skirt.write(mats, pos.x, visY, pos.z);","    if (!far) skirt.write(mats, pos.x, visY, pos.z);")
sub(p,"cloth(dt); creases(); lap('cloth');","cloth(dt, true); creases(); lap('cloth');")

# ---- 二、碎块摆放：View.pose 里只插值体、更新格子（同一帧的射线、碰撞要用），乘矩阵发给线程；main.ts 在 render 前收、传显卡。不多一帧
p='destruction/texup.ts'
sub(p,"import * as THREE from 'three';","import * as THREE from 'three';\nimport { alloc } from '../threads/frame/calc';")
sub(p,"  private on: Uint8Array; private lo = 1e9; private hi = -1; constructor(private t: THREE.DataTexture, /** 一行放几个实例 */ private per: number) { this.on = new Uint8Array(t.image.height + 1); }","  /** 哪些行脏了。计算线程也往里写，写完由 widen 告诉这边范围 */ readonly on: Uint8Array; private lo = 1e9; private hi = -1; constructor(private t: THREE.DataTexture, /** 一行放几个实例 */ readonly per: number, shared = false) { this.on = shared ? alloc(Uint8Array, t.image.height + 1) : new Uint8Array(t.image.height + 1); }\n  widen(lo: number, hi: number) { if (lo < this.lo) this.lo = lo; if (hi > this.hi) this.hi = hi; }")
p='destruction/view.ts'
sub(p,"import type { DamageQuery } from '../core/contracts';","import type { DamageQuery } from '../core/contracts';\nimport { alloc, calc } from '../threads/frame/calc';\nimport { PlaceLink } from '../threads/frame/parts';\nimport { useLanes } from '../threads/frame/views';")
sub(p,"now = new Float64Array(MAX_BODIES * 8);","now = alloc(Float64Array, MAX_BODIES * 8); private link: PlaceLink;")
sub(p,"scene.add(this.batch.opaque, this.batch.glass);\n","scene.add(this.batch.opaque, this.batch.glass);\n    this.link = new PlaceLink(this.now, alloc(Int32Array, MAX_BODIES), this.batch.opaque, this.batch.glass, () => { for (const b of this.live) this.link.mark(b); }); useLanes(this.batch.opaque, this.batch.glass); calc().before(() => this.settle());\n")
sub(p,"g('loc', Float64Array, 7);","{ const a = alloc(Float64Array, cap * 7); a.set(this.loc); this.loc = a; }")
sub(p,"  private setOwner(p: number, o: number) {\n","  /** 摆放还在线程里算着：收回来，再传给显卡。画之前一定会调；中途要动槽位、矩阵的也先调 */\n  settle() { if (!this.link.pending) return; this.link.join(); this.batch.opaque.upload(); this.batch.glass.upload(); }\n  private setOwner(p: number, o: number) { if (this.link.pending) this.settle();\n")
sub(p,"this.stamp(p); } this.paint(p); if (this.owner[p] === REST) this.drawRest(p); }","this.stamp(p); } { const w = this.owner[p]; this.of(p).follow(this.slot[p], w >= 0 ? w & ~SINGLE : -1, w >= 0 && w & SINGLE ? -1 : p); } this.paint(p); if (this.owner[p] === REST) this.drawRest(p); }")
sub(p,"  private refresh() {\n","  private refresh() { if (this.link.pending) this.settle();\n")
sub(p,"C.owner = o; const dn","C.owner = o; B.follow(C.slot, o >= 0 ? o : -1, -2); const dn")
sub(p,"this.rad[b] = r; if (L?.length) this.drawBody(b); this.hop(b); }","this.rad[b] = r; if (L?.length) { if (this.posing) this.link.mark(b); else this.drawBody(b); } this.hop(b); }")
sub(p,"  private glide(t: number) {","  /** 正在 pose 里：动过的体只记一笔，最后一起交给线程 */ private posing = false;\n  private glide(t: number) {")
sub(p,"this.a[j + k] = this.b[j + k] = this.now[j + k]; this.drawBody(b); this.hop(b); } }","this.a[j + k] = this.b[j + k] = this.now[j + k]; this.link.mark(b); this.hop(b); } }")
sub(p,"  pose(alpha: number) {\n","  pose(alpha: number) { if (this.link.pending) this.settle(); this.posing = true;\n")
sub(p,"N[j + 7] = k; this.drawBody(b); this.hop(b);","N[j + 7] = k; this.link.mark(b); this.hop(b);")
sub(p,"* alpha); this.batch.opaque.upload(); this.batch.glass.upload();\n","* alpha); this.posing = false; this.link.send(this.loc);\n")
sub(p,"    let mm = 0, lost = 0,","    this.settle(); let mm = 0, lost = 0,")
sub(p,"this.live.delete(B); this.batch.opaque.upload();","this.live.delete(B); this.settle(); this.batch.opaque.upload();")

# ---- 三、剔除和排命令：算法搬去 threads/frame/cull.ts，批次里只剩“问有没有现成的，没有就当场算”。阴影、俯视、投影灯那几趟照旧当场算
p='destruction/batch.ts'
sub(p,"import { Rows, sendRows } from './texup';","import { Rows, sendRows } from './texup';\nimport { alloc } from '../threads/frame/calc';\nimport { putSlot, type PlaceBatch } from '../threads/frame/place';\nimport { cullOne, K_, type CullOut, type CullShare } from '../threads/frame/cull';\nimport { fillEye, ready } from '../threads/frame/views';")
sub(p,"const F = new THREE.Frustum(), PV = new THREE.Matrix4(), S = new THREE.Sphere();","const S = new THREE.Sphere(), P8 = new Float64Array(8), KEY = new Float64Array(K_.N);")
sub(p,"private gs: number[] = [];","private gs = alloc(Float64Array, 4096); /** 哪个体、怎么摆，给计算线程看的 */ private body: Int32Array; private part: Int32Array; /** 数组换过几次（加载时扩容），换了要重新交给线程 */ rev = 0; /** 剔除要看的东西变过几次 */ ver = 0; private w = 0;")
sub(p,"private g0 = new Int32Array(1024); private gn = new Int32Array(1024); private far = new Int32Array(1024);","private g0 = alloc(Int32Array, 1024); private gn = alloc(Int32Array, 1024); private far = alloc(Int32Array, 1024);")
cut(p,"private many: Int32Array;","  /** 正在显示的实例数 */","/** 当场剔除时写进这一份 */ private self!: CullOut; private grouped = false; /** 在用的槽位挨着排，和每个槽位排在第几 */ private on: Int32Array; private at: Int32Array;\n")
sub(p,"this.geo = new Int32Array(max); this.vis = new Uint8Array(max); this.sph = new Float32Array(max * 4);","this.geo = alloc(Int32Array, max); this.vis = new Uint8Array(max); this.sph = alloc(Float32Array, max * 4); this.body = alloc(Int32Array, max); this.body.fill(-1); this.part = alloc(Int32Array, max); { const t = this.inner._matricesTexture; (t.image as { data: unknown }).data = alloc(Float32Array, (t.image.data as unknown as Float32Array).length); }")
sub(p,"this.on = new Int32Array(max); this.at = new Int32Array(max); this.vs = new Int32Array(max); this.vg = new Int32Array(max); this.many = new Int32Array(max);","this.on = alloc(Int32Array, max); this.at = new Int32Array(max);")
sub(p,"this.inner._indirectTexture = t; }","this.inner._indirectTexture = t; this.self = { st: this.inner._multiDrawStarts, ct: this.inner._multiDrawCounts, many: new Int32Array(max), ind: t.image.data as unknown as Uint32Array, O: new Float64Array(4) }; }")
sub(p,"this.inner._matricesTexture.image.width / 4);","this.inner._matricesTexture.image.width / 4, true);")
sub(p,"hook(r, this.inner._multiDrawCounts, this.many); }","""hook(r, this.self.ct, this.self.many); }
  /** 给一趟提前剔除的结果另开一份，三个数组和自己用的一样大 */
  spare(): CullOut { const s = this.self, o = { st: alloc(Int32Array, s.st.length), ct: alloc(Int32Array, s.ct.length), many: alloc(Int32Array, s.many.length), ind: alloc(Uint32Array, s.ind.length), O: alloc(Float64Array, 4) }; if (this.grouped) hook(this.gpu!, o.ct, o.many); return o; }
  get share(): CullShare { return { on: this.on, sph: this.sph, geo: this.geo, far: this.far, g0: this.g0, gn: this.gn }; }
  get placing(): PlaceBatch { return { on: this.on, body: this.body, part: this.part, geo: this.geo, gs: this.gs, m: this.inner._matricesTexture.image.data as unknown as Float32Array, sph: this.sph, row: this.mr.on }; }
  get perRow() { return this.mr.per; }
  /** 线程写完了矩阵：哪几行要传 */ placed(lo: number, hi: number) { this.mr.widen(lo, hi); this.ver++; }
  /** 这个槽位跟着哪个体走（-1 不跟），part 见 place.ts */ follow(s: number, body: number, part: number) { this.body[s] = body; this.part[s] = part; }
  private share_: CullShare | null = null;
  /** 第几批（0 实体 1 玻璃），剔除表里占哪几格 */ set lane(w: number) { this.w = w; }
  fill(K: Float64Array, camera: THREE.Camera) { const w = this.w, o = camera as THREE.OrthographicCamera; K[K_.SHOWN + w] = this.shown; K[K_.MIN + w] = o.isOrthographicCamera ? Math.max(this.shadowMin, (o.right - o.left) / o.zoom * 0.0028) : 0; K[K_.VER + w] = this.ver; }""")
sub(p,"const id = this.addGeometry(g); this.getBoundingSphereAt(id, S);","const id = this.addGeometry(g); this.getBoundingSphereAt(id, S); this.rev++; if (id * 4 + 4 > this.gs.length) { const a = alloc(Float64Array, this.gs.length * 2); a.set(this.gs); this.gs = a; }")
sub(p,"for (const k of ['g0', 'gn', 'far', 'num', 'pos', 'list'] as const) { const a = new Int32Array(id * 2); a.set(this[k]); this[k] = a; } this.dist = new Float32Array(id * 2); }","for (const k of ['g0', 'gn', 'far'] as const) { const a = alloc(Int32Array, id * 2); a.set(this[k]); this[k] = a; } }")
sub(p,"this.far[id] = lod ? this.put(lod) : id; return id;","this.far[id] = lod ? this.put(lod) : id; this.share_ = null; return id;")
sub(p,"this.geo[s] = geo; this.vis[s] = 1;","this.geo[s] = geo; this.vis[s] = 1; this.body[s] = -1; this.ver++;")
sub(p,"this.vis[s] = 0; this.free.push(s);","this.vis[s] = 0; this.ver++; this.free.push(s);")
cut(p,"    const x = p7[i], y = p7[i + 1]","  /** 伤痕：焦黑","    putSlot(this.inner._matricesTexture.image.data as unknown as Float32Array, this.sph, this.geo, this.gs, s, p7, i, k); this.mr.mark(s); this.ver++;\n  }\n")
s=read(p); i=s.find("    const i = this.inner, bytes = geometry.index!")
if i<0: bad.append(p+': 找不到剔除那一段')
else: files[p]=s[:i]+"""    const i = this.inner, main = !this.eye || camera === this.eye || camera.uuid === this.eye.uuid, w = this.w; fillEye(KEY, camera, main ? this.lodFar : 8, this.grouped, geometry.index!.array.BYTES_PER_ELEMENT); this.fill(KEY, camera);
    let o = ready(KEY, w); if (!o) { o = this.self; cullOne(this.share_ ??= this.share, KEY, w, o); }
    const [D, n, tri, top] = o.O; this.draws += D; this.tris += tri / 3; i._multiDrawStarts = o.st; i._multiDrawCounts = o.ct; i._multiDrawCount = D; (i._indirectTexture.image as { data: unknown }).data = o.ind; if (n) sendRows(this.gpu, i._indirectTexture, 0, Math.ceil(top / i._indirectTexture.image.width));
  }
}
"""

# ---- 四、特效面片排序：算法搬去 threads/frame/sprites.ts。求值 fx.late 不搬（里面夹着射线和生新特效）
p='fx/sprites.ts'
sub(p,"import { U, SKY, SKYVIS, LIGHTS_PARS } from '../render/shared';","import { U, SKY, SKYVIS, LIGHTS_PARS } from '../render/shared';\nimport { MAX_SPRITES, DRAWN, STRIDE, HAZE } from '../threads/frame/sprites';\nimport { alloc } from '../threads/frame/calc';\nimport { SpriteLink } from '../threads/frame/views';")
sub(p,"export const MAX_SPRITES = 900, DRAWN = 200, STRIDE = 32, HAZE = 10;","export { MAX_SPRITES, DRAWN, STRIDE, HAZE };")
sub(p,"readonly data = new Float32Array(MAX_SPRITES * STRIDE);","readonly data = alloc(Float32Array, MAX_SPRITES * STRIDE); private link = new SpriteLink(this.data); /** 求值过几轮，面片换了就对不上旧结果 */ private round = 0;")
sub(p,"  private key = new Float32Array(MAX_SPRITES); private idx = new Uint16Array(MAX_SPRITES); private buf","  private buf")
sub(p," private hz = new Float32Array(HAZE); private hzN = 0;","")
sub(p,"begin() { this.n = 0; }","begin() { this.n = 0; this.round++; }")
s=read(p); i=s.find("  /** 离镜头太近、已经淡出的那一张")
if i<0: bad.append(p+': 找不到 fog 那一段')
else: files[p]=s[:i]+"""  /** render() 开头机位一定就先发出去：主画面、倒影各一次 */
  ask(cam: THREE.Camera, budget: number, main = true) { this.link.ask(cam, this.n, budget, main, this.round); }
  /** 预算、排序、上传；每个机位（主画面、水面倒影）各来一次。budget 是"相当于几张整屏"的填充量。算法在 threads/frame/sprites.ts */
  end(cam: THREE.Camera & { projectionMatrix: THREE.Matrix4 }, budget: number, main = true) {
    const V = this.link.get(cam, this.n, budget, main, this.round), R = V.R, m = R[0], pm = cam.projectionMatrix.elements; if (main) this.h.uP.value.set(1 / pm[0], 1 / pm[5], pm[8], pm[9]);
    this.geo.instanceCount = this.drawn = m; this.coverage = R[1]; if (m) { this.buf.array = V.out; this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, m * STRIDE); this.buf.needsUpdate = true; }
    if (main) { const h = this.h; h.uTint.value.set(R[3], R[4], R[5]); h.uHn.value = R[2]; for (let k = 0, r = 6; k < R[2]; k++, r += 7) { h.uHc.value[k].set(R[r], R[r + 1], R[r + 2], R[r + 3]); h.uHs.value[k].set(R[r + 4], R[r + 5], R[r + 6], 0); } }
  }
}
"""
p='fx/index.ts'
sub(p,"    update() { E.now = ctx.time.now;","    /** render() 开头调：先把两趟的排序发给计算线程 */ presort(c: THREE.Camera, main: boolean) { if (sp.mesh.visible) sp.ask(c, main ? budget : budget * .3, main); },\n    update() { E.now = ctx.time.now;")
sub(p,"  const self: Fx = {\n    name: 'fx',","  const self: Fx & { presort(c: THREE.Camera, main: boolean): void } = {\n    name: 'fx',")

# ---- 五、灯整张重排：render 的 late 里定名单、发出去，头一次画场景前收。每盏灯的亮度照旧当场写，新亮的灯照旧当帧插进去
p='render/lights.ts'
s=read(p); hot='hot = false' in s
cut(p,"function put(l: L, i: number","/** 渲染前调用：按 now","function put(l: L, i: number, grid: Uint8Array, W: Float32Array, h: boolean"+(", hot = false" if hot else "")+") { data(l, i, h); putLight(l.pos[0], l.pos[2], l.range, l.cur, i, h, grid, W, cfg.cut, "+("cfg.burst, HOT, cfg.cap, hot" if hot else "cfg.cut, Infinity, 8, false")+"); }\n")
sub(p,"import type { Ctx, Lights, V3 } from '../core/contracts';","import type { Ctx, Lights, V3 } from '../core/contracts';\nimport { alloc } from '../threads/frame/calc';\nimport { GridLink } from '../threads/frame/parts';\nimport { G_, putLight } from '../threads/frame/lights';")
sub(p,"const base = new Uint8Array(gridData.length).fill(255), baseW = new Float32Array(weight.length),","const base = alloc(Uint8Array, gridData.length).fill(255), baseW = alloc(Float32Array, weight.length),")
sub(p,"export let gridDirty = true;","export let gridDirty = true, /** 重排交给了线程：贴花那 8 个字节没动过 */ gridKept = false;\nlet far: GridLink | null = null; /** 重排还在线程里：画场景前收回来 */ export const joinLights = () => far?.join();")
sub(p,"  let best: L | null = null, bs = 0; active = 0;\n","  joinLights(); gridKept = false; let best: L | null = null, bs = 0; active = 0;\n")
sub(p,"  if (redo) { age = 0; gridDirty = true;","""  far ??= new GridLink(base, baseW, gridData, weight, () => { gridTex.needsUpdate = true; });
  if (redo && far.on) { // 名单和每盏灯的数据当场写，往格子里插交给线程。只换每格前 8 个字节，贴花不用重排
    age = 0; gridDirty = gridKept = true; for (const l of order) l.gi = -1; order.length = 0; dyn.sort(byCur); const T = far.open(); let n = 0; for (const l of dyn) { const i = sn + order.length, h = l === best && lit; order.push(l); l.gi = i; l.gx = l.pos[0]; l.gz = l.pos[2]; l.gk = l.cur; if (i >= MAXL) continue; data(l, i, h); const o = n++ * 6; T.L[o] = l.pos[0]; T.L[o + 1] = l.pos[2]; T.L[o + 2] = l.range; T.L[o + 3] = l.cur; T.L[o + 4] = i; T.L[o + 5] = h ? 1 : 0; }
    T.I[G_.N] = n; T.I[G_.CUT] = cfg.cut; """+("T.I[G_.BURST] = cfg.burst; T.I[G_.HOT] = HOT; T.I[G_.CAP] = cfg.cap; T.I[G_.FLASH] = 1;" if hot else "T.I[G_.BURST] = cfg.cut; T.I[G_.HOT] = Infinity; T.I[G_.CAP] = 8; T.I[G_.FLASH] = 0;")+""" far.send();
  } else if (redo) { age = 0; gridDirty = true;""")

# ---- 六、画面这一侧的时机：late 里排灯；render() 一开头机位已定，倒影、主镜头的剔除和面片排序先发出去；画场景前收灯
p='render/index.ts'
sub(p,"import { buildLights,","import { buildLights, joinLights, gridKept,")
sub(p,"if (!gridDirty && !decalDirty && live === decalNow) return;","if ((!gridDirty || gridKept && fr % 30) && !decalDirty && live === decalNow) return;")
sub(p,"if (!gridDirty) for (let i = 0; i < gridData.length; i += 16)","if (!gridDirty || gridKept) for (let i = 0; i < gridData.length; i += 16)")
sub(p,"import { dropTargets, fitTarget } from './pool';","import { dropTargets, fitTarget } from './pool';\nimport { askCull } from '../threads/frame/views';")
sub(p,"  function renderReflection() {\n    s1.copy","  let planned = false; const vmWas = new THREE.Matrix4();\n  /** 倒影的机位。render() 开头先算一次发给剔除线程，真画的时候再算一次，数一样才用 */\n  function aimReflection(draw: boolean) {\n    s1.copy")
sub(p,"    U.uReflMat.value.set(","    if (draw) U.uReflMat.value.set(")
sub(p,"p[14] = clip.w;\n    U.tRefl.value = null;","p[14] = clip.w;\n  }\n  function renderReflection() {\n    aimReflection(true); U.tRefl.value = null;")
sub(p,"      camera.updateMatrixWorld(); scene.updateMatrixWorld();","""      camera.updateMatrixWorld(); { // 抖动只看帧号，提前就能算；猜错了只是白算一趟，取的时候会逐个数核对
        const P = camera.projectionMatrix.elements, s = ctx.fx as unknown as { presort?(c: THREE.Camera, main: boolean): void }, ji = fresh % 16 + 1, far = reset > 0 || camera.position.distanceTo(lastPos) > 4 || Math.abs(camera.fov - lastFov) > 6; if (warmN !== 0 && Q.reflections && camera.position.y > .15 && (fresh % (2 + (Q.lite ?? 0)) === 1 || far)) { vmWas.copy(vcam.matrix); aimReflection(false); askCull(1, vcam); s.presort?.(vcam, false); vcam.matrix.copy(vmWas); /* lookAt 用的是上一次的位置，还原了第二次才算得一样 */ }
        P[8] = -2 * (jv(ji, 2) - .5) / size.x; P[9] = -2 * (jv(ji, 3) - .5) / size.y; askCull(0, camera); s.presort?.(camera, true); P[8] = P[9] = 0; }
      scene.updateMatrixWorld();""")
sub(p,"buildLights(now, camera.position); buildDecals(now);","if (!planned) buildLights(now, camera.position); planned = false; buildDecals(now);")
sub(p,"camera.updateProjectionMatrix(); } } },\n    render() {","camera.updateProjectionMatrix(); } } buildLights(ctx.time.now, camera.position); planned = true; /* 机位定了就排灯，画之前还有一小段，够线程算 */ },\n    render() {")
sub(p,"--envWait === 0) {","--envWait === 0) { joinLights();")
sub(p,"every = 2 + (Q.lite ?? 0), turn","every = (joinLights(), 2 + (Q.lite ?? 0)), turn")
p='main.ts'
sub(p,"import { createClear } from './ui/clear';","import { createClear } from './ui/clear';\nimport { calc } from './threads/frame/calc';")
sub(p,"ctx.render.render();","calc().join(); ctx.render.render();")
sub(p,"o[s.name] = s.stats();","o[s.name] = s.stats(); o.calc = calc().stats();")

if bad: print('对不上，什么都没改：\n  '+'\n  '.join(bad)); sys.exit(1)
for q,s in files.items(): open(S+q,'w').write(s)
T=S+'threads'; shutil.rmtree(T,ignore_errors=True); os.makedirs(T+'/core'); os.makedirs(T+'/frame')
for d,k in (('core',os.path.join(H,'../core')),('frame',H)):
    for f in os.listdir(k):
        if f.endswith('.ts') and f!='test.ts': shutil.copy(os.path.join(k,f),f'{T}/{d}/{f}')
print(f'改了 {len(files)} 个文件，加了 src/threads')
