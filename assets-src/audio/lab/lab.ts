// 离线检验：用和游戏同一套 Engine/Director，在 OfflineAudioContext 里按 60 帧推进，把一段事件序列渲染成 wav。
import { createBus, mulberry } from '../../../src/core/bus';
import type { GameTime, V3, MatKind } from '../../../src/core/contracts';
import { Bank } from '../../../src/audio/bank';
import { Engine } from '../../../src/audio/engine';
import { Director } from '../../../src/audio/director';

type Bus = ReturnType<typeof createBus>;
interface Sim { bus: Bus; time: GameTime; r: () => number; slow(s: number, d: number): void; hold(on: boolean): void; e: Engine }
type Script = { len: number; ev: [number, (s: Sim) => void][]; frame?: (s: Sim, t: number) => void };
const N: V3 = [0, 0, 1];
const ring = (s: Sim, c: V3, n: number) => { for (let i = 0; i < n; i++) s.bus.emit('glass', { pos: [c[0] + (s.r() - .5) * 26, s.r() * 20, c[2] + (s.r() - .5) * 6], normal: N, area: .6 + s.r() * 5, vel: [0, 0, 4] }); };
const frac = (s: Sim, c: V3, n: number, size = 1.5, mat: MatKind = 'concrete') => { for (let i = 0; i < n; i++) s.bus.emit('fracture', { pos: [c[0] + (s.r() - .5) * 12, 1 + s.r() * 12, c[2] + (s.r() - .5) * 8], size: size * (.4 + s.r()), mat, vel: [0, 2, 3], count: 5 }); };
const imp = (s: Sim, c: V3, n: number, e: number, mat: MatKind = 'concrete') => { for (let i = 0; i < n; i++) s.bus.emit('impact', { pos: [c[0] + (s.r() - .5) * 20, .2, c[2] + (s.r() - .5) * 14], normal: [0, 1, 0], energy: e * Math.pow(10, (s.r() - .7) * 3), mat }); };
const S: Record<string, Script> = {
  // 任务要求的主序列：爆炎 → 楼塌（慢镜头）→ 倒流
  main: { len: 21, ev: [
    [1.0, s => s.bus.emit('spell', { id: 'blast', phase: 'charge', pos: [0, 1.4, 1] })], [1.8, s => s.bus.emit('spell', { id: 'blast', phase: 'release', pos: [0, 1.4, 1] })],
    [2.1, s => { const p: V3 = [4, 6, -28]; s.bus.emit('explosion', { pos: p, radius: 9, strength: 1 }); frac(s, p, 24); s.bus.emit('ignite', { pos: p, radius: 3, duration: 12 }); }],
    [2.14, s => ring(s, [4, 0, -28], 14)], [2.22, s => ring(s, [4, 0, -30], 18)], [2.35, s => ring(s, [-10, 0, -30], 10)], [2.9, s => imp(s, [4, 0, -24], 14, 4e3)], [3.3, s => imp(s, [4, 0, -22], 10, 1e3)],
    [4.6, s => { s.bus.emit('collapse', { pos: [4, 0, -34], size: [18, 24, 14], mass: 1400, building: 'a' }); s.slow(.35, 1.8); frac(s, [4, 0, -34], 12, 2.5); }],
    [7.5, s => imp(s, [4, 0, -30], 20, 2e5)], [8.4, s => { imp(s, [4, 0, -30], 24, 6e5); ring(s, [4, 0, -30], 20); }], [9.4, s => imp(s, [4, 0, -28], 16, 3e4)], [10.2, s => imp(s, [0, 0, -24], 9, 2e3)],
    [12, s => s.hold(true)], [16.4, s => s.hold(false)]],
    frame: (s, t) => { if (t > 5.2 && t < 9 && s.r() < .5) imp(s, [4, 0, -30], 3, 2e4); } },
  // 落雷远近、停电、地裂、寒潮、龙卷、引力、陨石
  spells: { len: 40, ev: [
    [1, s => s.bus.emit('lightning', { from: [90, 200, -80], to: [90, 30, -80], strength: 1 })], [6, s => { s.bus.emit('lightning', { from: [10, 200, -18], to: [10, 20, -18], strength: 1 }); s.bus.emit('blackout', { pos: [10, 0, -18], radius: 40, duration: 8 }); }],
    [12, s => { s.bus.emit('spell', { id: 'quake', phase: 'release', pos: [0, 0, 0] }); s.bus.emit('quake', { pos: [0, 0, -4], dir: [0, 0, -1], length: 40, strength: 1 }); }],
    [18, s => { s.bus.emit('spell', { id: 'frost', phase: 'release', pos: [0, 1, 0] }); s.bus.emit('freeze', { pos: [0, 0, -8], radius: 9 }); }], [20.5, s => imp(s, [0, 0, -8], 5, 6e3)],
    [22, s => s.bus.emit('spell', { id: 'wind', phase: 'release', pos: [6, 0, -16] })], [27, s => s.bus.emit('spell', { id: 'wind', phase: 'end', pos: [6, 0, -16] })],
    [28, s => s.bus.emit('spell', { id: 'gravity', phase: 'charge', pos: [0, 5, -14] })], [31.5, s => s.bus.emit('spell', { id: 'gravity', phase: 'release', pos: [0, 5, -14] })], [31.6, s => s.bus.emit('spell', { id: 'gravity', phase: 'end', pos: [0, 5, -14] })],
    [32.5, s => s.bus.emit('spell', { id: 'meteor', phase: 'release', pos: [0, 90, -60] })], [35.9, s => { s.bus.emit('explosion', { pos: [0, 0, -40], radius: 28, strength: 4 }); ring(s, [0, 0, -40], 60); imp(s, [0, 0, -36], 30, 1e6); s.bus.emit('collapse', { pos: [6, 0, -46], size: [18, 24, 14], mass: 1200, building: 'b' }); }]] },
  // 压力：四连爆加每秒两千个撞击，看削波和声部上限
  stress: { len: 9, ev: [1, 1.1, 1.3, 1.8, 2.6].map((t, i) => [t, (s: Sim) => { const p: V3 = [i * 6 - 12, 4, -14 - i * 5]; s.bus.emit('explosion', { pos: p, radius: 9, strength: 1.5 }); ring(s, p, 60); frac(s, p, 60, 2.5); s.bus.emit('collapse', { pos: p, size: [18, 24, 14], mass: 900, building: 'k' + i }); }]),
    frame: (s, t) => { if (t > 1 && t < 5) { imp(s, [0, 0, -18], 24, 8e4); imp(s, [0, 0, -18], 6, 2e4, 'car'); imp(s, [0, 0, -18], 6, 2e4, 'steel'); ring(s, [0, 0, -18], 4); } } },
  // 单发近爆，看波形和耳朵恢复
  blast: { len: 7, ev: [[.5, s => s.bus.emit('explosion', { pos: [2, 1, -9], radius: 9, strength: 1 })]] },
  // 只有一栋大楼塌，撞击数量按真实物理的量级给
  fall: { len: 16, ev: [[.5, s => { s.bus.emit('collapse', { pos: [4, 0, -34], size: [18, 24, 14], mass: 1400, building: 'a' }); s.slow(.4, 1.6); }]], frame: (s, t) => { if (t > 2 && t < 8 && s.r() < .16) imp(s, [4, 0, -30], 2, 2e4); } },
  // 安静时的底噪和脚步
  calm: { len: 12, ev: [], frame: (s, t) => { if (Math.floor(t * 1.9) !== Math.floor((t - 1 / 60) * 1.9)) s.e.start('step_wet', { pos: [0, .1, 0] }); } },
};
const bank = new Bank('assets/audio/'); let opened: Promise<void> | null = null;
async function render(name: string, vol = .9) {
  await (opened ??= (async () => { await bank.open(); await bank.loadAll(false); })()); const sc = S[name], sr = 48000, ac = new OfflineAudioContext(2, sr * sc.len, sr), e = new Engine(ac, bank), bus = createBus(); e.master.gain.value = vol;
  const time: GameTime = { now: 0, dt: 0, real: 0, realDt: 1 / 60, scale: 1, rewinding: false, frame: 0 }, d = new Director(e, { time, cars: (p, _r, o) => { o[0] = p[0] + 14; o[1] = 0; o[2] = p[2] + 10; return true; } }, bus); let slow = 1, until = 0, held = false, rw = 0, k = 0, peakV = 0, cpu = 0, ei = 0;
  const s: Sim = { bus, time, r: mulberry(5), slow: (x, t) => { slow = x; until = time.real + t; }, hold: on => { held = on; }, e };
  e.start('amb_city', { force: true }); e.start('amb_drip', { force: true }); const cx = e.start('crossing', { pos: [9, 3, 9], force: true });
  const step = () => {
    const a = performance.now(); time.real = k / 60; time.frame = k++; const tgt = time.real < until ? slow : 1; time.scale += (tgt - time.scale) * (1 - Math.exp(-14 / 60));
    if (held !== time.rewinding) { time.rewinding = held; rw = 0; bus.emit('rewind', { active: held }); } if (held) { rw += 1 / 60; time.dt = -Math.min(1 / 60 * Math.min(1 + rw * 1.2, 5), time.now); } else time.dt = time.scale / 60; time.now += time.dt;
    while (ei < sc.ev.length && sc.ev[ei][0] <= time.real) sc.ev[ei++][1](s); if (!held) sc.frame?.(s, time.real); if (d.dark && cx) e.kill(cx, .05);
    e.listener({ x: 0, y: 1.7, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }); d.update(); if (k % 3 === 0) e.follow(); peakV = Math.max(peakV, e.active()); cpu += performance.now() - a;
  };
  const q = 128 / sr, next = () => { const t = Math.ceil(k / 60 / q) * q; if (t < sc.len - .02) void ac.suspend(t).then(() => { step(); next(); void ac.resume(); }); }; step(); next();
  const t0 = performance.now(), b = await ac.startRendering(), ms = performance.now() - t0, L = b.getChannelData(0), R = b.getChannelData(1), o = new Int16Array(L.length * 2); let peak = 0; for (let i = 0; i < L.length; i++) { peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); o[i * 2] = Math.max(-1, Math.min(1, L[i])) * 32767; o[i * 2 + 1] = Math.max(-1, Math.min(1, R[i])) * 32767; }
  const u = new Uint8Array(o.buffer); let str = ''; for (let i = 0; i < u.length; i += 32768) str += String.fromCharCode(...u.subarray(i, i + 32768));
  return { pcm: btoa(str), info: { name, peak, renderMs: Math.round(ms), 实时倍数: +(sc.len * 1000 / ms).toFixed(1), 主线程每帧毫秒: +(cpu / k).toFixed(3), 最多声部: peakV, 已播: e.nStart, 抢占: e.nSteal, 丢弃: e.nDrop, 解码MB: Math.round(bank.pcmMB), 压缩KB: Math.round(bank.loadedKB), 失败: bank.failed } };
}
/** 量增益：小信号正弦走一遍总线，确认自动补偿除干净了 */
async function unity() { const ac = new OfflineAudioContext(2, 48000, 48000); await (opened ??= (async () => { await bank.open(); await bank.loadAll(false); })()); const e = new Engine(ac, bank), o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 1000; g.gain.value = .01; o.connect(g); g.connect(e.pre); o.start(); const b = await ac.startRendering(), d = b.getChannelData(0); let m = 0; for (let i = 24000; i < 47000; i++) m = Math.max(m, Math.abs(d[i])); return 20 * Math.log10(m / .01); }
/** 音频线程余量：离线渲染越快余量越大。离线时卷积没有后台线程，所以这里是上限 */
async function perf() {
  await (opened ??= (async () => { await bank.open(); await bank.loadAll(false); })()); const out: Record<string, number> = {}; for (const [k, n, near] of [['空转', 0, 0], ['满声部', 32, 1]] as [string, number, number][]) { const ac = new OfflineAudioContext(2, 48000 * 12, 48000), e = new Engine(ac, bank); const L = ['fire_loop', 'rubble_loop', 'wind_loop', 'glass_loop', 'spark_loop', 'gravity_loop']; for (let i = 0; i < n; i++) { const v = e.start(L[i % 6], { pos: [Math.sin(i) * 9, 1, near ? Math.cos(i) * 9 : 0] }); if (!v) { const w = e.voices.find(x => x.state === 0); if (w) { const s = ac.createBufferSource(); s.buffer = bank.get('fire_loop', 0); s.loop = true; w.g.gain.value = .1; w.rv.gain.value = .3; w.far.gain.value = .3; s.connect(w.lp); s.start(); w.state = 1; w.src = s; } } } const t = performance.now(); await ac.startRendering(); out[k + '实时倍数'] = +(12000 / (performance.now() - t)).toFixed(1); } return out;
}
/** 真实时间跑（无头浏览器，静音），读浏览器自己的欠载统计。mode：bare 空图、idle 引擎空转、busy 引擎满负荷 */
async function live(mode: string, sec = 6, hint: AudioContextLatencyCategory | number = 'interactive') {
  await (opened ??= (async () => { await bank.open(); await bank.loadAll(false); })()); const ac = new AudioContext({ sampleRate: 48000, latencyHint: hint }); await ac.resume(); let n = 0;
  if (mode === 'bare') { const o = ac.createOscillator(); o.connect(ac.destination); o.start(); await new Promise(r => setTimeout(r, sec * 1000)); }
  else { const e = new Engine(ac, bank), bus = createBus(), time: GameTime = { now: 0, dt: 0, real: 0, realDt: 1 / 60, scale: 1, rewinding: false, frame: 0 }, d = new Director(e, { time }, bus), r = mulberry(3), s = { bus, time, r } as unknown as Sim; e.start('amb_city'); e.start('amb_drip'); let last = performance.now(); const t0 = last;
    await new Promise<void>(res => { const f = () => { const t = performance.now(); time.realDt = time.dt = Math.min(.1, (t - last) / 1000); time.now += time.dt; time.real += time.dt; last = t; if (mode === 'busy') { imp(s, [0, 0, -15], 4, 3e4); ring(s, [0, 0, -15], 1); if (n % 60 === 0) bus.emit('explosion', { pos: [r() * 20 - 10, 2, -12], radius: 9, strength: 1 }); } e.listener({ x: Math.sin(time.now), y: 1.7, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }); d.update(); if (n++ % 3 === 0) e.follow(); if (t - t0 < sec * 1000) setTimeout(f, 16); else res(); }; f(); }); n = e.active(); }
  const p = (ac as unknown as { playbackStats?: Record<string, number> }).playbackStats, o = p ? { 欠载秒: p.underrunDuration, 次数: p.underrunEvents, 总秒: p.totalDuration } : null, bl = ac.baseLatency; await ac.close(); return { mode, hint, 声部: n, baseLatency: bl, ...o };
}
Object.assign(window, { lab: { render, unity, perf, live, Engine, bank, names: Object.keys(S) }, ready: true });
