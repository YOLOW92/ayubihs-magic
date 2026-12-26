// 法术公用骨架。规矩：法术的每次施放是一段"演出"(Act)，由出生时刻和一串提示点(cue)决定。
// 倒流规则：出生晚于现在的演出整段作废；出生早于现在的继续演，倒回去的提示点再走到时重新触发（破坏、特效、灯都已各自还原）。
// 力场不在倒流里保留：倒流开始统一 stop，松手后凡是还在演的重新 start。所以 start/stop 必须成对、可重复调用，且只做"此刻该有的状态"。
import * as THREE from 'three';
import type { Ctx, FxHandle, SpellId, V3 } from '../core/contracts';
import { Kit } from './kit';

export interface Act {
  id: SpellId; birth: number;
  /** 秒。Infinity = 一直演到 finish()（按住的法术） */
  dur: number;
  /** [年龄秒, 做什么]，按年龄升序。正着走过时触发一次，倒回去后可再次触发 */
  cues: [number, () => void][];
  /** 开始或倒流后恢复。age 是当前年龄；力场、循环声在这里开 */
  start?(age: number): void;
  tick?(age: number, dt: number): void;
  /** 结束、倒流开始、重置时调用；力场、循环声在这里关 */
  stop?(): void;
  /** 画面：每帧都调（倒流时也调），只能由 age 算出来。用 core.kit 报火团、吸尘，或改灯的位置。放完再多画 linger 秒 */
  draw?(age: number): void; linger?: number;
  /** 需要玩家按住才存在；倒流后直接收掉 */
  held?: boolean;
  on?: boolean; at?: number;
}
export interface Spell {
  id: SpellId; name: string;
  /** 秒，从出手（按住型从松手）算起 */
  cooldown: number;
  /** 左键按下 */
  press(): void;
  /** 按住期间每帧，t 是按住秒数（真实时间） */
  hold?(t: number, dt: number): void;
  /** 松开。cancel = 切法术、倒流、重置打断，不该出手 */
  release?(t: number, cancel: boolean): void;
  /** 此刻的蓄力 0..1，给界面 */
  charge?(): number;
  /** 不论选没选中，每帧一次 */
  update?(dt: number): void;
  /** 加载画面后面空放一遍，把代码跑热。[第几秒, 做什么]；放完整局重置 */
  warm?(): [number, () => void][];
}
export type Make = (ctx: Ctx, core: Core) => Spell;

