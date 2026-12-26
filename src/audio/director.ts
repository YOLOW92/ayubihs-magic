// 事件 → 声音。按能量和材质挑声音，只让"明显比刚才响"的撞击单独出声，其余并进铺底；按声速延迟，记录历史供倒流倒着放。
// 所有状态都写成游戏时间 now 的函数（起点、终点），倒流回去自然成立，不做特殊恢复。
import type { Bus, GameTime, MatKind, V3, SpellId } from '../core/contracts';
import type { Engine, PlayOpts, Voice } from './engine';
import { Reverse, type Hist } from './reverse';
import { TABLE } from './table';

const C = 340, NEVER = 1e9;
/** 导演需要的外部信息；离线检验时用假的 */
export interface World { time: GameTime; cars?: (pos: V3, r: number, out: V3) => boolean; /** 听者到 pos 之间被楼挡住多少 0..1 */ occl?: (pos: V3) => number }
interface Pend { on: boolean; t: number; name: string; o: PlayOpts; pos: V3 }
/** 素材没解码好的，等一小会儿补放 */
interface Wait { name: string; due: number; real: number; o: PlayOpts; pos: V3 | undefined }
/** e 是攒着没放的能量，w 是最近 0.15 秒的能量，m 是 w 的 0.8 秒均值 */
interface Acc { e: number; w: number; m: number; best: number; x: number; y: number; z: number; since: number; size: number; hit: boolean }
interface Loop { key: string; name: string; pos: V3; gain: number; v: Voice | null; birth: number; until: number; fade: number; rate: number; occT: number; /** 没抢到声部时下次再试的时刻（真实秒） */ retry: number; /** 没有位置 */ flat?: boolean; /** 着火点太多，这一处先不出声 */ mute?: boolean }
/** 一处坍塌。按位置认，不按楼名认：同型号的楼名字一样 */
interface Site { x: number; z: number; /** 离多近算同一处：大楼裂成两三大片往外歪，各报各的 */ r: number; start: number; last: number; slam: number; /** 又一次整体砸地（比第一次还重）的时刻 */ more: number; /** 第一次砸地的能量 */ top: number; floorT: number; mass: number; e: number }
/** 听到的时刻 t 要做的事：k 闷耳，bed 铺底压到多少 */
interface Near { t: number; k: number; bed: number; hold: number }
type Cat = 'conc' | 'metal' | 'car' | 'wood' | 'glass' | 'soft' | 'ice';
const CATS: Cat[] = ['conc', 'metal', 'car', 'wood', 'glass', 'soft', 'ice'];
const CAT: Record<MatKind, Cat> = { concrete: 'conc', tile: 'conc', brick: 'conc', steel: 'metal', glass: 'glass', wood: 'wood', asphalt: 'conc', plastic: 'soft', car: 'car', fabric: 'soft', soil: 'soft' };
/** 两声之间最短间隔、没有突出撞击时多久补一声轻的 */
const GAP: Record<Cat, number> = { conc: 0.085, metal: 0.11, car: 0.12, wood: 0.11, glass: 0.085, soft: 0.14, ice: 0.1 }, LAZY: Record<Cat, number> = { conc: 0.28, metal: 0.45, car: 0.5, wood: 0.5, glass: 0.3, soft: 0.6, ice: 0.3 };
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
/** 能量每涨十倍加 per 分贝，at 处为 0 分贝 */
const lev = (E: number, at: number, per: number) => Math.pow(10, (per * Math.log10(Math.max(1e-3, E) / at)) / 20);
const NL = 600, LD = 0.1;

