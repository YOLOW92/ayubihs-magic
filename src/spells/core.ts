// 法术公用骨架。规矩：法术的每次施放是一段"演出"(Act)，由出生时刻和一串提示点(cue)决定。
// 倒流规则：出生晚于现在的演出整段作废；出生早于现在的继续演，倒回去的提示点再走到时重新触发（破坏、特效、灯都已各自还原）。
// 力场不在倒流里保留：倒流开始统一 stop，松手后凡是还在演的重新 start。所以 start/stop 必须成对、可重复调用，且只做"此刻该有的状态"。
import * as THREE from 'three';
import type { Ctx, SpellId, V3 } from '../core/contracts';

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
}
export type Make = (ctx: Ctx, core: Core) => Spell;

export class Core {
  acts: Act[] = [];
  constructor(readonly ctx: Ctx) {
    ctx.bus.on('rewind', e => { if (e.active) for (const a of this.acts) this.off(a); else { const n = ctx.time.now; this.acts = this.acts.filter(a => a.birth <= n && !(a.held && a.birth + a.dur > n)); } });
    ctx.bus.on('reset', () => { for (const a of this.acts) this.off(a); this.acts.length = 0; });
  }
  private off(a: Act) { if (a.on) { a.on = false; a.stop?.(); } }
  play(a: Omit<Act, 'birth' | 'on' | 'at'> & { birth?: number }): Act { const x = a as Act; x.birth ??= this.ctx.time.now; x.at = -1e-6; this.acts.push(x); return x; }
  /** 按住型松手时调用：从现在起再演 tail 秒 */
  finish(a: Act, tail = 0) { a.dur = this.ctx.time.now - a.birth + tail; if (!tail) this.off(a); }
  update(dt: number) {
    const now = this.ctx.time.now;
    if (this.ctx.time.rewinding) { for (const a of this.acts) a.at = Math.min(a.at!, now - a.birth); return; }
    for (const a of [...this.acts]) {
      const age = now - a.birth; if (age < 0) continue; const from = a.at!; a.at = age;
      if (age <= a.dur && !a.on) { a.on = true; a.start?.(age); }
      for (const [t, f] of a.cues) if (t > from && t <= age) f();
      if (a.on) { if (age > a.dur) this.off(a); else a.tick?.(age, dt); }
    }
    if (this.acts.length && now - this.acts[0].birth - Math.min(this.acts[0].dur, 1e6) > 110) this.acts.shift();
  }
  /** 准星点，已拷贝 */
  aim(max = 140) { const a = this.ctx.player.aim(max); return { point: a.point.clone(), normal: a.normal.clone(), hit: a.hit }; }
  hand() { return this.ctx.player.hand(new THREE.Vector3()); }
  /** 调节面板里的倍率，缺省 1。键名如 '爆炸力度' */
  tune(k: string) { return this.ctx.tuning[k]?.value ?? 1; }
}
export const v3 = (p: THREE.Vector3): V3 => [p.x, p.y, p.z];
