// 陨石：抬手，天暗一档，云被撕开透出火光；岩块拖着火尾斜着砸下来。先见光和影子，再听见呼啸，落地是全场最大的一下。
import * as THREE from 'three';
import type { Act, Make } from './core';
import { v3 } from './core';
import type { FxHandle, V3 } from '../core/contracts';
import { applySky, clamp, groundAt, initSky, mix, sky, ss, walls } from './ult';
import { relics } from './relics';

const LAND = 3.9, SEEN = 1.2, FAR = 270, R = 5.6;
export const meteor: Make = (ctx, core) => {
  initSky(ctx); core.knob('陨石威力', 1, .3, 2); const B = relics(ctx), o = new THREE.Vector3(), q = new THREE.Vector3(); interface Shot { a: Act; hole: THREE.Vector3 } const shots: Shot[] = [];
  /** 从天上哪个方向来：准星两侧、画面上沿往上，看它走到四成的地方时有没有被楼挡住。一条射线要穿过整片街区，不便宜，所以摊在八次里，每次四条 */
  interface Pick { s: number; a: number; e: number }
  function sight(T: V3, yaw: number, e: number, side: number, B: Pick) { const c = ctx.render.camera.position; for (let k = side; k * side <= 4; k += side) { const a = yaw + k * .15; heaven(c, a, e); let s = -Math.abs(Math.abs(k) - 2.5) * .10 - (e - .44) * .8; for (const u of [.42]) { q.set(mix(o.x, T[0], u), mix(o.y, T[1], u), mix(o.z, T[2], u)).sub(c); const l = q.length(); if (!ctx.destruction.raycast(c, q.divideScalar(l), Math.min(l - 6, 170))) s += 1.8; } if (s > B.s) { B.s = s; B.a = a; B.e = e; } } }
  const heaven = (c: THREE.Vector3, a: number, e: number) => o.set(-Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).multiplyScalar(FAR).add(c);
  function boom(T: V3, dir: THREE.Vector3) {
    const D = ctx.destruction, k = core.tune('陨石威力'), g: V3 = [T[0], T[1], T[2]], from: V3 = [T[0] - dir.x * 26, T[1] - dir.y * 26, T[2] - dir.z * 26];
    ctx.slowmo('meteor', .16, .5); ctx.bus.emit('spell', { id: 'meteor', phase: 'end', pos: g });
    ctx.bus.emit('explosion', { pos: [T[0], T[1] + 1, T[2]], radius: 26, strength: 26 }); ctx.bus.emit('shake', { pos: g, amount: 3.2, duration: 1.7 });
    D.damage({ shape: 'capsule', pos: from, to: g, radius: 6.5, amount: 10 * k, kind: 'blast', impulse: 20, dir: v3(dir), upBias: .1 });
    D.damage({ shape: 'sphere', pos: [T[0], T[1] + 1, T[2]], radius: 13, amount: 9 * k, kind: 'blast', impulse: 24 * k, upBias: .45 });
    ctx.fx.spawn('groundDust', { pos: g, radius: 26, intensity: 1.5 }); ctx.fx.spawn('debrisSpray', { pos: [T[0], T[1] + .5, T[2]], radius: 3, intensity: 3.2 }); ctx.fx.spawn('heatHaze', { pos: [T[0], T[1] + 6, T[2]], radius: 13, duration: 9 });
  }
  /** 撞上去之后，一件一件错开，不挤在一帧里 */
  function after(T: V3, W: ReturnType<typeof walls>): Act['cues'] {
    const c: Act['cues'] = [], D = ctx.destruction, fx = ctx.fx, at = (t: number, f: () => void) => c.push([LAND + t, f]), ring = (n: number, r: number, a0: number): V3[] => Array.from({ length: n }, (_, i) => { const a = a0 + i / n * 6.283 + Math.sin(i * 7.3 + a0) * .25, d = r * (.8 + .35 * Math.abs(Math.sin(i * 3.1 + a0))), x = T[0] + Math.cos(a) * d, z = T[2] + Math.sin(a) * d; return [x, D.groundHeight(x, z) || 0, z]; });
    // 最近的那栋：沿着它朝向落点的那一面把底柱扫掉
    const near = W.filter(w => w.kind === 'piece').sort((a, b) => a.d - b.d)[0];
    at(.03, () => D.damage({ shape: 'sphere', pos: [T[0], T[1] + 2, T[2]], radius: 25, amount: 1.2, kind: 'quake', impulse: 9, upBias: .3 }));
    if (near && near.d < 34) at(.06, () => { const [x, , z] = near.p, tx = -near.n[2], tz = near.n[0]; D.damage({ shape: 'capsule', pos: [x - near.n[0] * 1.5 - tx * 6, T[1] + 3, z - near.n[2] * 1.5 - tz * 6], to: [x - near.n[0] * 1.5 + tx * 6, T[1] + 3, z - near.n[2] * 1.5 + tz * 6], radius: 5.5, amount: 9, kind: 'blast', impulse: 15, dir: [-near.n[0], .1, -near.n[2]] }); });
    at(.12, () => D.damage({ shape: 'sphere', pos: [T[0], T[1] + 6, T[2]], radius: 95, amount: .6, kind: 'wind', impulse: 0 })); // 物理线程自己按波速由近到远推
    at(.05, () => ctx.bus.emit('blackout', { pos: T, radius: 62, duration: 18 }));
    ring(6, 8.5, .4).forEach((p, i) => { at(.05 + i * .035, () => fx.spawn('fireball', { pos: [p[0], p[1] + .8, p[2]], radius: 4.4 + 1.6 * Math.abs(Math.sin(i * 2.7)), intensity: .75, seed: .13 + i * .117 })); });
    ring(8, 19, .15).forEach((p, i) => at(.02 + i * .035, () => fx.spawn('groundCrack', { pos: [mix(T[0], p[0], .12), T[1], mix(T[2], p[2], .12)], to: p, radius: 2.6, intensity: 1 })));
    at(.02, () => { ctx.render.decal({ pos: T, normal: [0, 1, 0], radius: 17, kind: 'scorch', birth: ctx.time.now, grow: .5 }); for (const [x, z] of [[-7, 2], [5, 6], [3, -8], [-4, -7], [9, -1]]) ctx.render.decal({ pos: [T[0] + x, T[1], T[2] + z], normal: [0, 1, 0], radius: 5, kind: 'crack', birth: ctx.time.now, grow: .1 }); });
    at(.10, () => fx.spawn('embers', { pos: [T[0], T[1] + 5, T[2]], radius: 11, intensity: 4, duration: 6 }));
    // 冲击波沿街推过去：到哪儿，哪儿的立面炸玻璃
    W.forEach((w, i) => at(.04 + w.d / 210, () => { if (i % 3 === 1) fx.spawn('glassBurst', { pos: [w.p[0] + w.n[0] * .3, w.p[1], w.p[2] + w.n[2] * .3], dir: w.n, radius: 2.4, intensity: 1 }); if (i % 6 === 0) ctx.bus.emit('glass', { pos: w.p, normal: w.n, area: 6, vel: [w.n[0] * 3, 0, w.n[2] * 3] }); }));
    // 长烟柱和四处的火
    at(1.0, () => fx.spawn('smokeColumn', { pos: [T[0], T[1] + 2, T[2]], radius: 4.6, duration: 34, intensity: 1 })); at(.5, () => fx.spawn('fire', { pos: [T[0], T[1] + .1, T[2]], radius: 3.4, duration: 26 }));
    ring(5, 12.5, 1.1).forEach((p, i) => at(.55 + i * .16, () => fx.spawn('fire', { pos: p, radius: 1 + .8 * Math.abs(Math.sin(i * 1.9)), duration: 14 + i * 3 })));
    at(0, () => { const n = ctx.time.now, r = ctx.rand; B.crater(T, 6.6, 1.05, r(), n, n); B.boulder([T[0] + .5, T[1] + .55, T[2] - .3], 1.75, r(), 1.15, n, n); for (let i = 0; i < 9; i++) { const a = i * 2.4 + r(), d = i < 5 ? 1.6 + 2.2 * r() : 7 + 7 * r(), x = T[0] + Math.cos(a) * d, z = T[2] + Math.sin(a) * d, k = i < 5 ? .55 + .65 * r() : .28 + .4 * r(); B.boulder([x, (D.groundHeight(x, z) || 0) + k * .35, z], k, r(), .75 + .4 * r(), n, n); } for (let i = 0; i < 46; i++) { const a = i * 2.4 + r(), d = 4.4 + 7.5 * r() ** 1.5, x = T[0] + Math.cos(a) * d, z = T[2] + Math.sin(a) * d, k = .10 + .42 * r() ** 2.5; B.boulder([x, (D.groundHeight(x, z) || 0) + (d < 9 ? .75 * Math.exp(-(((d - 6.6) / 1.9) ** 2)) : 0) + k * .3, z], k, r(), 0, n, n); } });
    return c.sort((a, b) => a[0] - b[0]);
  }
  /** 崩出去的火块：带烟尾的抛物线，落地起一小片火 */
  function ejecta(T: V3, seed: number) { const n = 6; return Array.from({ length: n }, (_, i) => { const a = seed * 6.28 + i / n * 6.283 + Math.sin(i * 5.1 + seed * 40) * .4, v = 15 + 11 * Math.abs(Math.sin(i * 3.7 + seed * 9)), vy = 13 + 10 * Math.abs(Math.sin(i * 2.3 + seed * 5)), x = Math.cos(a) * v, z = Math.sin(a) * v, dur = 2 * vy / 13.5, p: V3 = [0, 0, 0]; return { dur, at(t: number) { p[0] = T[0] + x * t; p[1] = T[1] + 1 + vy * t - 6.75 * t * t; p[2] = T[2] + z * t; return p; } }; }); }
  return {
    id: 'meteor', name: '陨石', cooldown: 12,
    press() {
      const { point, normal } = core.aim(150), T = groundAt(ctx, point, normal, 1.5, 62, 28); // 不往自己脑袋上砸
      const cam = ctx.render.camera.position, yaw = Math.atan2(-(T[0] - cam.x), -(T[2] - cam.z)), best: Pick = { s: -1e9, a: yaw, e: .5 }, hole = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(0, -1, 0), S: V3 = [T[0], FAR, T[2]], pos: V3 = [...S], hear: V3 = [...T], seed = ctx.rand(), rocks = ejecta(T, seed), bits: (FxHandle | null)[] = rocks.map(() => null); let len = FAR, h: FxHandle | null = null, nod = 0, lookUp = 0, ready = false, blown = false; const W: ReturnType<typeof walls> = [];
      const lum = { pos: [...S] as V3, l: null as null | { intensity: number; stop(): void } }, fall = (t: number) => { const u = clamp((t - SEEN) / (LAND - SEEN)); return u * (.72 + .28 * u); }; // 略微加速
      /** 路线定下来：只算一次，倒流回来再放还是这一颗 */
      const plan = () => { if (ready) return; ready = true; heaven(ctx.render.camera.position, best.a, best.e); S[0] = o.x; S[1] = o.y; S[2] = o.z; hole.copy(o).sub(ctx.render.camera.position).normalize(); dir.set(...T).sub(o); len = dir.length(); dir.normalize(); lookUp = clamp(best.e - ctx.player.pitch - .26, 0, .40); };
      const act = core.play({ id: 'meteor', dur: LAND + 16, cues: [
        ...[.44, .54, .66, .80].flatMap((e, i) => [-1, 1].map((sd, j): [number, () => void] => [.02 + (i * 2 + j) * .035, () => { if (!ready) sight(T, yaw, e, sd, best); }])), [.31, () => plan()], [.35, () => { if (!W.length) W.push(...walls(ctx, T, 5, 11, 60)); }], [.39, () => { if (W.length < 12) W.push(...walls(ctx, T, 14, 11, 60, .5)); }], [.43, () => { if (blown) return; blown = true; act.cues.push(...after(T, W)); act.cues.sort((x, y) => x[0] - y[0]); }],
        [0, () => { ctx.player.pose('raise'); ctx.bus.emit('spell', { id: 'meteor', phase: 'charge', pos: T }); }],
        [.5, () => ctx.bus.emit('shake', { pos: v3(ctx.player.pos), amount: .16, duration: 3.2 })],
        [SEEN, () => { for (let k = 0; k < 3; k++) pos[k] = S[k]; h = ctx.fx.spawn('meteorTrail', { pos, radius: R, duration: 30, intensity: 1 }); lum.l = ctx.lights.flash({ pos: lum.pos, color: [1, .50, .2], intensity: 1, range: 210, duration: 60, curve: t => { const u = fall(t + SEEN), far = Math.min(80, (1 - u) * len); return t > LAND - SEEN ? 0 : (.35 + 7.5 * u * u) * Math.max(far, 26) ** 2 * ss(0, .6, t); } }); }],
        [2.05, () => ctx.bus.emit('spell', { id: 'meteor', phase: 'release', pos: hear })],
        [2.6, () => ctx.player.pose('idle')],
        [LAND, () => { h?.stop(.25); lum.l?.stop(); boom(T, dir); }],
        [LAND + .06, () => rocks.forEach((r, i) => { bits[i] = ctx.fx.spawn('meteorTrail', { pos: r.at(.06), radius: .42 + .06 * i, duration: r.dur + .4, intensity: .12 }); })],
        ...rocks.map((r, i): [number, () => void] => [LAND + r.dur, () => { bits[i]?.stop(.3); const p = r.at(r.dur), y = ctx.destruction.groundHeight(p[0], p[2]) || 0, at: V3 = [p[0], y, p[2]]; ctx.bus.emit('impact', { pos: at, normal: [0, 1, 0], energy: 60000, mat: 'concrete' }); if (i % 2 === 0) ctx.fx.spawn('fire', { pos: at, radius: .8, duration: 11 }); }]),
      ].sort((x, y) => (x[0] as number) - (y[0] as number)) as Act['cues'], tick(t) {
        if (t >= SEEN && t < LAND) { const u = fall(t); for (let k = 0; k < 3; k++) { pos[k] = mix(S[k], T[k], u); hear[k] = pos[k]; } h?.set({ pos }); }
        const lift = (ss(.2, 1.3, t) - ss(LAND - .9, LAND - .1, t)) * lookUp; ctx.player.pitch += lift - nod; nod = lift; // 看天：视线轻轻带起来，落地前放回去，加减相抵，不抢鼠标
        const s = t - LAND; if (s > .06 && s < 5) for (let i = 0; i < rocks.length; i++) if (s < rocks[i].dur) bits[i]?.set({ pos: rocks[i].at(s) });
      }, draw(t) { if (t < SEEN || t > LAND) return; const far = Math.min(80, (1 - fall(t)) * len); lum.pos[0] = T[0] - dir.x * far; lum.pos[1] = T[1] - dir.y * far + 1; lum.pos[2] = T[2] - dir.z * far; } });
      shots.push({ a: act, hole }); if (shots.length > 6) shots.shift();
    },
    // 天空完全由年龄决定，倒流时照样每帧算
    update() {
      const now = ctx.time.now; B.at(now); let dark = 0, open = 0, heat = 0, s0: Shot | null = null; for (const s of shots) { if (!core.acts.includes(s.a)) continue; const t = now - s.a.birth; if (t < 0 || t > LAND + 16) continue; dark = Math.max(dark, ss(0, 1.1, t) * (1 - ss(LAND + 3, LAND + 12, t))); const k = ss(.36, 1.7, t) * (1 - ss(LAND + 3.5, LAND + 14, t)); if (k > open) { open = k; s0 = s; heat = (ss(.4, 1.5, t) * (1 - ss(LAND - .3, LAND + 6, t) * .85)) * (1 + .12 * Math.sin(t * 7) + .08 * Math.sin(t * 13)); sky.heat.value.y = t; } }
      if (s0) sky.hole.value.set(s0.hole.x, s0.hole.y, s0.hole.z, open); else sky.hole.value.w = 0; sky.heat.value.x = heat; sky.dark = dark; applySky(ctx);
    },
  };
};
