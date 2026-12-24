// 事件 → 声音。按能量和材质挑声音，同类合并，按声速延迟，记录历史供倒流倒着放。
import type { Bus, GameTime, MatKind, V3, SpellId } from '../core/contracts';
import type { Engine, PlayOpts, Voice } from './engine';
import { TABLE } from './table';

const C = 340;
/** 导演需要的外部信息；离线检验时用假的 */
export interface World { time: GameTime; cars?: (pos: V3, r: number, out: V3) => boolean }
interface Pend { on: boolean; t: number; name: string; o: PlayOpts; pos: V3 }
interface Hist { t: number; name: string; vi: number; gain: number; rate: number; pos: V3; has: boolean; pr: number; done: boolean }
interface Acc { e: number; best: number; x: number; y: number; z: number; age: number; since: number; size: number; n: number }
interface Loop { key: string; name: string; pos: V3; gain: number; v: Voice | null; birth: number; until: number; kill: boolean; rate: number }
type Cat = 'conc' | 'metal' | 'car' | 'wood' | 'glass' | 'soft' | 'ice';
const CATS: Cat[] = ['conc', 'metal', 'car', 'wood', 'glass', 'soft', 'ice'];
const CAT: Record<MatKind, Cat> = { concrete: 'conc', tile: 'conc', brick: 'conc', steel: 'metal', glass: 'glass', wood: 'wood', asphalt: 'conc', plastic: 'soft', car: 'car', fabric: 'soft', soil: 'soft' };
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

