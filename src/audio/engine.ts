// WebAudio 图和声部池。只依赖 BaseAudioContext，所以离线渲染检验跑的是同一套代码。
import type { V3 } from '../core/contracts';
import { mulberry } from '../core/bus';
import { Bank } from './bank';
import { makeIR } from './ir';
import { ALIAS, TABLE, type Meta } from './table';

const CAP = 32, POOL = 42, HRTF = 8;
export interface PlayOpts { pos?: V3; gain?: number; rate?: number; loop?: boolean; when?: number; offset?: number; dur?: number; fadeIn?: number; reverse?: boolean; /** 倒放时只放最后这么多秒素材 */ left?: number; /** 被楼挡住的程度 0..1 */ occ?: number; variant?: number; bus?: Meta['bus']; force?: boolean }
export interface Voice {
  src: AudioBufferSourceNode | null; lp: BiquadFilterNode; g: GainNode; pan: PannerNode; dir: GainNode; wide: GainNode; rv: GainNode; far: GainNode; out: GainNode;
  hrtf: boolean; state: 0 | 1 | 2; name: string; vi: number; meta: Meta; pos: V3 | null; occ: number; lvl: number; gain: number; rate: number; loud: number; loop: boolean; rev: boolean; bus: string; id: number; started: number; endAt: number; onEnd: (e: Event) => void;
}
/** 慢镜头只拖慢特效，界面声和环境底噪照常。起声和改速率都用这一个判断 */
const slowable = (m: Meta) => m.bus !== 'ui' && m.bus !== 'amb';
const setT = (p: AudioParam, v: number, t: number, tau: number) => p.setTargetAtTime(v, t, tau);

