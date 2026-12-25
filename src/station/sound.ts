// 车站的声音：电车进出站、制动、开关门、发车旋律、检票机、站房底噪。素材全部合成（assets-src/station/audio.py）。
// 从电车状态的变化里挑时刻出声；倒流时声音模块自己倒着放，这里不出新的。登记办法照 src/mannequin/sound.ts：有正式入口就用，没有就借测试台的 bank。
import * as THREE from 'three';
import type { Audio3, Ctx, V3 } from '../core/contracts';
import type { AudioLab } from '../audio';
import type { Info } from '../audio/bank';
import { TABLE, type Meta } from '../audio/table';
import type { Train } from './train';
const BASE = 'assets/station/audio/', m = (db: number, ref: number, pr: number, max: number, rv: number, far: number, wide: number, x: Partial<Meta> = {}): Meta => ({ db, ref, pr, max, rv, far, wide, ...x });
export const ST_TABLE: Record<string, Meta> = {
  st_run: m(-20, 14, 6, 5, .25, .15, .25, { bus: 'bed' }), st_motor: m(-30, 9, 4, 3, .2, .05, .1, { bus: 'bed' }), st_brake: m(-24, 12, 6, 2, .45, .2, .1), st_air: m(-26, 7, 4, 2, .3, 0, 0),
  st_door_o: m(-25, 8, 5, 2, .3, 0, .05), st_door_c: m(-24, 8, 5, 2, .3, 0, .05), st_melody: m(-25, 14, 5, 1, .5, .15, .1), st_gate: m(-31, 4, 2, 3, .3, 0, 0), st_hum: m(-40, 9, 1, 1, .1, 0, .5, { bus: 'amb' }),
};
type Reg = Audio3 & { register?(base: string, info: Record<string, Info>, table: Record<string, Meta>): Promise<void>; lab?: AudioLab };
async function register(audio: Reg): Promise<void> {
  const base = new URL(BASE, document.baseURI).href, r = await fetch(base + 'sounds.json'); if (!r.ok) throw new Error('sounds.json ' + r.status); const info = await r.json() as Record<string, Info>;
  if (audio.register) { await audio.register(base, info, ST_TABLE); return; } const bank = audio.lab?.bank; if (!bank) throw new Error('声音模块没有可登记的地方');
  for (let i = 0; !bank.info.step_wet; i++) { if (i > 300) throw new Error('声音清单一直没好'); await new Promise(f => setTimeout(f, 100)); }
  const dec = new OfflineAudioContext(1, 1, 48000), todo: (() => Promise<void>)[] = [];
  for (const n in info) if (ST_TABLE[n]) { TABLE[n] = ST_TABLE[n]; info[n].v.forEach((_, i) => {
    let done!: (b: AudioBuffer | null) => void; const k = `${n}_${i}`, slot = { buf: null as AudioBuffer | null, rev: null, p: new Promise<AudioBuffer | null>(f => { done = f; }) }; bank.slots.set(k, slot);
    todo.push(async () => { try { const q = await fetch(`${base}${k}.opus`); if (!q.ok) throw new Error(String(q.status)); const a = await q.arrayBuffer(); bank.loadedKB += a.byteLength / 1024; slot.buf = await dec.decodeAudioData(a); bank.pcmMB += slot.buf.length * 4 / 1048576; bank.count++; } catch (e) { bank.failed++; console.warn('车站声音没读到', k, String(e)); } done(slot.buf); });
  }); bank.info[n] = info[n]; }
  const run = async () => { for (let f = todo.shift(); f; f = todo.shift()) await f(); }; void run(); void run();
}
/** 滚动声按速度分三档，换档时一条淡出一条淡入 */
const BAND = [{ v: 0.4, rate: 0.5, gain: 0.45 }, { v: 5, rate: 0.75, gain: 0.8 }, { v: 10.5, rate: 1.05, gain: 1.1 }];
export function create(ctx: Ctx, train: Train): { init(): Promise<void>; update(): void } {
  const audio = ctx.audio as Reg, P = new THREE.Vector3(), Q = new THREE.Quaternion(), heads: V3[] = [[0, 0, 0], [0, 0, 0]], motorAt: V3 = [0, 0, 0], melody: V3 = [62, 11, 40], doorAt: V3 = [64.1, 9.6, 41.5];
  let ok = false, band = -1, run: ({ stop(f?: number): void } | null)[] = [null, null], motor: { stop(f?: number): void } | null = null, lastNow = NaN, dU = 1, dep = NaN, braked = NaN, hum: { stop(f?: number): void } | null = null;
  const quiet = (f: number) => { for (let i = 0; i < 2; i++) { run[i]?.stop(f); run[i] = null; } motor?.stop(f); motor = null; band = -1; };
  /** 前后两对车各一条滚动声，跟着车走（位置数组是活的） */
  const follow = () => { for (let i = 0; i < 2; i++) if (train.pose(i * 2 + (i ? 1 : 0), P, Q)) { heads[i][0] = P.x; heads[i][1] = P.y + 0.5; heads[i][2] = P.z; } if (train.pose(1, P, Q)) { motorAt[0] = P.x; motorAt[1] = P.y; motorAt[2] = P.z; } };
  return {
    async init() { register(audio).then(() => { ok = true; }, e => console.warn('车站没有声音', String(e))); ctx.bus.on('reset', () => { quiet(0.2); dU = 1; braked = NaN; dep = NaN; }); ctx.bus.on('rewind', () => { quiet(0.1); lastNow = NaN; }); },
    update() {
      if (!ok || ctx.time.rewinding) return; const s = train.state, now = ctx.time.now, v = Math.abs(s.v), fresh = !(now - lastNow >= 0 && now - lastNow < 1); if (now === lastNow) return; lastNow = now; hum ??= audio.play('st_hum', { pos: [52, 3.6, 30], loop: true });
      const b = !s.live || s.wreck && v < 0.4 ? -1 : v > BAND[2].v ? 2 : v > BAND[1].v ? 1 : v > BAND[0].v ? 0 : -1; if (b >= 0) follow();
      if (b !== band) { const up = b > band; for (let i = 0; i < 2; i++) { run[i]?.stop(0.7); run[i] = b < 0 ? null : audio.play('st_run', { pos: heads[i], loop: true, gain: BAND[b].gain, rate: BAND[b].rate * (i ? 0.97 : 1) }); } motor?.stop(0.6); motor = b < 0 ? null : audio.play('st_motor', { pos: motorAt, loop: true, gain: up ? 1 : 0.7, rate: [0.55, 1.0, 1.5][b] }); if (b < 0 && !fresh) audio.play('st_air', { pos: heads[0] }); band = b; }
      // 快停下时闸瓦啸叫；出事急刹更早更响
      const left = s.why === 'halt' ? v / 1.3 : s.arr - now; if (s.live && v > 0.5 && left < 3.2 && !(Math.abs(now - braked) < 6)) { braked = now; if (!fresh) audio.play('st_brake', { pos: heads[0], gain: s.why === 'halt' ? 1.6 : 1 }); }
      if (!fresh) {
        if (s.door > 0.001 && dU <= 0.001 && !s.wreck) audio.play('st_door_o', { pos: doorAt }); else if (s.door < 0.999 && dU >= 0.999 && !s.wreck) audio.play('st_door_c', { pos: doorAt });
        if (s.live && s.why !== 'halt' && now >= s.chime && dep !== s.dep) { dep = s.dep; if (now - s.chime < 1) audio.play('st_melody', { pos: melody }); }
      } dU = s.door;
    },
  };
}
