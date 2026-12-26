// 物理核心，不依赖浏览器：Worker 里跑，node 里也能跑测试
import type RAPIER from '@dimforge/rapier3d-simd-compat';
import type { DamageQuery } from '../../core/contracts';
import { KEEP } from '../../core/history';
import { MAX_BODIES, STRIDE, type AssetDef, type Cmd, type Snap } from '../defs';
import { applyDamage, room } from './damage';
import { clearEvents, flushEvents } from './events';
import { rewindFalls, stepFalls } from './fall';
import { stepFields } from './fields';
import { clearImpacts, handleContacts, takeShots } from './impact';
import { ACTIVE, FROZEN, State, phys, tall } from './state';
import { initStructure, splitBody, stepStructure } from './structure';
import { groundBoxes, tiles } from './ground';
import { mulberry, obbExt, qrot } from './math';
import { rewindDrives, rides, setDrive, stepDrives } from '../drive';
import { carve, footOf, type SBox } from '../carve';

/** 冲击每秒往外推多少米。空气里的冲击波快；地震、冰裂沿着地面和墙传，慢得看得出一路碎过去 */ const FRONT = 130, CRACK = 42, front = (q: DamageQuery) => (q.kind === 'quake' ? CRACK : FRONT);
const FADE = 0.6, WIN = 0.3; /** 大楼的碎料最快能被顶得多快往上走，米每秒 */ const UP = 0.35;
export class Sim {
  s: State; step = 0; private cmds: Cmd[] = []; private pop: ArrayBuffer[] = []; private kb!: Int32Array; private rewinding = false; private started = 0; cost = 0; solve = 0; /** 最近一步解算花的毫秒 */ last = 0; took = 0; /** 预热量出来的活动块上限，重来时接着用 */ budget0 = 0; /** 真正算过的秒数：跟不上时会跳过一些时间，拿它除以真实时间才知道慢了多少 */ walked = 0;
  constructor(private R: typeof RAPIER, private maxBodies: number, private seed: number) { this.s = new State(R, maxBodies, seed); this.kb = new Int32Array(this.s.alive.length).fill(-1); this.flat(); }
  /** 不会动的（地面、静态盒子）：描述留着，重来时换一个新的物理世界再放一遍 */ private base: RAPIER.ColliderDesc[] = []; private boxes: RAPIER.ColliderDesc[] = [];
  private flat() { this.lay(this.R.ColliderDesc.cuboid(400, 5, 400).setTranslation(0, -5, 0).setFriction(0.85).setCollisionGroups(GROUND)); }
  private lay(d: RAPIER.ColliderDesc) { this.base.push(d); this.s.world.createCollider(d); }
  give(b: ArrayBuffer) { if (this.pop.length < 6) this.pop.push(b); }
  /** 摆放类命令立刻做，其余等下一步开头 */
  push(c: Cmd) {
    if (c.c === 'asset' || c.c === 'spawn' || c.c === 'ground' || c.c === 'static') this.place(c); else if (c.c === 'reset') this.reset(); else if (!this.rewinding || c.c === 'drive') this.cmds.push(c);
  }
  private place(c: Cmd) {
    const s = this.s, R = this.R;
    if (c.c === 'asset') s.assets[c.id] = c.def as AssetDef;
    else if (c.c === 'spawn') { { const b = s.spawn(s.assets[c.asset], c.id, c.base, c.pos, c.yaw, c.fixed), n = s.nb; initStructure(s, b); s.keep(b, n); s.ruin?.stock(); } if (footOf(s.assets[c.asset], c.pos, c.yaw)) this.staticDirty = true; }
    else if (c.c === 'static') { this.statics.push(...c.boxes); this.staticDirty = true; }
    else if (c.c === 'ground') { const L = groundBoxes(c), m = Math.max(1, Math.round(0.5 / c.step)); s.relief(L, c.x0, c.z0, m * c.step, Math.floor((c.nx - 1) / m), Math.floor((c.nz - 1) / m)); for (const G of tiles(L, g => g[0], g => g[1])) this.lay(R.ColliderDesc.compound(G.map(g => new R.Cuboid(g[2], 0.5, g[3])), G.map(g => ({ x: g[0], y: g[4] - 0.5, z: g[1] })), G.map(() => ({ x: 0, y: 0, z: 0, w: 1 }))).setFriction(0.85).setCollisionGroups(GROUND)); }
  }
  private statics: SBox[] = []; private staticDirty = false; private staticCol: RAPIER.Collider[] = [];
  /** 不可破坏的盒子：挖掉楼的占地后按 20 米一块并成复合碰撞体 */
  private buildStatics() {
    this.staticDirty = false; const s = this.s, R = this.R; for (const k of this.staticCol) s.world.removeCollider(k, false); this.staticCol.length = this.boxes.length = 0; const B0 = carve(this.statics, s.blds.filter(b => b).map(b => footOf(b.def, [b.pose[0], b.pose[1], b.pose[2]], 2 * Math.atan2(b.pose[4], b.pose[6]))).filter(f => f !== null));
    for (const B of tiles(B0, b => b.pos[0], b => b.pos[2])) this.boxes.push(R.ColliderDesc.compound(B.map(b => new R.Cuboid(b.half[0], b.half[1], b.half[2])), B.map(b => ({ x: b.pos[0], y: b.pos[1], z: b.pos[2] })), B.map(b => ({ x: 0, y: Math.sin((b.yaw ?? 0) / 2), z: 0, w: Math.cos((b.yaw ?? 0) / 2) }))).setFriction(0.8).setCollisionGroups(0x0040_ffff)); this.staticCol = this.boxes.map(d => s.world.createCollider(d));
  }
  free() { this.s.world.free(); this.s.q.free(); clearEvents(); clearImpacts(); }
  /** 测试用：给个数组就记下每一段的时刻（命令 结构 分体 同步 解算 读回 撞击 收尾） */ marks: number[] | null = null; wasReset = false;
  /** 重来：各件的状态直接写回摆好那一刻，不重摆那四百多件；物理世界换个空的，只放回地面和静态盒子（逐个删两千多个碰撞体反而慢） */
  private reset() {
    const s = this.s; this.started = s.t; this.cmds.length = 0; clearEvents(); clearImpacts(); this.waves.length = 0; s.restore(mulberry(this.seed)); for (const d of this.base) s.world.createCollider(d); this.staticCol = this.boxes.map(d => s.world.createCollider(d)); if (this.budget0) s.budget = this.budget0; this.wasReset = true; this.rewinding = false; this.kb.fill(-1); this.gone = -Infinity;
  }
  /** 历史已经淘汰到哪一刻，只增不减：倒流时不会跟着往前滑 */ private gone = -Infinity;
  get oldest() { return Math.max(this.started, this.gone, this.s.keys.lost); }
  start(t: number) { if (!this.begun) { this.begun = true; this.s.t = t; this.started = t; } } private begun = false;

