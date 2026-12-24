// 狂风：按住左键先起风（纸片、积水、尘贴地打转），0.7 秒后成柱，跟着准星慢慢走；松手把卷着的东西甩出去，再转两三秒散掉。
// 倒流：位置全程记进 track，按年龄取；倒回去再松开，风从那一刻接着转，按原来松手的时刻散。
import type { FxHandle, V3 } from '../core/contracts';
import { type Act, type Make } from './core';

const RISE = .7, TAIL = 3;
interface Storm { act: Act; pos: V3; vx: number; vz: number; track: number[]; rel: number; fx: FxHandle | null; field: number; far: number; beat: number }
export const wind: Make = (ctx, core) => {
  ctx.tuning['狂风强度'] = { value: 1, min: .4, max: 2, label: '狂风强度' }; ctx.tuning['狂风粗细'] = { value: 3.8, min: 1.5, max: 6, label: '狂风粗细（米）' };
  const live: Storm[] = []; let cur: Storm | null = null; const D = ctx.destruction;
  ctx.bus.on('reset', () => { live.length = 0; cur = null; });
  ctx.bus.on('rewind', e => { if (!e.active) { const n = ctx.time.now; for (let i = live.length - 1; i >= 0; i--) if (live[i].act.birth > n) live.splice(i, 1); } });
  const seek = (s: Storm, age: number) => { const q = s.track; let n = q.length - 4; while (n > 0 && q[n] > age) n -= 4; if (n >= 0) { s.pos[0] = q[n + 1]; s.pos[1] = q[n + 2]; s.pos[2] = q[n + 3]; } return n; };
  /** 0..1：起风慢慢上来，松手后落下去 */
  const power = (s: Storm, age: number) => { const up = age < RISE ? .30 * age / RISE : .30 + .70 * Math.min(1, (age - RISE) / 1.1); return age < s.rel ? up : up * .42 * Math.max(0, 1 - (age - s.rel) / (TAIL - .3)); };
  const ring = (s: Storm, r: number, a: number): V3 => { const x = s.pos[0] + Math.cos(a) * r, z = s.pos[2] + Math.sin(a) * r; return [x, (D.groundHeight(x, z) || 0) + .15, z]; };
  /** 贴地卷起一把纸片树叶：切向加一点向里、向上 */
  const litter = (s: Storm, r: number, k: number, up: number) => { const a = ctx.rand() * 6.283, p = ring(s, r, a), c = Math.cos(a), z = Math.sin(a); ctx.fx.spawn('paper', { pos: p, radius: 2.2, intensity: k, dir: [0, 1, 0], vel: [z * 7 - c * 3, up, -c * 7 - z * 3] }); };
  /** 准星指着的地面。指着墙就退到墙外，太近就推远，别把自己卷进去 */
  const goal: V3 = [0, 0, 0]; const aim = (r: number) => {
    const a = ctx.player.aim(85), P = ctx.player.pos, w = a.normal.y < .5 ? r + .8 : 0; let x = a.point.x + a.normal.x * w - P.x, z = a.point.z + a.normal.z * w - P.z; const d = Math.hypot(x, z) || 1, m = Math.max(r * 2.6, Math.min(70, d)); x *= m / d; z *= m / d; goal[0] = P.x + x; goal[2] = P.z + z; return goal;
  };
  return {
    id: 'wind', name: '狂风', cooldown: 1.2,
    press() {
      ctx.player.pose('hold', .25); const R = core.tune('狂风粗细'), g = aim(R), pos: V3 = [g[0], D.groundHeight(g[0], g[2]) || 0, g[2]];
      const s: Storm = { act: null as unknown as Act, pos, vx: 0, vz: 0, track: [0, ...pos], rel: Infinity, fx: null, field: 0, far: 0, beat: -1 }; cur = s; live.push(s); if (live.length > 24) live.shift();
      s.act = core.play({ id: 'wind', dur: Infinity,
        cues: [[RISE * .75, () => { s.fx = ctx.fx.spawn('tornado', { pos: s.pos, radius: R * .55, duration: 3600 }); }], [RISE, () => ctx.bus.emit('spell', { id: 'wind', phase: 'release', pos: s.pos })]],
        start(age) {
          const n = seek(s, age); if (n >= 0) s.track.length = n + 4; s.vx = s.vz = 0; s.beat = Math.floor(age / .3); ctx.bus.emit('spell', { id: 'wind', phase: age < RISE ? 'charge' : 'release', pos: s.pos });
          s.field = D.addField({ type: 'vortex', pos: s.pos, radius: R * 5, height: R * 7, strength: .1, hold: R * .9, maxMass: 5200 });
        },
        stop() { D.removeField(s.field); s.field = 0; ctx.bus.emit('spell', { id: 'wind', phase: 'end', pos: s.pos }); },
        tick(age, dt) {
          const k = core.tune('狂风强度'), pw = power(s, age), now = ctx.time.now; let tx = s.pos[0], tz = s.pos[2]; if (s === cur) { const q = aim(R); tx = q[0]; tz = q[2]; }
          // 慢慢跟：速度有上限、有惯性，路线自己会扭
          const wob = age < RISE ? 0 : 1.5, dx = tx - s.pos[0] + Math.sin(now * .9) * wob, dz = tz - s.pos[2] + Math.cos(now * 1.27) * wob, d = Math.hypot(dx, dz) || 1, v = Math.min(6.5, d * 1.1), e = 1 - Math.exp(-dt * 2.2); s.vx += (dx / d * v - s.vx) * e; s.vz += (dz / d * v - s.vz) * e;
          s.pos[0] += s.vx * dt; s.pos[2] += s.vz * dt; const gy = D.groundHeight(s.pos[0], s.pos[2]) || 0; s.pos[1] += (Math.min(gy, s.pos[1] + 2) - s.pos[1]) * (1 - Math.exp(-dt * 3)); if (age - s.track[s.track.length - 4] > 1 / 30) s.track.push(age, ...s.pos);
          if (s.field) D.updateField(s.field, { pos: s.pos, strength: 34 * k * pw + .01 });
          if (s.fx?.alive) s.fx.set({ pos: s.pos, radius: R * (.55 + .45 * Math.min(1, Math.max(0, age - RISE) / 2.2)) });
          const b = Math.floor(age / .3); if (b === s.beat) return; s.beat = b; if (age > s.rel + .6) return;
          if (age < RISE + .4) { litter(s, R * (1.6 + ctx.rand()), .55, 2.5); litter(s, R * (.8 + 1.4 * ctx.rand()), .4, 3.5); const q = ring(s, R * (.6 + ctx.rand()), ctx.rand() * 6.283); ctx.fx.spawn('waterSplash', { pos: q, radius: .7, intensity: .7 }); if (b === 0) ctx.fx.spawn('groundDust', { pos: s.pos, radius: R * 1.8, intensity: .55, color: [.24, .245, .25] }); return; }
          if (b % 2 === 0) { const a = ctx.rand() * 6.283, q = ring(s, R * (.5 + .7 * ctx.rand()), a); if (q[1] - s.pos[1] < 1) ctx.fx.spawn('waterSplash', { pos: q, radius: 1 + .6 * ctx.rand(), intensity: .8 * pw }); }
          if (b % 2) litter(s, R * (1.4 + ctx.rand()), .32, 4);
          if (b % 3 === 0) { // 扯招牌、刮碎窗：只伤挂件和玻璃，墙不动
            D.damage({ shape: 'capsule', pos: [s.pos[0], s.pos[1] + 1, s.pos[2]], to: [s.pos[0], s.pos[1] + R * 5.5, s.pos[2]], radius: R * 2.7, amount: .46 * k * pw, kind: 'wind', impulse: 3 * k * pw, dir: [0, 1, 0] }); ctx.bus.emit('shake', { pos: s.pos, amount: .22 * pw, duration: .9 }); }
        } });
    },
    release() {
      const s = cur; if (!s) return; cur = null; ctx.player.pose('idle'); const rel = Math.max(ctx.time.now - s.act.birth, RISE + .15), k = core.tune('狂风强度'), R = core.tune('狂风粗细'); s.rel = rel; s.act.dur = rel + TAIL;
      s.act.cues.push([rel + .03, () => { ctx.player.pose('cast'); const p = s.pos; D.damage({ shape: 'sphere', pos: [p[0], p[1] + R * 1.6, p[2]], radius: R * 6, amount: .2, kind: 'wind', impulse: 38 * k, upBias: .28 }); ctx.bus.emit('shake', { pos: p, amount: .7, duration: .6 }); for (let i = 0; i < 4; i++) { const a = i * 1.57 + ctx.rand(), q = ring(s, R * .8, a); ctx.fx.spawn('paper', { pos: [q[0], q[1] + 2 + 4 * ctx.rand(), q[2]], radius: 2, intensity: .4, dir: [Math.cos(a), .4, Math.sin(a)], vel: [Math.cos(a) * 9, 2, Math.sin(a) * 9] }); } }],
        [rel + .7, () => s.fx?.stop(TAIL - .9)]);
    },
    charge: () => cur ? Math.min(1, (ctx.time.now - cur.act.birth) / 2) : 0,
    update() { if (ctx.time.rewinding) for (const s of live) { const a = ctx.time.now - s.act.birth; if (a >= 0 && a <= s.act.dur) seek(s, a); } },
  };
};
