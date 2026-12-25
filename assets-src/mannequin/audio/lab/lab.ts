// 离线检验：声音模块的真引擎、真导演，加上真的 sound.ts，喂一个假的 Link，按 60 帧渲染成 wav。绝不出声。
import { createBus, mulberry } from '../../../../src/core/bus';
import type { Ctx, GameTime, V3 } from '../../../../src/core/contracts';
import { Bank } from '../../../../src/audio/bank';
import { Engine } from '../../../../src/audio/engine';
import { Director } from '../../../../src/audio/director';
import { createSound } from '../../../../src/mannequin/sound';
import { EV, FRAGS, PART, PARTS, type Link, type Recipe } from '../../../../src/mannequin/types';

type S = { say(kind: number, d: number, k: number, p: V3, dv: number, m: number): void; bus: ReturnType<typeof createBus>; r: () => number; /** 让某件按轨迹走，给滚动和伞用 */ move(d: number, k: number, f: ((t: number) => [V3, number] | null) | null): void; hold(on: boolean): void };
type Script = { len: number; ev: [number, (s: S) => void][]; frame?: (s: S, t: number) => void; note?: string };
const MASS = [2, 3.6, 1.6, 3.6, 0.9, 0.7, 0.7, 0.5, 0.5], near = (s: S, R: number, z: number): V3 => { const a = s.r() * 6.28, q = R * Math.sqrt(s.r()); return [Math.cos(a) * q, 0.3, z + Math.sin(a) * q]; };
/** 一个人偶被炸散：接缝开、件落地、各弹两下 */
const scatter = (d: number, t0: number, z: number, R: number, smash: boolean): [number, (s: S) => void][] => { const L: [number, (s: S) => void][] = [], r = mulberry(77 + d), q = (a: number, b: number) => a + r() * (b - a), c: V3 = [q(-R, R), 1, z + q(-R, R)];
  if (smash) L.push([t0, s => s.say(2, d, PART.torso, c, 6, 3.6)]); for (const k of [2, 4, 5, 6]) { L.push([t0 + 0.016, s => s.say(1, d, k, c, 2, MASS[k])]); let t = t0 + q(0.5, 1.1), v = q(3.5, 7); for (let j = 0; j < 3; j++) { const p: V3 = [c[0] + q(-3, 3), 0.1, c[2] + q(-3, 3)], vv = v; L.push([t, s => s.say(0, d, k, p, vv, MASS[k])]); t += v * 0.09; v *= 0.45; } }
  if (smash) for (let k = 0; k < 4; k++) { let t = t0 + q(0.5, 1.2), v = q(3, 7); for (let j = 0; j < 3; j++) { const p: V3 = [c[0] + q(-3, 3), 0.05, c[2] + q(-3, 3)], vv = v; L.push([t, s => s.say(0, d, PARTS + k, p, vv, 0.9)]); t += v * 0.07; v *= 0.45; } } return L; };
