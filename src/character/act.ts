// 主角动作的公共底座：三路动作层（move 移动、cast 施法、feel 受力和闲置）之间的接口、动作包读取、按部位混合、惯性过渡、倒流录带。
// 规格见 docs/HERO.md。这个文件只有拼装的人改；三路各写自己的 move.ts、cast.ts、feel.ts，从这里 import。
import type * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import type { Gestures } from './gesture';
import { clamp, qmul, qnlerp, smooth, type F32 } from './qmath';
import type { React } from './react';
import type { Clip, ClipsJson, Pose, Rig } from './rig';
import type { Ground } from './legs';

/** 骨头在 Pose 里的下标（第 3 + i*4 个数起是局部四元数） */
export const BI = { hips: 0, spine1: 1, spine2: 2, chest: 3, neck: 4, head: 5, clavL: 6, uparmL: 7, loarmL: 8, handL: 9, thighL: 10, calfL: 11, footL: 12, toeL: 13, clavR: 14, uparmR: 15, loarmR: 16, handR: 17, thighR: 18, calfR: 19, footR: 20, toeR: 21 } as const;
/** 部位：腿（连胯）、躯干、左臂、右臂、头颈 */
export const LEGS = 0, TORSO = 1, ARML = 2, ARMR = 3, HEAD = 4;
const PART = [0, 1, 1, 1, 4, 4, 2, 2, 2, 2, 0, 0, 0, 0, 3, 3, 3, 3, 0, 0, 0, 0];

/** 一段动作。way：每帧 [x, z, 朝向]，从第 0 帧算起的行进轨迹（姿势里的胯已经扣掉它）；at：打点的时刻（秒）；plant：左右脚踩实的时段 [起,止,起,止…]（秒） */
export interface Take extends Clip { way: F32 | null; /** 循环段的行进方向和身体朝向的夹角（度）：0 前 90 左 -90 右 180 后 */ dir: number; at: Record<string, number>; plant: [number[], number[]] }
export interface PackJson { bones: string[]; clips: Record<string, ClipsJson['clips'][string] & { way?: number; dir?: number; at?: Record<string, number>; plant?: [number[], number[]] }> }
/** 读一个动作包（<名>.json + <名>.bin，assets-src/character/pack.py 产出），并进 rig.clips。段名全局唯一：m_ c_ f_ 开头分别是移动、施法、受力闲置 */
export function loadPack(rig: Rig, j: PackJson, bin: ArrayBuffer) {
  for (const [k, v] of Object.entries(j.clips)) { const q = v.off + v.n * 12, t: Take = { n: v.n, dur: v.dur, speed: v.speed, loop: v.loop, root: new Float32Array(bin, v.off, v.n * 3), q: new Int16Array(bin, q, v.n * 88), con: v.con ? [v.con.L, v.con.R].flatMap(([a, b]) => [(a + b) / 2, (b - a) / 2]) : [], way: v.way === undefined ? null : new Float32Array(bin, v.way, v.n * 3), dir: v.dir ?? 0, at: v.at ?? {}, plant: v.plant ?? [[], []] }; rig.clips[k] = t; }
}
/** 按秒取一帧姿势 */
export const take = (rig: Rig, c: Clip, sec: number, o: Pose) => rig.sample(c, sec / c.dur * (c.loop ? c.n : c.n - 1), o);
/** 行进轨迹在某一秒的 [x, z, 朝向] */
export function wayAt(c: Take, sec: number, o: F32, oi = 0) { const w = c.way; if (!w) { o[oi] = o[oi + 1] = o[oi + 2] = 0; return; } const t = clamp(sec / c.dur, 0, 1) * (c.n - 1), a = Math.min(c.n - 2, Math.floor(t)), f = t - a; for (let k = 0; k < 3; k++) o[oi + k] = w[a * 3 + k] * (1 - f) + w[a * 3 + 3 + k] * f; }
/** 某只脚此刻踩实没有。两头各留 0.04 秒渐变 */
export function planted(c: Take, foot: 0 | 1, sec: number) { const p = c.plant[foot]; let m = 0; for (let i = 0; i < p.length; i += 2) m = Math.max(m, smooth(p[i] - .02, p[i] + .02, sec) * (1 - smooth(p[i + 1] - .02, p[i + 1] + .02, sec))); return m; }