export class Engine {
  voices: Voice[] = []; bus: Record<string, GainNode> = {}; master: GainNode; tone: BiquadFilterNode; ear: BiquadFilterNode; convS: ConvolverNode; convF: ConvolverNode; pre: GainNode; volFx: GainNode; volAmb: GainNode; private inS: AudioNode; private inF: AudioNode; comp: DynamicsCompressorNode; lim: DynamicsCompressorNode;
  /** 0 全开；1 关远场混响和 HRTF；2 再关街谷混响并减声部 */ lite = 0; cap = CAP; lx = 0; ly = 1.6; lz = 0; rate = 1; nStart = 0; nSteal = 0; nDrop = 0; /** 上次 start 没出声是因为素材还没解码 */ miss = false; private ids = 1; private rnd = mulberry(4242); private last = new Map<string, number>(); private warned = new Set<string>(); private ring: { o: OscillatorNode; g: GainNode } | null = null;
  constructor(public ctx: BaseAudioContext, public bank: Bank) {
    const c = ctx, G = (v: number, to?: AudioNode) => { const g = c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
    this.master = G(1, c.destination);
    // 末级软削波：-3 dB 以下完全线性，之上圆滑地贴向 0.97，绝不硬削
    const clip = c.createWaveShaper(), N = 4097, cv = new Float32Array(N), kn = 0.78, top = 0.97; for (let i = 0; i < N; i++) { const x = (i / (N - 1)) * 4 - 2, a = Math.abs(x); cv[i] = Math.sign(x) * (a < kn ? a : kn + (top - kn) * Math.tanh((a - kn) / (top - kn))); } clip.curve = cv; clip.connect(this.master);
    const half = G(0.5, clip); // WaveShaper 的输入域是 ±1，曲线按 ±2 建
    const mk = (th: number, knee: number, ratio: number, att: number, rel: number, to: AudioNode) => { const d = c.createDynamicsCompressor(); d.threshold.value = th; d.knee.value = knee; d.ratio.value = ratio; d.attack.value = att; d.release.value = rel; d.connect(G(1 / makeup(th, knee, ratio), to)); return d; };
    this.lim = mk(-3, 0, 20, 0.001, 0.07, G(1.12, half)); this.comp = mk(-15, 10, 2, 0.02, 0.22, this.lim);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 22; hp.Q.value = 0.6; hp.connect(this.comp); this.pre = G(1, hp);
    this.ear = c.createBiquadFilter(); this.ear.type = 'lowpass'; this.ear.frequency.value = 21000; this.ear.Q.value = 0.3; this.ear.connect(this.pre);
    this.tone = c.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 21000; this.tone.Q.value = 0.4; this.tone.connect(this.ear);
    this.volFx = G(1, this.tone); this.volAmb = G(1, this.tone); for (const b of ['fx', 'low', 'rev', 'bed']) this.bus[b] = G(1, this.volFx); // bed：碎石铺底和小撞击，大块砸地时让路
    this.bus.amb = G(1, this.volAmb); this.bus.ui = G(1, this.pre);
    this.convS = c.createConvolver(); this.convS.buffer = makeIR(c, 'street'); this.convS.connect(G(0.8, this.volFx));
    this.convF = c.createConvolver(); this.convF.buffer = makeIR(c, 'far'); this.convF.connect(G(0.42, this.volFx));
    // 送混响前先切掉超低频，不然尾巴糊成一片
    const cut = (hz: number, to: AudioNode) => { const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hz; f.Q.value = 0.5; f.channelCount = 1; f.channelCountMode = 'explicit'; f.connect(to); return f; }; this.inS = cut(150, this.convS); this.inF = cut(55, this.convF);
    const slow = (...a: AudioParam[]) => { for (const p of a) try { p.automationRate = 'k-rate'; } catch { /* 不支持就算了 */ } }; const L = c.listener; if (L.positionX) slow(L.positionX, L.positionY, L.positionZ, L.forwardX, L.forwardY, L.forwardZ, L.upX, L.upY, L.upZ); slow(this.tone.frequency, this.ear.frequency);
    for (let i = 0; i < POOL; i++) {
      const pan = c.createPanner(); pan.panningModel = i < HRTF ? 'HRTF' : 'equalpower'; pan.distanceModel = 'linear'; pan.rolloffFactor = 0;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.2; const out = G(1), dir = G(1, out), wide = G(0, out), rv = G(0), far = G(0), g = G(0); slow(pan.positionX, pan.positionY, pan.positionZ, lp.frequency, rv.gain, far.gain);
      lp.connect(g); g.connect(pan); pan.connect(dir); g.connect(wide); g.connect(rv); g.connect(far);
      const v: Voice = { src: null, lp, g, pan, dir, wide, rv, far, out, hrtf: i < HRTF, state: 0, name: '', vi: 0, meta: TABLE.spark, pos: null, occ: 0, lvl: 0, gain: 1, rate: 1, loud: 0, loop: false, rev: false, bus: '', id: 0, started: 0, endAt: 0, onEnd: () => {} };
      v.onEnd = e => { if (e.target === v.src) { v.src!.disconnect(); v.src = null; v.state = 0; v.pos = null; v.out.disconnect(); v.rv.disconnect(); v.far.disconnect(); } }; this.voices.push(v);
    }
  }
  resolve(n: string) { const a = n.split('#')[0], r = this.bank.info[a] ? a : ALIAS[a]; if (!r || !this.bank.info[r]) { if (!this.warned.has(a)) { this.warned.add(a); console.warn('没有这个声音：' + a); } return null; } return r; }
  /** 标定增益。LUFS 计权低估超低频，低频为主的声音要扣回来，否则总线全被它占满 */
  private cal(name: string, vi: number, m: Meta) { const i = this.bank.info[name].v[vi]; return Math.pow(10, (m.db - i.lv - Math.max(0, i.sub - 0.25) * 9) / 20); }
  dist(p: V3 | null) { return p ? Math.hypot(p[0] - this.lx, p[1] - this.ly, p[2] - this.lz) : 0; }
  /** 距离衰减：ref 以内不变，之外反比；空气和楼群吃掉高频 */
  atten(m: Meta, d: number) { return m.ref / Math.max(m.ref, d); }
  cutoff(d: number, occ = 0) { return Math.max(260, Math.max(420, 21000 * Math.exp(-d / 58)) * Math.pow(0.12, occ)); }
  /** 楼挡着：低频绕得过来，整体小 5 分贝左右 */
  private shade(occ: number) { return 1 - 0.44 * occ; }
  pickVariant(name: string) { const n = this.bank.info[name].v.length; if (n < 2) return 0; const l = this.last.get(name) ?? -1; let i = Math.floor(this.rnd() * (n - (l >= 0 ? 1 : 0))); if (l >= 0 && i >= l) i++; this.last.set(name, i); return i; }
  jitter(a: number) { return 1 + (this.rnd() * 2 - 1) * a; }
  rand() { return this.rnd(); }
  listener(p: { x: number; y: number; z: number }, f: { x: number; y: number; z: number }, u: { x: number; y: number; z: number }) {
    this.lx = p.x; this.ly = p.y; this.lz = p.z; const l = this.ctx.listener;
    if (l.positionX) { l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z; l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z; l.upX.value = u.x; l.upY.value = u.y; l.upZ.value = u.z; }
    else { l.setPosition(p.x, p.y, p.z); l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
  }
  /** 立即（或 when 秒后）出声。拿不到声部返回 null */
  start(name0: string, o: PlayOpts = {}): Voice | null {
    this.miss = false; const name = this.resolve(name0); if (!name) return null; const inf = this.bank.info[name], meta = TABLE[name]; if (!meta) return null;
    const nv = inf.v.length, tag = o.variant ?? (name0.includes('#') ? parseInt(name0.split('#')[1]) : NaN); let vi = Number.isFinite(tag) ? Math.min(nv - 1, Math.max(0, tag)) : this.pickVariant(name), buf = this.bank.get(name, vi);
    if (!buf) { void this.bank.load(name, vi); vi = this.bank.any(name); if (vi < 0) { this.miss = true; return null; } buf = this.bank.get(name, vi)!; }
    const pos = o.pos ?? null, occ = o.occ ?? 0, d = this.dist(pos), gain = (o.gain ?? 1) * this.shade(occ), lvl = this.cal(name, vi, meta) * gain, loud = 20 * Math.log10(Math.max(1e-6, gain * this.atten(meta, d))) + meta.db;
    if (loud < -62 && !o.force) return null;
    const v = this.claim(name, meta, loud, !!pos && this.lite < 1 && (meta.pr >= 6 || d < 22), !!o.force, !!o.reverse); if (!v) { this.nDrop++; return null; }
    const c = this.ctx, t = Math.max(c.currentTime, c.currentTime + (o.when ?? 0)), src = c.createBufferSource(), loop = o.loop ?? !!inf.loop, fin = o.fadeIn ?? (loop ? 0.25 : 0);
    if (o.reverse) { buf = this.bank.prep(name, vi)!; } src.buffer = buf; v.rate = o.rate ?? 1; src.playbackRate.setValueAtTime(v.rate * (!o.reverse && slowable(meta) ? this.rate : 1), t);
    if (loop && inf.loop) { src.loop = true; src.loopStart = inf.loop[0]; src.loopEnd = inf.loop[1]; }
    Object.assign(v, { src, state: 1, name, vi, meta, pos, occ, lvl, gain, loud, loop, rev: !!o.reverse, id: this.ids++, started: t, endAt: loop ? 1e9 : t + (o.left ?? o.dur ?? buf.duration - (o.offset ?? 0)) / v.rate });
    const w = pos ? meta.wide : 1, bn = o.reverse ? 'rev' : (o.bus ?? meta.bus ?? 'fx');
    v.bus = bn; v.out.connect(this.bus[bn]); if (meta.rv > 0 && this.lite < 2) v.rv.connect(this.inS); if (meta.far > 0 && this.lite < 1) v.far.connect(this.inF); // 空闲的链不挂在图上：挂着也要算，42 条能吃掉 8% 单核
    v.dir.gain.setValueAtTime(1 - w * 0.7, t); v.wide.gain.setValueAtTime(w * 0.7, t);
    for (const p of [v.g.gain, v.lp.frequency, v.rv.gain, v.far.gain, v.pan.positionX, v.pan.positionY, v.pan.positionZ]) p.cancelScheduledValues(0);
    const a = this.atten(meta, d); v.lp.frequency.setValueAtTime(this.cutoff(d, occ), t); this.sends(v, d, t, 0);
    if (pos) { v.pan.positionX.setValueAtTime(pos[0], t); v.pan.positionY.setValueAtTime(pos[1], t); v.pan.positionZ.setValueAtTime(pos[2], t); }
    if (fin) { v.g.gain.setValueAtTime(0, t); setT(v.g.gain, lvl * a, t, fin / 3); /* 用指数趋近而不是斜坡：之后每帧改目标值也不会跳 */ } else v.g.gain.setValueAtTime(lvl * a, t);
    src.connect(v.lp); src.onended = v.onEnd; const off = o.left !== undefined ? Math.max(0, buf.duration - o.left) : o.offset ?? (loop && inf.loop ? inf.loop[0] + this.rnd() * (inf.loop[1] - inf.loop[0]) * 0.8 : 0);
    if (o.dur) src.start(t, off, o.dur); else src.start(t, off); this.nStart++; return v;
  }
  /** 混响送出：越远直达越小而混响损失慢，听感就远 */
  private sends(v: Voice, d: number, t: number, tau: number) { const m = v.meta, w = Math.min(1, d / 60), r = m.rv * (0.55 + 0.75 * w), f = m.far * (0.35 + 1.0 * w); if (tau) { setT(v.rv.gain, r, t, tau); setT(v.far.gain, f, t, tau); } else { v.rv.gain.setValueAtTime(r, t); v.far.gain.setValueAtTime(f, t); } }
  private claim(name: string, m: Meta, loud: number, wantH: boolean, force: boolean, rev: boolean): Voice | null {
    let n = 0, same = 0, weakS: Voice | null = null, weak: Voice | null = null, free: Voice | null = null, freeAny: Voice | null = null; const now = this.ctx.currentTime;
    for (const v of this.voices) {
      if (v.state === 0) { if (!this.lite || !v.hrtf) freeAny = v; if (v.hrtf === wantH) free = v; continue; } if (v.state === 2) continue; n++;
      if (v.name === name && !v.rev) { same++; if (!weakS || this.score(v, now) < this.score(weakS, now)) weakS = v; }
      if (v.meta.bus !== 'amb' && v.meta.bus !== 'ui' && (!weak || this.score(v, now) < this.score(weak, now))) weak = v;
    }
    if (rev) return n >= this.cap ? null : (free ?? freeAny); // 倒放声不抢别人的：抢了谁谁就收不到点上
    const mine = loud + m.pr * 4;
    if (same >= m.max && weakS) { if (!force && this.score(weakS, now) > mine + 1) return null; this.kill(weakS, 0.03); this.nSteal++; }
    else if (n >= this.cap && weak) { if (!force && this.score(weak, now) > mine) return null; this.kill(weak, 0.02); this.nSteal++; }
    return free ?? freeAny;
  }
  /** 声部的价值：越响、越重要、越新越高；快放完的先让位 */
  private score(v: Voice, now: number) { const life = v.loop ? 0 : Math.min(1, Math.max(0, (now - v.started) / Math.max(0.1, v.endAt - v.started))); return v.loud + v.meta.pr * 4 - life * 22; }
  kill(v: Voice, fade = 0.05) { if (v.state !== 1 || !v.src) return; const t = this.ctx.currentTime; v.state = 2; v.g.gain.cancelScheduledValues(t); setT(v.g.gain, 0, t, Math.max(0.004, fade / 4)); try { v.src.stop(t + fade * 1.5 + 0.01); } catch { /* 已停 */ } }
  stopAll(fade: number, f: (v: Voice) => boolean) { for (const v of this.voices) if (v.state === 1 && f(v)) this.kill(v, fade); }
  setVol(v: Voice, gain0: number, tau = 0.08) { const gain = gain0 * this.shade(v.occ); v.gain = gain; v.lvl = this.cal(v.name, v.vi, v.meta) * gain; if (v.state === 1) setT(v.g.gain, v.lvl * this.atten(v.meta, this.dist(v.pos)), this.ctx.currentTime, tau); }
  /** 每帧：长声和循环声跟随位置（听者或声源在动） */
  follow() {
    const t = this.ctx.currentTime; for (const v of this.voices) {
      if (v.state !== 1 || !v.pos || (!v.loop && (v.endAt - v.started < 2.5 || t < v.started + 0.05)) || (v.loop && t < v.started + 0.3)) continue;
      const d = this.dist(v.pos), p = v.pos; v.loud = 20 * Math.log10(Math.max(1e-6, v.gain * this.atten(v.meta, d))) + v.meta.db;
      v.pan.positionX.value = p[0]; v.pan.positionY.value = p[1]; v.pan.positionZ.value = p[2]; setT(v.g.gain, v.lvl * this.atten(v.meta, d), t, v.loop && t < v.started + 1.5 ? 0.18 : 0.06); setT(v.lp.frequency, this.cutoff(d, v.occ), t, 0.06); this.sends(v, d, t, 0.1);
    }
  }
  /** 整体速率（慢镜头）：所有正在放的声音一起降调 */
  setRate(r: number) { if (Math.abs(r - this.rate) < 0.004) return; this.rate = r; const t = this.ctx.currentTime; for (const v of this.voices) if (v.state === 1 && v.src && !v.rev && slowable(v.meta)) setT(v.src.playbackRate, v.rate * r, t, 0.03); }
  setTone(hz: number, tau = 0.06) { setT(this.tone.frequency, Math.min(21000, hz), this.ctx.currentTime, tau); }
  duck(bus: string, to: number, hold: number, back: number) { const g = this.bus[bus].gain, t = this.ctx.currentTime; g.cancelScheduledValues(t); setT(g, to, t, 0.03); setT(g, 1, t + hold, back); }
  /** 近距离爆炸后的耳朵：高频闷一下再恢复，极轻的耳鸣 */
  deafen(k: number) {
    const c = this.ctx, t = c.currentTime, f = this.ear.frequency; f.cancelScheduledValues(t); setT(f, 21000 * Math.pow(0.17, k), t + 0.15, 0.05); setT(f, 21000, t + 0.4 + k * 0.35, 0.4 + k * 0.35);
    if (!this.ring) { const o = c.createOscillator(), g = c.createGain(), o2 = c.createOscillator(); o.frequency.value = 3820; o2.frequency.value = 4610; g.gain.value = 0; o.connect(g); o2.connect(g); g.connect(this.pre); o.start(); o2.start(); this.ring = { o, g }; }
    const g = this.ring.g.gain; g.cancelScheduledValues(t); setT(g, 0.0042 * k, t + 0.2, 0.12); setT(g, 0, t + 0.7, 0.9);
  }
  setLite(l: number) { this.lite = l; this.cap = [CAP, 22, 14][l]; if (l > 0) for (const v of this.voices) { v.far.disconnect(); if (l > 1) v.rv.disconnect(); } }
  active() { let n = 0; for (const v of this.voices) if (v.state === 1) n++; return n; }
}
/** 浏览器压限器会自动补偿增益 (1/满幅输出)^0.6，这里算出来好除掉。软拐点按 Blink 的指数曲线近似 */
export function makeup(th: number, knee: number, ratio: number) {
  const lin = (d: number) => Math.pow(10, d / 20), T = lin(th); if (knee <= 0) return Math.pow(1 / lin(th - th / ratio), 0.6);
  const curve = (x: number, k: number) => (x < T ? x : T + (1 - Math.exp(-k * (x - T))) / k), slope = (x: number, k: number) => { const x2 = x * 1.001; return (20 * Math.log10(curve(x2, k) / curve(x, k))) / (20 * Math.log10(x2 / x)); };
  let lo = 0.1, hi = 10000, k = 5; const xk = lin(th + knee); for (let i = 0; i < 18; i++) { if (slope(xk, k) < 1 / ratio) hi = k; else lo = k; k = Math.sqrt(lo * hi); }
  const yk = 20 * Math.log10(curve(xk, k)); return Math.pow(1 / lin(yk + (0 - th - knee) / ratio), 0.6);
}
