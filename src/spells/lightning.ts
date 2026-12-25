// 落雷：先兆 0.34 秒（空气发蓝、梯级先导往下爬、尖角上冒出发丝般的上行先导、招牌轻闪），然后整条街白掉。
// 主干、火花、碎屑、灯由特效模块的 lightningBolt 出；这里自己画的是先导、回击时主干外面那层辉光和看得清的分叉、劈中后在湿地上乱爬的电弧。
import * as THREE from 'three';
import type { Ctx, FxHandle, V3 } from '../core/contracts';
import { mulberry } from '../core/bus';
import { Ring } from '../fx/ribbon';
import { placedList } from '../city';
import { v3, type Act, type Make } from './core';

const T = 0.34, DOWN = new THREE.Vector3(0, -1, 0), D3 = new THREE.Vector3(), O3 = new THREE.Vector3();

/** 细电弧：一次写入，按年龄长出来、抖动、熄灭。每段 = 前一点,出生 | 起点,宽 | 终点,亮 | 后一点,种类（0 平稳，1 一跳一跳，2 回击：和特效的主干同一套回闪时刻）| 长到这里的时刻,熄灭时刻,种子,余辉秒 */
class Arcs {
  readonly ring = new Ring(6000, 20, 3); readonly mesh: THREE.Mesh; readonly u = { uNow: { value: 0 }, uPx: { value: .001 } }; private v = new Float32Array(20);
  constructor() {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.ring.attrs(g, 'c'); g.instanceCount = this.ring.n;
    this.mesh = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: /* glsl */`precision highp float; in vec3 position; in vec4 c0, c1, c2, c3, c4; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform float uNow, uPx; out vec3 vQ; flat out vec2 vI; out float vW;
float h(float n) { return fract(sin(n) * 43758.5453); }
void main() { float t = uNow - c0.w, a = t - c4.x; gl_Position = vec4(2., 2., 2., 1.); if (t < 0. || a < 0. || t > c4.y) return;
  float fl = h(floor(t * 48.) + c4.z * 91.), k = exp(-a / .014) * 1.6 + (.16 + .84 * exp(-a / c4.w)) * mix(1., step(.35, fl) * (.4 + fl), min(c3.w, 1.)); k *= smoothstep(c4.y, c4.y - .05, t);
  if (c3.w > 1.5) { k = 0.; for (int i = 0; i < 4; i++) { float s = float(i) * (.062 + .05 * fract(c4.z * float(i + 3) * 7.13)), m = i == 0 ? 1. : .3 + .7 * fract(c4.z * float(i + 1) * 3.7); if (a >= s) k += m * exp(-(a - s) / (c4.w + .014 * float(i))); } }
  bool e = position.y > .5; vec3 p = e ? c2.xyz : c1.xyz, d = normalize(e ? c3.xyz - c1.xyz : c2.xyz - c0.xyz); vec4 q = viewMatrix * vec4(p, 1.); float z = max(-q.z, .1), w = max(c1.w * 12., uPx * z * 7.);
  vec3 r = normalize(cross(d, normalize(cameraPosition - p))); gl_Position = projectionMatrix * viewMatrix * vec4(p + r * position.x * w, 1.); vQ = vec3(position.xy, z); vI = vec2(k * c2.w, max(c1.w, uPx * z * .7) / w); vW = min(1., c1.w / (uPx * z * .7)); }`,
      fragmentShader: /* glsl */`precision highp float; in vec3 vQ; flat in vec2 vI; in float vW; out vec4 o;
void main() { float r = abs(vQ.x), c = exp(-r * r / (vI.y * vI.y) * 1.2), g = pow(max(0., 1. - r), 3.) * .05; o = vec4((vec3(.80, .88, 1.) * c * vW + vec3(.30, .45, 1.) * g) * vI.x, 0.); }` }));
    this.mesh.name = 'spell.arcs'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 29; this.mesh.visible = false; this.mesh.layers.set(2); this.mesh.userData.reflect = false;
  }
  /** at(u) 给出沿程 u 处被点亮的时刻 */
  line(l: V3[], w0: number, w1: number, br: number, at: (u: number) => number, end: number, seed: number, tau: number, step: number, birth: number) {
    const n = l.length - 1, v = this.v; for (let i = 0; i < n; i++) { const u = i / n, p = l[Math.max(0, i - 1)], q = l[i], r = l[i + 1], s = l[Math.min(n, i + 2)];
      v[0] = p[0]; v[1] = p[1]; v[2] = p[2]; v[3] = 0; v[4] = q[0]; v[5] = q[1]; v[6] = q[2]; v[7] = w0 + (w1 - w0) * u; v[8] = r[0]; v[9] = r[1]; v[10] = r[2]; v[11] = br * (1 - .5 * u); v[12] = s[0]; v[13] = s[1]; v[14] = s[2]; v[15] = step; v[16] = at(u); v[17] = end; v[18] = step > 1.5 ? seed : seed + i * .013; v[19] = tau; this.ring.push(v, birth, birth + end, birth); }
  }
}
/** 场上那一套细电弧，field.ts（电沿积水窜、风里闪）也往里画 */
export const arcs = { on: null as Arcs | null };
/** 中点位移折线 */
export const jag = (R: () => number, p: V3, q: V3, n: number, amp: number) => { let l: V3[] = [p, q]; for (let k = 0; k < n; k++) { const o: V3[] = [l[0]]; for (let i = 1; i < l.length; i++) { const s = l[i - 1], e = l[i], d = Math.hypot(e[0] - s[0], e[1] - s[1], e[2] - s[2]) * amp; o.push([(s[0] + e[0]) / 2 + (R() - .5) * d, (s[1] + e[1]) / 2 + (R() - .5) * d * .5, (s[2] + e[2]) / 2 + (R() - .5) * d], e); } l = o; } return l; };

