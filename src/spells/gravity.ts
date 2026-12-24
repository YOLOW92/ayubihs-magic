// 引力：按住，准星处光线弯过去，周围的东西先在地上颤，再浮起来往中间聚成一团；团跟着准星走，按久了把楼面一块块撕下来。松手朝准星狠狠砸出去。
import * as THREE from 'three';
import type { FxHandle, V3 } from '../core/contracts';
import type { Act, Make } from './core';
import { Track, clamp, ss, v3 } from './core';

const SHAKE = .5, RISE = 1.5;
export const gravity: Make = (ctx, core) => {
  core.knob('引力强度', 1, .3, 2.5); core.knob('引力范围', 1, .5, 1.8); core.knob('砸出力度', 1, .3, 2.5);
  const o = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Vector3(), P: V3 = [0, 0, 0]; let cur: (Act & { throw?(): void }) | null = null;
  /** 准星前方 far 米处，不进墙、不贴地。动着的碎块不算遮挡，不然团会挡住自己 */
  function spot(far: number, out: THREE.Vector3) {
    const c = ctx.render.camera, pl = ctx.player.pos; c.getWorldDirection(d); const s = Math.max(0, (pl.x - c.position.x) * d.x + (pl.y + 1.2 - c.position.y) * d.y + (pl.z - c.position.z) * d.z) + .45; o.copy(c.position).addScaledVector(d, s);
    const h = ctx.destruction.raycast(o, d, far + 3); let m = far; if (h && h.kind !== 'body') m = Math.min(far, Math.max(5, h.distance - (Math.abs(h.normal.y) < .5 ? 3.2 : 0))); out.copy(o).addScaledVector(d, m); const g = ctx.destruction.groundHeight(out.x, out.z); if (out.y < g + 3.4) out.y = g + 3.4; return out;
  }
  /** 浮着的那一团的重心；没抓到东西返回 false */
  function centre(c: THREE.Vector3, out: THREE.Vector3) {
    let w = 0; const D = ctx.destruction; out.set(0, 0, 0); for (const b of D.nearbyBodies(v3(c), 13, 200)) { if (b.pos[1] < D.groundHeight(b.pos[0], b.pos[2]) + 1) continue; const m = Math.min(3, b.size) ** 3; w += m; out.x += b.pos[0] * m; out.y += b.pos[1] * m; out.z += b.pos[2] * m; }
    if (w < .5) return false; out.multiplyScalar(1 / w); return true;
  }
  function hold() {
    const a0 = core.aim(60), far = clamp(a0.hit ? ctx.player.pos.distanceTo(a0.point) : 24, 9, 38), at = spot(far, new THREE.Vector3()).clone(), vel = new THREE.Vector3(), hum: V3 = v3(at), track = new Track(), R = 13 * core.tune('引力范围'), A = 33 * core.tune('引力强度');
    const mid = new THREE.Vector3(); let field = 0, lens: FxHandle | null = null, lookAt = 0, gap = 0, ripT = 0, grit = 0, shook = 0; const D = ctx.destruction, now = () => ctx.time.now;
    const a: Act & { throw?(): void } = core.play({ id: 'gravity', dur: 40, held: true, cues: [[.02, () => { const g = D.groundHeight(at.x, at.z); lens = ctx.fx.spawn('lens', { pos: v3(at), radius: 5, intensity: .01, duration: 60 }); ctx.fx.spawn('groundDust', { pos: [at.x, g, at.z], radius: 5, intensity: .35 }); }]],
      start() { field = D.addField({ type: 'attract', pos: v3(at), radius: R, strength: 0, maxMass: 9500, hold: 1.6 }); ctx.bus.emit('spell', { id: 'gravity', phase: 'charge', pos: hum }); },
      stop() { D.removeField(field); field = 0; lens?.stop(.35); ctx.bus.emit('spell', { id: 'gravity', phase: 'end', pos: hum }); },
      tick(age, dt) {
        spot(far, q); q.sub(at); vel.multiplyScalar(Math.exp(-9 * dt)).addScaledVector(q, 42 * dt); const sp = vel.length(); // 跟着准星走，但牵着绳子：团落后太多就等它
        if (age > lookAt) { lookAt = age + .1; gap = age > 1 && centre(at, mid) ? mid.distanceTo(at) : 0; } const cap = clamp(15 - (gap - 4) * 3.5, 3.5, 15); if (sp > cap) vel.multiplyScalar(cap / sp); at.addScaledVector(vel, dt); hum[0] = at.x; hum[1] = at.y; hum[2] = at.z;
        // 先颤：力一下有一下没有，东西在原地哆嗦；再越来越稳地往上提
        const up = ss(SHAKE, RISE, age), jit = Math.sin(age * 58) + .6 * Math.sin(age * 91 + 1) > .1 ? 1 : 0, on = age < SHAKE ? jit * ss(0, .3, age) * .8 : 1; D.updateField(field, { pos: v3(at), radius: on ? R * (.55 + .45 * up) : .1, strength: A * (age < SHAKE ? .42 : .38 + .62 * up) });
        ctx.player.pose('hold', ss(.1, 2, age)); lens?.set({ pos: v3(at), radius: 4.6 + 3.4 * up, intensity: .22 * ss(0, .4, age) + (.40 + .05 * Math.sin(age * 2.3)) * up });
        if (age > shook) { shook = age + .5; ctx.bus.emit('shake', { pos: v3(at), amount: .10 + .13 * up, duration: .7 }); }
        if (age > grit && age > .15) { grit = age + .3 + .3 * ctx.rand(); const an = ctx.rand() * 6.28, r = R * .55 * Math.sqrt(ctx.rand()), x = at.x + Math.cos(an) * r, z = at.z + Math.sin(an) * r; ctx.fx.spawn('dustPuff', { pos: [x, D.groundHeight(x, z), z], radius: .7 + .6 * ctx.rand(), intensity: .3, vel: [(at.x - x) * .35, 2.2, (at.z - z) * .35] }); }
        // 撕楼面：从中心往四周探，碰到墙就揭一块，越按越狠
        if (age > 1.3 && age > ripT) { ripT = age + clamp(.42 - .05 * (age - 1.3), .16, .42); for (let n = 0; n < 5; n++) { d.set(ctx.rand() - .5, (ctx.rand() - .42) * .9, ctx.rand() - .5).normalize(); const h = D.raycast(at, d, R * .82); if (!h || h.kind !== 'piece') continue; const p = v3(h.point), e: V3 = [-d.x, -d.y + .25, -d.z]; D.damage({ shape: 'sphere', pos: p, radius: 2, amount: 2.1 * core.tune('引力强度'), kind: 'crush', impulse: 5, dir: e }); break; } }
      },
      draw(age) { if (!ctx.time.rewinding) track.put(now(), at.x, at.y, at.z); track.at(now(), P); const up = ss(.05, RISE, age); core.kit.motes(1, { pos: P, radius: R * (.5 + .35 * up), amount: up, ground: D.groundHeight(P[0], P[2]), size: 4.5, warm: 0, since: a.birth, period: 1.3, stop: 1.1 }); },
    }); a.throw = () => fling(at.clone(), a.dur); return a;
  }
  /** 松手：整团朝准星砸过去 */
  function fling(c: THREE.Vector3, held: number) {
    const k = core.tune('砸出力度'), pw = .55 + .45 * ss(.4, 1.8, held); ctx.render.camera.getWorldDirection(d); const dir = d.clone(), D = ctx.destruction;
    // 甩准星时团会落在后面：从团真正的重心发力
    if (centre(c, q)) c.copy(q);
    let to: V3 | null = null, T = 9; const from = v3(c), I = 66 * k * pw, V = I * .55; // V：碎块和车实测平均飞多快
    // 准星指着哪就砸哪：从团的外沿往前找落点，把方向从团心重新对过去。飞的时候有一团失重跟着，走直线，不散
    let h = D.raycast(o.copy(c).addScaledVector(dir, 2), dir, 90); for (let i = 0; i < 12 && h && h.kind === 'body' && c.distanceTo(h.point) < 9; i++) h = D.raycast(o.copy(h.point).addScaledVector(dir, .7), dir, 90); /* 跳过团里自己的东西 */ if (h) { to = v3(h.point); T = c.distanceTo(h.point) / V; dir.set(to[0] - c.x, to[1] - c.y, to[2] - c.z).normalize(); } else T = 1.2; const n: V3 = h ? v3(h.normal) : [0, 1, 0], wall = !!h && h.kind === 'piece'; let hitAt = Infinity, carry = 0; const along = (age: number): V3 => { const q = Math.min(age, T) * V; return [from[0] + dir.x * q, from[1] + dir.y * q, from[2] + dir.z * q]; };
    core.play({ id: 'gravity', dur: 3, cues: [[0, () => {
      // 推力的中心放在团后面 5 米，四周的东西也基本朝同一个方向走
      D.damage({ shape: 'sphere', pos: [from[0] - dir.x * 5, from[1] - dir.y * 5, from[2] - dir.z * 5], radius: 12, amount: .12, kind: 'wind', impulse: I, dir: v3(dir) }); ctx.bus.emit('spell', { id: 'gravity', phase: 'release', pos: from }); ctx.bus.emit('shake', { pos: v3(ctx.player.pos), amount: .55 * pw, duration: .4 }); ctx.player.pose('cast');
      const g = D.groundHeight(from[0], from[2]); ctx.fx.spawn('groundDust', { pos: [from[0], g, from[2]], radius: 7, intensity: .6 }); for (let i = 0; i < 3; i++) ctx.fx.spawn('dustPuff', { pos: [from[0] + dir.x * i * 1.6, from[1] + dir.y * i * 1.6, from[2] + dir.z * i * 1.6], dir: v3(dir), radius: 1.5 + .4 * i, intensity: .5 * pw, vel: [dir.x * 14, dir.y * 14, dir.z * 14] });
    }]],
      start(age) { if (age < T) carry = D.addField({ type: 'zeroG', pos: along(age), radius: 13, strength: 1, damping: 0, maxMass: 1e6 }); },
      stop() { if (carry) D.removeField(carry); carry = 0; },
      // 盯着落点：头一批到了才算砸中。倒回去再放会重新判
      tick(age) { if (carry) { if (age > T) { D.removeField(carry); carry = 0; } else D.updateField(carry, { pos: along(age) }); } if (!to || age >= hitAt || age < T * .5 || age > T * 2 + .5) return; for (const b of D.nearbyBodies(to, 6, 80)) if (Math.hypot(...b.vel) > 7 && Math.hypot(b.pos[0] - to[0], b.pos[1] - to[1], b.pos[2] - to[2]) < b.size + 1.3) { hitAt = age; slam(to, n, wall, dir); return; } },
      draw(age) { if (age > .4) return; const u = age / .4; ctx.render.distort({ pos: from, radius: 2 + 9 * (1 - (1 - u) ** 2), strength: (1 - u) ** 1.5, kind: 'ring' }); } });
    /** 真有多少东西砸到，就按量给落点补一下：墙破大洞，砸过去的车当场报废（报废就会殉爆） */
    function slam(p: V3, n: V3, wall: boolean, dir: THREE.Vector3) {
      let m = 0; for (const b of D.nearbyBodies(p, 7, 200)) if (Math.hypot(...b.vel) > 6) m += Math.min(3, b.size) ** 3; const e = clamp(Math.cbrt(m), .8, 3.4); ctx.bus.emit('shake', { pos: p, amount: .35 * e, duration: .6 }); ctx.bus.emit('impact', { pos: p, normal: n, energy: 2e5 * e * e, mat: 'concrete' }); ctx.bus.emit('dust', { pos: [p[0] + n[0], p[1] + n[1], p[2] + n[2]], radius: 1.2 + e, density: .9, vel: [n[0] * 4, 1, n[2] * 4] });
      D.damage({ shape: 'sphere', pos: [p[0] - n[0] * .4, p[1], p[2] - n[2] * .4], radius: 1.8 + 1.1 * e, amount: (wall ? 1.3 : 1.1) * e * k, kind: 'crush', impulse: wall ? 9 : 3, dir: v3(dir) });
    }
  }
  return {
    id: 'gravity', name: '引力', cooldown: .7,
    press() { cur = hold(); },
    release(_t, cancel) { const a = cur; cur = null; if (!a) return; core.finish(a); if (cancel) { ctx.player.pose('idle'); return; } a.throw!(); },
    charge: () => cur ? ss(.1, 2, ctx.time.now - cur.birth) : 0,
  };
};