/** 每一小步都更新的只读输入。角度是弧度，heading 0 = 朝 +Z；yaw 是镜头（身体朝准星 = yaw + π） */
export interface Sense {
  now: number; clock: number; rig: Rig; idle: Pose;
  /** 想往哪走（世界方向，长度 0 或 1）、是否按着冲刺、蹲、这一帧按下的跳 */
  wx: number; wz: number; run: boolean; crouch: boolean; jump: boolean; hoverKey: boolean;
  yaw: number; pitch: number;
  /** 施法占用上身的程度 0..1；此刻法术要求站住 */
  busy: number; plant: boolean;
  gest: Gestures; react: React; low: boolean;
  /** 脚下地面高度和坡度（带缓存） */
  ground(x: number, z: number, o: Ground): void;
  /** 从 (x,y,z) 朝 (dx,dy,dz) 打射线，返回距离，没打到 -1；法线和材质写进 rayN、rayMat */
  ray(x: number, y: number, z: number, dx: number, dy: number, dz: number, max: number): number; rayN: F32; rayMat: string;
  /** 脚步声、水花 */
  step(x: number, z: number, g: number): void; splash(k: number): void; punch(k: number): void;
}
/** 身体的运动状态。只有 move 层写；feel 层可以改 vel（推一把）、可以接管（见 Feel.owns） */
export interface Body { pos: THREE.Vector3; vel: THREE.Vector3; visY: number; heading: number; grounded: boolean; airT: number; landT: number; landV: number; hovering: boolean; energy: number; launch: number; /** 最近落地的是哪只脚 0 左 1 右 */ lastFoot: number; /** 这一步身体归受力层（被掀翻、踉跄）：施法只动上身 */ held: boolean }
/** 双脚怎么处理：0 循环步态（con、phase） 1 站住，拉远了自己迈小步 2 按片段（plant 说哪只脚踩实） 3 不管（空中、翻滚、倒地） */
export type FootMode = 0 | 1 | 2 | 3;
/** 这一步要画的姿势。按 move → feel.under → cast → feel.over 的顺序接力改，前面写的后面能看到 */
export interface Out {
  p: Pose; foot: FootMode; con: F32; phase: number; warp: number; resid: number; plant: F32;
  /** 叠加在动捕之上：前倾、向右侧倾、扭转（弧度），下蹲（米） */
  lean: number; side: number; twist: number; drop: number;
  /** 整个人绕胯的倾倒：向前、向右（弧度） */
  tf: number; ts: number;
  /** 头看哪：世界朝向、俯仰、权重；不给就看准星 */
  lookYaw: number; lookPitch: number; lookW: number;
  /** 双手目标、手指等 35 个通道，含义同 gesture.ts 开头。cast 层每步全量写；不施法时权重通道必须回 0 */
  x: F32;
  /** 手的坐标系：0 朝准星 1 朝身体 */
  handFree: number;
  /** 准星坐标系再偏多少弧度：转身没到位时双臂跟着胸走（施法层给） */ handYaw: number;
  /** 反解时肘朝哪边拐：右手 右、上、前、信几成，左手同样；0 成就用老公式 */ pole: F32;
  /** 施法层在用上身 0..1（朝准星拧多少由施法层自己加在 twist 里） */ aim: number;
  /** 闲置小动作要的手指：右手 拇指、四指、张开、权重，左手同样 */ fing: F32;
}
/** 惯性过渡：换动作时不交叉淡化，直接换源，把上一刻的姿势差和速度当成一个会衰减的偏移 */
export class Inert {
  private x = new Float32Array(22 * 3 + 3); private v = new Float32Array(22 * 3 + 3); private a = new Float32Array(91); private b = new Float32Array(91); private n = 0; private dt = 1 / 60; private on = false; private hl = 0; private want = 0; private t = new Float32Array(16); private p0 = new Float32Array(91); private w = new Float32Array(3); private fresh = false;
  /** 这一步换了动作源：hl 是差值减半的秒数（0.04 快切，0.09 平常，0.16 松垮） */
  cut(hl = .09) { this.want = Math.max(this.want, hl); }
  reset() { this.n = 0; this.on = this.fresh = false; this.want = 0; }
  /** 画面上的姿势是别处给的（倒带），记下来，接手时好从它过渡 */
  see(p: Pose, dt: number) { this.on = this.fresh = false; this.b.set(this.a); this.a.set(p); this.dt = dt || 1 / 60; if (this.n < 2) this.n++; }
  /** 把 q = a * b^-1 化成转动向量 */
  private log(a: F32, b: F32, i: number, o: F32, oi: number, k: number) { const t = this.t; t[4] = -b[i]; t[5] = -b[i + 1]; t[6] = -b[i + 2]; t[7] = b[i + 3]; qmul(t, 0, a, i, t, 4); const s = t[3] < 0 ? -1 : 1, l = Math.hypot(t[0], t[1], t[2]), g = l < 1e-6 ? 2 : 2 * Math.atan2(l, t[3] * s) / l; for (let z = 0; z < 3; z++) o[oi + z] = t[z] * s * g * k; }
  apply(p: Pose, dt: number) {
    const { x, v, a, b, t } = this; if (dt <= 0) return;
    if (this.want > 0 && this.n > 0) { this.hl = this.want; this.on = true; for (let i = 0; i < 22; i++) { this.log(a, p, 3 + i * 4, x, i * 3, 1); if (this.n > 1) this.log(a, b, 3 + i * 4, v, i * 3, 1 / this.dt); else v.fill(0, i * 3, i * 3 + 3); for (let z = 0; z < 3; z++) v[i * 3 + z] = clamp(v[i * 3 + z], -14, 14); } for (let z = 0; z < 3; z++) { x[66 + z] = a[z] - p[z]; v[66 + z] = this.n > 1 ? clamp((a[z] - b[z]) / this.dt, -4, 4) : 0; } this.p0.set(p); this.fresh = true; }
    else if (this.fresh) { this.fresh = false; // 新片段自己也在动：偏移只该带着“旧速度减新速度”，不然换动作那一下两份速度叠在一起，手脚会窜出去。片段开头自己猛甩的（狂风收势）只减一部分
      const w = this.w, p0 = this.p0; if (this.on) for (let i = 0; i < 22; i++) { this.log(p, p0, 3 + i * 4, w, 0, 1 / dt); const m = Math.hypot(w[0], w[1], w[2]), k = m > 6 ? Math.max(0, 6 - (m - 6) * .5) / m : 1; for (let z = 0; z < 3; z++) v[i * 3 + z] -= w[z] * k; } if (this.on) for (let z = 0; z < 3; z++) v[66 + z] -= clamp((p[z] - p0[z]) / dt, -.8, .8); }
    this.want = 0;
    if (this.on) { const y = 2.7726 / this.hl / 2, e = Math.exp(-y * dt); let m = 0; for (let i = 0; i < 69; i++) { const j = v[i] + x[i] * y; x[i] = e * (x[i] + j * dt); v[i] = e * (v[i] - j * y * dt); const h = x[i] < 0 ? -x[i] : x[i]; if (h > m) m = h; } if (m < 4e-4) this.on = false;
      for (let i = 0; i < 22; i++) { const o = i * 3, l = Math.sqrt(x[o] * x[o] + x[o + 1] * x[o + 1] + x[o + 2] * x[o + 2]); if (l < 1e-5) continue; const s = Math.sin(l / 2) / l; t[8] = x[o] * s; t[9] = x[o + 1] * s; t[10] = x[o + 2] * s; t[11] = Math.cos(l / 2); qmul(t, 12, t, 8, p, 3 + i * 4); for (let z = 0; z < 4; z++) p[3 + i * 4 + z] = t[12 + z]; } for (let z = 0; z < 3; z++) p[z] += x[66 + z]; }
    b.set(a); a.set(p); this.dt = dt; if (this.n < 2) this.n++;
  }
}
/** 按部位混合：w 是 5 个部位的权重。腿那一份连胯的位置和朝向一起换。上身来自别的片段、胯不换时，胸口的世界朝向仍按片段来（差值补在 spine1） */
export function blendParts(o: Pose, b: Pose, w: F32) {
  const t = tmp, wl = w[LEGS], wt = w[TORSO]; if (wt > 0 && wl < 1) { t[0] = -o[3]; t[1] = -o[4]; t[2] = -o[5]; t[3] = o[6]; qmul(t, 4, t, 0, b, 3); qmul(t, 8, t, 4, b, 7); /* 胯差 × 片段的 spine1 */ qnlerp(t, 12, t, 8, b, 7, wl); }
  if (wl > 0) for (let k = 0; k < 3; k++) o[k] += (b[k] - o[k]) * wl;
  for (let i = 0; i < 22; i++) { const u = w[PART[i]]; if (u <= 0) continue; const k = 3 + i * 4; if (i === 1 && wl < 1) qnlerp(o, k, o, k, t, 12, u); else qnlerp(o, k, o, k, b, k, u); }
}
const tmp = new Float32Array(16);