  /** 往前走一步。返回花的毫秒 */
  advance(h: number) {
    const t0 = performance.now(), s = this.s, mk = this.marks; if (mk) { mk.length = 0; mk.push(t0); } s.h = h; if (this.rewinding) this.release(); if (this.staticDirty) this.buildStatics();
    s.eps = 1e-6; for (const w of this.waves) if (s.t > w.t0 && (s.t - w.t0) * front(w.q) + 3 < w.q.radius) this.wave(w); while (this.waves.length && this.waves[0].t0 < s.t - KEEP - 5) this.waves.shift(); for (const c of this.cmds) this.run(c); this.cmds.length = 0;
    for (const b of takeShots()) this.shoot(b);
    mk?.push(performance.now()); stepStructure(s); stepFalls(s); if (s.fields.size) stepFields(s, this.step);
    mk?.push(performance.now()); for (const b of s.splitQueue) splitBody(s, b); s.splitQueue.clear(); s.sweep(); s.settleDisturbed(); if (this.step % 3 === 0 || s.wokeAny) s.wokeAny = s.wakeCells();
    mk?.push(performance.now()); s.flush(); for (const b of s.act) if (s.velDirty[b]) s.pushVel(b); if (s.drives.size) stepDrives(s, h); s.ruin?.step();
    s.lv2.set(s.lv1.subarray(0, s.nb * 3)); s.av2.set(s.av1.subarray(0, s.nb * 3)); s.lv1.set(s.lv.subarray(0, s.nb * 3)); s.av1.set(s.av.subarray(0, s.nb * 3));
    s.eps = 0;
    // 出生、醒来的那一刻先记一帧：静止段在倒流里才真的静止
    if (s.extraKeys.size) { s.keys.frame(s.t); for (const b of s.extraKeys) s.keys.add(b, s.t, s.pose, b * 7, s.lv, s.av, b * 3); s.extraKeys.clear(); }
    const t1 = performance.now(); mk?.push(t1); s.world.timestep = h; this.solveStep(s.world, s.q); s.t += h; this.step++; this.walked += h; this.last = performance.now() - t1; this.solve += (this.last - this.solve) * 0.1;
    mk?.push(performance.now()); const T = s.pose, a = s.act;
    for (let n = 0; n < a.length; n++) {
      const b = a[n], r = s.rb[b]; if (!r) continue; const i = b * 7, j = b * 3, tl = !s.falling[b] && tall(s.blds[s.bbld[b]]), y0 = !tl ? 0 : s.single[b] ? T[i + 1] : (s.worldCom(b, W3), W3[1]); r.translation(X); T[i] = X.x; T[i + 1] = X.y; T[i + 2] = X.z; r.rotation(Q); T[i + 3] = Q.x; T[i + 4] = Q.y; T[i + 5] = Q.z; T[i + 6] = Q.w; r.linvel(X); s.lv[j] = X.x; s.lv[j + 1] = X.y; s.lv[j + 2] = X.z; r.angvel(X); s.av[j] = X.x; s.av[j + 1] = X.y; s.av[j + 2] = X.z;
      // 一步里凭空快了很多，是解算器在把夹住的块往外挤：压住，不然碎块会像子弹一样飞出石堆。慢下来的小块多给点阻尼，免得一直抖
      const few = s.parts[b].length === 1 || s.lump[b] === 1, u = Math.hypot(s.lv1[j], s.lv1[j + 1], s.lv1[j + 2]), sp = Math.hypot(s.lv[j], s.lv[j + 1], s.lv[j + 2]), lim = u + 1.6; if (sp > lim && few) { const k = lim / sp; for (let c = 0; c < 3; c++) s.lv[j + c] *= k; s.velDirty[b] = 1; s.touchBody(b); }
      else if (s.t > s.lively[b] && sp < 2.5 && !few && s.bmass[b] > 15000 && !s.falling[b] && !s.fields.size) { for (let c = 0; c < 3; c++) { s.lv[j + c] *= 0.97; s.av[j + c] *= 0.95; } s.velDirty[b] = 1; s.touchBody(b); } // 大块垮完以后，压碎、摩擦会很快耗掉余下的晃动
      else if (sp < 0.6 && few && !s.fields.size) { for (let c = 0; c < 3; c++) { s.lv[j + c] *= 0.93; s.av[j + c] *= 0.9; } s.velDirty[b] = 1; s.touchBody(b); }
      // 大楼的废墟里，解算器不许把东西往上顶：几百吨压下来，底下的楼梯、剪力墙会被挤得窜起六七米。爆炸、法术打飞的在解算之前就带着速度，不受管
      if (tl) { const top = Math.max(UP, s.lv1[j + 1]), y1 = s.single[b] ? T[i + 1] : (s.worldCom(b, W3), W3[1]); if (s.lv[j + 1] > top) { s.lv[j + 1] = top; s.velDirty[b] = 1; s.touchBody(b); } if (y1 > y0 + top * h) { T[i + 1] -= y1 - y0 - top * h; s.poseDirty[b] = 1; s.touchBody(b); } }
      const v = Math.hypot(s.lv[j], s.lv[j + 1], s.lv[j + 2]), w = Math.hypot(s.av[j], s.av[j + 1], s.av[j + 2]); if (v > 60 || w > 22 || !(v >= 0)) { if (!(v >= 0) || !(T[i] === T[i])) { s.kill(b); continue; } const k = Math.min(1, 60 / v), l = Math.min(1, 22 / w); for (let c = 0; c < 3; c++) { s.lv[j + c] *= k; s.av[j + c] *= l; } s.velDirty[b] = 1; s.touchBody(b); }
    }
    for (const b of s.remass) { const m = s.alive[b] && s.bst[b] === ACTIVE && s.rb[b]?.mass(); if (m) s.pmass[b] = m; } s.remass.length = 0;
    mk?.push(performance.now()); handleContacts(s); for (const b of s.splitQueue) splitBody(s, b); s.splitQueue.clear(); s.sweep(); this.settle(h);
    // 倒流关键帧：一秒约 30 次，出生、醒、停的那一刻另记
    const tick = h > 0.02 || this.step % 2 === 0; if (tick && a.length) { s.keys.frame(s.t); for (const b of a) s.keys.add(b, s.t, T, b * 7, s.lv, s.av, b * 3); for (const b of s.extraKeys) if (!s.alive[b] || s.bst[b] === FROZEN) s.keys.add(b, s.t, T, b * 7, s.lv, s.av, b * 3); }
    else if (s.extraKeys.size) { s.keys.frame(s.t); for (const b of s.extraKeys) s.keys.add(b, s.t, T, b * 7, s.lv, s.av, b * 3); }
    s.extraKeys.clear(); if (this.step % 30 === 0) { this.gone = Math.max(this.gone, s.t - KEEP); s.keys.evict(s.t - KEEP); s.jr.evict(s.t - KEEP, (k, i) => s.evicted(k, i)); s.heap.evict(s.t - KEEP); }
    mk?.push(performance.now()); flushEvents(s); const c = performance.now() - t0; this.cost += (c - this.cost) * 0.1; this.took = Math.max(this.took, c); return c;
  }
  /** 大范围的伤害按冲击波往外推，一步一圈：近处先碎，也不会一步里冒出几百个刚体卡住。圈由时刻算出，倒流后接着推 */
  private waves: { q: DamageQuery; t0: number }[] = [];
  private wave(w: { q: DamageQuery; t0: number }) { const s = this.s, v = front(w.q), r0 = w.t0 < s.t ? (s.t - w.t0) * v + 3 : 0, r1 = (s.t + s.h - w.t0) * v + 3; applyDamage(s, w.q, r0, r1); }
  /** world.step 末尾为软体把全部刚体、碰撞体的包装逐个过一遍，几千个时比不少步的解算还贵。这里没有软体，隔一阵过一遍就行 */
  private solveStep(w: RAPIER.World, q: RAPIER.EventQueue) {
    if (this.step % 24 === 0 || !w.physicsPipeline) { w.step(q); return; } w.physicsPipeline.step(w.gravity as RAPIER.Vector3, w.integrationParameters, w.islands, w.broadPhase, w.narrowPhase, w.bodies, w.colliders, w.softBodies, w.impulseJoints, w.multibodyJoints, w.ccdSolver, q);
  }
  private run(c: Cmd) {
    const s = this.s; if (c.c === 'damage') { if (c.q.radius > 7) { const w = { q: c.q, t0: s.t }; this.waves.push(w); this.wave(w); } else applyDamage(s, c.q); } else if (c.c === 'field') { if (c.f) s.fields.set(c.id, c.f); else s.fields.delete(c.id); }
    else if (c.c === 'launch') { room(s, 1); const b = s.newBody(0, false, [c.pos[0], c.pos[1], c.pos[2], 0, 0, 0, 1], 0, [c.vel[0], c.vel[1], c.vel[2], 0.6, 0.3, 0.9]); if (b < 0) return; s.shot.set(b, { radius: c.radius, density: c.density, hit: c.hit, doneAt: Infinity, ext: c.ext }); s.extOf.set(b, c.ext); s.extOps.push([c.ext, b]); s.recalc(b); }
    else if (c.c === 'drive') setDrive(s, c.id, c.o);
    else if (c.c === 'kill') { for (const [b, e] of s.extOf) if (e === c.ext && s.alive[b]) s.kill(b); }
  }
  private shoot(b: number) { const s = this.s, o = s.shot.get(b); if (!o?.hit || !s.alive[b]) return; const p = b * 7, h = o.hit; applyDamage(s, { shape: 'sphere', radius: 6, amount: 2, kind: 'blast', impulse: 14, ...h, pos: [s.pose[p], s.pose[p + 1] - o.radius * 0.5, s.pose[p + 2]] });
    // 砸进去就基本停下，不会像保龄球一样滚过整条街
    for (let c = 0; c < 3; c++) { s.lv[b * 3 + c] *= 0.3; s.av[b * 3 + c] *= 0.3; } s.velDirty[b] = 1; s.touchBody(b); s.rb[b]?.setLinearDamping(1.6); s.rb[b]?.setAngularDamping(2); }

