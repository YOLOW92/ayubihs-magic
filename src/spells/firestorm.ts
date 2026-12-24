// 火龙卷：按住起风，火从地面被抽上去拧成火柱，跟着准星走，一路点着、熏黑、卷起车和碎块；松手后越转越细，拔地而散。
import type { Act, Make } from './core';
import type { FxHandle, V3 } from '../core/contracts';
import { clamp, groundAt, mix, ss, walls } from './ult';

const IGNITE = .75, LEAST = 3.0, LONGEST = 10, FADE = 2.3, BIG = 5.2;
interface Storm { a: Act; /** 收尾开始的年龄 */ out: number; pos: V3; /** 走过的路：年龄,x,y,z,已走米数 */ log: number[]; vx: number; vz: number; field: number; wind: FxHandle | null; fire: FxHandle | null; beat: number; seed: number }
export const firestorm: Make = (ctx, core) => {
  let cur: Storm | null = null; const all: Storm[] = [], D = () => ctx.destruction;
  const size = (s: Storm, t: number) => { const g = 1.5 + (BIG - 1.5) * ss(IGNITE, IGNITE + 2.6, t), u = clamp((t - s.out) / FADE); return mix(g, .75, u * u * (3 - 2 * u)); };
  /** 每隔一段路留下的东西 */
  function mark(s: Storm, n: number, R: number) {
    const p: V3 = [s.pos[0], D().groundHeight(s.pos[0], s.pos[2]) || 0, s.pos[2]]; ctx.render.decal({ pos: p, normal: [0, 1, 0], radius: R * .95, kind: 'scorch', birth: ctx.time.now, grow: .8, seed: (s.seed + n * .137) % 1 });
    const a = n * 2.4 + s.seed * 6, r = R * (.25 + .5 * Math.abs(Math.sin(n * 1.7))), x = p[0] + Math.cos(a) * r, z = p[2] + Math.sin(a) * r, q: V3 = [x, D().groundHeight(x, z) || 0, z]; if (n % 4 === 3) ctx.bus.emit('ignite', { pos: q, radius: 1.1, duration: 11 }); else ctx.fx.spawn('fire', { pos: q, radius: .7 + .8 * Math.abs(Math.sin(n * 2.9)), duration: 7 + 4 * Math.abs(Math.sin(n * 1.1)) });
  }
  ctx.bus.on('reset', () => { cur = null; all.length = 0; });
  ctx.bus.on('rewind', e => { if (e.active) { cur = null; return; } const now = ctx.time.now; for (let i = all.length - 1; i >= 0; i--) { const s = all[i], t = now - s.a.birth; if (t < 0) { all.splice(i, 1); continue; } const L = s.log; while (L.length > 5 && L[L.length - 5] > t) L.length -= 5; if (L.length) { s.pos[0] = L[L.length - 4]; s.pos[1] = L[L.length - 3]; s.pos[2] = L[L.length - 2]; } s.vx = s.vz = 0; s.beat = Math.floor(t / .24); if (s.out > t) { s.out = Math.max(t + .5, IGNITE + 1.2); s.a.dur = s.out + FADE + 1.5; s.a.cues.length = 3; ending(s); } } }); // 倒回到它还在转的时候：手已经不在了，再转半秒自己散
  function ending(s: Storm) { const T = s.out; s.a.cues.push([T, () => ctx.bus.emit('spell', { id: 'firestorm', phase: 'end', pos: s.pos })], [T + .05, () => { ctx.player.pose('cast'); const y = s.pos[1]; ctx.fx.spawn('embers', { pos: [s.pos[0], y + 14, s.pos[2]], radius: 9, intensity: 4, duration: 3.5, vel: [0, -1, 0] }); }], [T + FADE * .62, () => { s.fire?.stop(FADE * .5); }], [T + FADE * .8, () => ctx.fx.spawn('embers', { pos: [s.pos[0], s.pos[1] + 6, s.pos[2]], radius: 12, intensity: 3, duration: 3, vel: [0, -1, 0] })]); }
  return {
    id: 'firestorm', name: '火龙卷', cooldown: 7,
    press() {
      const { point, normal } = core.aim(110), G = groundAt(ctx, point, normal, 4.5, 60), P = ctx.player.pos, d = Math.hypot(G[0] - P.x, G[2] - P.z) || 1; if (d < 11) { G[0] = P.x + (G[0] - P.x) / d * 11; G[2] = P.z + (G[2] - P.z) / d * 11; }
      const s: Storm = { a: null as never, out: Infinity, pos: G, log: [], vx: 0, vz: 0, field: 0, wind: null, fire: null, beat: 0, seed: ctx.rand() };
      s.a = core.play({ id: 'firestorm', dur: Infinity, cues: [
        [0, () => { ctx.player.pose('hold', 0); ctx.bus.emit('spell', { id: 'firestorm', phase: 'charge', pos: s.pos }); s.wind = ctx.fx.spawn('tornado', { pos: s.pos, radius: 2.6, duration: 120 }); ctx.fx.spawn('paper', { pos: [s.pos[0], s.pos[1] + .3, s.pos[2]], radius: 4, intensity: 1.5, vel: [0, 3, 0] }); }],
        [IGNITE, () => { ctx.bus.emit('spell', { id: 'firestorm', phase: 'release', pos: s.pos }); s.fire = ctx.fx.spawn('fireTornado', { pos: s.pos, radius: BIG, duration: 120 }); s.fire.set({ radius: size(s, IGNITE) }); for (let k = 0; k < 4; k++) { const a = k * 1.571 + s.seed * 6, x = s.pos[0] + Math.cos(a) * 2.6, z = s.pos[2] + Math.sin(a) * 2.6; ctx.fx.spawn('fire', { pos: [x, D().groundHeight(x, z) || 0, z], radius: 1.3, duration: 2.2 }); } ctx.bus.emit('shake', { pos: s.pos, amount: .7, duration: .9 }); }],
        [IGNITE + .5, () => s.wind?.stop(1.4)],
      ],
      start: () => { s.field = D().addField({ type: 'vortex', pos: s.pos, radius: 16, height: 38, strength: 12, maxMass: 4200 }); }, stop: () => { D().removeField(s.field); },
      tick(t, dt) {
        const R = size(s, t), u = clamp((t - s.out) / FADE), held = cur === s;
        if (held) ctx.player.pose('hold', clamp(t / 1.6));
        if (t < s.out) { // 跟准星：有惯性，越大越慢；静态的楼挡住就贴着走
          let wx = 0, wz = 0; if (held) { const { point, normal } = core.aim(110), g = groundAt(ctx, point, normal, R * .7, 70), dx = g[0] - s.pos[0], dz = g[2] - s.pos[2], l = Math.hypot(dx, dz) || 1, v = Math.min(11, l * 1.6); wx = dx / l * v; wz = dz / l * v; } const k = 1 - Math.exp(-dt * 2.2); s.vx += (wx - s.vx) * k; s.vz += (wz - s.vz) * k;
          for (const w of walls(ctx, s.pos, 2, 6, R * .75 + 1)) if (w.kind === 'static') { const into = s.vx * w.n[0] + s.vz * w.n[2]; if (into < 0) { s.vx -= w.n[0] * into; s.vz -= w.n[2] * into; } }
          s.pos[0] += s.vx * dt; s.pos[2] += s.vz * dt; s.pos[1] = mix(s.pos[1], D().groundHeight(s.pos[0], s.pos[2]) || 0, 1 - Math.exp(-dt * 6));
        } else s.pos[1] += dt * 22 * u * u; // 拔地
        const L = s.log, n = L.length, went = n ? L[n - 1] + Math.hypot(s.pos[0] - L[n - 4], s.pos[2] - L[n - 2]) : 0; if (!n || t - L[n - 5] > 1 / 40) L.push(t, s.pos[0], s.pos[1], s.pos[2], went);
        if (t > IGNITE + .4 && t < s.out && n && Math.floor(went / 3.4) !== Math.floor(L[n - 1] / 3.4) || (n && t > IGNITE + .5 && L[n - 5] <= IGNITE + .5)) mark(s, Math.floor(went / 3.4), R);
        s.wind?.set({ pos: s.pos }); s.fire?.set({ pos: s.pos, radius: R, intensity: 1 + 2.6 * u });
        D().updateField(s.field, { pos: s.pos, radius: 6 + R * 2.1, strength: (12 + 27 * ss(IGNITE, IGNITE + 1.6, t)) * (1 - u) });
        const b = Math.floor(t / .24); if (b !== s.beat) { s.beat = b; if (t > IGNITE + .3 && u < .4) { const x = s.pos[0], y = s.pos[1], z = s.pos[2], H = Math.min(R * 5, 24); if (b & 1) D().damage({ shape: 'capsule', pos: [x, y + 1, z], to: [x, y + H, z], radius: R * 1.55, amount: .95, kind: 'heat', impulse: 0 }); else D().damage({ shape: 'capsule', pos: [x, y + 1, z], to: [x, y + H, z], radius: R * 1.35, amount: 1.3, kind: 'wind', impulse: 2.2, upBias: .7 }); if (b % 3 === 0) ctx.bus.emit('shake', { pos: s.pos, amount: .22, duration: .9 }); } }
        if (s.out === Infinity && t > LONGEST) { s.out = t; s.a.dur = t + FADE + 1.5; ending(s); if (held) cur = null; }
      } }); cur = s; all.push(s); if (all.length > 6) all.shift();
    },
    release(_t, cancel) { const s = cur; if (!s) return; cur = null; if (ctx.time.rewinding) return; const t = ctx.time.now - s.a.birth; if (cancel && t < IGNITE) { s.wind?.stop(.6); core.finish(s.a); s.out = t; return; } if (s.out < Infinity) return; s.out = Math.max(t, LEAST); s.a.dur = s.out + FADE + 1.5; ending(s); },
    charge: () => cur ? clamp((ctx.time.now - cur.a.birth) / 3.3) : 0,
  };
};