/** 倒流录带：定长环形，一格 = 时刻 + 数据。前 lin 个数线性插值，其余取较早那一格 */
export class Tape {
  private d: F32; private t: Float64Array; private gap: Uint8Array; private h = 0; private n = 0;
  constructor(readonly w: number, readonly lin: number, readonly cap = 5600) { this.d = new Float32Array(w * cap); this.t = new Float64Array(cap); this.gap = new Uint8Array(cap); }
  private i(k: number) { return (this.h + k) % this.cap; }
  clear() { this.n = 0; }
  get from() { return this.n ? this.t[this.h] : Infinity; }
  /** cut：和上一格之间不连续（瞬移、倒流时自己走开过） */
  put(now: number, s: F32, cut: boolean) { while (this.n && this.t[this.i(this.n - 1)] >= now) this.n--; if (this.n && !cut && now - this.t[this.i(this.n - 1)] < .0155) return; if (this.n === this.cap) { this.h = (this.h + 1) % this.cap; this.n--; } const k = this.i(this.n++); this.t[k] = now; this.gap[k] = cut ? 1 : 0; this.d.set(s, k * this.w); }
  /** 取 now 那一刻。没有记录、或正落在断口里返回 false */
  at(now: number, o: F32): boolean {
    const { n, t, w, d } = this; if (!n || now < t[this.h]) return false; let a = 0, b = n - 1; if (now >= t[this.i(b)]) a = b; else while (b - a > 1) { const c = (a + b) >> 1; if (t[this.i(c)] <= now) a = c; else b = c; }
    const i = this.i(a), j = this.i(Math.min(a + 1, n - 1)), f = j === i ? 0 : clamp((now - t[i]) / (t[j] - t[i]), 0, 1); if (j !== i && this.gap[j]) return false; for (let k = 0; k < w; k++) o[k] = k < this.lin ? d[i * w + k] + (d[j * w + k] - d[i * w + k]) * f : d[i * w + k]; return true;
  }
}