  /** 停稳的定住，淡出完的清掉，掉出世界的清掉 */
  private settle(h: number) {
    const s = this.s; for (let n = s.act.length - 1; n >= 0; n--) {
      const b = s.act[n]; if (b === undefined) continue; const j = b * 3, i = b * 7; if (s.fade[b] < Infinity) { if (s.t - s.fade[b] >= FADE) s.kill(b); continue; } if (s.falling[b]) continue;
      const v = s.lv[j] ** 2 + s.lv[j + 1] ** 2 + s.lv[j + 2] ** 2, w = s.av[j] ** 2 + s.av[j + 1] ** 2 + s.av[j + 2] ** 2; if (s.pose[i + 1] < -3 && !s.massDirty[b]) { s.worldCom(b, W3); if (W3[1] < -3) { s.kill(b); continue; } } // 连着几件的体，位姿是整栋原点的，掉十几米是正常的，要看质心。当步刚裂下来的质心还没算（要等 flush），拿到的是整栋原点，会把半空中的好件误删，下一步再判；这里别自己 recalc，那样 flush 就不把新质量交给解算器了
      const few = s.parts[b].length === 1 || s.lump[b] === 1; if (few) { const up = this.sunk(b); if (up > 0.25) { s.pose[i + 1] += up; s.setBst(b, FROZEN); continue; } } // 陷得这么深就是被压住了，抬到地面高定住
      // 停过的体醒来又真的挪开了：压在它原来位置上的那些要醒一次。没停过的不用管，因为谁也不许停在动着的东西上
      if (s.moved[b] === 0) { const R4 = s.wakeRot, u = b * 4, dot = Math.min(1, Math.abs(R4[u] * s.pose[i + 3] + R4[u + 1] * s.pose[i + 4] + R4[u + 2] * s.pose[i + 5] + R4[u + 3] * s.pose[i + 6])), turn = 2 * Math.sqrt(1 - dot * dot) * s.rad[b]; if (Math.abs(s.pose[i] - s.wakePos[j]) + Math.abs(s.pose[i + 1] - s.wakePos[j + 1]) + Math.abs(s.pose[i + 2] - s.wakePos[j + 2]) + turn > 0.05) { s.moved[b] = 1; s.disturbed.push(...s.aabb.subarray(b * 6, b * 6 + 6)); } }
      // 看一小段时间里净挪了多少，不看瞬时速度：石堆里的块总在微微抖，按速度永远停不下来
      if ((s.still[b] += h) < WIN) { if (s.ready[b] && v < 0.4) WAIT.push(b); continue; } s.ready[b] = 0; const big = s.parts[b].length > 1 && !s.lump[b], R = s.ref, k = b * 7, dq = Math.abs(R[k + 3] * s.pose[i + 3] + R[k + 4] * s.pose[i + 4] + R[k + 5] * s.pose[i + 5] + R[k + 6] * s.pose[i + 6]), dp = Math.hypot(s.pose[i] - R[k], s.pose[i + 1] - R[k + 1], s.pose[i + 2] - R[k + 2]);
      // 大块要安静得久一点才算停；垮塌期过了就放宽，慢慢蠕动的也让它停住，否则压在下面的几百块永远跟着醒
      const done = s.t > s.lively[b], heavy = big && s.bmass[b] > 60000, busy = s.act.length > s.budget * 0.5, lp = !big ? (busy ? 0.07 : 0.045) : done ? 0.035 : 0.02, lq = !big ? (busy ? 0.999 : 0.9995) : done ? 0.9999 : 0.99997, lv = !big ? 0.35 : done ? 0.16 : 0.03, lw = !big ? 2.5 : done ? 0.04 : 0.01, /* 巴掌大的薄片夹在缝里会一直打转，过了四秒就不管它转不转 */ tiny = few && s.rad[b] < 0.1 && s.t > s.lively[b] + 4, calm = dp < lp && v < lv && (tiny || (dq > lq && w < lw)); s.quiet[b] = calm ? s.quiet[b] + WIN : 0;
      if (calm && s.quiet[b] >= (heavy ? 0.85 : 0)) { s.ready[b] = 1; WAIT.push(b); } s.still[b] = 0; for (let c = 0; c < 7; c++) R[k + c] = s.pose[i + c];
    }
    // 安静了的从低到高挨个问：底下那块刚停，压在上面的同一步就能跟着停，一摞不用一层层等
    if (WAIT.length) { WAIT.sort((a, b) => s.pose[a * 7 + 1] - s.pose[b * 7 + 1]); for (const b of WAIT) if (s.alive[b] && s.bst[b] === ACTIVE && (this.resting(b) || (s.quiet[b] > 4 && !s.fields.size) /* 四秒没挪过，就是有东西托着，只是托它的那块还醒着或者比它高 */) && !this.tip(b)) { if (s.parts[b].length === 1 || s.lump[b]) s.pose[b * 7 + 1] += Math.max(0, this.sunk(b)); s.setBst(b, FROZEN); } WAIT.length = 0; }
    for (let b = 0; b < s.nb && this.step % 4 === 0; b++) if (s.alive[b] && s.fade[b] < Infinity && s.t - s.fade[b] >= FADE) s.kill(b);
  }
  /** 质心比地面低多少。压在石堆底下的小件会被挤进地里，停下那一刻抬平；每步都抬的话它永远停不下来。没有碰撞体的（玻璃）本来就该掉穿，不算 */
  private sunk(b: number) { const s = this.s, i = b * 7; if (!s.single[b]) s.worldCom(b, W3); else for (let k = 0; k < 3; k++) W3[k] = s.pose[i + k]; if (W3[1] > s.gTop) return 0; const up = s.floorAt(W3[0], W3[2]) - W3[1]; return up > 0.02 && s.rb[b] && s.rb[b]!.numColliders() > 0 ? up : 0; }
  /** 薄片、窗框、管子直挺挺立着停下，看着假：推一把，推三次还不倒就算了（多半有东西靠着） */
  private tip(b: number) {
    const s = this.s; if ((s.parts[b].length !== 1 && !s.lump[b]) || s.tipped[b] >= 3) return false; const p = s.lump[b] ? s.parent[s.parts[b].find(q => s.parent[q] >= 0) ?? 0] : s.parts[b][0]; if (p === undefined || p < 0) return false; s.partPose(p, KA); const h = s.half, i = p * 3, k = h[i] < h[i + 1] && h[i] < h[i + 2] ? 0 : h[i + 1] < h[i + 2] ? 1 : 2; qrot(W3, 0, KA, 3, +(k === 0), +(k === 1), +(k === 2)); if (Math.abs(W3[1]) > 0.25) return false;
    obbExt(E3, KA, 3, h[i], h[i + 1], h[i + 2]); if (E3[1] < 0.22 || E3[1] < 4 * h[i + k]) return false; const l = Math.hypot(W3[0], W3[2]) || 1, g = (s.rand() < 0.5 ? 1 : -1) * (1.4 + 0.7 * s.tipped[b]) / Math.sqrt(Math.max(0.3, E3[1])); s.tipped[b]++; s.av[b * 3] += W3[2] / l * g; s.av[b * 3 + 2] -= W3[0] / l * g; s.lv[b * 3 + 1] += 0.3; s.velDirty[b] = 1; s.touchBody(b); s.still[b] = 0; s.ready[b] = 0; return true;
  }
  /** 真的挨着地面、楼或已经停住的东西才许停。石堆于是从下往上一层层停住，不会停在还在动的东西上然后悬空 */
  private resting(b: number) { const s = this.s, r = s.rb[b]; if (!r) return false; if (s.ruin?.hung(b)) return true; s.worldCom(b, W3); const cy = W3[1];
    for (let i = 0; i < r.numColliders(); i++) {
      const c = r.collider(i); let ok = false; s.world.contactPairsWith(c, o => {
        if (ok) return; const p = s.colPart.get(o.handle), q = p === undefined ? -1 : s.owner[p]; if (q >= 0 ? s.bst[q] === ACTIVE || s.aabb[q * 6 + 1] > cy : p !== undefined && s.rest[p * 7 + 1] - s.lbox[p * 3 + 1] > cy) return; // 比自己还高的不算托着：两块互相“搁在对方身上”，底下的一走就一起挂在半空
        s.world.contactPair(c, o, m => { if (m.numContacts() > 0) ok = true; });
      }); if (ok) return true;
    } return false; }