export class Core {
  /** 倒流收掉的按住型。灯和特效会把“停在以后”撤销成没停，所以等它们处理完，下一次 update 再 stop 一遍 */
  private dead: Act[] = [];
  acts: Act[] = []; readonly kit: Kit;
  constructor(readonly ctx: Ctx) {
    this.kit = new Kit(ctx);
    ctx.bus.on('rewind', e => { if (e.active) for (const a of this.acts) this.off(a); else { const n = ctx.time.now; this.acts = this.acts.filter(a => { if (a.birth > n) return false; if (a.held && a.birth + a.dur > n) { this.dead.push(a); return false; } return true; }); } });
    ctx.bus.on('reset', () => { for (const a of this.acts) this.off(a); this.acts.length = 0; this.eyeS.fill(0); });
  }
  private off(a: Act) { if (a.on) { a.on = false; a.stop?.(); } }
  play(a: Omit<Act, 'birth' | 'on' | 'at'> & { birth?: number }): Act { const x = a as Act; x.birth ??= this.ctx.time.now; x.at = -1e-6; this.acts.push(x); return x; }
  /** 按住型松手时调用：从现在起再演 tail 秒 */
  finish(a: Act, tail = 0) { a.dur = this.ctx.time.now - a.birth + (tail || -1e-6); if (!tail) this.off(a); }
  update(dt: number) { this.run(dt); const now = this.ctx.time.now, k = this.kit; k.begin(); for (const a of this.acts) if (a.draw) { const age = now - a.birth; if (age >= 0 && age <= a.dur + (a.linger ?? 0)) a.draw(age); } k.end(); }
  private run(dt: number) {
    const now = this.ctx.time.now; if (this.dead.length) { for (const a of this.dead) a.stop?.(); this.dead.length = 0; }
    if (this.ctx.time.rewinding) { for (const a of this.acts) a.at = Math.min(a.at!, now - a.birth); return; }
    for (const a of [...this.acts]) {
      const age = now - a.birth; if (age < 0) continue; const from = a.at!; a.at = age;
      if (age <= a.dur && !a.on) { a.on = true; a.start?.(age); }
      for (const [t, f] of a.cues) if (t > from && t <= age) f();
      if (a.on) { if (age > a.dur) this.off(a); else a.tick?.(age, dt); }
    }
    if (this.acts.length && now - this.acts[0].birth - Math.min(this.acts[0].dur, 1e6) > 110) this.acts.shift();
  }
  /** 起一处火：火苗、烟柱、灯、声音。脚下每半秒查一次，托着它的楼板没了就掉到下一层，一直掉出去就灭。follow 给了就由它每帧改 o（跟着残骸走） */
  burn(id: SpellId, at: V3, r: number, dur: number, follow?: (o: V3) => void) {
    const D = this.ctx.destruction, fx = this.ctx.fx, T = this.ctx.time, tr = new Track(), p: V3 = [...at], shown: V3 = [...at], sm: V3 = [0, 0, 0]; let fire: FxHandle | null = null, smoke: FxHandle | null = null, next = 0, sup = at[1], v = 0, was = -1;
    const lift = () => { sm[0] = p[0]; sm[1] = p[1] + r * .95; sm[2] = p[2]; return sm; };
    return this.play({ id, dur, cues: [[0, () => { fire = fx.spawn('fire', { pos: p, radius: r, duration: dur }); smoke = fx.spawn('smokeColumn', { pos: lift(), radius: Math.max(.35, r * .55), duration: dur + 2, intensity: .85 }); this.ctx.bus.emit('ignite', { pos: [...p], radius: r, duration: dur }); }]],
      tick: (age, dt) => { const now = T.now; if (age < was) { tr.at(now, p); v = 0; next = 0; } was = age;
        if (follow) follow(p); else { if (age >= next) { next = age + .5; const h = D.raycast(this.o.set(p[0], p[1] + .35, p[2]), DOWN, 40); sup = h ? h.point.y : D.groundHeight(p[0], p[2]); } if (p[1] > sup + .03) { v += 9.81 * dt; p[1] = Math.max(sup, p[1] - v * dt); } else { v = 0; p[1] += Math.min(sup - p[1], dt * 3); } }
        tr.put(now, p[0], p[1], p[2]); if (Math.abs(p[0] - shown[0]) + Math.abs(p[1] - shown[1]) + Math.abs(p[2] - shown[2]) < .03) return; shown[0] = p[0]; shown[1] = p[1]; shown[2] = p[2]; fire?.set({ pos: p }); smoke?.set({ pos: lift() }); } });
  }
  private o = new THREE.Vector3();
  // ---- 镜头：演出在 draw(age) 里每帧报一次要偏多少，几处报的相加，只由 age 决定，倒流照样成立。不碰角色模块，画之前挪、下一帧角色又摆回原位 ----
  private vu = 0; private vb = 0; private vf = 0; private vp = 0; private eyeP = new THREE.Vector3(); private eyeD = new THREE.Vector3(); private eyeS = [0, 0, 0, 0];
  /** up 抬高几米，back 后退几米（负 = 推近），fov 视角加几度，pitch 往上仰几弧度 */
  eye(up: number, back: number, fov = 0, pitch = 0) { this.vu += up; this.vb += back; this.vf += fov; this.vp += pitch; }
  late() {
    // 出手的冲击一帧就到顶，人会忽然大一圈或小一圈。镜头追着它走，两三帧推出去，峰值小一点、劲还在
    const c = this.ctx.render.camera, w = this.eyeS, k = 1 - Math.exp(-18 * this.ctx.time.realDt), u = w[0] += (this.vu - w[0]) * k, b = w[1] += (this.vb - w[1]) * k, f = w[2] += (this.vf - w[2]) * k, p = w[3] += (this.vp - w[3]) * k; this.vu = this.vb = this.vf = this.vp = 0; if (!this.ctx.player.enabled || Math.abs(u) + Math.abs(b) + Math.abs(f) + Math.abs(p) < 2e-3) return;
    c.getWorldDirection(this.eyeD); const d = this.eyeP.set(-this.eyeD.x * b, u - this.eyeD.y * b, -this.eyeD.z * b), l = d.length(); if (l > .02) { d.multiplyScalar(1 / l); const h = u > 0 || b > 0 ? this.ctx.destruction.raycast(c.position, d, l + .3) : null; c.position.addScaledVector(d, h ? Math.max(0, Math.min(l, h.distance - .3)) : l); }
    if (p) c.rotateX(p); if (f) { c.fov += f; c.updateProjectionMatrix(); } c.updateMatrixWorld();
  }
  /** 准星点，已拷贝 */
  aim(max = 140) { const a = this.ctx.player.aim(max); return { point: a.point.clone(), normal: a.normal.clone(), hit: a.hit }; }
  hand() { return this.ctx.player.hand(new THREE.Vector3()); }
  /** 掌心正前方 ahead 米处，写进 out：火团贴着掌心托着，不把手吞进去 */
  palm(out: THREE.Vector3, ahead: number) { const p = this.ctx.player as unknown as { palm?(o: THREE.Vector3, a: number): THREE.Vector3; hand(o: THREE.Vector3): THREE.Vector3 }; return p.palm ? p.palm(out, ahead) : p.hand(out); }
  /** 这一发是不是左手出的 */
  get left() { return (this.ctx.player as unknown as { left?: boolean }).left === true; }
  /** 登记一个手感旋钮，界面会自动列出来 */
  knob(k: string, value: number, min: number, max: number, label = k) { this.ctx.tuning[k] ??= { value, min, max, label }; }
  /** 调节面板里的倍率，缺省 1。键名如 '爆炸力度' */
  tune(k: string) { return this.ctx.tuning[k]?.value ?? 1; }
}
/** 记一条轨迹，倒流时按时刻读回来。t,x,y,z 依次排；倒流后重新走时，晚于现在的自动截掉 */
export class Track {
  d: number[] = [];
  put(t: number, x: number, y: number, z: number) { const d = this.d; while (d.length && d[d.length - 4] >= t) d.length -= 4; d.push(t, x, y, z); }
  at(t: number, o: V3) { const d = this.d; if (!d.length) return o; let a = 0, b = d.length / 4 - 1; if (t <= d[0]) b = 0; while (b - a > 1) { const c = (a + b) >> 1; if (d[c * 4] <= t) a = c; else b = c; } const i = a * 4, j = b * 4, w = d[j] > d[i] ? Math.max(0, Math.min(1, (t - d[i]) / (d[j] - d[i]))) : 0; for (let k = 1; k < 4; k++) o[k - 1] = d[i + k] + (d[j + k] - d[i + k]) * w; return o; }
}
const DOWN = new THREE.Vector3(0, -1, 0);
export const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;
export const ss = (a: number, b: number, x: number) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const v3 = (p: THREE.Vector3): V3 => [p.x, p.y, p.z];