/** 三层共同的规矩：save/load 存够恢复现场的状态（不超过 16 个数），松开 R 时从录带里读回来接着演。不许每帧 new */
interface Layer { save(o: F32, i: number): void; load(o: F32, i: number): void; reset(): void; stats(): string }
export const SLOT = 16;
export interface Move extends Layer {
  /** 代替 index.ts 的 move()：读输入，改 body，调 moveCapsule。每个分步一次 */
  drive(dt: number, s: Sense, b: Body): void;
  /** 写出全身姿势和脚的处理方式，并决定身体朝向 b.heading */
  pose(dt: number, s: Sense, b: Body, o: Out): void;
}
export interface Cast extends Layer {
  pose(dt: number, s: Sense, b: Body, o: Out): void;
  /** 现在出手的是哪只手，player.hand() 照它给掌心 */
  readonly palm: 0 | 1;
  /** 把十根手指写进骨架，正向运动学之前调 */
  fingers(): void;
}
export interface Feel extends Layer {
  /** 每一小步最先调。返回 true = 这一步身体归受力层（被掀翻、爬起），move.drive 不跑，由它自己动 body */
  owns(dt: number, s: Sense, b: Body): boolean;
  /** 闲置小动作、顶风、搓手、看热闹：垫在施法下面 */
  under(dt: number, s: Sense, b: Body, o: Out): void;
  /** 趔趄、护头、掀翻：盖在施法上面 */
  over(dt: number, s: Sense, b: Body, o: Out): void;
  /** 被掀翻以后已经挨着地（滑、滚、躺、爬） */
  readonly down: boolean;
  /** 推一把：方向 (x,z)，dv 速度变化（米/秒），d 离爆心多远 */
  shove(s: Sense, b: Body, x: number, z: number, dv: number, d: number): void;
}
/** 造层时拿到的东西。cut 告诉惯性过渡这一步换了源 */
export interface Kit { ctx: Ctx; rig: Rig; cut(hl?: number): void }
