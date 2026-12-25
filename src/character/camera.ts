// 第三人称越肩镜头：跟随平滑、撞墙拉近、手持呼吸、震屏、塌楼时让一点仰角。
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { clamp, damp, noise1, smooth } from './qmath';
interface Shake { pos: V3; amount: number; dur: number; birth: number }
export class CameraRig {
  dist = 3.4; readonly pivot = new THREE.Vector3(); private want = 3.4; private fov = 60; private shakes: Shake[] = []; private init = false; private side = .52; private look = { w: 0, x: 0, z: 0, until: -1 }; private lift = 0; private turn = 0; private hits = [1e9, 1e9, 1e9, 1e9, 1e9]; private wide = 0; private kick = 0; private kickV = 0; private n = 0; private sy = 9; private sd = 1e9; private sp = new THREE.Vector3(1e9, 0, 0); private gl = -1e9; private shown = 1; private hide = false; private fdt = 0;
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private d = new THREE.Vector3(); private e = new THREE.Euler(0, 0, 0, 'YXZ'); private r = new THREE.Vector3(); private u = new THREE.Vector3();
  constructor(private ctx: Ctx) {
    ctx.bus.on('shake', e => this.add(e.pos, e.amount, e.duration)); ctx.bus.on('collapse', e => { const t = ctx.time; if (t.rewinding) return; this.add(e.pos, clamp(e.mass / 900, .12, .6), 4.5); if (e.mass > 80) this.look = { w: 1, x: e.pos[0], z: e.pos[2], until: t.real + 5.5 }; });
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
  update(dt: number, foot: THREE.Vector3, yaw: number, pitch: number, st: { speed: number; cast: number; air: number; crouch: number; moved: boolean; enabled: boolean }) {
    const { ctx, a, b, d, r, u, pivot } = this, cam = ctx.render.camera, now = ctx.time.now, real = ctx.time.real;
    // 跟随点：横向紧、竖向松，起步有一点拖后
    const up = smooth(.3, .85, pitch); /* 仰头瞄高处的程度 */ this.fdt = dt; const h = 1.46 - st.crouch * (.55 - .4 * up); a.set(foot.x, foot.y + h, foot.z); if (!this.init || pivot.distanceToSquared(a) > 36) { pivot.copy(a); this.init = true; } const kx = 1 - Math.exp(-15 * dt), ky = 1 - Math.exp(-(st.air > .5 ? 14 : 9) * dt); pivot.x += (a.x - pivot.x) * kx; pivot.z += (a.z - pivot.z) * kx; pivot.y += (a.y - pivot.y) * ky; pivot.y = clamp(pivot.y, a.y - .7, a.y + .7);
    // 塌楼：镜头略退、略低，仰角多给一点；玩家一动鼠标就让开
    const L = this.look; let near = 0; if (real < L.until) { const dx = L.x - foot.x, dz = L.z - foot.z, dd = Math.hypot(dx, dz) || 1; near = Math.max(0, (dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) / dd - .3) / .7 * smooth(120, 30, dd) * smooth(0, .8, L.until - real); if (st.moved) L.until -= dt * 2.5; }
    this.wide = damp(this.wide, near, 1.6, dt); this.lift = damp(this.lift, near * .06, 1.3, dt);
    this.want = 3.4 + st.speed * .055 + st.air * .5 + this.wide * .8 - st.cast * .14; this.side = damp(this.side, .52 + st.cast * .05 + up * .46, 6, dt);
    const p = clamp(pitch + this.lift, -1.35, 1.3), sp = Math.sin(p), cp = Math.cos(p); d.set(-Math.sin(yaw) * cp, sp, -Math.cos(yaw) * cp); r.set(Math.cos(yaw), 0, -Math.sin(yaw));
    // 仰视时镜头往上抬一点免得扎进地里，俯视时少一点侧移
    b.copy(pivot).addScaledVector(r, this.side); b.y += .12 - this.wide * .15 + (p > 0 ? p * .25 : 0); let off = this.side;
    // 仰视时镜杆会扎进地里。不缩短它（人会贴到镜头上变成一大块黑影），只把末端压在离地 0.34 米处往后滑，水平距离大致不变；仰得很高时凑近一点，手才留在画面里
    let L0 = this.want * cp * (1 - .24 * smooth(.45, .9, p)), L1 = this.want * -sp; if (this.gl > -1e8 && foot.y > this.gl - 1.5) L1 = Math.max(L1, Math.min(0, this.gl + .32 - b.y)); const boom = Math.hypot(L0, L1) || 1; L0 /= boom; L1 /= boom; d.set(Math.sin(yaw) * L0, L1, Math.cos(yaw) * L0);
    const D = ctx.destruction, sh = this.a.copy(pivot); sh.y += .1; this.n++; if (this.n % 6 === 0 || Math.abs(yaw - this.sy) > .02 || sh.distanceToSquared(this.sp) > .0025) { this.sy = yaw; this.sp.copy(sh); const q = D.raycast(sh, r, this.side + .25); this.sd = q ? q.distance : 1e9; } if (this.sd < this.side + .25) { off = Math.max(0, this.sd - .25); b.addScaledVector(r, off - this.side); } // 横向：没动就隔几帧查一次
    let free = boom; const odd = this.n & 1; if (odd) this.turn = this.turn % 4 + 1; for (let k = 0; k < (odd ? 2 : 1); k++) { const i = k ? this.turn : 0; const ox = i === 0 ? 0 : i < 3 ? (i === 1 ? .2 : -.2) : 0, oy = i > 2 ? (i === 3 ? .16 : -.16) : 0; u.copy(b).addScaledVector(r, ox); u.y += oy; const hit = D.raycast(u, d, boom + .3); this.hits[i] = hit ? Math.max(.35, hit.distance - (i ? .2 : .28)) : 1e9; } for (let i = 0; i < 5; i++) if (this.hits[i] < free) free = this.hits[i];
    this.dist = free < this.dist ? damp(this.dist, free, 30, dt) : damp(this.dist, free, 4.5, dt); if (free < this.dist - .02) this.dist = Math.min(this.dist, free + .15);
    cam.position.copy(b).addScaledVector(d, this.dist); this.gl = D.groundHeight(cam.position.x, cam.position.z); const g = this.gl + .22; if (cam.position.y < g && foot.y > g - 1.5) cam.position.y = g;
    // 手持：两层很慢的噪声；跑动时随步频多一点
    const w = real * .55, br = .0021 + st.speed * .00035, S = this.shake(now, cam.position) * (ctx.tuning['镜头.震动']?.value ?? 1), n = now * 11; { const m = Math.max(1, Math.ceil(dt * 120)), q = dt / m; for (let i = 0; i < m; i++) { this.kickV += (-this.kick * 260 - this.kickV * 22) * q; this.kick = clamp(this.kick + this.kickV * q, -.05, .05); } } // 分小步，掉帧时不发散
    this.e.set(p + noise1(w, 1) * br + noise1(w * 2.3, 2) * br * .4 + S * .026 * (noise1(n, 5) + .5 * noise1(n * 2.3, 6)) + this.kick, yaw + noise1(w * .9, 3) * br + S * .022 * (noise1(n * .93, 7) + .5 * noise1(n * 2.1, 8)), noise1(w * .7, 4) * br * .8 + S * .030 * (noise1(n * .81, 9) + .4 * noise1(n * 1.9, 10)));
    cam.quaternion.setFromEuler(this.e); if (S > .001) { cam.position.x += S * .035 * noise1(n * .7, 11); cam.position.y += S * .045 * noise1(n * .77, 12); cam.position.z += S * .035 * noise1(n * .73, 13); }
    this.fov = damp(this.fov, 60 + smooth(2.6, 5.8, st.speed) * 5 - st.cast * 1.8 + st.air * 2, 5, dt); if (Math.abs(cam.fov - this.fov) > .004) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
  }
  /** 镜头离角色太近时整个收掉，1 不透明。开关带滞回，0.15 秒走完：停在中间值会是一片网点 */
  fade(foot: THREE.Vector3) { const c = this.ctx.render.camera.position, l = Math.hypot(c.x - foot.x, c.z - foot.z, c.y - clamp(c.y, foot.y + .3, foot.y + 1.65)); if (l < .75) this.hide = true; else if (l > .95) this.hide = false; this.shown = clamp(this.shown + (this.hide ? -1 : 1) * this.fdt / .15, 0, 1); return this.shown; }
}