export class Director {
  private pend: Pend[] = []; private hist: Hist[] = []; private hi = 0; private loops: Loop[] = []; private acc = {} as Record<Cat, Acc>;
  private rub = 0; private gls = 0; private rubP: V3 = [0, 0, 0]; private glsP: V3 = [0, 0, 0]; private rubV: Loop; private glsV: Loop; private lastCollapse = new Map<string, number>();
  private rewinding = false; private rewV: Voice | null = null; private lp = 21000; private alarmAt = -99; private quietUntil = -99; private lastFz = -9; private lastSp = -9; private lastEx = -9; private lastDust = -9; private real = 0; private frozen: { p: V3; r: number; t: number }[] = [];
  private tmp: V3 = [0, 0, 0];
  constructor(private e: Engine, private w: World, bus: Bus) {
    for (let i = 0; i < 160; i++) this.pend.push({ on: false, t: 0, name: '', o: {}, pos: [0, 0, 0] });
    for (let i = 0; i < 512; i++) this.hist.push({ t: 1e9, name: '', vi: 0, gain: 1, rate: 1, pos: [0, 0, 0], has: false, pr: 0, done: true });
    for (const c of CATS) this.acc[c] = { e: 0, best: 0, x: 0, y: 0, z: 0, age: 0, since: 9, size: 0, n: 0 };
    this.rubV = this.mkLoop('_rub', 'rubble_loop', this.rubP, 0); this.glsV = this.mkLoop('_gls', 'glass_loop', this.glsP, 0);
    bus.on('explosion', x => this.explosion(x.pos, x.strength, x.radius)); bus.on('impact', x => { if (!this.icy(x.pos, x.energy > 400)) this.add(CAT[x.mat], x.pos, x.energy, 0); else this.add('ice', x.pos, x.energy, 0); });
    bus.on('fracture', x => { const s = x.size, en = 900 * s * s * s * Math.sqrt(Math.max(1, x.count)) + 250 * Math.hypot(x.vel[0], x.vel[1], x.vel[2]) * s; this.add(this.icy(x.pos, true) ? 'ice' : CAT[x.mat], x.pos, en * (x.mat === 'steel' ? 2 : 1), s); });
    bus.on('glass', x => this.add('glass', x.pos, 700 * x.area, x.area)); bus.on('collapse', x => this.collapse(x.pos, x.mass, x.building, x.size));
    bus.on('lightning', x => this.lightning(x.to, x.strength)); bus.on('quake', x => this.quake(x.pos, x.dir, x.length, x.strength)); bus.on('freeze', x => this.freeze(x.pos, x.radius));
    bus.on('blackout', x => { this.at('power_down', x.pos, { gain: 1 }); this.quietUntil = this.w.time.now + x.duration; }); bus.on('spark', x => { const t = this.w.time.now; if (t - this.lastSp > 0.07 || t < this.lastSp) { this.lastSp = t; this.at('spark', x.pos, { gain: clamp(Math.sqrt(x.count / 30), 0.4, 1.4), rate: this.e.jitter(0.14) }); } });
    bus.on('ignite', x => this.ignite(x.pos, x.radius, x.duration)); bus.on('spell', x => this.spell(x.id, x.phase, x.pos)); bus.on('rewind', x => this.setRewind(x.active)); bus.on('reset', () => this.reset());
    bus.on('dust', x => { const t = this.w.time.now; if (x.radius > 4 && (t - this.lastDust > 0.5 || t < this.lastDust)) { this.lastDust = t; this.at('whoosh', x.pos, { gain: clamp(x.radius / 12, 0.25, 0.9), rate: clamp(5 / x.radius, 0.35, 0.8), variant: 1 }); } });
  }
  /** 有位置的声音：按声速排队，用游戏时间计，慢镜头和倒流自然成立 */
  at(name: string, pos: V3 | null, o: PlayOpts = {}, delay = 0) {
    if (this.rewinding) return; const now = this.w.time.now, d = pos ? this.e.dist(pos) / C : 0, t = now + delay + d;
    if (delay + d < 0.012) { this.fire(name, pos, o, 0); return; }
    let q: Pend | null = null; for (const p of this.pend) if (!p.on) { q = p; break; } if (!q) return;
    q.on = true; q.t = t; q.name = name; q.o = o; if (pos) { q.pos[0] = pos[0]; q.pos[1] = pos[1]; q.pos[2] = pos[2]; q.o.pos = q.pos; } else q.o.pos = undefined;
  }
  private fire(name: string, pos: V3 | null, o: PlayOpts, when: number): Voice | null {
    const p = pos ? ([pos[0], pos[1], pos[2]] as V3) : undefined; o.pos = p; o.when = when; const v = this.e.start(name, o); if (!v) return null;
    if (!v.loop && v.meta.bus !== 'ui') { const h = this.hist[this.hi++ % this.hist.length]; h.t = this.w.time.now + when; h.name = v.name; h.vi = v.vi; h.gain = o.gain ?? 1; h.rate = v.rate; h.has = !!p; h.pr = v.meta.pr; h.done = false; if (p) { h.pos[0] = p[0]; h.pos[1] = p[1]; h.pos[2] = p[2]; } }
    return v;
  }
  private add(c: Cat, p: V3, en: number, size: number) {
    if (this.rewinding || !(en > 0)) return; const a = this.acc[c], d = this.e.dist(p), l = en / (d * d + 40); a.e += en; a.n++; if (size > a.size) a.size = size;
    if (l > a.best) { a.best = l; a.x = p[0]; a.y = p[1]; a.z = p[2]; } const b = c === 'glass' ? this.glsP : this.rubP, lv = c === 'glass' ? this.gls : this.rub, k = clamp(en / (en + lv * 2000 + 1), 0.02, 0.6);
    b[0] += (p[0] - b[0]) * k; b[1] += (p[1] - b[1]) * k; b[2] += (p[2] - b[2]) * k; if (c === 'glass') this.gls += en / 2500; else if (c === 'conc' || c === 'ice' || c === 'metal') this.rub += en / 9000;
  }
  /** 每类每帧最多放一个最响的，其余能量并进去；间隔太近就攒着，攒着的响很多才插队 */
  private flush(dt: number) {
    for (const c of CATS) {
      const a = this.acc[c]; a.since += dt; if (!a.e) continue; a.age += dt; const gap = c === 'conc' ? 0.055 : c === 'glass' ? 0.07 : 0.09; if (a.since < gap) { if (a.age > 0.25) { a.e = a.best = a.age = a.size = a.n = 0; } continue; }
      const p: V3 = [a.x, a.y, a.z], E = a.e, s = a.size, L = Math.log10(Math.max(1, E)), j = this.e.jitter(0.07); a.e = a.best = a.age = a.size = a.n = 0; a.since = 0;
      if (c === 'conc') {
        if (E < 220) this.at('concrete_small', p, { gain: clamp((L - 0.6) * 0.55, 0.12, 1), rate: 1.12 * j });
        else if (E < 45000) this.at('concrete_break', p, { gain: clamp((L - 1.4) * 0.42, 0.3, 1.25), rate: clamp(Math.pow(4000 / E, 0.07), 0.8, 1.25) * j });
        else { this.at('slab_impact', p, { gain: clamp((L - 3.4) * 0.6, 0.6, 1.7), rate: clamp(Math.pow(2e5 / E, 0.07), 0.72, 1.12) * j }); if (E > 4e5) this.at('sub_boom', p, { gain: clamp((L - 5) * 0.6, 0.35, 1), rate: j }); }
      } else if (c === 'metal') { this.at('metal_hit', p, { gain: clamp((L - 1) * 0.33, 0.15, 1.4), rate: clamp(Math.pow(3000 / Math.max(30, E), 0.08), 0.68, 1.4) * j }); if ((s > 1.8 || E > 6e4) && this.e.rand() < 0.35) this.at('metal_groan', p, { gain: 0.8, rate: this.e.jitter(0.16) }, 0.1); }
      else if (c === 'car') { if (E > 3000) { this.at('car_crash', p, { gain: clamp((L - 2.6) * 0.5, 0.35, 1.5), rate: clamp(Math.pow(4e4 / E, 0.05), 0.82, 1.15) * j }); this.alarm(p, 0.4); } else this.at('metal_hit', p, { gain: clamp((L - 1) * 0.3, 0.12, 0.8), rate: 1.15 * j }); }
      else if (c === 'wood') this.at('wood_break', p, { gain: clamp((L - 1) * 0.35, 0.15, 1.3), rate: clamp(Math.pow(800 / Math.max(20, E), 0.08), 0.75, 1.3) * j });
      else if (c === 'ice') this.at('ice_shatter', p, { gain: clamp((L - 1.4) * 0.4, 0.2, 1.4), rate: clamp(Math.pow(3000 / Math.max(50, E), 0.06), 0.75, 1.3) * j });
      else if (c === 'soft') this.at('wood_break', p, { gain: clamp((L - 1.5) * 0.15, 0.06, 0.4), rate: 1.45 * j });
      else { const m2 = E / 700; if (m2 < 1.1) this.at('glass_small', p, { gain: clamp(0.4 + m2 * 0.6, 0.35, 1), rate: j }); else if (m2 < 22) this.at('glass_pane', p, { gain: clamp(0.55 + m2 * 0.045, 0.5, 1.3), rate: clamp(Math.pow(4 / m2, 0.08), 0.85, 1.12) * j }); else this.at('glass_facade', p, { gain: clamp(0.6 + m2 / 120, 0.6, 1.4), rate: j }); }
    }
    // 碎石和碎玻璃的铺底：跟着最近的破坏量涨落，成百上千块碎片不用一块一声
    this.rub = Math.min(this.rub, 60) * Math.exp(-dt / 1.1); this.gls = Math.min(this.gls, 40) * Math.exp(-dt / 0.8);
    this.bed(this.rubV, clamp(Math.sqrt(this.rub / 14), 0, 1.5)); this.bed(this.glsV, clamp(Math.sqrt(this.gls / 10), 0, 1.4));
  }
  private bed(l: Loop, g: number) { if (g > 0.06) { l.kill = false; if (!l.v || l.v.state !== 1 || l.v.name !== l.name) { l.v = this.e.start(l.name, { pos: l.pos, gain: g, fadeIn: 0.12, rate: this.e.jitter(0.05) }); } else this.e.setVol(l.v, g, 0.1); } else if (l.v) { if (l.v.name === l.name) this.e.kill(l.v, 0.6); l.v = null; } }
  private explosion(p: V3, k: number, radius: number) {
    if (this.rewinding) return; const d = this.e.dist(p), r = clamp(Math.pow(Math.max(0.2, k), -0.1), 0.78, 1.18) * this.e.jitter(0.04), g = clamp(Math.pow(Math.max(0.05, k), 0.35), 0.4, 1.5), now = this.w.time.now, soon = now - this.lastEx < 0.12 && now >= this.lastEx; this.lastEx = now;
    if (k >= 2.5) { this.drop('sp:meteor'); this.e.stopAll(0.1, v => v.name === 'meteor_in'); this.at('explosion_huge', p, { gain: g * 0.8, rate: this.e.jitter(0.03) }); this.at('explosion_far', p, { gain: 0.6, rate: 0.8 }, 0.9); }
    else if (d < 38) { this.at('explosion_near', p, { gain: soon ? g * 0.6 : g, rate: r }); if (!soon) this.at('explosion_far', p, { gain: 0.32 * g, rate: 1.05 }, 0.45); }
    else { this.at('explosion_mid', p, { gain: g * clamp(1.25 - d / 160, 0.4, 1), rate: r }); this.at('explosion_far', p, { gain: g * clamp(d / 110, 0.3, 1.1), rate: r }, 0.12); }
    if (!soon) { this.at('sub_boom', p, { gain: g, rate: r }); this.near.push({ t: now + d / C, k: clamp((1 - d / Math.max(22, radius * 2.6)) * 1.1, 0, 1) * clamp(k, 0.4, 1) }); this.alarm(p, 0.8); }
  }
  private near: { t: number; k: number }[] = [];
  private alarm(p: V3, prob: number) { const t = this.w.time.now; if (t >= this.alarmAt && t - this.alarmAt < 6) return; if (this.e.rand() > prob) return; const q: V3 = [0, 0, 0]; if (!this.w.cars?.(p, 45, q)) return; this.alarmAt = t; this.at('car_alarm', q, { gain: 1, rate: this.e.jitter(0.05) }, 0.5 + this.e.rand() * 0.9); }
  private collapse(p: V3, mass: number, b: string, size: V3) {
    if (this.rewinding) return; const t = this.w.time.now, l = this.lastCollapse.get(b); if (l !== undefined && t >= l && t - l < 5) { this.add('conc', p, mass * 900, 2); return; } this.lastCollapse.set(b, t);
    const big = mass > 260, g = clamp(Math.pow(mass / (big ? 900 : 120), 0.22), 0.6, 1.35); this.at(big ? 'collapse' : 'collapse_small', [p[0], p[1] + size[1] * 0.2, p[2]], { gain: g, rate: this.e.jitter(0.05) }); this.at('metal_groan', p, { gain: 0.9, rate: 0.85 * this.e.jitter(0.1) }, 0.05); this.at('sub_boom', p, { gain: g * 0.8, rate: 0.85 }, big ? 1 : 0.5); this.alarm(p, 0.7);
  }
  private lightning(p: V3, k: number) {
    if (this.rewinding) return; const d = this.e.dist(p), g = clamp(k, 0.5, 1.4); if (d < 95) { this.at('thunder_near', p, { gain: g, rate: this.e.jitter(0.05) }); this.at('sub_boom', p, { gain: g * 0.8 }, 0.32); this.near.push({ t: this.w.time.now + d / C + 0.3, k: clamp(0.8 - d / 45, 0, 0.7) }); }
    this.at('thunder_far', p, { gain: g * (d < 95 ? 0.55 : 1), rate: this.e.jitter(0.06) }, d < 95 ? 1.6 : 0); this.at('spark', p, { gain: 1.4 }); this.at('spark', p, { gain: 1, rate: 0.85 }, 0.35); this.alarm(p, 0.6);
  }
  private quake(p: V3, dir: V3, len: number, k: number) {
    const g = clamp(0.7 + k * 0.4, 0.5, 1.4); this.at('quake', [p[0] + dir[0] * len * 0.4, 0, p[2] + dir[2] * len * 0.4], { gain: g, rate: this.e.jitter(0.05) }); this.at('sub_boom', p, { gain: g });
    const n = clamp(Math.round(len / 7), 2, 7); for (let i = 0; i < n; i++) { const u = ((i + 0.4) / n) * len; this.at('ground_crack', [p[0] + dir[0] * u, 0, p[2] + dir[2] * u], { gain: g * (1 - i * 0.07), rate: this.e.jitter(0.13) }, u / 55); } this.alarm(p, 0.6);
  }
  private freeze(p: V3, r: number) { const t = this.w.time.now; const f = this.frozen.find(x => Math.hypot(x.p[0] - p[0], x.p[2] - p[2]) < 3) ?? (this.frozen.length < 24 ? (this.frozen.push({ p: [...p], r: 0, t }), this.frozen[this.frozen.length - 1]) : this.frozen[0]); f.r = Math.max(r, t - f.t < 30 ? f.r : 0); f.p[0] = p[0]; f.p[1] = p[1]; f.p[2] = p[2]; f.t = t; if (t - this.lastFz < 0.8 && t >= this.lastFz) return; this.lastFz = t; this.at('frost_spread', p, { gain: clamp(Math.sqrt(r / 6), 0.5, 1.4), rate: this.e.jitter(0.12) }); }
  private icy(p: V3, big: boolean) { if (!big) return false; const t = this.w.time.now; for (const f of this.frozen) if (t >= f.t && t - f.t < 25 && Math.hypot(f.p[0] - p[0], f.p[1] - p[1], f.p[2] - p[2]) < f.r) return true; return false; }
  private ignite(p: V3, r: number, dur: number) {
    if (this.rewinding) return; const now = this.w.time.now; let n = 0; for (const l of this.loops) if (l.name === 'fire_loop' && now < l.until) { n++; if (Math.hypot(l.pos[0] - p[0], l.pos[1] - p[1], l.pos[2] - p[2]) < 5) { l.until = Math.max(l.until, now + dur); l.gain = Math.min(1.5, l.gain + 0.12); return; } }
    this.at('fire_ignite', p, { gain: clamp(r / 3, 0.3, 1), rate: this.e.jitter(0.1) }); if (n < 8) { const l = this.mkLoop('fire' + now, 'fire_loop', [...p], clamp(Math.sqrt(r / 3), 0.4, 1.3)); l.birth = now + 0.15; l.until = now + dur; this.loops.push(l); }
  }
  private mkLoop(key: string, name: string, pos: V3, gain: number): Loop { return { key, name, pos, gain, v: null, birth: -1e9, until: 1e9, kill: false, rate: 1 }; }
  /** 法术持续声：charge 起，release 换，end 收。最长 25 秒自动收，防止漏发 end */
  private hold(id: string, name: string, pos: V3, gain = 1, rate = 1, max = 25) { this.drop(id + name); const l = this.mkLoop(id + name, name, pos, gain); l.birth = this.w.time.now; l.until = l.birth + max; l.rate = rate; this.loops.push(l); }
  private drop(prefix: string) { for (const l of this.loops) if (l.key.startsWith(prefix)) l.kill = true; }
  private spell(id: SpellId, ph: 'charge' | 'release' | 'end', p: V3) {
    if (this.rewinding) return; const k = 'sp:' + id + ':'; if (ph === 'end') { this.drop(k); return; } const c = ph === 'charge'; if (!c) this.drop(k);
    switch (id) {
      case 'blast': if (c) { this.hold(k, 'fire_loop', p, 0.4, 1.25, 8); this.at('fire_ignite', p, { gain: 0.35, rate: 1.4 }); } else this.at('whoosh', p, { gain: 1, rate: 0.8 }); break;
      case 'quake': if (c) this.at('gravity_charge', p, { gain: 0.4, rate: 0.8 }); else this.at('slab_impact', p, { gain: 0.8, rate: 0.9 }); break;
      case 'gravity': if (c) { this.hold(k, 'gravity_loop', p); this.at('gravity_charge', p, { gain: 0.7, rate: this.e.jitter(0.04) }); } else this.at('gravity_release', p, { gain: 1.1 }); break;
      case 'lightning': if (c) this.hold(k, 'spark_loop', p, 1, 1, 8); break;
      case 'wind': this.at('whoosh', p, { gain: 1.1, rate: 0.55, variant: 1 }); this.hold(k, c ? 'wind_loop' : 'tornado_loop', p); break;
      case 'frost': if (c) this.at('frost_spread', p, { gain: 0.5, rate: 1.2 }); else this.at('whoosh', p, { gain: 0.8, rate: 0.7, variant: 1 }); break;
      case 'firestorm': this.hold(k, 'tornado_loop', p, c ? 0.5 : 1.1, 0.95); this.hold(k, 'fire_loop', p, c ? 0.6 : 1.7, 0.8); if (!c) this.at('fire_ignite', p, { gain: 1.5, rate: 0.8 }); break;
      case 'shatter': if (c) { this.at('frost_spread', p, { gain: 0.9, rate: 0.9 }); this.at('gravity_charge', p, { gain: 0.5 }); } else { this.at('ice_shatter', p, { gain: 1.4, rate: 0.75 }); this.at('sub_boom', p, {}); } break;
      case 'meteor': if (c) { this.hold(k, 'gravity_loop', p, 0.7, 0.9); this.at('gravity_charge', p, { gain: 0.8, rate: 0.8 }); } else { this.hold(k, 'meteor_loop', p, 1, 1, 14); this.at('meteor_in', p, { gain: 0.9, offset: 1.4 }); } break;
    }
  }
  private setRewind(on: boolean) {
    if (on === this.rewinding) return; this.rewinding = on; const e = this.e;
    if (on) { // 正放的声音全部收掉，历史反着来
      e.stopAll(0.22, v => v.meta.bus !== 'amb'); for (const p of this.pend) p.on = false; for (const l of this.loops) l.v = null; this.rubV.v = this.glsV.v = null; this.rub = this.gls = 0; for (const c of CATS) { const a = this.acc[c]; a.e = a.best = a.n = 0; } this.near.length = 0;
      for (const h of this.hist) h.done = !(h.t <= this.w.time.now); e.start('rewind_start', { force: true }); this.rewV = e.start('rewind_loop', { gain: 1, fadeIn: 0.7, force: true });
    } else { // 之后的历史作废，从这里重新开始
      const now = this.w.time.now; e.stopAll(0.18, v => v.rev || v.name === 'rewind_loop'); this.rewV = null; e.start('rewind_end', { force: true }); for (const h of this.hist) if (h.t > now) { h.t = 1e9; h.done = true; }
      this.loops = this.loops.filter(l => l.birth <= now); for (const [k, t] of this.lastCollapse) if (t > now) this.lastCollapse.delete(k); this.frozen = this.frozen.filter(f => f.t <= now); if (this.quietUntil > now + 60) this.quietUntil = now;
    }
  }
  private rewind() {
    const t = this.w.time, now = t.now, sp = t.realDt > 0 ? clamp(-t.dt / t.realDt, 0.05, 6) : 1, r = clamp(Math.pow(sp, 0.55), 0.6, 2.2); let n = 0;
    if (this.rewV && this.rewV.state === 1 && this.rewV.src) this.rewV.src.playbackRate.setTargetAtTime(clamp(0.8 + sp * 0.16, 0.7, 1.7), this.e.ctx.currentTime, 0.1);
    for (const v of this.e.voices) if (v.state === 1 && v.rev) n++;
    for (const h of this.hist) {
      if (h.done || h.t > 1e8) continue; if (now <= h.t) { h.done = true; continue; } if (h.pr < 3 || n >= 14) continue;
      const inf = this.e.bank.info[h.name].v[h.vi].d, seg = Math.min(inf, h.pr >= 8 ? 3.6 : 1.8), rr = h.rate * r; if ((now - h.t) / sp > seg / rr) continue; // 让倒放的收尾正好落在事件发生的那一刻
      const left = Math.min(seg, ((now - h.t) / sp) * rr); if (left < 0.08) { h.done = true; continue; } h.done = true; if (this.e.start(h.name, { pos: h.has ? h.pos : undefined, gain: h.gain * 0.8, rate: rr, reverse: true, variant: h.vi, offset: inf - left, dur: left, fadeIn: Math.min(0.25, left / rr / 3) })) n++;
    }
  }
  private reset() { this.e.stopAll(0.3, v => v.meta.bus !== 'amb'); for (const p of this.pend) p.on = false; this.loops.length = 0; for (const h of this.hist) { h.t = 1e9; h.done = true; } this.lastCollapse.clear(); this.frozen.length = 0; this.rub = this.gls = 0; this.quietUntil = this.alarmAt = -99; this.rubV.v = this.glsV.v = null; }
  update() {
    const t = this.w.time, e = this.e, dt = Math.min(0.1, Math.max(0, t.dt)); this.real += t.realDt;
    const slow = this.rewinding ? 1 : clamp(t.scale, 0.05, 1); e.setRate(slow > 0.97 ? 1 : clamp(Math.pow(slow, 0.55), 0.38, 1)); // 慢镜头：降速降调加低通
    const lp = this.rewinding ? 9000 : slow > 0.97 ? 21000 : 21000 * Math.pow(slow, 1.35); if (Math.abs(lp - this.lp) > 60) { this.lp = lp; e.setTone(lp); }
    if (this.rewinding) { this.rewind(); return; }
    this.flush(dt); const ahead = Math.max(dt, 0.004), sc = Math.max(0.05, t.scale);
    for (const p of this.pend) if (p.on && p.t <= t.now + ahead) { p.on = false; const o = p.o; p.o = {}; this.fire(p.name, o.pos ? p.pos : null, o, Math.max(0, p.t - t.now) / sc); }
    for (let i = this.near.length - 1; i >= 0; i--) if (this.near[i].t <= t.now) { const k = this.near[i].k; this.near.splice(i, 1); if (k > 0.08) e.deafen(k); e.duck('amb', 0.35, 0.8, 1.1); }
    for (let i = this.loops.length - 1; i >= 0; i--) {
      const l = this.loops[i], on = !l.kill && t.now >= l.birth && t.now < l.until, alive = l.v && l.v.state === 1 && l.v.name === l.name;
      if (on && !alive) l.v = e.start(l.name, { pos: l.pos, gain: l.gain, rate: l.rate, fadeIn: 0.35 }); else if (!on && l.v) { if (alive) e.kill(l.v, 0.9); l.v = null; }
      if (l.kill || t.now > l.until + 70) this.loops.splice(i, 1); // 烧完的留 70 秒，倒回去还能接着烧
    }
  }
  /** 音频没在跑（没解锁、切到后台）时丢掉积压，免得恢复时一起炸响 */
  idle() { for (const p of this.pend) p.on = false; for (const c of CATS) { const a = this.acc[c]; a.e = a.best = a.n = 0; } this.near.length = 0; this.rub = this.gls = 0; }
  get dark() { return this.w.time.now < this.quietUntil; }
  statsStr() { let n = 0; for (const p of this.pend) if (p.on) n++; return `${n} 待发 ${this.loops.length} 循环`; }
}
export { TABLE };