/** 每段再折两下：主干近看有细碎的拐角，不是一根光滑的管子 */
const fine = (l: V3[], seed: number) => { const R = mulberry(seed * 9e5 | 0), o: V3[] = [l[0]]; for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], d = Math.min(.8, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * .22); for (const u of [.36, .7]) o.push([a[0] + (b[0] - a[0]) * u + (R() - .5) * d, a[1] + (b[1] - a[1]) * u + (R() - .5) * d * .6, a[2] + (b[2] - a[2]) * u + (R() - .5) * d]); o.push(b); } return o; };

interface Strike { act: Act; p: V3 }
export const lightning: Make = (ctx, core) => {
  ctx.tuning['落雷威力'] = { value: 1, min: .3, max: 2.5, label: '落雷威力' }; ctx.tuning['停电秒数'] = { value: 9, min: 0, max: 30, label: '停电秒数' };
  const bolts = arcs.on = new Arcs(), strikes: Strike[] = [], FR = 46, zone: V3 = [0, 0, 0]; let flick = false; ctx.render.scene.add(bolts.mesh);
  ctx.bus.on('rewind', e => { if (e.active) return; const n = ctx.time.now; bolts.ring.purge(n); for (let i = strikes.length - 1; i >= 0; i--) if (strikes[i].act.birth > n) strikes.splice(i, 1); });
  ctx.bus.on('reset', () => { bolts.ring.purge(-1e9); strikes.length = 0; });

  /** 梯级先导：和特效模块 ribbon.ts 里 strike() 用同一个种子、同一串随机数，走的就是等会儿主干要走的那条路 */
  function leader(a: V3, b: V3, seed: number, now: number) {
    const R = mulberry(seed * 1e6 | 0), main = jag(R, a, b, 6, .34), when = (u: number) => .03 + (T - .05) * (1 - (1 - u) ** 1.35); for (let i = 1; i < main.length; i++) R();
    bolts.line(main, .03, .04, 15, when, T, seed, .06, 1, now); bolts.line(fine(main, seed), .085, .11, 58, () => T, T + .75, seed, .03, 2, now); const H = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    for (let i = 0; i < 9; i++) { const k = 4 + Math.floor(R() * (main.length - 14)), p = main[k], L = H * (.10 + .24 * R()) * (1 - k / main.length * .5), an = R() * 6.283, q: V3 = [p[0] + Math.cos(an) * L * .75, p[1] + (b[1] - a[1]) / H * L * (.5 + .5 * R()), p[2] + Math.sin(an) * L * .75], bl = jag(R, p, q, 4, .42), u = k / main.length; for (let j = 1; j < bl.length; j++) R();
      bolts.line(bl, .02, .01, 9, x => when(Math.min(1, u + x * .3)), T, seed + i, .08, 1, now); bolts.line(fine(bl, seed + i), .045, .016, 32, () => T, T + .6, seed, .03, 2, now); if (R() < .7) { const m = bl[5 + Math.floor(R() * 6)], l = L * .4, a2 = R() * 6.283, s = jag(R, m, [m[0] + Math.cos(a2) * l, m[1] - l * .6, m[2] + Math.sin(a2) * l], 3, .45); for (let j = 1; j < s.length; j++) R(); bolts.line(s, .03, .01, 20, () => T, T + .5, seed, .03, 2, now); } }
  }
  /** 上行先导：落点和周围高处的尖角各冒出一两根往上够的细丝 */
  function streamers(p: V3, n: V3, a: V3, seed: number, now: number) {
    const R = mulberry(seed * 7e5 | 0), one = (s: V3, len: number, t0: number, br: number) => { const x = a[0] - s[0], y = a[1] - s[1], z = a[2] - s[2], l = Math.hypot(x, y, z) || 1, e: V3 = [s[0] + (x / l * .8 + (R() - .5) * .7) * len, s[1] + len * (.7 + .3 * R()), s[2] + (z / l * .8 + (R() - .5) * .7) * len], L = jag(R, s, e, 4, .4); bolts.line(L, .010, .004, br * 4, u => t0 + (T - t0) * u, T + .02, seed + s[0], .07, 1, now);
      for (let k = 0; k < 3; k++) { const m = L[4 + Math.floor(R() * 9)], q = len * (.15 + .25 * R()), an = R() * 6.283; bolts.line(jag(R, m, [m[0] + Math.cos(an) * q * .6, m[1] + q, m[2] + Math.sin(an) * q * .6], 3, .45), .006, .002, br * 2.4, u => t0 + (T - t0) * (.4 + .6 * u), T + .02, seed + k, .07, 1, now); } };
    one([p[0] + n[0] * .05, p[1] + n[1] * .05, p[2] + n[2] * .05], 3.5 + 2 * R(), .1, 3.2);
    for (let k = 0; k < 9; k++) { const an = R() * 6.283, d = 2.5 + 11 * R(), x = p[0] + n[0] * 2 + Math.cos(an) * d, z = p[2] + n[2] * 2 + Math.sin(an) * d, h = ctx.destruction.raycast(O3.set(x, p[1] + 9, z), DOWN, 40); if (h && h.point.y > (ctx.destruction.groundHeight(x, z) || 0) - .1) one(v3(h.point), h.kind === 'ground' ? .5 + .6 * R() : 1.1 + 1.8 * R(), .14 + .1 * R(), 1.6); }
  }
  /** 劈中后的电弧：贴着湿路面（或墙面）往四下乱窜，一闪一闪地断掉 */
  function crawl(p: V3, n: V3, seed: number, now: number) {
    const R = mulberry(seed * 3e5 | 0), flat = n[1] > .6, U: V3 = flat ? [1, 0, 0] : [-n[2], 0, n[0]], V: V3 = flat ? [0, 0, 1] : [0, 1, 0];
    const run = (x: number, y: number, a: number, steps: number, w: number, t0: number, br: number, lev: number) => { const l: V3[] = [], st = .22 + .12 * R(); let b = a; for (let i = 0; i <= steps; i++) { const X = p[0] + U[0] * x + V[0] * y, Z = p[2] + U[2] * x + V[2] * y; l.push(flat ? [X, (ctx.destruction.groundHeight(X, Z) || 0) + .025 + (R() < .15 ? .12 * R() : 0), Z] : [X + n[0] * .06, p[1] + y, Z + n[2] * .06]); b = a + (R() - .5) * 2.1; x += Math.cos(b) * st; y += Math.sin(b) * st; if (lev < 2 && i > 1 && R() < .16) run(x, y, a + (R() < .5 ? -1 : 1) * (.5 + .6 * R()), Math.round(steps * .45), w * .55, t0 + i * .004, br * .6, lev + 1); }
      bolts.line(l, w, w * .3, br, u => t0 + u * steps * .004, t0 + .16 + .3 * R() * (lev ? .6 : 1), seed + a, .05, 1, now); };
    const N = 8; for (let k = 0; k < N; k++) run(0, 0, (k + R() * .8) / N * 6.283, 9 + Math.floor(13 * R()), .012, .01 + .05 * R(), 34, 0); for (let k = 0; k < 4; k++) run(0, 0, R() * 6.283, 7 + Math.floor(8 * R()), .008, .14 + .12 * R(), 20, 1);
  }

  /** 预热：开场头几十帧（在加载画面后面）把找路、射线、撒电弧的代码各跑几遍，第一次施法时主线程不顿 */
  let warm = 24; const warmUp = () => { warm--; if (strikes.length || bolts.ring.live(ctx.time.now)) return; const s = (warm + .5) / 25, p: V3 = [40 * Math.cos(warm), .05, 40 * Math.sin(warm)], n: V3 = [0, 1, 0], a: V3 = [p[0] + 9, 84, p[2] - 7]; if (warm % 3 === 0) leader(a, p, s, -50); else if (warm % 3 === 1) streamers(p, n, a, s, -50); else crawl(p, n, s, -50);
    for (let i = 0; i < 4; i++) ctx.destruction.raycast(O3.set(p[0], 1.2, p[2]), D3.set(Math.cos(i * 1.57 + warm), 0, Math.sin(i * 1.57 + warm)), 12); bolts.ring.purge(-1e9); };
  return {
    id: 'lightning', name: '落雷', cooldown: .75,
    press() {
      ctx.player.pose('cast'); const { point, normal, hit } = core.aim(150), k = core.tune('落雷威力'), wall = normal.y < .5, seed = ctx.rand(); let n = v3(normal), p = v3(point);
      // 从街上空劈下来：打墙时起点往外偏，免得穿楼；打地面时上头有桥有棚就劈在桥上棚上
      const from: V3 = [p[0] + n[0] * 34 + (ctx.rand() - .5) * 22, Math.max(p[1] + 40, 84), p[2] + n[2] * 34 + (ctx.rand() - .5) * 22]; let kind = hit?.kind ?? 'ground', mat = hit?.mat ?? 'asphalt';
      if (!wall) { O3.set(...from); D3.set(p[0], p[1], p[2]).sub(O3); const L = D3.length(), h = ctx.destruction.raycast(O3, D3.divideScalar(L), L); if (h && h.distance < L - 1.2) { p = v3(h.point); n = v3(h.normal); kind = h.kind; mat = h.mat; } }
      const metal = mat === 'car' || mat === 'steel' || mat === 'plastic' || mat === 'glass', elec = metal || (n[1] < .5 && kind === 'static'), car = mat === 'car' ? carAt(p) : null, up: V3 = [p[0] + n[0] * 2, p[1] + 3, p[2] + n[2] * 2], out: V3 = [n[0] * .8, Math.max(n[1], .35), n[2] * .8], fire: { f?: FxHandle; s?: FxHandle } = {}, at = new THREE.Vector3();
      const cues: Act['cues'] = [
        [0, () => { const now = ctx.time.now; ctx.bus.emit('spell', { id: 'lightning', phase: 'charge', pos: up }); leader(from, p, seed, now); streamers(p, n, from, seed, now);
          const rise = (a: number) => Math.min(1, a / T) ** 1.3 * (.65 + .35 * Math.sin(a * 130 + seed * 9) * Math.sin(a * 47)); ctx.lights.flash({ pos: up, color: [.30, .46, 1], intensity: 900, range: 40, duration: T, curve: rise }); ctx.lights.flash({ pos: [p[0] + n[0] * 26, p[1] + 38, p[2] + n[2] * 26], color: [.26, .40, 1], intensity: 26000, range: 120, duration: T, curve: rise }); }],
        [T, () => {
          const now = ctx.time.now, dx = from[0] - p[0], dy = from[1] - p[1], dz = from[2] - p[2]; ctx.bus.emit('spell', { id: 'lightning', phase: 'release', pos: up }); ctx.bus.emit('spell', { id: 'lightning', phase: 'end', pos: up });
          ctx.fx.spawn('lightningBolt', { pos: from, to: p, radius: 1, intensity: Math.min(1.3, .4 + .3 * k), seed }); ctx.bus.emit('lightning', { from, to: p, strength: k }); // 先放再发事件，只出一次，路径和先导对得上
          ctx.lights.skyFlash(1.25, .85, [dx, dy, dz]); ctx.bus.emit('shake', { pos: p, amount: 1.15 * Math.cbrt(k), duration: .7 });
          ctx.destruction.damage({ shape: 'sphere', pos: p, radius: 3.6 * Math.cbrt(k), amount: 3.4 * k, kind: 'blast', impulse: (car ? 5 : 11) * Math.sqrt(k), upBias: .45 }); ctx.destruction.damage({ shape: 'sphere', pos: p, radius: 14 * Math.cbrt(k), amount: .22, kind: 'blast', impulse: 1.6, upBias: .1 });
          ctx.fx.spawn('sparks', { pos: p, dir: out, radius: 1.6, intensity: elec ? 3.4 : 1.8 });
        }],
        // 余下的拆到后面两三帧放：街上正白着，看不出先后，主线程不会挤在一帧里
        [T + .012, () => { crawl(p, n, seed, ctx.time.now); ctx.fx.spawn('scorch', { pos: p, dir: n, radius: 1.9 * Math.cbrt(k), duration: 5, seed }); if (n[1] > .6) ctx.render.decal({ pos: p, normal: n, radius: 2.4, kind: 'crack', birth: ctx.time.now, grow: .08, seed }); }],
        [T + .028, () => { ctx.fx.spawn('debrisSpray', { pos: p, dir: out, radius: 1.7, intensity: 2.2 }); if (elec && !car) ctx.bus.emit('glass', { pos: [p[0] + n[0] * .3, p[1], p[2] + n[2] * .3], normal: out, area: 5, vel: [n[0] * 3, 0, n[2] * 3] }); }],
        [T + .044, () => { ctx.fx.spawn('shockwave', { pos: p, radius: 9, intensity: .7 }); if (kind === 'ground' && n[1] > .6) ctx.fx.spawn('waterSplash', { pos: p, radius: 1.7, intensity: 1.3 }); ctx.fx.spawn('steam', { pos: p, radius: 1.1, duration: 6, intensity: .8 }); }],
        [T + .06, () => { const s = ctx.tuning['停电秒数'].value; if (s > 0) ctx.bus.emit('blackout', { pos: p, radius: 64, duration: s }); }],
      ];
      // 通电的东西断断续续地冒火花，越来越稀
      if (elec) for (const t of [.22, .41, .55, .93, 1.4, 1.52, 2.4, 3.7]) cues.push([T + t + .1 * ((seed * 97 * t) % 1), () => { const j = (x: number) => ((seed * 311 * t * x) % 1 - .5) * 1.6; ctx.bus.emit('spark', { pos: [p[0] + n[0] * .15 + j(3), p[1] + j(5), p[2] + n[2] * .15 + j(7)], dir: [n[0] * .6, -.25, n[2] * .6], count: 70 / (1 + t) }); }]);
      // 车身打烂的话 blast.ts 会让它殉爆、接着烧，这里只先冒一口火；威力调小、车还整着，就一直烧，火跟着车走
      const whole = 3.4 * k < 2.3, burn = whole ? 24 : .9; if (car) cues.push([T + .14, () => { const q: V3 = ctx.destruction.bodyPos(car.id, at) ? [at.x, at.y + .7, at.z] : p; fire.f = ctx.fx.spawn('fire', { pos: q, radius: 1.15, duration: burn }); if (whole) fire.s = ctx.fx.spawn('smokeColumn', { pos: [q[0], q[1] + 1.2, q[2]], radius: .75, duration: burn + 3, intensity: .85 }); ctx.bus.emit('ignite', { pos: q, radius: 1.15, duration: burn }); }]);
      cues.sort((a, b) => a[0] - b[0]);
      const act = core.play({ id: 'lightning', dur: car && whole ? 28 : 6, cues, tick: car && whole ? () => { if (!fire.f?.alive || !ctx.destruction.bodyPos(car.id, at)) return; fire.f.set({ pos: [at.x, at.y + .7, at.z] }); fire.s?.set({ pos: [at.x, at.y + 1.9, at.z] }); } : undefined }); strikes.push({ act, p }); if (strikes.length > 40) strikes.shift();
    },
    update() {
      if (warm > 0 && !ctx.time.rewinding) warmUp();
      const now = ctx.time.now, cam = ctx.render.camera; bolts.u.uNow.value = now; bolts.mesh.visible = bolts.ring.live(now); bolts.u.uPx.value = 2 * Math.tan(cam.fov * Math.PI / 360) / Math.max(ctx.render.renderer.domElement.height * ctx.quality.scale, 270);
      // 先兆：附近的招牌电压不稳
      let s: Strike | null = null; for (let i = strikes.length - 1; i >= 0; i--) { const a = now - strikes[i].act.birth; if (a >= 0 && a < T) { s = strikes[i]; break; } }
      if (s) { const a = now - s.act.birth, h = Math.sin(Math.floor(a * 34) * 127.1 + s.act.birth * 13) * 43758.5453, r = h - Math.floor(h); if (flick && (zone[0] !== s.p[0] || zone[2] !== s.p[2])) ctx.render.setPower(zone, FR, 1); zone[0] = s.p[0]; zone[2] = s.p[2]; ctx.render.setPower(zone, FR, r > .62 - a * .7 ? .55 + .3 * r : .97); flick = true; } else if (flick) { ctx.render.setPower(zone, FR, 1); flick = false; }
    },
  };
  function carAt(p: V3) { const q = new THREE.Vector3(); let best: { id: number } | null = null, bd = 9; for (const c of placedList()) { if (!/^(car_|bus$)/.test(c.item.a) || !ctx.destruction.bodyPos(c.id, q)) continue; const d = (q.x - p[0]) ** 2 + (q.z - p[2]) ** 2; if (d < bd) { bd = d; best = c; } } return best; }
};
