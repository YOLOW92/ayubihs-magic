// 陨石：抬手，天暗一档，云被撕开透出火光；岩块拖着火尾斜着砸下来。先见光和影子，再听见呼啸，落地是全场最大的一下。
import * as THREE from 'three';
import type { Act, Make } from './core';
import { v3 } from './core';
import type { FxHandle, V3 } from '../core/contracts';
import { applySky, clamp, groundAt, initSky, mix, sky, ss, walls } from './ult';

const LAND = 3.9, SEEN = 1.25, FAR = 420, R = 3.6;
export const meteor: Make = (ctx, core) => {
  initSky(ctx); const o = new THREE.Vector3(), q = new THREE.Vector3(); interface Shot { a: Act; hole: THREE.Vector3 } const shots: Shot[] = [];
  /** 天上哪个方向看得见：在准星左右、仰角 24 到 46 度里挑一个没被楼挡住的，好让人看着它下来 */
  function sight(yaw: number) { const c = ctx.render.camera.position; let best = -1e9, B: [number, number] = [yaw, .6]; for (const e of [.42, .56, .70, .86]) for (let k = -4; k <= 4; k++) { const a = yaw + k * .15; o.set(-Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)); const clear = !ctx.destruction.raycast(c, o, 170), s = (clear ? 3 : 0) - Math.abs(k) * .12 - Math.abs(e - .45) * 3 + (k ? .25 : 0); if (s > best) { best = s; B = [a, e]; } } return B; }
  function boom(T: V3, dir: THREE.Vector3) {
    const D = ctx.destruction, k = core.tune('陨石威力'), g: V3 = [T[0], T[1], T[2]], from: V3 = [T[0] - dir.x * 26, T[1] - dir.y * 26, T[2] - dir.z * 26];
    ctx.slowmo('meteor', .16, .5); ctx.bus.emit('spell', { id: 'meteor', phase: 'end', pos: g });
    ctx.bus.emit('explosion', { pos: [T[0], T[1] + 1, T[2]], radius: 26, strength: 26 }); ctx.bus.emit('shake', { pos: g, amount: 3.2, duration: 1.7 });
    D.damage({ shape: 'capsule', pos: from, to: g, radius: 6.5, amount: 10 * k, kind: 'blast', impulse: 20, dir: v3(dir), upBias: .1 });
    D.damage({ shape: 'sphere', pos: [T[0], T[1] + 1, T[2]], radius: 15, amount: 9 * k, kind: 'blast', impulse: 24 * k, upBias: .45 });
    ctx.fx.spawn('dustSurge', { pos: g, radius: 17, intensity: .9 }); ctx.fx.spawn('debrisSpray', { pos: [T[0], T[1] + .5, T[2]], radius: 3, intensity: 3.2 }); ctx.fx.spawn('heatHaze', { pos: [T[0], T[1] + 6, T[2]], radius: 13, duration: 9 });
  }
  /** 撞上去之后，一件一件错开，不挤在一帧里 */
  function after(T: V3, W: ReturnType<typeof walls>): Act['cues'] {
    const c: Act['cues'] = [], D = ctx.destruction, fx = ctx.fx, at = (t: number, f: () => void) => c.push([LAND + t, f]), ring = (n: number, r: number, a0: number): V3[] => Array.from({ length: n }, (_, i) => { const a = a0 + i / n * 6.283 + Math.sin(i * 7.3 + a0) * .25, d = r * (.8 + .35 * Math.abs(Math.sin(i * 3.1 + a0))), x = T[0] + Math.cos(a) * d, z = T[2] + Math.sin(a) * d; return [x, D.groundHeight(x, z) || 0, z]; });
    // 最近的那栋：沿着它朝向落点的那一面把底柱扫掉
    const near = W.filter(w => w.kind === 'piece').sort((a, b) => a.d - b.d)[0];
    at(.03, () => D.damage({ shape: 'sphere', pos: [T[0], T[1] + 2, T[2]], radius: 36, amount: 1.15, kind: 'blast', impulse: 9, upBias: .3 }));
    if (near && near.d < 34) at(.06, () => { const [x, , z] = near.p, tx = -near.n[2], tz = near.n[0]; D.damage({ shape: 'capsule', pos: [x - near.n[0] * 1.5 - tx * 6, T[1] + 3, z - near.n[2] * 1.5 - tz * 6], to: [x - near.n[0] * 1.5 + tx * 6, T[1] + 3, z - near.n[2] * 1.5 + tz * 6], radius: 5.5, amount: 9, kind: 'blast', impulse: 15, dir: [-near.n[0], .1, -near.n[2]] }); });
    at(.12, () => D.damage({ shape: 'sphere', pos: [T[0], T[1] + 6, T[2]], radius: 62, amount: .5, kind: 'wind', impulse: 0 })); at(.24, () => D.damage({ shape: 'sphere', pos: [T[0], T[1] + 8, T[2]], radius: 105, amount: .5, kind: 'wind', impulse: 0 }));
    at(.05, () => ctx.bus.emit('blackout', { pos: T, radius: 62, duration: 18 }));
    ring(6, 8.5, .4).forEach((p, i) => { at(.05 + i * .035, () => fx.spawn('fireball', { pos: [p[0], p[1] + .8, p[2]], radius: 4.4 + 1.6 * Math.abs(Math.sin(i * 2.7)), intensity: .8, seed: .13 + i * .117 })); });
    ring(8, 19, .15).forEach((p, i) => at(.02 + i * .017, () => fx.spawn('groundCrack', { pos: [mix(T[0], p[0], .12), T[1], mix(T[2], p[2], .12)], to: p, radius: 2.6, intensity: 1 })));
    at(.02, () => { ctx.render.decal({ pos: T, normal: [0, 1, 0], radius: 17, kind: 'scorch', birth: ctx.time.now, grow: .5 }); ctx.render.decal({ pos: T, normal: [0, 1, 0], radius: 7, kind: 'crack', birth: ctx.time.now, grow: .1 }); });
    at(.10, () => fx.spawn('embers', { pos: [T[0], T[1] + 5, T[2]], radius: 11, intensity: 4, duration: 6 }));
    // 冲击波沿街推过去：到哪儿，哪儿的立面炸玻璃
    W.forEach((w, i) => at(.04 + w.d / 210, () => { const y = w.p[1]; fx.spawn('glassBurst', { pos: [w.p[0] + w.n[0] * .3, y, w.p[2] + w.n[2] * .3], dir: w.n, radius: 2.4, intensity: 1.3 }); if (w.kind === 'static') { ctx.render.decal({ pos: w.p, normal: w.n, radius: 3 + (i % 3), kind: 'crack', birth: ctx.time.now, grow: .05 }); if (w.d < 26) ctx.render.decal({ pos: w.p, normal: w.n, radius: 6, kind: 'scorch', birth: ctx.time.now, grow: .3 }); } if (i % 4 === 0) ctx.bus.emit('glass', { pos: w.p, normal: w.n, area: 6, vel: [w.n[0] * 3, 0, w.n[2] * 3] }); }));
    // 长烟柱和四处的火
    at(1.0, () => fx.spawn('smokeColumn', { pos: [T[0], T[1] + 2, T[2]], radius: 4.6, duration: 34, intensity: 1 })); at(.5, () => fx.spawn('fire', { pos: [T[0], T[1] + .1, T[2]], radius: 3.4, duration: 26 }));
    ring(5, 12.5, 1.1).forEach((p, i) => at(.55 + i * .16, () => fx.spawn('fire', { pos: p, radius: 1 + .8 * Math.abs(Math.sin(i * 1.9)), duration: 14 + i * 3 })));
    return c.sort((a, b) => a[0] - b[0]);
  }
  /** 崩出去的火块：带烟尾的抛物线，落地起一小片火 */
  function ejecta(T: V3, seed: number) { const n = 6; return Array.from({ length: n }, (_, i) => { const a = seed * 6.28 + i / n * 6.283 + Math.sin(i * 5.1 + seed * 40) * .4, v = 15 + 11 * Math.abs(Math.sin(i * 3.7 + seed * 9)), vy = 13 + 10 * Math.abs(Math.sin(i * 2.3 + seed * 5)), x = Math.cos(a) * v, z = Math.sin(a) * v, dur = 2 * vy / 13.5, p: V3 = [0, 0, 0]; return { dur, at(t: number) { p[0] = T[0] + x * t; p[1] = T[1] + 1 + vy * t - 6.75 * t * t; p[2] = T[2] + z * t; return p; } }; }); }
  return {
    id: 'meteor', name: '陨石', cooldown: 12,
    press() {
      const { point, normal } = core.aim(150), T = groundAt(ctx, point, normal, 1.5, 95), P = ctx.player.pos, d = Math.hypot(T[0] - P.x, T[2] - P.z); if (d < 9) { const y = ctx.player.yaw; T[0] = P.x - Math.sin(y) * 14; T[2] = P.z - Math.cos(y) * 14; T[1] = ctx.destruction.groundHeight(T[0], T[2]) || 0; } // 不往自己脑袋上砸
      const [a, e] = sight(Math.atan2(-(T[0] - ctx.render.camera.position.x), -(T[2] - ctx.render.camera.position.z))), hole = new THREE.Vector3(-Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)), from = q.copy(ctx.render.camera.position).addScaledVector(hole, FAR), dir = new THREE.Vector3(...T).sub(from).normalize(), S: V3 = v3(from), pos: V3 = [...S], hear: V3 = [...T];
      const W = [...walls(ctx, T, 5, 14, 70), ...walls(ctx, T, 13, 14, 70, .5), ...walls(ctx, T, 22, 10, 70, .25)], seed = ctx.rand(), rocks = ejecta(T, seed); let h: FxHandle | null = null; const bits: (FxHandle | null)[] = rocks.map(() => null);
      const lum = { pos: [...S] as V3, l: null as null | { intensity: number; stop(): void } }, fall = (t: number) => { const u = clamp((t - SEEN) / (LAND - SEEN)); return u * (.72 + .28 * u); }; // 略微加速
      const act = core.play({ id: 'meteor', dur: LAND + 16, cues: [
        [0, () => { ctx.player.pose('raise'); ctx.bus.emit('spell', { id: 'meteor', phase: 'charge', pos: T }); }],
        [.5, () => ctx.bus.emit('shake', { pos: v3(ctx.player.pos), amount: .16, duration: 3.2 })],
        [SEEN, () => { for (let k = 0; k < 3; k++) pos[k] = S[k]; h = ctx.fx.spawn('meteorTrail', { pos, radius: R, duration: 30, intensity: 1 }); lum.l = ctx.lights.flash({ pos: lum.pos, color: [1, .50, .2], intensity: 1, range: 250, duration: 60, curve: t => { const u = fall(t + SEEN); return t > LAND - SEEN ? 0 : (4000 + 42000 * u) * ss(0, .5, t); } }); }],
        [2.05, () => ctx.bus.emit('spell', { id: 'meteor', phase: 'release', pos: hear })],
        [2.6, () => ctx.player.pose('idle')],
        [LAND, () => { h?.stop(.25); lum.l?.stop(); boom(T, dir); }],
        [LAND + .06, () => rocks.forEach((r, i) => { bits[i] = ctx.fx.spawn('meteorTrail', { pos: r.at(.06), radius: .42 + .06 * i, duration: r.dur + .4, intensity: .12 }); })],
        ...after(T, W), ...rocks.map((r, i): [number, () => void] => [LAND + r.dur, () => { bits[i]?.stop(.3); const p = r.at(r.dur), y = ctx.destruction.groundHeight(p[0], p[2]) || 0, at: V3 = [p[0], y, p[2]]; ctx.bus.emit('impact', { pos: at, normal: [0, 1, 0], energy: 60000, mat: 'concrete' }); if (i % 2 === 0) ctx.fx.spawn('fire', { pos: at, radius: .8, duration: 11 }); }]),
      ].sort((x, y) => (x[0] as number) - (y[0] as number)) as Act['cues'], tick(t) {
        if (t >= SEEN && t < LAND) { const u = fall(t); for (let k = 0; k < 3; k++) { pos[k] = mix(S[k], T[k], u); hear[k] = pos[k]; lum.pos[k] = pos[k]; } h?.set({ pos }); }
        const s = t - LAND; if (s > .06 && s < 5) for (let i = 0; i < rocks.length; i++) if (s < rocks[i].dur) bits[i]?.set({ pos: rocks[i].at(s) });
      } });
      shots.push({ a: act, hole }); if (shots.length > 6) shots.shift();
    },
    // 天空完全由年龄决定，倒流时照样每帧算
    update() {
      const now = ctx.time.now; let dark = 0, open = 0, heat = 0, s0: Shot | null = null; for (const s of shots) { if (!core.acts.includes(s.a)) continue; const t = now - s.a.birth; if (t < 0 || t > LAND + 16) continue; dark = Math.max(dark, ss(0, 1.1, t) * (1 - ss(LAND + 3, LAND + 12, t))); const k = ss(.35, 1.7, t) * (1 - ss(LAND + 3.5, LAND + 14, t)); if (k > open) { open = k; s0 = s; heat = (ss(.4, 1.5, t) * (1 - ss(LAND - .3, LAND + 6, t) * .85)) * (1 + .12 * Math.sin(t * 7) + .08 * Math.sin(t * 13)); sky.heat.value.y = t; } }
      if (s0) sky.hole.value.set(s0.hole.x, s0.hole.y, s0.hole.z, open); else sky.hole.value.w = 0; sky.heat.value.x = heat; sky.dark = dark; applySky(ctx);
    },
  };
};
