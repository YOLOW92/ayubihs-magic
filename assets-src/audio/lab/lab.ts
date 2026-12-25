// 离线检验：用和游戏同一套 Engine/Director，在 OfflineAudioContext 里按 60 帧推进，把一段事件序列渲染成 wav。
import { createBus, mulberry } from '../../../src/core/bus';
import type { GameTime, V3, MatKind } from '../../../src/core/contracts';
import { Bank } from '../../../src/audio/bank';
import { Engine } from '../../../src/audio/engine';
import { Director } from '../../../src/audio/director';
import real from './real.json';
import full from './real_all.json';

type Bus = ReturnType<typeof createBus>;
interface Sim { bus: Bus; time: GameTime; r: () => number; slow(s: number, d: number): void; redo?: number; ri?: number; out: Record<string, unknown>; h?: { stop(f?: number): void }; hold(on: boolean): void; e: Engine; d: Director }
type Script = { len: number; ev: [number, (s: Sim) => void][]; frame?: (s: Sim, t: number) => void; /** 听者位置 */ at?: V3; /** 前这么多秒假装素材没解码 */ late?: number };
const on = (s: Sim, n: string) => s.e.voices.some(v => v.state === 1 && v.name === n), rateOf = (s: Sim, n: string) => { const v = s.e.voices.find(x => x.state === 1 && x.name === n); return v?.src ? +v.src.playbackRate.value.toFixed(3) : null; };
const N: V3 = [0, 0, 1];
const ring = (s: Sim, c: V3, n: number) => { for (let i = 0; i < n; i++) s.bus.emit('glass', { pos: [c[0] + (s.r() - .5) * 26, s.r() * 20, c[2] + (s.r() - .5) * 6], normal: N, area: .6 + s.r() * 5, vel: [0, 0, 4] }); };
const frac = (s: Sim, c: V3, n: number, size = 1.5, mat: MatKind = 'concrete') => { for (let i = 0; i < n; i++) s.bus.emit('fracture', { pos: [c[0] + (s.r() - .5) * 12, 1 + s.r() * 12, c[2] + (s.r() - .5) * 8], size: size * (.4 + s.r()), mat, vel: [0, 2, 3], count: 5 }); };
const imp = (s: Sim, c: V3, n: number, e: number, mat: MatKind = 'concrete') => { for (let i = 0; i < n; i++) s.bus.emit('impact', { pos: [c[0] + (s.r() - .5) * 20, .2, c[2] + (s.r() - .5) * 14], normal: [0, 1, 0], energy: e * Math.pow(10, (s.r() - .7) * 3), mat }); };
// 真实物理录下来的塌楼：爆炎打断底层柱子，两栋 zakkyo_a 先后塌。[t, 类型, x, y, z, 参数…]
const replay = (keep: (x: number) => boolean = () => true, src: unknown = real): [number, (s: Sim) => void][] => (src as [number, number, number, number, number, ...unknown[]][]).filter(e => keep(e[2])).map(e => [e[0], s => {
  const pos: V3 = [e[2], e[3], e[4]], a = e.slice(5) as never[], up: V3 = [0, 1, 0];
  switch (e[1]) { case 0: s.bus.emit('explosion', { pos, radius: a[0], strength: a[1] }); break; case 1: s.bus.emit('impact', { pos, normal: up, energy: a[0], mat: a[1] }); break; case 2: s.bus.emit('fracture', { pos, size: a[0], mat: a[1], vel: [0, a[2], 0], count: a[3] }); break; case 3: s.bus.emit('glass', { pos, normal: up, area: a[0], vel: up }); break; case 4: s.bus.emit('collapse', { pos, mass: a[0], size: a[1], building: 'zakkyo_a' }); break; case 5: s.bus.emit('dust', { pos, radius: a[0], density: a[1], vel: up }); break; case 6: s.bus.emit('spark', { pos, dir: up, count: a[0] }); } }]);
