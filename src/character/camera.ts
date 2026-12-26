// 第三人称越肩镜头：跟随平滑、撞墙拉近、手持呼吸、震屏、塌楼时让一点仰角。
import * as THREE from 'three';
import type { Ctx, Hit, V3 } from '../core/contracts';
import { clamp, damp, noise1, smooth } from './qmath';
interface Shake { pos: V3; amount: number; dur: number; birth: number }
/** 行人、路锥、垃圾桶这类会动的塑料件：镜头不为它们让路（有人从背后走过，镜头会一下冲到后脑勺上），这条射线沿用上次的结果 */
const soft = (h: Hit | null) => !!h && h.kind === 'body' && h.mat === 'plastic';
export class CameraRig {
  dist = 3.4; readonly pivot = new THREE.Vector3(); private want = 3.4; private fov = 60; private shakes: Shake[] = []; private init = false; private side = .52; private look = { w: 0, x: 0, z: 0, until: -1 }; private lift = 0; private turn = 0; private hits = [1e9, 1e9, 1e9, 1e9, 1e9, 1e9, 1e9]; private wide = 0; private kick = 0; private kickV = 0; private n = 0; private sy = 9; private sd = 1e9; private sp = new THREE.Vector3(1e9, 0, 0); private gl = -1e9; private shown = 1; private hide = false; private fdt = 0; private sp5 = 0; private lx = 0; private vr = 0; private rel = 1e9; private lz = 0; private near = 0; private dip = 0; private veil = [1e9, 1e9]; private hid = 0;
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private d = new THREE.Vector3(); private e = new THREE.Euler(0, 0, 0, 'YXZ'); private r = new THREE.Vector3(); private u = new THREE.Vector3(); private v = new THREE.Vector3();
  constructor(private ctx: Ctx) {
    ctx.bus.on('shake', e => { const L = this.look; /* 楼往下坐时物理那边每压一层也报一次：减半，别叠成八秒的抖 */ this.add(e.pos, e.amount * (ctx.time.real < L.until && e.duration <= .5 && Math.hypot(e.pos[0] - L.x, e.pos[2] - L.z) < 16 ? .5 : 1), e.duration); }); ctx.bus.on('collapse', e => { const t = ctx.time; if (t.rewinding) return; { const floor = e.size[1] < 3.8; /* 一层层压下来的那几下：短一点、轻一点，不然大楼塌八秒就从头震到尾 */ this.add(e.pos, clamp(e.mass / 900, .12, .6) * (floor ? .5 : 1), floor ? 1 : 4.5); } if (e.mass > 80) this.look = { w: 1, x: e.pos[0], z: e.pos[2], until: t.real + 5.5 }; });
    ctx.bus.on('reset', () => { this.shakes.length = 0; this.look.until = -1; });
    // 松开倒流：晚于现在的震屏全部作废，不然走到原来的时刻会凭空再震一次
    ctx.bus.on('rewind', e => { this.look.until = -1; if (!e.active) this.prune(); });
  }
  private prune() { const n = this.ctx.time.now, a = this.shakes; let j = 0; for (let i = 0; i < a.length; i++) if (a[i].birth <= n) a[j++] = a[i]; a.length = j; }
  private add(pos: V3, amount: number, dur: number) { const t = this.ctx.time; if (t.rewinding) return; this.prune(); if (this.shakes.length > 40) this.shakes.shift(); this.shakes.push({ pos: [...pos] as V3, amount, dur: Math.max(.15, dur), birth: t.now }); }
  punch(v: number) { this.kickV = clamp(this.kickV + v, -1.2, 1.2); }
  /** 自检用：现在的俯仰冲击 */
  get bump() { return this.kick; }
  /** 震屏强度，完全由 now 决定，倒流会倒着抖回去 */
  private shake(now: number, p: THREE.Vector3) { let s = 0; for (const k of this.shakes) { const a = now - k.birth; if (a < 0 || a > k.dur * 1.6) continue; const d = Math.hypot(p.x - k.pos[0], p.y - k.pos[1], p.z - k.pos[2]), delay = Math.min(.25, d / 700), t = a - delay; if (t < 0) continue; s += k.amount * Math.exp(-3.2 * t / k.dur) * Math.min(1, t * 40) / (1 + (d / 26) ** 2) * (1 - smooth(1.2, 1.6, a / k.dur)); } return 1.35 * (1 - Math.exp(-s * .95)); }
  update(dt: number, foot: THREE.Vector3, yaw: number, pitch: number, st: { speed: number; vx: number; vz: number; bx: number; bz: number; cast: number; air: number; crouch: number; /** 头离脚多高 */ head: number; moved: boolean; enabled: boolean }) {
    const { ctx, a, b, d, r, u, pivot } = this, cam = ctx.render.camera, now = ctx.time.now, real = ctx.time.real;
    // 离人多远、视角多宽看的是平滑过的速度：左右来回换向时速度一秒掉两三次，直接用的话人会一胀一缩
    const v = this.sp5 = damp(this.sp5, st.speed, st.speed > this.sp5 ? 3.2 : 2, dt); /* 横着跑，跟随点总落后三四十厘米，往右跑时头正好压在准星上：补回来 */ { const c = Math.cos(yaw), n = -Math.sin(yaw), l = (st.vx * c + st.vz * n) * .068; this.vr = damp(this.vr, l, 2.6, dt); /* 起步、换向时上身先扑出去，往右头就压上准星：胸口偏了多少，跟随点跟多少；往右再多让一点，跑稳了收回去 */ const q = l * (l > 0 ? 1.1 : .95) + clamp((l - this.vr) * .65, 0, .3) + (st.bx * c + st.bz * n) * smooth(.004, .05, Math.abs(l)) /* 只管横着跑：直跑时跟着胸口镜头会左右晃 */; this.lx = damp(this.lx, c * q, 22, dt); this.lz = damp(this.lz, n * q, 22, dt); }
    // 跟随点：横向紧、竖向松，起步有一点拖后
    const up = smooth(.3, .85, pitch); /* 仰头瞄高处的程度 */ this.fdt = dt; const h = 1.46 - st.crouch * (.55 - .4 * up) - .72 * clamp(1.5 - st.head, 0, .55) * smooth(.1, .6, st.cast) * (1 - up) /* 单膝、并膝拍地：镜头跟着人一起矮下去，不然人缩在画面底边，被图标盖住 */; a.set(foot.x + this.lx, foot.y + h, foot.z + this.lz); if (!this.init || pivot.distanceToSquared(a) > 36) { pivot.copy(a); this.init = true; } const kx = 1 - Math.exp(-15 * dt), ky = 1 - Math.exp(-(st.air > .5 ? 14 : 9) * dt); pivot.x += (a.x - pivot.x) * kx; pivot.z += (a.z - pivot.z) * kx; pivot.y += (a.y - pivot.y) * ky; pivot.y = clamp(pivot.y, a.y - .7, a.y + .7);
    // 换向时人在画面里横着窜：胸口相对镜头一秒最多挪 2.2 米（约每帧画面高的 1%），多出来的镜头跟上
    { const c = Math.cos(yaw), n = -Math.sin(yaw), v = (foot.x + st.bx - pivot.x) * c + (foot.z + st.bz - pivot.z) * n, o = v - this.rel, m = clamp(o, -2.2 * dt, 2.2 * dt); if (this.rel > 1e8 || Math.abs(o) > 1.5) this.rel = v; else { pivot.x += c * (o - m); pivot.z += n * (o - m); this.rel += m; } }
    // 塌楼：镜头略退、略低，仰角多给一点；玩家一动鼠标就让开
    const L = this.look; let near = 0; if (real < L.until) { const dx = L.x - foot.x, dz = L.z - foot.z, dd = Math.hypot(dx, dz) || 1; near = Math.max(0, (dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) / dd - .3) / .7 * smooth(120, 30, dd) * smooth(0, .8, L.until - real); if (st.moved) L.until -= dt * 2.5; }
    this.wide = damp(this.wide, near, 1.6, dt); this.lift = damp(this.lift, near * .06, 1.3, dt);
    /* 背后是墙、镜头贴上来时，往肩外再让一点、抬高一点，人不会糊满半个画面 */ this.near = damp(this.near, smooth(2.3, .9, this.dist), 5, dt); this.want = 3.4 + v * .045 + st.air * .5 + this.wide * .8 - st.cast * .1; this.side = damp(this.side, .52 + st.cast * .13 * (1 - this.near) + up * .33 + this.near * .08, 6, dt);
    const p = clamp(pitch + this.lift, -1.35, 1.3), sp = Math.sin(p), cp = Math.cos(p); d.set(-Math.sin(yaw) * cp, sp, -Math.cos(yaw) * cp); r.set(Math.cos(yaw), 0, -Math.sin(yaw));
    // 仰视时镜头往上抬一点免得扎进地里，俯视时少一点侧移
    b.copy(pivot).addScaledVector(r, this.side); b.y += .12 + this.near * .12 - this.wide * .15 + (p > 0 ? p * .25 : 0); let off = this.side;
    // 仰视时镜杆会扎进地里。不缩短它（人会贴到镜头上变成一大块黑影），只把末端压在离地 0.34 米处往后滑，水平距离大致不变。原来仰高了还凑近，人一下大出一倍；现在只收两成，手仍留在画面里
    let L0 = this.want * (cp + (1 - cp) * .4 * up) * (1 - .2 * smooth(.45, .9, p)), L1 = this.want * -sp; if (this.gl > -1e8 && foot.y > this.gl - 1.5) L1 = Math.max(L1, Math.min(0, this.gl + .32 - b.y)); const boom = Math.hypot(L0, L1) || 1; L0 /= boom; L1 /= boom; d.set(Math.sin(yaw) * L0, L1, Math.cos(yaw) * L0);
    const D = ctx.destruction, sh = this.a.copy(pivot); sh.y += .1; this.n++; if (this.n % 6 === 0 || Math.abs(yaw - this.sy) > .02 || sh.distanceToSquared(this.sp) > .0025) { this.sy = yaw; this.sp.copy(sh); const q = D.raycast(sh, r, this.side + .25); if (!soft(q)) this.sd = q ? q.distance : 1e9; } if (this.sd < this.side + .25) { off = Math.max(0, this.sd - .25); b.addScaledVector(r, off - this.side); } // 横向：没动就隔几帧查一次
    // 第 0 条是正中；1 到 4 往右左上下各偏一点；5、6 从身子到镜头。正中每帧打，其余隔帧轮着打一条，正中刚被挡住那一帧把其余的全打一遍
    const feel = (i: number) => { if (i > 4) { u.copy(pivot).addScaledVector(r, i === 5 ? 0 : -.24); u.y = Math.min(u.y - .15, foot.y + st.head) /* 蹲下去时看的是头，矮柜也算挡着 */; const v = this.v.copy(b).addScaledVector(d, boom).sub(u), l = v.length(), h = D.raycast(u, v.multiplyScalar(1 / l), l); const w = h ? Math.max(.9, h.distance / l * boom - .25) : 1e9, s = soft(h); this.veil[i - 5] = s ? w : 1e9; if (!s) this.hits[i] = w; return; } u.copy(b).addScaledVector(r, i === 1 ? .2 : i === 2 ? -.2 : 0); u.y += i === 3 ? .16 : i === 4 ? -.16 : 0; const h = D.raycast(u, d, boom + .3); if (!soft(h)) this.hits[i] = h ? Math.max(.35, h.distance - (i ? .2 : .28)) : 1e9; };
    const H = this.hits, was = H[0]; this.n & 1 && feel(this.turn = this.turn % 6 + 1); feel(0); if (H[0] < boom && was >= boom) for (let i = 1; i < 7; i++) feel(i);
    // 真挡得住人的才让：横竖都比二十厘米宽。电线杆、栏杆、树枝只有正中一条碰到，不理它（除非镜头正好落在它里面），不然贴着杆子跑过去镜头会一下窜到后脑勺
    const side = Math.min(H[1], H[2]), vert = Math.min(H[3], H[4]), solid = H[0] < boom && (side < H[0] + .8 && vert < H[0] + .8 && (H[0] > 1.2 || Math.max(H[5], H[6]) < 1e8) /* 只挡着肩膀外侧、身子那边是通的：正从柱子旁边过，也不理 */ || Math.abs(H[0] + .28 - this.dist) < .45), free = solid ? Math.min(boom, H[0], H[1], H[2], H[3], H[4]) : boom;
    // 只擦着边，或者路边机柜盖住了人（肩侧那条线是通的，身子中间和外侧两条都断）：慢慢让，不窜
    // 人偶、塑料箱子盖住了人：跑过去不理，站定了半秒还盖着才凑近
    const veil = Math.max(this.veil[0], this.veil[1]); this.hid = veil < 1e8 ? Math.min(.6, this.hid + dt) : Math.max(0, this.hid - dt * 3);
    let easy = Math.max(H[5], H[6]); if (this.hid > .45 && veil < easy) easy = veil; for (let i = 1; i < 5; i++) if (H[i] > boom * .55 && H[i] < easy) easy = H[i];
    if (free < this.dist) { this.dist = damp(this.dist, free, 30, dt); if (free < this.dist - .02) this.dist = Math.min(this.dist, free + .15); } else this.dist = easy < this.dist ? damp(this.dist, easy, 7, dt) : damp(this.dist, Math.min(free, easy), 4.5, dt);
    cam.position.copy(b).addScaledVector(d, this.dist); this.gl = D.groundHeight(cam.position.x, cam.position.z); const g = this.gl + .22; if (cam.position.y < g && foot.y > g - 1.5) cam.position.y = g;
    // 仰着头拍地（地裂、碎城）：人一蹲就整个掉出画面底边。镜头已经贴着地，退远没用，只好少仰几度，刚好留住头；站起来就还回去
    { const c = cam.position, el = Math.atan2(foot.y + st.head - c.y, Math.max(.5, Math.hypot(foot.x - c.x, foot.z - c.z))), w = up * smooth(.08, .28, st.crouch) * smooth(0, .3, st.cast), n = w > 0 ? w * clamp(p - this.fov / 2 / 57.3 + .10 - el, 0, .21) : 0; this.dip = damp(this.dip, n, n > this.dip ? 15 : 6, dt); }
    // 手持：两层很慢的噪声；跑动时随步频多一点
    const w = real * .55, br = .0021 + v * .00035, S = this.shake(now, cam.position) * (ctx.tuning['镜头.震动']?.value ?? 1), n = now * 11; { const m = Math.max(1, Math.ceil(dt * 120)), q = dt / m; for (let i = 0; i < m; i++) { this.kickV += (-this.kick * 260 - this.kickV * 22) * q; this.kick = clamp(this.kick + this.kickV * q, -.05, .05); } } // 分小步，掉帧时不发散
    this.e.set(p - this.dip + noise1(w, 1) * br + noise1(w * 2.3, 2) * br * .4 + S * .026 * (noise1(n, 5) + .5 * noise1(n * 2.3, 6)) + this.kick, yaw + noise1(w * .9, 3) * br + S * .022 * (noise1(n * .93, 7) + .5 * noise1(n * 2.1, 8)), noise1(w * .7, 4) * br * .8 + S * .030 * (noise1(n * .81, 9) + .4 * noise1(n * 1.9, 10)));
    cam.quaternion.setFromEuler(this.e); if (S > .001) { cam.position.x += S * .035 * noise1(n * .7, 11); cam.position.y += S * .045 * noise1(n * .77, 12); cam.position.z += S * .035 * noise1(n * .73, 13); }
    this.fov = damp(this.fov, 60 + smooth(2.2, 5.6, v) * 4 - st.cast * 1.2 + st.air * 2 + up * 6 + this.dip * 22 /* 仰头时放宽，蹲着放的招手也留在画面里 */, 5, dt); if (Math.abs(cam.fov - this.fov) > .004) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
  }
  /** 镜头离角色太近时整个收掉，1 不透明。开关带滞回，0.15 秒走完：停在中间值会是一片网点 */
  fade(foot: THREE.Vector3) { const c = this.ctx.render.camera.position, l = Math.hypot(c.x - foot.x, c.z - foot.z, c.y - clamp(c.y, foot.y + .3, foot.y + 1.65)); if (l < .75) this.hide = true; else if (l > .95) this.hide = false; this.shown = clamp(this.shown + (this.hide ? -1 : 1) * this.fdt / .15, 0, 1); return this.shown; }
}
