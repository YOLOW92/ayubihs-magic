// 声音模块入口：解锁、加载、监听者、环境声、脚步兜底。
import type { Audio3, Ctx, V3 } from '../core/contracts';
import { Bank } from './bank';
import { Engine, type Voice } from './engine';
import { Director } from './director';
import * as THREE from 'three';

export interface AudioLab { bank: Bank; engine(): Engine | null; director(): Director | null }
export function create(g: Ctx): Audio3 & { lab: AudioLab } {
  const base = new URL('assets/audio/', document.baseURI).href, bank = new Bank(base); let ac: AudioContext | null = null, en: Engine | null = null, di: Director | null = null, ready = false, wantUnlock = false, lazy = false, settled = false;
  const f = new THREE.Vector3(), u = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); let city: Voice | null = null, drip: Voice | null = null, cross: Voice | null = null, vm = -1, va = -1, ve = -1, slowT = 0;
  let ur = 0, urT = 0, calmT = 0; const under = () => (ac as unknown as { playbackStats?: { underrunDuration: number } } | null)?.playbackStats?.underrunDuration ?? 0; const crossPos: V3 = [9, 3, 9]; let px = 0, pz = 0, walked = 0, manualStep = false;
  g.tuning['vol_master'] ??= { value: 0.9, min: 0, max: 1, label: '总音量' }; g.tuning['vol_fx'] ??= { value: 1, min: 0, max: 1.5, label: '特效音量' }; g.tuning['vol_amb'] ??= { value: 1, min: 0, max: 2, label: '环境音量' };
  const cars = (c: V3, r: number, out: V3) => { try { const b = g.destruction.nearbyBodies(c, r, 48).filter(x => x.mat === 'car'); if (!b.length) return false; const k = b[Math.floor((en?.rand() ?? 0) * b.length)]; out[0] = k.pos[0]; out[1] = k.pos[1]; out[2] = k.pos[2]; return true; } catch { return false; } };
  function boot() {
    if (en || !ready) return; ac = new AudioContext({ sampleRate: 48000, latencyHint: 0.05 }) /* 10 毫秒缓冲在核少的机器上会断续，50 毫秒听不出差别 */; en = new Engine(ac, bank); en.master.gain.value = 0; di = new Director(en, { time: g.time, cars }, g.bus);
    void ac.resume(); if (!lazy) { lazy = true; void bank.loadAll(true).then(() => bank.loadAll(false, 2)).then(() => setTimeout(() => { settled = true; }, 1500)); }
    document.addEventListener('visibilitychange', () => { if (document.hidden) void ac!.suspend(); else void ac!.resume(); });
  }
  const unlock = () => { wantUnlock = true; boot(); if (ac && ac.state === 'suspended' && !document.hidden) void ac.resume(); };
  function ambient() {
    if (!en) return; const alive = (v: Voice | null, n: string) => v && v.state === 1 && v.name === n;
    if (!alive(city, 'amb_city')) city = en.start('amb_city', { fadeIn: 2.5, force: true }); if (!alive(drip, 'amb_drip')) drip = en.start('amb_drip', { fadeIn: 3, force: true });
    const dark = di!.dark; if (!dark && !alive(cross, 'crossing')) cross = en.start('crossing', { pos: crossPos, fadeIn: 0.4, force: true }); else if (dark && alive(cross, 'crossing')) { en.kill(cross!, 0.05); cross = null; } if (city && alive(city, 'amb_city')) en.setVol(city, dark ? 0.6 : 1, 0.6);
  }
  const sys: Audio3 & { lab: AudioLab } = {
    name: 'audio', lab: { bank, engine: () => en, director: () => di },
    async init() {
      const go = () => unlock(); for (const k of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(k, go, { capture: true, passive: true });
      try { await bank.open(); ready = true; } catch (e) { console.warn('声音清单加载失败，静音运行', String(e)); return; }
      void bank.loadAll(true); if (wantUnlock) boot(); // 爆炸类先解码好；其余解锁后在后台补齐
    },
    play(name, o = {}) {
      if (!en || !di) return { stop() {} }; if (name.startsWith('step') || name.startsWith('foot')) manualStep = true;
      const loop = o.loop ?? (en.resolve(name) ? !!bank.info[en.resolve(name)!].loop : false);
      if (!loop) { di.at(name, o.pos ?? null, { gain: o.gain, rate: o.rate }, o.delay ?? 0); return { stop() {} }; }
      let v = en.start(name, { pos: o.pos, gain: o.gain, rate: o.rate, loop, when: o.delay }), id = v?.id ?? 0, dead = false; if (!v) { const n = en.resolve(name); if (n) void bank.load(n, 0).then(() => { if (!dead && en) { v = en.start(name, { pos: o.pos, gain: o.gain, rate: o.rate, loop }); id = v?.id ?? 0; } }); }
      return { stop(fade = 0.4) { dead = true; if (v && v.id === id) en!.kill(v, fade); } };
    },
    unlock,
    late(_c, dt) {
      if (!en || !di || !ac) return; const cam = g.render.camera; cam.updateMatrixWorld(); cam.matrixWorld.decompose(p, q, s); f.set(0, 0, -1).applyQuaternion(q); u.set(0, 1, 0).applyQuaternion(q);
      const t = g.tuning, m = t.vol_master.value, a = t.vol_amb.value, x = t.vol_fx.value; if (m !== vm) { vm = m; en.master.gain.setTargetAtTime(m, ac.currentTime, 0.15); } if (a !== va || x !== ve) { va = a; ve = x; en.volAmb.gain.setTargetAtTime(a, ac.currentTime, 0.1); en.volFx.gain.setTargetAtTime(x, ac.currentTime, 0.1); }
      if (ac.state !== 'running') { di.idle(); return; } en.listener(p, f, u); di.update(); urT += g.time.realDt; if (urT > 1) { const n = under(), k = (n - ur) / urT; ur = n; urT = 0; if (!settled) { /* 素材还在后台解码，起步的断续不算数 */ } else if (k > 0.03) { calmT = 0; if (en.lite < 2) en.setLite(en.lite + 1); } else if (en.lite > 0 && ++calmT > 40) { calmT = 0; en.setLite(en.lite - 1); } } // 音频线程跟不上就降级，稳住 40 秒再升回
      slowT += g.time.realDt; if (slowT > 0.05) { slowT = 0; en.follow(); ambient(); }
      // 角色模块没有自己播脚步时的兜底：按水平位移每 0.72 米一步
      if (!manualStep && g.player && dt > 0) { const P = g.player.pos, d = Math.hypot(P.x - px, P.z - pz); px = P.x; pz = P.z; if (d < 1) walked += d; if (walked > 0.72) { walked = 0; const w: V3 = [P.x, P.y + 0.05, P.z]; di.at(Math.hypot(P.x, P.z) > 1e4 ? 'step_concrete' : 'step_wet', w, { gain: 0.8 + Math.min(0.5, d * 4), rate: en.jitter(0.08) }); if (en.rand() < 0.5) di.at('cloth', w, { gain: 0.7, rate: en.jitter(0.15) }, 0.05); } }
    },
    stats: () => ({ 声部: en ? en.active() : 0, 已播: en?.nStart ?? 0, 抢占: en?.nSteal ?? 0, 丢弃: en?.nDrop ?? 0, 素材: `${bank.count} 个 ${(bank.loadedKB / 1024).toFixed(1)}MB 解码 ${bank.pcmMB.toFixed(0)}MB`, 欠载秒: +under().toFixed(2), 降级: en?.lite ?? 0, 状态: ac?.state ?? '未解锁' }),
  };
  return sys;
}