let REDO: ReturnType<typeof replay> | null = null;
const S: Record<string, Script> = {
  real: { len: 18, ev: replay(), at: [4, 1.7, 32] }, real_one: { len: 18, ev: replay(x => x < 11), at: [4, 1.7, 32] }, real_far: { len: 18, ev: replay(), at: [20, 1.7, 95] },
  // 底层柱子全断、整栋塌到底
  real_all: { len: 16, ev: replay(undefined, full), at: [6, 1.7, 40] },
  // 真实塌楼之后倒流，再松手
  real_rew: { len: 22, ev: [...replay().filter(e => e[0] < 8), [8, s => s.hold(true)], [12.6, s => s.hold(false)]], at: [4, 1.7, 32] },
  // 倒流对齐：爆炸后 4 秒倒回去；玻璃和落石 2 秒后倒回去
  align: { len: 13, ev: [[3, s => s.bus.emit('explosion', { pos: [2, 1, -9], radius: 9, strength: 1 })], [7, s => s.hold(true)], [11, s => s.hold(false)]] },
  align2: { len: 12, ev: [[3, s => { ring(s, [0, 0, -20], 30); s.bus.emit('explosion', { pos: [0, 3, -20], radius: 9, strength: 1 }); }], [4, s => imp(s, [0, 0, -18], 4, 3e6)], [5.5, s => s.bus.emit('lightning', { from: [8, 90, -20], to: [8, 0, -20], strength: 1 })], [7, s => s.hold(true)], [11, s => s.hold(false)]] },
  // 塌到一半松开倒流：剩下的坍塌要接着响
  mid: { len: 16, ev: [...replay(x => x < 11).filter(e => e[0] < 6), [6, s => s.hold(true)], [7.62, s => { s.hold(false); s.redo = s.time.now; }]], at: [4, 1.7, 32], frame: (s, t) => { if (s.redo === undefined || t < 7.62) return; const L = REDO ??= replay(x => x < 11); while (s.ri === undefined || (s.ri < L.length && L[s.ri][0] <= s.time.now)) { s.ri ??= L.findIndex(e => e[0] > s.redo!); if (L[s.ri]?.[0] <= s.time.now) L[s.ri++][1](s); else break; } } },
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
  // 逻辑检查：指定变体、停电随倒流、循环声随倒流、慢镜头后恢复原速、迟到补放、同名两栋楼
  logic: { len: 30, ev: [
    [.5, s => { const V: number[] = []; for (let i = 0; i < 8; i++) { const v = s.e.start('glass_pane#2', { pos: [0, 1, -9] }); if (v) V.push(v.vi); } s.out['glass_pane#2 放出的变体'] = V; }],
    [2, s => { s.h = s.d.loop('spark_loop', [3, 1, -8]); }], [3, s => { s.bus.emit('blackout', { pos: [0, 0, 0], radius: 60, duration: 12 }); s.bus.emit('blackout', { pos: [300, 0, 0], radius: 20, duration: 99 }); s.out['停电 dark(近, 远处没停的, 远处停的)'] = [s.d.dark([9, 0, 9]), s.d.dark([120, 0, 0]), s.d.dark([300, 0, 5])]; }],
    [5, s => { s.out['倒流前循环声'] = on(s, 'spark_loop'); s.hold(true); }], [6.2, s => s.hold(false)], [7.2, s => { s.out['倒回停电前 now'] = +s.time.now.toFixed(2); s.out['倒回后 dark'] = s.d.dark([9, 0, 9]); s.out['倒回后循环声'] = on(s, 'spark_loop'); s.h!.stop(.1); }], [7.8, s => { s.out['停掉后循环声'] = on(s, 'spark_loop'); s.slow(.3, 2); }],
    [9, s => { s.e.start('crossing', { pos: [9, 3, 9], force: true }); s.d.loop('fire_loop', [0, 1, -6]); s.out['慢镜头里起的 crossing'] = rateOf(s, 'crossing'); }], [9.4, s => { s.out['慢镜头里 fire_loop'] = rateOf(s, 'fire_loop'); }], [13, s => { s.out['恢复后 crossing'] = rateOf(s, 'crossing'); s.out['恢复后 fire_loop'] = rateOf(s, 'fire_loop'); s.bus.emit('reset', {}); }],
    ...([[14, [0, 13, -20], 23], [15.2, [22, 13, -20], 23], [16.1, [2, 3, -18], 3], [17, [20, 3, -19], 3], [19.4, [1, 5, -20], 3]] as [number, V3, number][]).map(([t, pos, h]) => [t, (s: Sim) => s.bus.emit('collapse', { pos, size: [12, h, 16], mass: 750, building: 'zakkyo_a' })] as [number, (s: Sim) => void]),
    [16.6, s => { s.out['第一栋砸地'] = on(s, 'collapse_slam'); }]] },
  late: { len: 6, late: 1.25, ev: [[1, s => { s.bus.emit('lightning', { from: [8, 90, -20], to: [8, 0, -20], strength: 1 }); s.bus.emit('quake', { pos: [0, 0, -4], dir: [0, 0, -1], length: 40, strength: 1 }); }]] },
  // 压力：四连爆加每秒两千个撞击，看削波和声部上限
  stress: { len: 9, ev: [1, 1.1, 1.3, 1.8, 2.6].map((t, i) => [t, (s: Sim) => { const p: V3 = [i * 6 - 12, 4, -14 - i * 5]; s.bus.emit('explosion', { pos: p, radius: 9, strength: 1.5 }); ring(s, p, 60); frac(s, p, 60, 2.5); s.bus.emit('collapse', { pos: p, size: [18, 24, 14], mass: 900, building: 'k' + i }); }]),
    frame: (s, t) => { if (t > 1 && t < 5) { imp(s, [0, 0, -18], 24, 8e4); imp(s, [0, 0, -18], 6, 2e4, 'car'); imp(s, [0, 0, -18], 6, 2e4, 'steel'); ring(s, [0, 0, -18], 4); } } },
  // 单发近爆，看波形和耳朵恢复
  blast: { len: 7, ev: [[.5, s => s.bus.emit('explosion', { pos: [2, 1, -9], radius: 9, strength: 1 })]] },
  // 只有一栋大楼塌，撞击数量按真实物理的量级给
  fall: { len: 16, ev: [[.5, s => { s.bus.emit('collapse', { pos: [4, 0, -34], size: [18, 24, 14], mass: 1400, building: 'a' }); s.slow(.4, 1.6); }]], frame: (s, t) => { if (t > 2 && t < 8 && s.r() < .16) imp(s, [4, 0, -30], 2, 2e4); if (Math.abs(t - 3.9) < .009) imp(s, [4, 0, -30], 8, 1e6); } },
  // 安静时的底噪和脚步
  calm: { len: 12, ev: [], frame: (s, t) => { if (Math.floor(t * 1.9) !== Math.floor((t - 1 / 60) * 1.9)) s.e.start('step_wet', { pos: [0, .1, 0] }); } },
};
const bank = new Bank('assets/audio/'); let opened: Promise<void> | null = null;
async function render(name: string, vol = .9) {
  await (opened ??= (async () => { await bank.open(); await bank.loadAll(); })()); const sc = S[name], sr = 48000, ac = new OfflineAudioContext(2, sr * sc.len, sr), bk: Bank = sc.late ? Object.assign(Object.create(bank), { get: (n: string, i: number) => (k / 60 < sc.late! ? null : bank.get(n, i)) }) : bank; let k = 0; const e = new Engine(ac, bk), bus = createBus(); e.master.gain.value = vol; const lt = (window as unknown as { lite?: number }).lite; if (lt) e.setLite(lt); /* 省电档听起来差多少：先 window.lite = 1 */
  const time: GameTime = { now: 0, dt: 0, real: 0, realDt: 1 / 60, scale: 1, rewinding: false, frame: 0 }, d = new Director(e, { time, cars: (p, _r, o) => { o[0] = p[0] + 14; o[1] = 0; o[2] = p[2] + 10; return true; } }, bus); let slow = 1, until = 0, held = false, rw = 0, peakV = 0, cpu = 0, ei = 0;
  const s: Sim = { bus, time, r: mulberry(5), slow: (x, t) => { slow = x; until = time.real + t; }, hold: on => { held = on; }, e, d, out: {} }; const EAR = sc.at ?? [0, 1.7, 0], log: unknown[] = [], st0 = e.start.bind(e); const mute = (window as unknown as { mute?: string[] }).mute ?? []; if (mute.includes('street')) e.conv.disconnect(); // 分层排查用
  e.start = (n, o = {}) => { if (mute.includes(n)) return null; const v = st0(n, o); if (v && !v.loop) log.push([+(time.real + (o.when ?? 0)).toFixed(3), +(time.now + (o.when ?? 0)).toFixed(3), v.name, +v.gain.toFixed(2), v.rev ? '倒' : '']); return v; };
  e.start('amb_city', { force: true }); e.start('amb_drip', { force: true }); const cx = e.start('crossing', { pos: [9, 3, 9], force: true });
  const step = () => {
    const a = performance.now(); time.real = k / 60; time.frame = k++; const tgt = time.real < until ? slow : 1; time.scale += (tgt - time.scale) * (1 - Math.exp(-14 / 60));
    if (held !== time.rewinding) { time.rewinding = held; rw = 0; bus.emit('rewind', { active: held }); } if (held) { rw += 1 / 60; time.dt = -Math.min(1 / 60 * Math.min(1 + rw * 1.2, 5), time.now); } else time.dt = time.scale / 60; time.now += time.dt;
    while (ei < sc.ev.length && sc.ev[ei][0] <= time.real) sc.ev[ei++][1](s); if (!held) sc.frame?.(s, time.real); if (d.dark([9, 3, 9]) && cx && cx.name === 'crossing') e.kill(cx, .05);
    e.listener({ x: EAR[0], y: EAR[1], z: EAR[2] }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }); d.update(); bank.pump(); if (k % 3 === 0) e.follow(); peakV = Math.max(peakV, e.active()); cpu += performance.now() - a;
  };
  const q = 128 / sr, next = () => { const t = Math.ceil(k / 60 / q) * q; if (t < sc.len - .02) void ac.suspend(t).then(() => { step(); next(); void ac.resume(); }); }; step(); next();
  const t0 = performance.now(), b = await ac.startRendering(), ms = performance.now() - t0, L = b.getChannelData(0), R = b.getChannelData(1), o = new Int16Array(L.length * 2); let peak = 0; for (let i = 0; i < L.length; i++) { peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); o[i * 2] = Math.max(-1, Math.min(1, L[i])) * 32767; o[i * 2 + 1] = Math.max(-1, Math.min(1, R[i])) * 32767; }
  const u = new Uint8Array(o.buffer); let str = ''; for (let i = 0; i < u.length; i += 32768) str += String.fromCharCode(...u.subarray(i, i + 32768));
  return { pcm: btoa(str), info: { name, peak, renderMs: Math.round(ms), 实时倍数: +(sc.len * 1000 / ms).toFixed(1), 主线程每帧毫秒: +(cpu / k).toFixed(3), 最多声部: peakV, 已播: e.nStart, 抢占: e.nSteal, 丢弃: e.nDrop, 解码MB: Math.round(bank.pcmMB), 压缩KB: Math.round(bank.loadedKB), 失败: bank.failed, 倒放误差: d.back.log.map(x => [x.name, +x.err.toFixed(3), +x.cut.toFixed(2)]), 起声: log, ...(Object.keys(s.out).length ? { 检查: s.out } : {}) } };
}
/** 量增益：小信号正弦走一遍总线，确认自动补偿除干净了 */
async function unity() { const ac = new OfflineAudioContext(2, 48000, 48000); await (opened ??= (async () => { await bank.open(); await bank.loadAll(); })()); const e = new Engine(ac, bank), o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 1000; g.gain.value = .01; o.connect(g); g.connect(e.pre); o.start(); const b = await ac.startRendering(), d = b.getChannelData(0); let m = 0; for (let i = 24000; i < 47000; i++) m = Math.max(m, Math.abs(d[i])); return 20 * Math.log10(m / .01); }
/** 混响的脉冲响应：往街谷（inS）或远场（inF）送一个单位脉冲，按 0.1 秒一格、三个频段报能量（分贝）。改混响时拿它和旧版对 */
async function ir(to: 'inS' | 'inF') { const sr = 48000, ac = new OfflineAudioContext(2, sr * 3, sr), e = new Engine(ac, bank), b = ac.createBuffer(1, 64, sr), s = ac.createBufferSource(); b.getChannelData(0)[0] = .5; s.buffer = b; s.connect((e as unknown as Record<string, AudioNode>)[to]); const tap = ac.createGain(); e.volFx.disconnect(); e.volFx.connect(tap); tap.connect(ac.destination); s.start(0); const r = await ac.startRendering(), out: number[][] = [], bands = [[0, 250], [250, 1500], [1500, 9000]]; for (const [lo, hi] of bands) { const row: number[] = []; const kl = Math.exp(-2 * Math.PI * hi / sr), kh = Math.exp(-2 * Math.PI * lo / sr), E = new Float64Array(30); for (let c = 0; c < 2; c++) { const d = r.getChannelData(c); let a = 0, a2 = 0, h = 0; for (let i = 0; i < d.length; i++) { a += (1 - kl) * (d[i] - a); a2 += (1 - kl) * (a - a2); let y = a2; if (lo) { h += (1 - kh) * (y - h); y -= h; } E[Math.min(29, Math.floor(i / sr * 10))] += y * y; } } for (const x of E) row.push(+(10 * Math.log10(x + 1e-12)).toFixed(1)); out.push(row); } return out; }
/** 音频线程余量：离线渲染越快余量越大。离线时卷积没有后台线程，所以这里是上限 */
async function perf() {
  await (opened ??= (async () => { await bank.open(); await bank.loadAll(); })()); const out: Record<string, number> = {}; for (const [k, n, near] of [['空转', 0, 0], ['满声部', 32, 1]] as [string, number, number][]) { const ac = new OfflineAudioContext(2, 48000 * 12, 48000), e = new Engine(ac, bank); const L = ['fire_loop', 'rubble_loop', 'wind_loop', 'glass_loop', 'spark_loop', 'gravity_loop']; for (let i = 0; i < n; i++) { const v = e.start(L[i % 6], { pos: [Math.sin(i) * 9, 1, near ? Math.cos(i) * 9 : 0] }); if (!v) { const w = e.voices.find(x => x.state === 0); if (w) { const s = ac.createBufferSource(); s.buffer = bank.get('fire_loop', 0); s.loop = true; w.g.gain.value = .1; w.rv.gain.value = .3; w.far.gain.value = .3; s.connect(w.lp); s.start(); w.state = 1; w.src = s; } } } const t = performance.now(); await ac.startRendering(); out[k + '实时倍数'] = +(12000 / (performance.now() - t)).toFixed(1); } return out;
}
/** 真实时间跑（无头浏览器，静音），读浏览器自己的欠载统计。mode：bare 空图、idle 引擎空转、busy 引擎满负荷 */
async function live(mode: string, sec = 6, hint: AudioContextLatencyCategory | number = 'interactive') {
  await (opened ??= (async () => { await bank.open(); await bank.loadAll(); })()); const ac = new AudioContext({ sampleRate: 48000, latencyHint: hint }); await ac.resume(); let n = 0;
  if (mode === 'bare') { const o = ac.createOscillator(); o.connect(ac.destination); o.start(); await new Promise(r => setTimeout(r, sec * 1000)); }
  else { const e = new Engine(ac, bank), bus = createBus(), time: GameTime = { now: 0, dt: 0, real: 0, realDt: 1 / 60, scale: 1, rewinding: false, frame: 0 }, d = new Director(e, { time }, bus), r = mulberry(3), s = { bus, time, r } as unknown as Sim; e.start('amb_city'); e.start('amb_drip'); let last = performance.now(); const t0 = last;
    await new Promise<void>(res => { const f = () => { const t = performance.now(); time.realDt = time.dt = Math.min(.1, (t - last) / 1000); time.now += time.dt; time.real += time.dt; last = t; if (mode === 'busy') { imp(s, [0, 0, -15], 4, 3e4); ring(s, [0, 0, -15], 1); if (n % 60 === 0) bus.emit('explosion', { pos: [r() * 20 - 10, 2, -12], radius: 9, strength: 1 }); } e.listener({ x: Math.sin(time.now), y: 1.7, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }); d.update(); if (n++ % 3 === 0) e.follow(); if (t - t0 < sec * 1000) setTimeout(f, 16); else res(); }; f(); }); n = e.active(); }
  const p = (ac as unknown as { playbackStats?: Record<string, number> }).playbackStats, o = p ? { 欠载秒: p.underrunDuration, 次数: p.underrunEvents, 总秒: p.totalDuration } : null, bl = ac.baseLatency; await ac.close(); return { mode, hint, 声部: n, baseLatency: bl, ...o };
}
Object.assign(window, { lab: { render, unity, perf, live, ir, Engine, bank, names: Object.keys(S) }, ready: true });