export class Director {
  private pend: Pend[] = []; private wait: Wait[] = []; private hist: Hist[] = []; private hi = 0; private loops: Loop[] = []; private acc = {} as Record<Cat, Acc>; private sites: Site[] = []; readonly back: Reverse;
  /** 最近的破坏功率（瓦）：roar 收得快，rub 收得慢 */ private roar = 0; private rub = 0; private rub4 = 0; private gls = 0; private eF = 0; private rubP: V3 = [0, 0, 0]; private glsP: V3 = [0, 0, 0]; private rubV: Loop; private glsV: Loop; private roarV: Loop;
  /** 每 0.1 秒一格的破坏功率历史，倒流时让倒放铺底跟着画面起伏 */ private lt = new Float32Array(NL).fill(-1); private lr = new Float32Array(NL); private lu = new Float32Array(NL);
  private rewinding = false; private rewV: Voice | null = null; private lp = 21000; private alarmAt = -99; private lastFz = -9; private lastSp = -9; private lastEx = -9; private slabAt = -9; private subAt = -9; private hush = -9; private lastDust = -9; private real = 0; private frozen: { p: V3; r: number; t: number }[] = []; private outs: { t0: number; t1: number; p: V3; r: number }[] = [];
  private near: Near[] = [];
  constructor(private e: Engine, private w: World, bus: Bus) {
    for (let i = 0; i < 160; i++) this.pend.push({ on: false, t: 0, name: '', o: {}, pos: [0, 0, 0] });
    for (let i = 0; i < 512; i++) this.hist.push({ t: NEVER, name: '', vi: 0, gain: 1, rate: 1, pos: [0, 0, 0], has: false, pr: 0, done: true });
    this.back = new Reverse(e, this.hist); for (const c of CATS) this.acc[c] = { e: 0, w: 0, m: 0, best: 0, x: 0, y: 0, z: 0, since: 9, size: 0, hit: false };
    this.rubV = this.mkLoop('_rub', 'rubble_loop', this.rubP, 0); this.glsV = this.mkLoop('_gls', 'glass_loop', this.glsP, 0); this.roarV = this.mkLoop('_roar', 'roar_loop', this.rubP, 0);
    bus.on('explosion', x => this.explosion(x.pos, x.strength, x.radius)); bus.on('impact', x => { if (!this.icy(x.pos, x.energy > 400)) this.add(CAT[x.mat], x.pos, x.energy, 0); else this.add('ice', x.pos, x.energy, 0); });
    bus.on('fracture', x => { const s = x.size, en = 900 * s * s * s * Math.sqrt(Math.max(1, x.count)) + 250 * Math.hypot(x.vel[0], x.vel[1], x.vel[2]) * s; this.add(this.icy(x.pos, true) ? 'ice' : CAT[x.mat], x.pos, en * (x.mat === 'steel' ? 2 : 1), s); });
    bus.on('glass', x => this.add('glass', x.pos, 700 * x.area, x.area)); bus.on('collapse', x => this.collapse(x.pos, x.mass, x.size));
    bus.on('lightning', x => this.lightning(x.to, x.strength)); bus.on('quake', x => this.quake(x.pos, x.dir, x.length, x.strength)); bus.on('freeze', x => this.freeze(x.pos, x.radius));
    bus.on('blackout', x => { if (this.rewinding) return; const t = this.now; this.at('power_down', x.pos, { gain: 1 }); if (this.outs.length > 32) this.outs.shift(); this.outs.push({ t0: t, t1: t + x.duration, p: [...x.pos], r: x.radius }); });
    bus.on('spark', x => { const t = this.now; if (t - this.lastSp > 0.1 || t < this.lastSp) { this.lastSp = t; this.at('spark', x.pos, { gain: clamp(Math.sqrt(x.count / 30), 0.3, 1.4), rate: this.e.jitter(0.14) }); } });
    bus.on('ignite', x => this.ignite(x.pos, x.radius, x.duration)); bus.on('spell', x => this.spell(x.id, x.phase, x.pos)); bus.on('rewind', x => this.setRewind(x.active)); bus.on('reset', () => this.reset());
    bus.on('dust', x => { const t = this.now; if (x.radius > 3.6 && (t - this.lastDust > 0.9 || t < this.lastDust)) { this.lastDust = t; this.at('whoosh', x.pos, { gain: clamp(x.radius / 14, 0.2, 0.8), rate: clamp(4 / x.radius, 0.3, 0.8), variant: 1 }); } });
  }
  private get now() { return this.w.time.now; }
  /** 有位置的声音：按声速排队，用游戏时间计，慢镜头和倒流自然成立 */
  at(name: string, pos: V3 | null, o: PlayOpts = {}, delay = 0) {
    if (this.rewinding) return; const d = pos ? this.e.dist(pos) / C : 0, t = this.now + delay + d;
    if (delay + d < 0.012) { this.fire(name, pos, o, 0); return; }
    let q: Pend | null = null; for (const p of this.pend) if (!p.on) { q = p; break; } if (!q) return;
    q.on = true; q.t = t; q.name = name; q.o = o; if (pos) { q.pos[0] = pos[0]; q.pos[1] = pos[1]; q.pos[2] = pos[2]; q.o.pos = q.pos; } else q.o.pos = undefined;
  }
  private fire(name: string, pos: V3 | null, o: PlayOpts, when: number): Voice | null {
    const p = pos ? ([pos[0], pos[1], pos[2]] as V3) : undefined, pr = TABLE[name.split('#')[0]]?.pr ?? 0; o.pos = p; o.when = when; if (p && pr >= 5) o.occ = this.w.occl?.(p) ?? 0;
    const v = this.e.start(name, o); if (!v) { if (this.e.miss && this.wait.length < 24) this.wait.push({ name, due: this.now + when, real: this.real, o: { ...o, when: 0 }, pos: p }); return null; }
    this.note(v, this.now + when, o.gain ?? 1, p); return v;
  }
  private note(v: Voice, t: number, gain: number, p?: V3) {
    if (v.loop || v.meta.bus === 'ui') return; const h = this.hist[this.hi++ % this.hist.length]; h.t = t; h.name = v.name; h.vi = v.vi; h.gain = gain; h.rate = v.rate; h.has = !!p; h.pr = v.meta.pr; h.done = false; if (p) { h.pos[0] = p[0]; h.pos[1] = p[1]; h.pos[2] = p[2]; }
    if (h.pr >= 3) this.e.bank.wantRev(v.name, v.vi);
  }
  /** 迟到的补放：短声迟 0.4 秒以内，长声跳过已经过去的部分 */
  private late() {
    for (let i = this.wait.length - 1; i >= 0; i--) {
      const w = this.wait[i], name = this.e.resolve(w.name), k = name ? this.e.bank.any(name) : -1, dt = this.now - w.due; if (k < 0 && this.real - w.real < 5) continue; this.wait.splice(i, 1); if (k < 0 || !name || dt < 0) continue;
      const len = this.e.bank.info[name].v[k].d, r = w.o.rate ?? 1; if (dt > Math.max(0.4, len > 2.5 ? len * 0.4 : 0)) continue; const v = this.e.start(name, { ...w.o, variant: k, pos: w.pos, offset: (w.o.offset ?? 0) + dt * r, fadeIn: dt > 0.03 ? 0.05 : 0 }); if (v) this.note(v, w.due, w.o.gain ?? 1, w.pos);
    }
  }
  private add(c: Cat, p: V3, en: number, size: number) {
    if (this.rewinding || !(en > 0)) return; const a = this.acc[c], d = this.e.dist(p), l = en / (d * d + 40); a.e += en; a.w += en; a.hit = true; if (size > a.size) a.size = size;
    if (l > a.best) { a.best = l; a.x = p[0]; a.y = p[1]; a.z = p[2]; } const b = c === 'glass' ? this.glsP : this.rubP, lv = c === 'glass' ? this.gls * 2500 : this.rub, k = clamp(en / (en + lv * 0.5 + 1), 0.01, 0.6);
    b[0] += (p[0] - b[0]) * k; b[1] += (p[1] - b[1]) * k; b[2] += (p[2] - b[2]) * k; if (c === 'glass') this.gls += en / 2500; else if (c !== 'soft') this.eF += c === 'car' || c === 'wood' ? en * 0.4 : en;
    if (en > 2e3) for (const s of this.sites) if (s.start <= this.now && Math.hypot(s.x - p[0], s.z - p[2]) < s.r) { s.e += en; if (en > 5e4) s.last = this.now; break; }
  }
  /** 每类只放比最近均值突出的撞击；没有突出的就隔一阵补一声轻的，其余能量只推铺底 */
  private flush(dt: number) {
    const now = this.now, kd = Math.exp(-dt / 0.15), km = 1 - Math.exp(-dt / 0.8);
    let storm = 1; for (const l of this.loops) if (now >= l.birth && now < l.until && l.key.startsWith('sp:firestorm')) storm = 5; // 火龙卷里磕磕碰碰的不逐个出声，只留火和风的循环；省下的声部和线程时间都给它
    for (const c of CATS) {
      const a = this.acc[c]; a.since += dt; const calm = now < this.hush && c === 'conc', peak = a.e > (calm ? 5 : 2.2) * a.m, go = a.hit && a.since >= GAP[c] * storm && (peak || (a.since >= LAZY[c] * storm && a.e > 0.4 * a.m)); a.hit = false;
      if (go) { this.voice(c, [a.x, a.y, a.z], a.e, a.size, peak ? 1 : 0.45, calm); a.e = a.best = a.size = a.since = 0; } a.m += (a.w - a.m) * km; a.e *= kd; a.w *= kd; a.best *= kd;
    }
    this.roar = this.roar * Math.exp(-dt / 0.35) + this.eF / 0.35; this.rub = this.rub * Math.exp(-dt / 1.2) + this.eF / 1.2; this.rub4 = this.rub4 * Math.exp(-dt / 4) + this.eF / 4; this.eF = 0; this.gls = Math.min(this.gls, 40) * Math.exp(-dt / 0.8);
    // 楼在往下走、还没砸到底：轰鸣一点点压上来
    let up = 0; for (const s of this.sites) if (now >= s.start && now < s.slam && now - s.start < 4) up = Math.max(up, 0.1 + 0.28 * Math.min(1, (now - s.start) / 2) ** 2);
    this.bed(this.roarV, clamp(Math.max(up, Math.pow(this.roar / 2e7, 0.6)), 0, 1.25)); this.bed(this.rubV, clamp(1.1 * Math.pow(Math.max(this.rub, 0.08 * this.rub4) / 8e6, 0.42), 0, 1.35)); this.bed(this.glsV, clamp(Math.sqrt(this.gls / 10), 0, 1.4));
    const i = Math.floor(now / LD) % NL; if (i >= 0) { this.lt[i] = now; this.lr[i] = this.roar; this.lu[i] = this.rub; }
  }
  private voice(c: Cat, p: V3, E: number, s: number, soft: number, calm: boolean) {
    const j = this.e.jitter(0.07), now = this.now;
    if (c === 'conc') {
      if (E < 220) this.at('concrete_small', p, { gain: soft * clamp(lev(E, 120, 7), 0.12, 1), rate: 1.12 * j });
      else if (E < 45000 || calm || soft < 1 || now - this.slabAt < 0.25) this.at('concrete_break', p, { gain: soft * clamp(lev(E, 9000, 7), 0.25, calm ? 0.8 : 1.3), rate: clamp(Math.pow(4000 / E, 0.07), 0.72, 1.25) * j });
      else { this.slabAt = now; this.at('slab_impact', p, { gain: clamp(lev(E, 1.5e6, 7.5), 0.28, 1.5), rate: clamp(Math.pow(2e5 / E, 0.07), 0.72, 1.12) * j }); if (E > 6e5 && now - this.subAt > 0.7) { this.subAt = now; this.at('sub_boom', p, { gain: clamp(lev(E, 5e6, 7), 0.3, 0.9), rate: j }); } }
    } else if (c === 'metal') { this.at('metal_hit', p, { gain: soft * clamp(lev(E, 6000, 6.5), 0.15, 1.4), rate: clamp(Math.pow(3000 / Math.max(30, E), 0.08), 0.68, 1.4) * j }); if ((s > 1.8 || E > 6e4) && this.e.rand() < 0.35) this.at('metal_groan', p, { gain: 0.8, rate: this.e.jitter(0.16) }, 0.1); }
    else if (c === 'car') { if (E > 3000) { this.at('car_crash', p, { gain: soft * clamp(lev(E, 5e4, 7), 0.35, 1.5), rate: clamp(Math.pow(4e4 / E, 0.05), 0.82, 1.15) * j }); this.alarm(p, 0.4); } else this.at('metal_hit', p, { gain: soft * clamp(lev(E, 3000, 7), 0.12, 0.8), rate: 1.15 * j }); }
    else if (c === 'wood') this.at('wood_break', p, { gain: soft * clamp(lev(E, 3000, 6.5), 0.15, 1.3), rate: clamp(Math.pow(800 / Math.max(20, E), 0.08), 0.75, 1.3) * j });
    else if (c === 'ice') this.at('ice_shatter', p, { gain: soft * clamp(lev(E, 8000, 7), 0.2, 1.4), rate: clamp(Math.pow(3000 / Math.max(50, E), 0.06), 0.75, 1.3) * j });
    else if (c === 'soft') this.at('wood_break', p, { gain: soft * clamp(lev(E, 5e4, 6), 0.06, 0.4), rate: 1.45 * j });
    else { const m2 = E / 700; if (m2 < 1.1) this.at('glass_small', p, { gain: soft * clamp(0.4 + m2 * 0.6, 0.35, 1), rate: j }); else if (m2 < 22) this.at('glass_pane', p, { gain: soft * clamp(0.55 + m2 * 0.045, 0.5, 1.3), rate: clamp(Math.pow(4 / m2, 0.08), 0.85, 1.12) * j }); else this.at('glass_facade', p, { gain: soft * clamp(0.6 + m2 / 120, 0.6, 1.4), rate: j }); }
  }
  private bed(l: Loop, g: number) {
    const on = l.v && l.v.state === 1 && l.v.name === l.name; if (g < 0.05) { if (on) this.e.kill(l.v!, 0.6); l.v = null; return; }
    if (on) this.e.setVol(l.v!, g, g > l.gain ? 0.04 : 0.12); else if (this.real >= l.retry) { l.v = this.e.start(l.name, { pos: l.pos, gain: g, fadeIn: 0.12, rate: this.e.jitter(0.05), force: g > 0.2 }); if (!l.v) l.retry = this.real + 0.15; } /* 铺底不能断：声部少了以后满场碎响会把它挤掉，听着就空了 */ l.gain = g; this.shade(l);
  }
  private shade(l: Loop) { if (!l.v || !this.w.occl || this.real - l.occT < 0.4) return; l.occT = this.real; const o = this.w.occl(l.pos); if (Math.abs(o - l.v.occ) > 0.02) { l.v.occ = o; this.e.setVol(l.v, l.gain, 0.25); } }
  private explosion(p: V3, k: number, radius: number) {
    if (this.rewinding) return; const d = this.e.dist(p), r = clamp(Math.pow(Math.max(0.2, k), -0.1), 0.78, 1.18) * this.e.jitter(0.04), g = clamp(Math.pow(Math.max(0.05, k), 0.35), 0.4, 1.5), now = this.now, soon = now - this.lastEx < 0.12 && now >= this.lastEx; this.lastEx = now;
    if (k >= 2.5) { this.drop('sp:meteor'); this.e.stopAll(0.1, v => v.name === 'meteor_in'); this.at('explosion_huge', p, { gain: g * 0.8, rate: this.e.jitter(0.03) }); this.at('explosion_far', p, { gain: 0.6, rate: 0.8 }, 0.9); }
    else if (d < 38) { this.at('explosion_near', p, { gain: soon ? g * 0.6 : g, rate: r }); if (!soon) this.at('explosion_far', p, { gain: 0.25 * g, rate: 1.05 }, 0.45); }
    else { this.at('explosion_mid', p, { gain: g * clamp(1.25 - d / 160, 0.4, 1), rate: r }); this.at('explosion_far', p, { gain: g * clamp(d / 110, 0.3, 1.1), rate: r }, 0.12); }
    if (!soon) { this.at('sub_boom', p, { gain: g, rate: r }); this.subAt = now; this.near.push({ t: now + d / C, k: clamp((1 - d / Math.max(22, radius * 2.6)) * 1.1, 0, 1) * clamp(k, 0.4, 1), bed: k > 0.4 ? 0.5 : 1, hold: 0.25 }); this.alarm(p, 0.8); }
  }
  private alarm(p: V3, prob: number) { const t = this.now; if (t >= this.alarmAt && t - this.alarmAt < 6) return; if (this.e.rand() > prob) return; const q: V3 = [0, 0, 0]; if (!this.w.cars?.(p, 45, q)) return; this.alarmAt = t; this.at('car_alarm', q, { gain: 1, rate: this.e.jitter(0.05) }, 0.5 + this.e.rand() * 0.9); }
  /** size[1] 是整栋的高度时是"开始塌"，3 米左右时是"某一层被压碎" */
  private collapse(p: V3, mass: number, size: V3) {
    if (this.rewinding) return; const t = this.now; const r = Math.max(15, Math.max(size[0], size[2]) * 0.75); let s: Site | null = null, bd = 1e9; for (const q of this.sites) { const d = Math.hypot(q.x - p[0], q.z - p[2]); if (t >= q.start && t - q.last < 5 && d < Math.max(r, q.r) && d < bd) { bd = d; s = q; } }
    const whole = size[1] > 3.7; if (whole && s) { s.last = t; s.mass = Math.max(s.mass, mass); this.add('conc', p, mass * 300, 2); return; }
    if (!s) { s = { x: p[0], z: p[2], r, start: t, last: t, slam: NEVER, more: -9, top: 0, floorT: -9, mass, e: 0 }; if (this.sites.length > 24) this.sites.shift(); this.sites.push(s); if (whole) { const g = clamp(Math.pow(mass / 700, 0.2), 0.5, 1.2), q: V3 = [p[0], Math.max(1.5, p[1] - size[1] * 0.35), p[2]]; this.at('collapse_crack', q, { gain: g, rate: clamp(Math.pow(mass / 700, -0.07), 0.9, 1.25) * this.e.jitter(0.05) }); this.at('metal_groan', p, { gain: 0.8, rate: 0.85 * this.e.jitter(0.1) }, 0.5); this.alarm(p, 0.7); return; } }
    s.last = t; if (t < s.slam) this.slam(s, p, mass); else if (t - s.floorT > 0.2) { s.floorT = t; this.hush = t + 0.2; this.at('floor_slam', p, { gain: clamp(Math.pow(mass / 600, 0.35), 0.45, 1.15) * (t - Math.max(s.slam, s.more) < 0.8 ? 0.5 : 1), rate: clamp(Math.pow(mass / 500, -0.1), 0.85, 1.25) * this.e.jitter(0.06) }); this.duck(p, 0.6, 0.12); }
  }
  /** 主砸地：由第一次整层压碎或突然的大能量触发；之后只有更重的才再放一次 */
  private slam(s: Site, p: V3, mass: number, again = false) {
    const t = this.now, g = clamp(Math.pow(mass / 700, 0.25), 0.45, 1.2), r = clamp(Math.pow(mass / 700, -0.09), 0.88, 1.35) * (again ? 0.93 : 1); if (again) s.more = t; else { s.slam = t; s.top = 0; } s.floorT = t; this.hush = t + 0.5; this.at('collapse_slam', [s.x, 1, s.z], { gain: g, rate: r * this.e.jitter(0.03) }); this.at('sub_boom', p, { gain: g, rate: 0.85 * r }, 0.01); this.subAt = t; this.duck(p, 0.4, 0.45); this.alarm(p, 0.7);
  }
  private duck(p: V3, bed: number, hold: number) { this.near.push({ t: this.now + this.e.dist(p) / C, k: 0, bed, hold }); }
  /** 没有收到压层事件的坍塌（小物件、侧倒）：看这处突然冒出的能量，再等不到就在落得差不多时兜底 */
  private watch() { const t = this.now; for (const s of this.sites) { const e = s.e; s.e *= 0.6; if (t < s.start || !e) continue; const age = t - s.start, big = clamp(s.mass * 2500, 6e4, 2.4e6);
    if (t >= s.slam) { if (t - s.slam < 0.4) s.top = Math.max(s.top, e); else if (t - Math.max(s.slam, s.more) > 1.2 && e > Math.max(big, s.top * 1.7)) { s.top = e; this.slam(s, [s.x, 1, s.z], s.mass * 0.7, true); } continue; } // 上半截最后整个拍下来，往往比第一下还重
    if (age > 0.7 && (e > big || (age > 3 && e > big * 0.15))) this.slam(s, [s.x, 1, s.z], s.mass * 0.8); } }
  /** 塌完以后十来秒里，零星碎块还在往下掉 */
  private settle(dt: number) { const t = this.now, e = this.e; for (const s of this.sites) { const age = t - s.last; if (t < s.slam || age < 0.6 || age > 14 || e.rand() > dt * 4.5 * Math.exp(-age / 4)) continue; const p: V3 = [s.x + (e.rand() - 0.5) * (s.r + 1), 0.5, s.z + (e.rand() - 0.5) * (s.r + 1)], big = e.rand() < 0.16; this.at(big ? 'concrete_break' : 'concrete_small', p, { gain: (big ? 0.35 : 1.1) * (0.4 + 0.6 * e.rand()), rate: e.jitter(0.2) }); } }
  private lightning(p: V3, k: number) {
    if (this.rewinding) return; const d = this.e.dist(p), g = clamp(k, 0.5, 1.4); if (d < 95) { this.at('thunder_near', p, { gain: g, rate: this.e.jitter(0.05) }); this.at('sub_boom', p, { gain: g * 0.8 }, 0.32); this.near.push({ t: this.now + d / C + 0.3, k: clamp(0.8 - d / 45, 0, 0.7), bed: 0.5, hold: 0.3 }); }
    this.at('thunder_far', p, { gain: g * (d < 95 ? 0.55 : 1), rate: this.e.jitter(0.06) }, d < 95 ? 1.6 : 0); this.at('spark', p, { gain: 1.4 }); this.at('spark', p, { gain: 1, rate: 0.85 }, 0.35); this.alarm(p, 0.6);
  }
  private quake(p: V3, dir: V3, len: number, k: number) {
    const g = clamp(0.7 + k * 0.4, 0.5, 1.4); this.at('quake', [p[0] + dir[0] * len * 0.4, 0, p[2] + dir[2] * len * 0.4], { gain: g, rate: this.e.jitter(0.05) }); this.at('sub_boom', p, { gain: g });
    const n = clamp(Math.round(len / 7), 2, 7); for (let i = 0; i < n; i++) { const u = ((i + 0.4) / n) * len; this.at('ground_crack', [p[0] + dir[0] * u, 0, p[2] + dir[2] * u], { gain: g * (1 - i * 0.07), rate: this.e.jitter(0.13) }, u / 55); } this.alarm(p, 0.6);
  }
  private freeze(p: V3, r: number) { const t = this.now; const f = this.frozen.find(x => Math.hypot(x.p[0] - p[0], x.p[2] - p[2]) < 3) ?? (this.frozen.length < 24 ? (this.frozen.push({ p: [...p], r: 0, t }), this.frozen[this.frozen.length - 1]) : this.frozen[0]); f.r = Math.max(r, t - f.t < 30 ? f.r : 0); f.p[0] = p[0]; f.p[1] = p[1]; f.p[2] = p[2]; f.t = t; if (t - this.lastFz < 0.8 && t >= this.lastFz) return; this.lastFz = t; this.at('frost_spread', p, { gain: clamp(Math.sqrt(r / 6), 0.5, 1.4), rate: this.e.jitter(0.12) }); }
  private icy(p: V3, big: boolean) { if (!big) return false; const t = this.now; for (const f of this.frozen) if (t >= f.t && t - f.t < 25 && Math.hypot(f.p[0] - p[0], f.p[1] - p[1], f.p[2] - p[2]) < f.r) return true; return false; }
  private ignite(p: V3, r: number, dur: number) {
    if (this.rewinding) return; const now = this.now; let n = 0; for (const l of this.loops) if (l.name === 'fire_loop' && now < l.until) { n++; if (now >= l.birth && Math.hypot(l.pos[0] - p[0], l.pos[1] - p[1], l.pos[2] - p[2]) < 5) { l.until = Math.max(l.until, now + dur); l.gain = Math.min(1.5, l.gain + 0.12); return; } }
    this.at('fire_ignite', p, { gain: clamp(r / 3, 0.3, 1), rate: this.e.jitter(0.1) }); if (n < 8) { const l = this.mkLoop('fire' + now, 'fire_loop', [...p], clamp(Math.sqrt(r / 3), 0.4, 1.3)); l.birth = now + 0.15; l.until = now + dur; this.push(l); }
  }
  private mkLoop(key: string, name: string, pos: V3, gain: number): Loop { return { key, name, pos, gain, v: null, birth: -NEVER, until: NEVER, fade: 0.9, rate: 1, occT: -9, retry: 0 }; }
  private push(l: Loop) { if (this.loops.length > 48) { const i = this.loops.findIndex(x => x.until < this.now); if (i >= 0) this.loops.splice(i, 1); } this.loops.push(l); }
  /** 别的模块要的循环声：起止都按游戏时间记，倒流回去照样接着响。pos 每帧重读 */
  loop(name: string, pos: V3 | undefined, gain = 1, rate = 1, delay = 0) {
    const l = this.mkLoop('u', name, pos ?? [0, 0, 0], gain); l.flat = !pos; l.birth = this.now + delay; l.rate = rate; this.push(l);
    return { stop: (fade = 0.4) => { l.until = Math.min(l.until, this.now); l.fade = fade; } };
  }
  /** 法术持续声：charge 起，release 换，end 收。最长 25 秒自动收，防止漏发 end */
  private hold(id: string, name: string, pos: V3, gain = 1, rate = 1, max = 25) { this.drop(id + name); const l = this.mkLoop(id + name, name, pos, gain); l.birth = this.now; l.until = l.birth + max; l.rate = rate; this.push(l); }
  private drop(prefix: string) { for (const l of this.loops) if (l.key.startsWith(prefix)) l.until = Math.min(l.until, this.now); }
  private spell(id: SpellId, ph: 'charge' | 'release' | 'end', p: V3) {
    if (this.rewinding) return; const k = 'sp:' + id + ':'; if (ph === 'end') { this.drop(k); if (id === 'meteor') { this.e.stopAll(0.05, v => v.name === 'meteor_in' || v.name === 'meteor_loop'); this.near.push({ t: this.now, k: 0, bed: 0.03, hold: 0.15 }); } /* 落地前那一瞬声音抽空 */ return; } const c = ph === 'charge'; if (!c) this.drop(k);
    switch (id) {
      case 'blast': if (c) { this.hold(k, 'fire_loop', p, 0.4, 1.25, 8); this.at('fire_ignite', p, { gain: 0.35, rate: 1.4 }); } else this.at('whoosh', p, { gain: 1, rate: 0.8 }); break;
      case 'quake': if (c) this.at('gravity_charge', p, { gain: 0.4, rate: 0.8 }); else this.at('slab_impact', p, { gain: 0.8, rate: 0.9 }); break;
      case 'gravity': if (c) { this.hold(k, 'gravity_loop', p); this.at('gravity_charge', p, { gain: 0.7, rate: this.e.jitter(0.04) }); } else this.at('gravity_release', p, { gain: 1.1 }); break;
      case 'lightning': if (c) this.hold(k, 'spark_loop', p, 1, 1, 8); break;
      case 'wind': this.at('whoosh', p, { gain: 1.1, rate: 0.55, variant: 1 }); this.hold(k, c ? 'wind_loop' : 'tornado_loop', p); break;
      case 'frost': if (c) this.at('frost_spread', p, { gain: 0.5, rate: 1.2 }); else this.at('whoosh', p, { gain: 0.8, rate: 0.7, variant: 1 }); break;
      case 'firestorm': this.hold(k, 'tornado_loop', p, c ? 0.9 : 2.6, c ? 0.95 : 0.8); if (!c) { this.hold(k, 'fire_loop', p, 4.5, 0.7); this.at('fire_ignite', p, { gain: 3, rate: 0.65 }); this.at('explosion_mid', p, { gain: 0.8, rate: 1.2 }); } break;
      case 'shatter': if (c) { this.at('frost_spread', p, { gain: 1.6, rate: 0.9 }); this.at('gravity_charge', p, { gain: 0.5 }); /* 拍地前那一口气，街上的底噪收掉 */ this.near.push({ t: this.now + 1.1, k: 0, bed: 0.05, hold: 0.4 }); } else { this.at('collapse_slam', p, { gain: 0.9, rate: 1.45 }); this.at('ice_shatter', p, { gain: 3, rate: 0.55 }); this.at('ice_shatter', p, { gain: 2, rate: 0.85 }, 0.05); this.at('glass_facade', p, { gain: 1.6, rate: 0.75 }, 0.02); this.at('sub_boom', p, { gain: 1.3 }); } break;
      case 'meteor': if (c) { this.hold(k, 'gravity_loop', p, 0.7, 0.9); this.at('gravity_charge', p, { gain: 0.8, rate: 0.8 }); } else { this.hold(k, 'meteor_loop', p, 1, 1, 14); this.at('meteor_in', p, { gain: 0.9, offset: 1.4 }); } break;
    }
  }
  private setRewind(on: boolean) {
    if (on === this.rewinding) return; this.rewinding = on; const e = this.e, now = this.now;
    if (on) { // 正放的声音全部收掉，历史反着来
      e.stopAll(0.22, v => v.meta.bus !== 'amb'); this.quiet(); for (const l of this.loops) l.v = null; this.rubV.v = this.glsV.v = this.roarV.v = null; this.back.begin(now);
      e.start('rewind_start', { force: true }); this.rewV = e.start('rewind_loop', { gain: 0.6, fadeIn: 0.7, force: true }); return;
    }
    // 之后的历史作废，从这里重新开始。跨着这一刻的长声（坍塌、地裂、滚雷、警报）从中间接着放
    this.back.end(); e.stopAll(0.18, v => v.rev || v.name === 'rewind_loop'); this.rewV = null; e.start('rewind_end', { force: true });
    for (const h of this.hist) { if (h.t > NEVER / 2) continue; if (h.t > now) { h.t = NEVER; h.done = true; continue; } const d = e.bank.info[h.name].v[h.vi].d, off = (now - h.t) * h.rate; if (d > 2.5 && off < d - 0.4 && off > 0.02) e.start(h.name, { pos: h.has ? [...h.pos] : undefined, gain: h.gain, rate: h.rate, variant: h.vi, offset: off, fadeIn: 0.15 }); }
    this.loops = this.loops.filter(l => l.birth <= now); this.sites = this.sites.filter(s => s.start <= now); for (const s of this.sites) { if (s.slam > now) s.slam = NEVER; s.last = Math.min(s.last, now); s.floorT = Math.min(s.floorT, now); if (s.more > now) s.more = -9; s.e = 0; }
    this.outs = this.outs.filter(o => o.t0 <= now); this.frozen = this.frozen.filter(f => f.t <= now); this.slabAt = this.subAt = this.hush = -9; if (this.alarmAt > now) this.alarmAt = -99; const i = this.level(now); this.roar = i < 0 ? 0 : this.lr[i]; this.rub = i < 0 ? 0 : this.lu[i];
  }
  /** now 那一刻的破坏功率存在哪一格 */
  private level(now: number) { const i = ((Math.floor(now / LD) % NL) + NL) % NL; return Math.abs(this.lt[i] - now) < 2 * LD ? i : -1; }
  private quiet() { for (const p of this.pend) p.on = false; this.wait.length = this.near.length = 0; for (const c of CATS) { const a = this.acc[c]; a.e = a.w = a.m = a.best = a.size = 0; a.hit = false; } this.roar = this.rub = this.rub4 = this.gls = this.eF = 0; }
  private rewind() {
    const t = this.w.time, sp = t.realDt > 0 ? clamp(-t.dt / t.realDt, 0.05, 6) : 1, v = this.rewV, i = this.level(t.now);
    if (v && v.state === 1 && v.src && v.name === 'rewind_loop') { v.src.playbackRate.setTargetAtTime(clamp(0.8 + sp * 0.16, 0.7, 1.7), this.e.ctx.currentTime, 0.1); this.e.setVol(v, t.dt === 0 ? 0.07 : i < 0 ? 0.5 : clamp(0.45 + 1.1 * Math.pow(this.lr[i] / 2e7, 0.4), 0.45, 1.5), 0.08); }
    this.back.update(t.now, t.dt, t.realDt);
  }
  private reset() { this.e.stopAll(0.3, v => v.meta.bus !== 'amb'); this.quiet(); this.loops.length = this.sites.length = this.outs.length = this.frozen.length = 0; for (const h of this.hist) { h.t = NEVER; h.done = true; } this.lt.fill(-1); this.alarmAt = -99; this.rubV.v = this.glsV.v = this.roarV.v = null; }
  update() {
    const t = this.w.time, e = this.e, dt = Math.min(0.1, Math.max(0, t.dt)); this.real += t.realDt;
    const slow = this.rewinding ? 1 : clamp(t.scale, 0.05, 1); e.setRate(slow > 0.97 ? 1 : clamp(Math.pow(slow, 0.55), 0.38, 1)); // 慢镜头：降速降调加低通
    const lp = this.rewinding ? 9000 : slow > 0.97 ? 21000 : 21000 * Math.pow(slow, 1.35); if (Math.abs(lp - this.lp) > 60) { this.lp = lp; e.setTone(lp); }
    if (this.rewinding) { this.rewind(); return; }
    this.watch(); this.settle(dt); this.flush(dt); if (this.wait.length) this.late(); const ahead = Math.max(dt, 0.004), sc = Math.max(0.05, t.scale);
    for (const p of this.pend) if (p.on && p.t <= t.now + ahead) { p.on = false; const o = p.o; p.o = {}; this.fire(p.name, o.pos ? p.pos : null, o, Math.max(0, p.t - t.now) / sc); }
    for (let i = this.near.length - 1; i >= 0; i--) { const n = this.near[i]; if (n.t > t.now) continue; this.near.splice(i, 1); if (n.k > 0.08) e.deafen(n.k); if (n.bed < 0.45 || n.k > 0) e.duck('amb', 0.35, 0.8, 1.1); if (n.bed < 1) e.duck('bed', n.bed, n.hold, 0.22); }
    if ((this.fireT -= t.realDt) < 0) { this.fireT = .3; this.fires(); }
    for (let i = this.loops.length - 1; i >= 0; i--) {
      const l = this.loops[i], on = t.now >= l.birth && t.now < l.until && !l.mute, alive = l.v && l.v.state === 1 && l.v.name === l.name;
      if (on && !alive) { l.v = null; if (this.real >= l.retry) { l.v = e.start(l.name, { pos: l.flat ? undefined : l.pos, gain: l.gain, rate: l.rate, loop: true, fadeIn: 0.35 }); if (!l.v) l.retry = this.real + 0.2; } } else if (!on && l.v) { if (alive) e.kill(l.v, l.fade); l.v = null; } if (on) this.shade(l);
      if (t.now > l.until + 70) this.loops.splice(i, 1); // 停了的留 70 秒，倒回去还能接着响
    }
  }
  /** 满街着火时只有最近两处出声，别的反正被盖住。正在响的让三米，免得来回换 */ private fireT = 0;
  private fires() { const now = this.now; let a: Loop | null = null, b: Loop | null = null, da = 1e9, db = 1e9; for (const l of this.loops) { if (l.name !== 'fire_loop' || l.key.startsWith('sp:') || now < l.birth || now >= l.until) continue; const d = this.e.dist(l.pos) - (l.v ? 3 : 0); l.mute = true; if (d < da) { b = a; db = da; a = l; da = d; } else if (d < db) { b = l; db = d; } } if (a) a.mute = false; if (b) b.mute = false; }
  /** 音频没在跑（没解锁、切到后台）时丢掉积压，免得恢复时一起炸响 */
  idle() { this.quiet(); }
  /** 这个位置现在停电没有 */
  dark(p: V3) { const t = this.now; for (const o of this.outs) if (t >= o.t0 && t < o.t1 && Math.hypot(o.p[0] - p[0], o.p[2] - p[2]) < o.r) return true; return false; }
}