  // ---------- 倒流 ----------
  rewindTo(t: number) {
    const s = this.s, k = s.keys; if (!this.rewinding) { this.rewinding = true; this.cmds.length = 0; s.fields.clear(); s.ev.length = 0; clearEvents(); this.kb.fill(-1); k.frame(s.t + 1e-6); for (const b of s.act) if (s.alive[b]) k.add(b, s.t, s.pose, b * 7, s.lv, s.av, b * 3); }
    t = Math.max(t, this.oldest); if (t >= s.t) return; s.jr.undo(t, (a, i, o) => s.undo(a, i, o));
    k.pop(t, (n, b) => { this.kb[b] = n; k.last[b] = k.prevOf(n); }); s.t = t;
    for (let b = 0; b < s.nb; b++) { if (!s.alive[b]) { this.kb[b] = -1; continue; } if (s.fade[b] < Infinity) s.sendFlag[b] = 1; const n = this.kb[b]; if (n < 0) continue; this.poseAt(b, k.last[b], n, t); s.sendFlag[b] = s.undone[b] = 1; } if (s.drives.size) rewindDrives(s, t);
  }
  /** a、n 是前后两个关键帧号 */
  private poseAt(b: number, a: number, n: number, t: number) {
    const s = this.s, k = s.keys, i = b * 7; k.pose(n, KB, 0); if (!k.valid(a)) { for (let c = 0; c < 7; c++) s.pose[i + c] = KB[c]; this.vel(b, n, n, 0); return; }
    k.pose(a, KA, 0); const ta = k.timeOf(a), tb = k.timeOf(n), f = tb > ta ? Math.max(0, Math.min(1, (t - ta) / (tb - ta))) : 1; for (let c = 0; c < 3; c++) s.pose[i + c] = KA[c] + (KB[c] - KA[c]) * f; let d = 0; for (let c = 3; c < 7; c++) d += KA[c] * KB[c]; const g = d < 0 ? -f : f; let l = 0; for (let c = 3; c < 7; c++) { const v = KA[c] * (1 - f) + KB[c] * g; s.pose[i + c] = v; l += v * v; } l = 1 / Math.sqrt(l); for (let c = 3; c < 7; c++) s.pose[i + c] *= l; this.vel(b, a, n, f);
  }
  private vel(b: number, a: number, n: number, f: number) { const s = this.s, k = s.keys, j = b * 3; for (let c = 0; c < 3; c++) { s.lv[j + c] = k.vel(a, c) * (1 - f) + k.vel(n, c) * f; s.av[j + c] = k.vel(a, 3 + c) * (1 - f) + k.vel(n, 3 + c) * f; } }
  /** 松手：从这一刻的位姿和速度接着走 */
  private release() {
    const s = this.s; this.rewinding = false; s.keys.trim(); this.kb.fill(-1); s.splitQueue.clear(); s.empty.length = 0; s.disturbed.length = 0; s.extraKeys.clear(); clearImpacts(); clearEvents(); s.fields.clear(); while (this.waves.length && this.waves[this.waves.length - 1].t0 >= s.t - 1e-7 /* 正好倒回到出手那一刻，那一发也不算数了，和日志的撤销对齐 */) this.waves.pop(); s.heap.undo(s.t); s.dep.length = 0; rewindFalls(s); s.ruin?.release(); for (const [b, o] of s.shot) if (o.doneAt > s.t && s.alive[b]) { o.doneAt = Infinity; s.rb[b]?.setLinearDamping(0.02); s.rb[b]?.setAngularDamping(0.15); }
    const V1 = s.lv1, V2 = s.lv2, W1 = s.av1, W2 = s.av2, L = s.lv, A = s.av; for (let b = 0; b < s.nb; b++) {
      if (!s.alive[b]) { s.undone[b] = 0; continue; } const j = b * 3, live = s.bst[b] === ACTIVE; if (s.massDirty[b]) { const x = L[j], y = L[j + 1], z = L[j + 2]; s.recalc(b); L[j] = x; L[j + 1] = y; L[j + 2] = z; }
      if (!live) for (let c = j; c < j + 3; c++) L[c] = A[c] = 0; else s.extraKeys.add(b); for (let c = j; c < j + 3; c++) { V1[c] = V2[c] = L[c]; W1[c] = W2[c] = A[c]; } s.still[b] = 0; s.cool[b] = 0; s.moved[b] = 0; s.nearT[b] = s.t; if (live && s.parts[b].length > 1) s.regroup(b);
      // 倒的时候没动过、现在也停着的，物理世界里那份还是对的；停着又没放进去的先不放，等 wakeCells 看附近有没有动静
      if (!live && !s.undone[b]) continue; s.undone[b] = 0; s.mark(b); if (live) s.solid[b] = 1; else { s.bodyAabb(b); s.nearT[b] = -1e9; /* 附近没动静的，这一步的 wakeCells 就把它撤出去，不白挪一遍 */ if (!s.rb[b]) s.solid[b] = 0; } s.poseDirty[b] = s.velDirty[b] = 1; s.touchBody(b);
    } s.wokeAny = true;
    for (const b of s.blds) if (b) { for (const c of b.cells) if (c.near >= 0) c.near = s.t; b.pending = 0; b.push.n = 0; b.dirty = !b.car && b.sore; if (b.sore) b.hot = s.t + 0.5; }
  }