const crowd = (z: number, boom: boolean): Script => ({ len: 7, ev: [...(boom ? [[1, (s: S) => s.bus.emit('explosion', { pos: [0, 0.6, z], radius: 9, strength: 1 })] as [number, (s: S) => void]] : []), ...Array.from({ length: 24 }, (_, d) => d < 9 ? scatter(d, 1.05 + d * 0.008, z, 3, d < 5) : [[1.5 + ((d * 0.618) % 1) * 0.9, (s: S) => s.say(0, d, -1, near(s, 9, z), 3 + s.r() * 2.5, 13)] as [number, (s: S) => void]]).flat()] });
const SC: Record<string, Script> = {
  // 一样一样听：3.5 米处
  each: { len: 13, ev: [[1, s => s.say(0, 0, -1, [0, 0.9, -3.5], 4.4, 13)], [3, s => s.say(1, 1, PART.armL, [0, 1.3, -3.5], 2, 0.7)], [4, s => s.say(0, 1, PART.armL, [0, 0.1, -3.5], 5, 0.7)], [5, s => s.say(0, 1, PART.head, [0, 0.1, -3.5], 5, 0.9)], [6, s => s.say(0, 1, PART.torso, [0, 0.2, -3.5], 5, 3.6)], [7, s => s.say(2, 2, PART.torso, [0, 1.2, -3.5], 6, 3.6)], [9, s => s.say(0, 2, PARTS, [0, 0.05, -3.5], 4, 0.9)],
    [10, s => { s.say(0, 3, PART.leg, [0, 0.07, -3.5], 1.2, 1.6); s.move(3, PART.leg, t => t > 1.5 ? null : [[2 * t, 0.07, -3.5], 14 * t]); }], [12, s => s.move(4, PART.propR, t => t > 0.4 ? null : [[9 * t, 2, -4], 0])]] },
  // 同一下倒地，2 5 10 20 40 米
  far: { len: 10, ev: [2, 5, 10, 20, 40].map((z, i) => [1 + i * 1.7, (s: S) => s.say(0, i, -1, [0, 0.9, -z], 4.4, 13)]) },
  // 手臂 0.7 公斤，能量 0.3 1 3 10 30 焦
  energy: { len: 7, ev: [0.3, 1, 3, 10, 30].map((E, i) => [1 + i * 1.1, (s: S) => s.say(0, i, PART.armL, [0, 0.1, -3.5], Math.sqrt(2 * E / 0.7), 0.7)]) },
  crowd: crowd(-9, false), boom: crowd(-9, true), boom_only: { len: 7, ev: crowd(-9, true).ev.slice(0, 1) },
  // 陨石砸人堆：两秒里每秒四百多次磕碰
  flood: { len: 6, ev: [], frame: (s, t) => { if (t > 1 && t < 3) for (let i = 0; i < 7; i++) { const d = Math.floor(s.r() * 60), k = [2, 4, 5, 6, 9, 10, 11, 12][Math.floor(s.r() * 8)]; s.say(0, d, k, near(s, 12, -14), 1 + s.r() * 9, MASS[k] ?? 0.9); } } },
  rewind: { len: 9, ev: [[1, s => s.say(0, 0, -1, [0, 0.9, -3.5], 4.4, 13)], [2.2, s => s.say(2, 2, PART.torso, [0, 1.2, -3.5], 6, 3.6)], [4, s => s.hold(true)], [7.5, s => s.hold(false)]] },
};
const bank = new Bank('assets/audio/'); let opened: Promise<void> | null = null; const open = () => opened ??= (async () => { await bank.open(); await bank.loadAll(); })();
async function render(name: string) {
  await open(); const sc = SC[name], sr = 48000, ac = new OfflineAudioContext(2, sr * sc.len, sr), e = new Engine(ac, bank), bus = createBus(); e.master.gain.value = 0.9; const time: GameTime = { now: 0, dt: 0, real: 0, realDt: 1 / 60, scale: 1, rewinding: false, frame: 0 }, d = new Director(e, { time }, bus);
  const NUM = 64, ev = new Float32Array(EV * 96), dirty = new Int32Array(NUM), M = new Map<number, { t0: number; f: (t: number) => [V3, number] | null; d: number }>(); let nEv = 0, nDirty = 0, k = 0, ei = 0, held = false, peakV = 0, mqPeak = 0, cpu = 0, cpuMax = 0, given = 0;
  const rec = (i: number) => ({ body: i % 2 ? 'm' : 'f', frags: Array.from({ length: FRAGS }, (_, j) => ({ of: j < 4 ? PART.torso : PART.hips })), parts: i === 4 ? [{ i: PART.propR, c: [0, 1.7, 0.2] }] : [] }) as unknown as Recipe, recs = Array.from({ length: NUM }, (_, i) => rec(i));
  const link: Link = { count: NUM, recipe: i => recs[i], spot: () => null as never, sync() {}, dirty, get nDirty() { return nDirty; }, state: new Uint8Array(NUM), whole() {}, ev, get nEv() { return nEv; }, part(i, p, o) { const m = M.get(i * 32 + p); const v = m?.f(time.now - m.t0); if (!v) return false; o[0] = v[0][0]; o[1] = v[0][1]; o[2] = v[0][2]; o[3] = 0; o[4] = 0; o[5] = Math.sin(v[1] / 2); o[6] = Math.cos(v[1] / 2); o[7] = 1; return true; } };
  const mw = new Float64Array(16); mw[13] = 1.7; mw[15] = 1; const audio = { play: (n: string, o: { pos: V3; gain: number; rate: number }) => { d.at(n, o.pos, { gain: o.gain, rate: o.rate }); return { stop() {} }; }, lab: { bank } }, ctx = { audio, time, bus, render: { camera: { matrixWorld: { elements: mw } } }, destruction: { groundHeight: () => 0 } } as unknown as Ctx;
  const snd = await createSound(ctx, link), log: unknown[] = [], st0 = e.start.bind(e); for (let i = 0; i < 400 && !(bank.any('mq_crowd') >= 0 && bank.info.mq_shatter?.v.every((_, j) => bank.get('mq_shatter', j))); i++) await new Promise(f => setTimeout(f, 25)); await bank.loadAll();
  e.start = (n, o = {}) => { const v = st0(n, o); if (v && !v.loop) log.push([+(time.real + (o.when ?? 0)).toFixed(3), v.name, v.vi, +v.gain.toFixed(2), +v.rate.toFixed(2), +v.loud.toFixed(1), v.rev ? '倒' : '']); return v; };
  const s: S = { say(kind, i, p, at, dv, m) { if (nEv >= 96) return; ev.set([kind, i, p, ...at, dv, m], nEv++ * EV); given++; }, bus, r: mulberry(5), move(i, p, f) { if (f) M.set(i * 32 + p, { t0: time.now, f, d: i }); else M.delete(i * 32 + p); }, hold: on => { held = on; } };
  e.start('amb_city', { force: true }); e.start('amb_drip', { force: true });
  const step = () => {
    time.real = k / 60; time.frame = k++; if (held !== time.rewinding) { time.rewinding = held; bus.emit('rewind', { active: held }); } time.dt = held ? -Math.min(1 / 60, time.now) : 1 / 60; time.now += time.dt; nEv = nDirty = 0; while (ei < sc.ev.length && sc.ev[ei][0] <= time.real) sc.ev[ei++][1](s); if (!held) sc.frame?.(s, time.real); for (const m of M.values()) dirty[nDirty++] = m.d; if (held) nEv = 0;
    const a = performance.now(); snd.update(time.now, time.rewinding); const c = performance.now() - a; cpu += c; cpuMax = Math.max(cpuMax, c); e.listener({ x: 0, y: 1.7, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }); d.update(); bank.pump(); if (k % 3 === 0) e.follow(); peakV = Math.max(peakV, e.active()); let q = 0; for (const v of e.voices) if (v.state === 1 && v.name.startsWith('mq_') && !v.rev) q++; mqPeak = Math.max(mqPeak, q);
  }; sc.ev.sort((a, b) => a[0] - b[0]);
  const q = 128 / sr, next = () => { const t = Math.ceil(k / 60 / q) * q; if (t < sc.len - 0.02) void ac.suspend(t).then(() => { step(); next(); void ac.resume(); }); }; step(); next(); const b = await ac.startRendering(), L = b.getChannelData(0), R = b.getChannelData(1), o = new Int16Array(L.length * 2); let peak = 0; for (let i = 0; i < L.length; i++) { peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); o[i * 2] = L[i] * 32767; o[i * 2 + 1] = R[i] * 32767; }
  const u = new Uint8Array(o.buffer); let str = ''; for (let i = 0; i < u.length; i += 32768) str += String.fromCharCode(...u.subarray(i, i + 32768));
  return { pcm: btoa(str), info: { 峰值: +peak.toFixed(2), 交来的动静: given, ...snd.stats!(), 人偶声部最多: mqPeak, 总声部最多: peakV, 引擎抢占: e.nSteal, 引擎丢弃: e.nDrop, 每帧毫秒: +(cpu / k).toFixed(4), 最慢一帧: +cpuMax.toFixed(2), 解码失败: bank.failed, 倒放误差: d.back.log.map(x => [x.name, +x.err.toFixed(3)]), 起声: log } };
}
Object.assign(window, { lab: { render, names: Object.keys(SC) }, ready: true });