  // ---------- 快照 ----------
  snapshot(): Snap {
    const s = this.s; let n = 0; const list = LIST; if (this.rewinding) { for (let b = 0; b < s.nb; b++) if (s.alive[b] && s.sendFlag[b]) list[n++] = b; s.sendFlag.fill(0, 0, s.nb); } else { for (const b of s.act) list[n++] = b; for (const b of s.sendOnce) if (s.alive[b] && s.actAt[b] < 0) list[n++] = b; for (let b = 0; b < s.nb; b++) if (s.alive[b] && s.fade[b] < Infinity && s.actAt[b] < 0) list[n++] = b; } s.sendOnce.clear();
    const bytes = n * STRIDE * 4; let buf = this.pop.pop(); if (!buf || buf.byteLength < bytes || buf.byteLength > bytes * 8 + 65536) buf = new ArrayBuffer(Math.max(4096, Math.ceil(bytes * 1.4 / 4) * 4)); const f = new Float32Array(buf);
    for (let i = 0; i < n; i++) { const b = list[i], o = i * STRIDE; f[o] = b; for (let k = 0; k < 7; k++) f[o + 1 + k] = s.pose[b * 7 + k]; f[o + 8] = s.fade[b] < Infinity ? Math.max(0, 1 - (s.t - s.fade[b]) / FADE) : 1; }
    const dep = this.rewinding ? [] : s.dep.splice(0); if (this.rewinding) s.dep.length = 0;
    const ops = new Int32Array(s.ops); s.ops.length = 0; const ev = this.rewinding ? [] : s.ev.splice(0); if (this.rewinding) s.ev.length = 0; const ext = s.extOps.splice(0), reset = this.wasReset; this.wasReset = false; const trem: number[] = []; for (const b of s.blds) if (b && b.trem > 0) trem.push(b.id, b.trem); let hot = false; for (const b of s.blds) if (b && !b.fixed && !b.car && (b.dirty || b.pending)) hot = true;
    const out: Snap = { k: 'snap', t: s.t, h: s.h, n, buf, ops, ev, ext, dep, oldest: this.oldest, rew: this.rewinding, settled: !hot && !s.act.length, reset, trem, ...(s.ruin ? { wear: s.wops.splice(0), rope: s.ruin.out(this.rewinding) } : {}), drv: rides(s), stats: { active: s.act.length, bodies: s.nAlive, slots: s.nb - s.freeB.length, step_ms: +this.cost.toFixed(2), solve_ms: +this.solve.toFixed(2), last_ms: +this.took.toFixed(1), hz: Math.round(1 / s.h), hist_mb: +((s.keys.bytes + s.jr.bytes) / 1048576).toFixed(1), keys: s.keys.n - s.keys.tail, journal: s.jr.size, colliders: s.world.colliders.len(), rb: s.world.bodies.len(), walked: +this.walked.toFixed(2), budget: Math.round(s.budget) } }; (s.world as unknown as { info?(o: Record<string, number>): void }).info?.(out.stats);
    this.took = 0; return out;
  }
}
const WAIT: number[] = []; const X = { x: 0, y: 0, z: 0 }, Q = { x: 0, y: 0, z: 0, w: 1 }, W3 = new Float64Array(3), E3 = new Float64Array(3), KA = new Float64Array(7), KB = new Float64Array(7), LIST = new Int32Array(MAX_BODIES), GROUND = 0x0020_ffff;
export { ACTIVE, phys };
