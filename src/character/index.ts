// 角色：读模型和动作，移动、混合、施法手势、对爆炸和风的反应、雨衣下摆、镜头和准星。模型和动作由 assets-src/character 生成。
// 分工：move*.ts 移动和身法，cast*.ts 施法，feel*.ts 受力和闲置，三层在 relay() 里接力（act.ts 是接口）；legs.ts 双脚贴地，gesture.ts 手势时钟，react.ts 气浪和风，skirt.ts cape.ts 下摆和挡雨片，camera.ts 镜头，look.ts 材质。
import * as THREE from 'three';
import { grab, texOf } from '../load/tex';
import type { Ctx, Hit, Player, V3 } from '../core/contracts';
import { BI, Inert, SLOT, Tape, loadPack, type Body, type Cast, type Feel, type Kit, type Move, type Out, type PackJson, type Sense } from './act';
import { CameraRig } from './camera';
import { createCast } from './cast';
import { createFeel } from './feel';
import { St, createMove } from './move';
import { GN, Gestures, type PoseName } from './gesture';
import { Legs, type Ground, type LegEnv } from './legs';
import { CU, Contact, coatMaterial, gearMaterial, skinMaterial } from './look';
import { clamp, damp, noise1, qarc, qaxis, qmul, qnlerp, qrot, smooth, wrap, type F32 } from './qmath';
import { React } from './react';
import { Rig, newPose, putMat, type ClipsJson, type ModelJson } from './rig';
import { capeAngles, hoodSag } from './cape';
import { Skirt } from './skirt';
import { Veil } from './veil';

/** 录带里插值的那部分有几个数 */
const TL = 100;
const T: Record<string, [new (b: ArrayBuffer, o: number, n: number) => ArrayLike<number>, number]> = { f4: [Float32Array, 4], i2: [Int16Array, 2], u2: [Uint16Array, 2], u1: [Uint8Array, 1], u4: [Uint32Array, 4] };
/** Player 之外的可选扩展。slam：掌心拍到地面那一刻起的秒数，没拍到是 -1（空中施放要等落地） */
export interface Gait { speed: number; grounded: boolean; hover: boolean; energy: number; slam: number }
/** 出生点：斑马线正中，背后和两侧 4 米内没有车（原来的 (0,0,40) 紧贴一辆公交，开场镜头被挤到车窗上） */
const SPAWN: V3 = [0, 0, 0];
type P2 = Player & { gait: Gait; warp(p: V3, yaw?: number, pitch?: number): void };

export function create(ctx: Ctx): P2 {
  const pos = new THREE.Vector3(...SPAWN), vel = new THREE.Vector3(), group = new THREE.Group(), gest = new Gestures(), cam = new CameraRig(ctx), contact = new Contact(), veil = new Veil(), react = new React(ctx, pos), D = () => ctx.destruction;
  let rig: Rig, legs: Legs, skirt: Skirt, skel: THREE.Skeleton, mats: F32, ready = false, iHood = 0, iYoke = 0, hoodPv: number[] = [], yokePv: number[] = [];
  const C = newPose(), idle0 = newPose(), t = new Float32Array(64), tw = new Float32Array(24), v3 = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0), capeV = new Float32Array(4), sagV = new Float32Array(2);
  /** 身体的运动状态，三层都改它 */
  const B: Body = { pos, vel, visY: 0, heading: Math.PI, grounded: true, airT: 0, landT: 9, landV: 0, hovering: false, energy: 1, launch: -1, lastFoot: 0, held: false };
  let visY = 0, clock = 0, slamT = -1, airW = 0, slow = 0, headYaw = 0, headPitch = 0, crouchJ = 0, wasRewind = false, moved = 0, muted = false;
  const flinch = { x: 0, z: 0, vx: 0, vz: 0 }, hoodS = { x: 0, z: 0, vx: 0, vz: 0, px: 0, py: 0, pz: 0, ux: 0, uz: 0, uy: 0 }, yokeS = { o: 0, s: 0, vo: 0, vs: 0 }, con = new Float32Array(4);
  const tm = { move: 0, pose: 0, cloth: 0, cam: 0 }, gait: Gait = { speed: 0, grounded: true, hover: false, energy: 1, slam: -1 };
  let mv: Move, ct: Cast, fe: Feel, owned = false, back0 = false, broke = true, was: V3 = [0, 0, 0]; const inert = new Inert(), tape = new Tape(TL + SLOT * 3 + 7, TL);
  const mvP: V3 = [0, 0, 0], mvD: V3 = [0, 0, 0], wind = { x: 1.0, y: 0, z: .45 };

  async function init() {
    const u = new URL('assets/character/', document.baseURI).href, get = (f: string) => fetch(u + f); const tex = (f: string, srgb = false) => grab(u + f).then(p => { const x = texOf(p); x.flipY = false; x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; x.anisotropy = 8; x.needsUpdate = true; return x; });
    const pack = (n: string) => Promise.all([get(n + '.json').then(r => r.json() as Promise<PackJson>), get(n + '.bin').then(r => r.arrayBuffer())]);
    const [mj, mb, cj, cb, nrm, orm, fold, skin, ...packs] = await Promise.all([get('model.json').then(r => r.json() as Promise<ModelJson>), get('model.bin').then(r => r.arrayBuffer()), get('clips.json').then(r => r.json() as Promise<ClipsJson>), get('clips.bin').then(r => r.arrayBuffer()), tex('coat_n.webp'), tex('coat_orm.webp'), tex('coat_f.webp'), tex('skin.webp', true), pack('move'), pack('cast'), pack('feel')]);
    rig = new Rig(mj, cj, cb); iHood = rig.nB; iYoke = iHood + 1; skirt = new Skirt(mj, rig, iHood + 2); hoodPv = mj.hoodPivot; yokePv = mj.yokePivot;
    skel = new THREE.Skeleton(mj.bones.map(() => new THREE.Bone())); skel.computeBoneTexture(); mats = skel.boneMatrices as Float32Array; skel.update = () => { skel.boneTexture!.needsUpdate = true; };
    const M: Record<string, THREE.Material> = { coat: coatMaterial(nrm, orm, fold, ctx.quality?.level === 'low'), gear: gearMaterial(), skin: skinMaterial(skin) }, I = new THREE.Matrix4();
    for (const [k, m] of Object.entries(mj.meshes)) {
      const g = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(m.attr)) { const [K] = T[a.type], arr = new K(mb, a.off, a.n) as never, at = new THREE.BufferAttribute(arr, a.size, a.norm); if (n === 'index') g.setIndex(at); else g.setAttribute(n === 'color' ? 'gcol' : n, at); }
      const o = new THREE.SkinnedMesh(g, M[k]); o.bindMode = THREE.DetachedBindMode; o.bind(skel, I); o.frustumCulled = false; o.castShadow = o.receiveShadow = true; o.userData.reflect = true; o.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.5); o.name = 'char_' + k; group.add(o);
      if (k === 'gear') { const at = g.attributes; legs = new Legs(rig, at.position.array, at.skinIndex.array, at.skinWeight.array, at.position.count); }
    }
    group.name = 'player'; ctx.render.scene.add(group, contact.mesh); rig.sample(rig.clips.idle, 0, idle0); S.rig = rig;
    for (const [j, b] of packs) loadPack(rig, j, b); const kit: Kit = { ctx, rig, cut: h => inert.cut(h) }, m = createMove(kit), c = createCast(kit), f = createFeel(kit); if (!m || !c || !f) throw new Error('主角的动作包不全'); mv = m; ct = c; fe = f; place(); ready = true;
  }
  function place() { legs?.reset(); skirt?.reset(); visY = pos.y; vel.set(0, 0, 0); }

  // ---------------------------------------------------------------- 移动
  const S: Sense = { now: 0, clock: 0, rig: null as never, idle: idle0, wx: 0, wz: 0, run: false, crouch: false, jump: false, roll: false, hoverKey: false, yaw: 0, pitch: 0, busy: 0, plant: false, gest, react, low: false, ground: (x, z, o) => ground(x, z, o), ray(x, y, z, dx, dy, dz, max) { const h = D().raycast(v3.set(x, y, z), rayD.set(dx, dy, dz), max); if (!h) return -1; S.rayN[0] = h.normal.x; S.rayN[1] = h.normal.y; S.rayN[2] = h.normal.z; S.rayMat = h.mat; return h.distance; }, rayN: new Float32Array(3), rayMat: '', step: (x, z, g) => step1(x, z, g), splash: k => splash(k), punch: k => { if (!muted) cam.punch(k); } }, rayD = new THREE.Vector3();
  const O: Out = { p: C, foot: 0, con, phase: 0, warp: 1, resid: 0, plant: new Float32Array(2), lean: 0, side: 0, twist: 0, drop: 0, tf: 0, ts: 0, lookYaw: 0, lookPitch: 0, lookW: 0, x: new Float32Array(GN), handFree: 1, handYaw: 0, pole: new Float32Array(8), aim: 0, fing: new Float32Array(8) };
  function sense(input: boolean) { const i = ctx.input, f = input ? (i.down('KeyW') ? 1 : 0) - (i.down('KeyS') ? 1 : 0) : 0, r = input ? (i.down('KeyD') ? 1 : 0) - (i.down('KeyA') ? 1 : 0) : 0; S.run = input && (i.down('ShiftLeft') || i.down('ShiftRight')); S.crouch = input && i.down('KeyC'); S.jump = input && i.pressed('Space'); S.roll = input && i.pressed('KeyQ'); S.hoverKey = input && i.down('KeyE'); look(f, r); if (ride) { S.wx = ride.x; S.wz = ride.z; S.run = true; S.crouch = S.jump = S.roll = S.hoverKey = S.plant = false; S.busy = 0; } }
  function look(f: number, r: number) { const l = Math.hypot(f, r) || 1, sy = Math.sin(api.yaw), cy = Math.cos(api.yaw); S.now = ctx.time.now; S.clock = clock; S.wx = (-sy * f + cy * r) / l; S.wz = (-cy * f - sy * r) / l; S.yaw = api.yaw; S.pitch = api.pitch; S.busy = gest.name === 'hover' ? 0 : gest.active; S.plant = gest.plant; S.low = ctx.quality?.level === 'low'; }
  /** 受力层先问：身体归不归它（掀翻、踉跄）；不归才轮到移动层。交回来时移动层从头接，不把那一段的速度变化当成又被推了一把 */
  function drive(dt: number) { B.visY = visY; const x0 = pos.x, y0 = pos.y, z0 = pos.z, on0 = B.grounded; const o = fe.owns(dt, S, B); if (o && !owned) mv.reset(); owned = B.held = o; if (!o) mv.drive(dt, S, B); if (gest.wait && (B.grounded || fe.down)) gest.wait = false; if (ride) { ease = 1; nx = nz = 0; const k = 1 / Math.max(1, ride.n--); pos.x = x0 + (ride.tx - x0) * k; pos.z = z0 + (ride.tz - z0) * k; if (on0 && !owned) { pos.y = Math.min(y0 + 3 * dt, Math.max(D().groundHeight(pos.x, pos.z), y0 - 3 * dt)); vel.y = 0; B.grounded = true; } } else nudge(dt, x0, y0, z0); }
  /** 倒流时楼要立回来，界面那层（ui/clear.ts）领着人跑出去：腿照跑，位置听它的，不跟飞回来的楼板较劲 */
  let ride: { x: number; z: number; tx: number; tz: number; n: number } | null = null; const rideO = { x: 0, z: 0, tx: 0, tz: 0, n: 1 };
  /** 倒流时人留在现在，车、楼板、碎块却倒着飞过来：碰撞一帧能把人挤开一米多。自己走的那份照旧，被挤的那份当成轻轻推，最快 2.6 米每秒；松手后挤完为止 */
  let ease = 0, nx = 0, nz = 0, outT = 0, outX = 0, outZ = 0;
  /** 这里站不站得下：齐腰到头顶之间有没有东西的顶面。墙那么高的不算，另用横着的射线看 */
  const lid = (x: number, z: number) => { const h = D().raycast(v3.set(x, pos.y + 2.3, z), down, 1.7); return !!h && h.kind !== 'ground'; };
  /** 车正好倒回人站的地方：几块车板从四面一起挤，谁也挤不动谁，人就关在车里了。找最近的空地，领着走出去。每 0.12 秒重找一次 */
  function buried(dt: number, x: number, z: number) {
    if ((outT -= dt) <= 0) { outT = .12; outX = outZ = 0; if (!lid(x, z)) return false; let best = 9; for (let r = .5; r < 2.8 && best > 8; r += .5) for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6, c = Math.cos(a), s = Math.sin(a), turn = outWas ? 1 - (c * lastX + s * lastZ) : 0; if (turn >= best || lid(x + c * r, z + s * r) || lid(x + c * (r + .35), z + s * (r + .35))) continue; const w = D().raycast(v3.set(x + c * (r + .3), pos.y + 1.1, z + s * (r + .3)), rayD.set(-c, 0, -s), r + .3); if (w && (w.kind === 'static' || (w.kind === 'piece' && w.mat !== 'car' && w.mat !== 'glass' && w.mat !== 'plastic'))) continue; best = turn; outX = c; outZ = s; } outWas = best < 9; if (outWas) { lastX = outX; lastZ = outZ; } }
    if (!outX && !outZ) { outWas = false; return false; } const a = 1 - Math.exp(-9 * dt); nx += (outX * 2.8 - nx) * a; nz += (outZ * 2.8 - nz) * a; return true;
  }
  let outWas = false, lastX = 0, lastZ = 0; function nudge(dt: number, x0: number, y0: number, z0: number) {
    const back = ctx.time.rewinding && !muted; if (back) ease = 1.5; else if (ease <= 0 || muted) return; else ease -= dt; if (dt <= 0) return; if (B.grounded && !owned && buried(dt, x0, z0)) { ease = Math.max(ease, .5); pos.x = x0 + nx * dt; pos.z = z0 + nz * dt; pos.y = Math.min(y0 + 3 * dt, Math.max(D().groundHeight(pos.x, pos.z), Math.min(pos.y, y0) - (pos.y < y0 ? 0 : 1.5 * dt), y0 - 5 * dt)); vel.y = 0; return; }
    const dx = pos.x - x0, dz = pos.z - z0, d = Math.hypot(dx, dz), own = Math.hypot(vel.x, vel.z) * dt + .002, k = d > own ? own / d : 1, ex = dx * (1 - k) / dt, ez = dz * (1 - k) / dt, m = Math.hypot(ex, ez), c = m > 2.6 ? 2.6 / m : 1, a = 1 - Math.exp(-14 * dt); nx += (ex * c - nx) * a; nz += (ez * c - nz) * a;
    if (!back && m < .05 && Math.hypot(nx, nz) < .05) { ease = nx = nz = 0; return; } pos.x = x0 + dx * k + nx * dt; pos.z = z0 + dz * k + nz * dt; const v = Math.abs(vel.y); pos.y = clamp(pos.y, y0 - Math.max(5, v + 1) * dt, y0 + Math.max(3, v + 1) * dt);
  }
  const step1 = (x: number, z: number, g: number) => { if (!ctx.time.rewinding && !muted) ctx.audio?.play('step_wet', { pos: [x, pos.y + .05, z], gain: g, rate: .94 + .12 * Math.abs(noise1(clock * 3, 5)) }); };
  const splash = (k: number) => { if (!ctx.time.rewinding && !muted) ctx.fx?.spawn('waterSplash', { pos: [pos.x, pos.y + .03, pos.z], radius: .9 * k + .3, intensity: .5 * k, duration: .8, seed: (clock * 997) % 1000 | 0 }); };
  // ---------------------------------------------------------------- 动作
  const SP = ['spine1', 'spine2', 'chest'], SK = [.3, .33, .37], NK = ['neck', 'head'];
  function add(b: string, x: number, y: number, z: number, rad: number) { if (Math.abs(rad) < 1e-5) return; qaxis(t, 40, x, y, z, rad); rig.pre(rig.id[b], t, 40); }
  function pose(dt: number) {
    const G = O.x, P = rig.P, ha = api.yaw + Math.PI; slow = damp(slow, B.grounded ? Math.hypot(vel.x, vel.z) : slow * .98, 14, dt); airW = damp(airW, B.grounded ? 0 : 1, B.grounded ? 16 : 13, dt); relay(dt); rig.apply(C); const h = settle(dt), sh = Math.sin(h), ch = Math.cos(h);
    /* 人立着多少：翻滚、躺着时不往准星拧腰 */ const up = smooth(.3, .85, 1 - 2 * (C[3] * C[3] + C[5] * C[5]));
    // 气浪和阵风把上身推开，再慢慢回来
    react.gust(pos.x, pos.y + 1.2, pos.z, t); const gx = t[0] * .62, gz = t[2] * .62; for (let k = 0; k < 2; k++) { const q = dt / 2; flinch.vx += (gx - flinch.x * 58 - flinch.vx * 8.5) * q; flinch.vz += (gz - flinch.z * 58 - flinch.vz * 8.5) * q; flinch.x += flinch.vx * q; flinch.z += flinch.vz * q; } const fl = clamp(flinch.x * sh + flinch.z * ch, -.5, .5) * up, fs = clamp(flinch.x * ch - flinch.z * sh, -.5, .5) * up;
    crouchJ = damp(crouchJ, B.launch >= 0 ? .24 : clamp(.88 - C[1], 0, .5) * (B.grounded || owned ? 1 : 0), B.launch >= 0 ? 20 : 8, dt); gest.mix = damp(gest.mix, 1 - smooth(-.5, 5, vel.y), 5, dt);
    const twist = (gest.name === 'hover' ? 0 : G[20] * Math.max(G[9], .2)) + O.twist /* 朝准星拧的那份由 cast_aim.ts 的 Facing 给 */, lean = G[21] + fl * .75 + O.lean, sd = fs * -.8 + G[34] + O.side; for (let i = 0; i < 3; i++) { const b = SP[i], k = SK[i]; add(b, 0, 1, 0, twist * k); add(b, 1, 0, 0, lean * k); add(b, 0, 0, 1, sd * k); }
    // 手臂离雨衣远一点；手举过肩时肩胛一起上提
    const abd = .05 * (1 - smooth(2.4, 4, slow)) + .035 + airW * .09 * (B.hovering ? 0 : 1); add('uparmL', 0, 0, 1, abd); add('uparmR', 0, 0, 1, -abd); add('clavL', 0, 0, 1, smooth(.05, .5, G[11]) * .40 * G[19]); add('clavR', 0, 0, 1, -smooth(.05, .5, G[1]) * .40 * G[9]);
    // 头看向准星方向，超过脖子能转的角度就放弃
    const hy = wrap(ha - h - twist), okY = Math.abs(hy) < 1.9 ? 1 : 0, lkY = clamp(wrap(O.lookYaw - h - twist), -1.15, 1.15); headYaw = damp(headYaw, clamp(hy, -1.05, 1.05) * okY * (B.hovering ? .5 : 1) * (1 - O.lookW) + lkY * O.lookW, 6, dt); headPitch = damp(headPitch, ((clamp(-api.pitch, -.55, .5) * .8 - .10) * okY) * (1 - O.lookW) - O.lookPitch * O.lookW + G[23], 9, dt); for (let i = 0; i < 2; i++) { const b = NK[i], k = i ? .55 : .45; add(b, 1, 0, 0, headPitch * k - lean * k * .6); add(b, 0, 1, 0, headYaw * k); }
    // 根：朝向 × 动捕的胯，再加整个人的倾倒
    qaxis(t, 40, 0, 1, 0, h); qmul(t, 44, t, 40, C, 3); { const tf = G[33] + O.tf, ts = O.ts; if (Math.abs(tf) + Math.abs(ts) > 1e-4) { qaxis(t, 48, ch, 0, -sh, tf); qmul(t, 52, t, 48, t, 44); qaxis(t, 48, sh, 0, ch, ts); qmul(t, 44, t, 48, t, 52); } } for (let z = 0; z < 4; z++) rig.G[z] = rig.L[z] = t[44 + z];
    const cr = Math.max(-.02, G[22]) + O.drop, kn = go < 1 && body && soft < .4 ? lastK + (G[32] - lastK) * go : G[32]; lastK = kn; P[0] = C[0] * ch + C[2] * sh; P[1] = C[1] + legs.pelvis - cr; if (go < 1 && oldOk && body) P[1] = lastY + (P[1] - lastY) * Math.max(go, 1 - Math.exp(-40 * dt)) /* 胯先起来，不然脚收回来时膝盖会从胸前戳出去 */; lastY = P[1]; P[2] = -C[0] * sh + C[2] * ch; if (cr > .2 && kn < .5) { const k = (cr - .2) * .35 * (1 - kn * 2); P[0] -= sh * k; P[2] -= ch * k; } if (keep < 1 || (up < 1 && rolling)) { const w = keep * up; /* 刚滚完就放：头也跟着身子慢慢立起来再去盯准星，不一帧拧过去 */ const n = rig.id.neck * 4, e = rig.id.head * 4; for (let k = 0; k < 4; k++) { t[56 + k] = rig.L[n + k]; t[60 + k] = rig.L[e + k]; } ct.fingers(); qnlerp(rig.L, n, t, 56, rig.L, n, w); qnlerp(rig.L, e, t, 60, rig.L, e, w); } else ct.fingers(); if (go < 1 && oldOk && body) for (let i = 0; i < 7; i++) qnlerp(rig.L, SO[i], olds, i * 4, rig.L, SO[i], go); for (let i = 0; i < 7; i++) for (let k = 0; k < 4; k++) olds[i * 4 + k] = rig.L[SO[i] + k]; rig.fk();
    env.px = pos.x; env.py = visY; env.pz = pos.z; env.vx = vel.x; env.vz = vel.z; env.sp = Math.hypot(vel.x, vel.z); env.grounded = B.grounded; env.heading = h; env.drop = cr; env.resid = O.resid; env.warp = O.warp; env.phase = O.phase; env.kneel = B.grounded ? kn : 0; env.mode = O.foot; env.plant = O.plant; legs.step(dt, env); if (B.grounded) B.lastFoot = legs.feet[0].cw > legs.feet[1].cw ? 0 : 1; { const u = rolling ? 0 : up; armUp = u < armUp ? damp(armUp, u, 24, dt) : Math.min(u, armUp + dt / .28); } arms(dt, O.aim > .5 ? 1 : armUp * armUp * (3 - 2 * armUp)); tame(dt);
    slamT = gest.name === 'slam' && !gest.wait && gest.age > .29 ? gest.age - .29 : -1;
    // 接触阴影
    for (let i = 0; i < 2; i++) { const f = legs.feet[i], c = f.c * 3, gy = B.grounded ? f.gw : groundY(P[c] + pos.x, P[c + 2] + pos.z), hgt = Math.max(0, P[c + 1] + visY - gy - rig.ankle); qrot(t, 0, rig.G, f.c * 4, 0, 0, 1); contact.put(i, P[c] + pos.x + t[0] * .055, gy, P[c + 2] + pos.z + t[2] * .055, Math.atan2(t[0], t[2]), .30 + hgt * .8, .52 + hgt * .8, .80 * Math.exp(-hgt * 9)); }
    const gy = B.grounded ? pos.y : groundY(pos.x, pos.z), hg = Math.max(0, pos.y - gy); contact.put(2, pos.x + P[0], gy, pos.z + P[2], h, 1.15 + kn * .3, 1.0 + kn * .5, (.42 + kn * .2) * Math.exp(-hg * 1.4));
  }
  /** 三层接力：move 写底，feel 垫，cast 盖，feel 再盖，最后过一遍惯性过渡 */
  function relay(dt: number) {
    O.p = C; O.lean = O.side = O.twist = O.drop = O.tf = O.ts = O.lookW = O.aim = O.resid = O.handYaw = O.pole[3] = O.pole[7] = 0; O.handFree = O.warp = 1; O.plant[0] = O.plant[1] = 1; O.foot = 0; O.fing.fill(0);
    if (!owned) mv.pose(dt, S, B, O); fe.under(dt, S, B, O); mv.save(mvS, 0); const r = !owned && mvS[0] === St.ROLL; if (r && !rolling && (gest.name === 'idle' || gest.name === 'hover' || (gest.name === 'cast' && gest.age > .3 && shot()))) ct.reset(); rolling = r;
    for (let i = 0; i < 6; i++) cs[i] = O[ADD[i]]; if (r || keep < 1) back5.set(C.subarray(7, 27)); const h = r || hk[0] < 1 || hk[1] < 1; if (h) { backR.set(C.subarray(AR, AR + 16)); backL.set(C.subarray(AL, AL + 16)); } ct.pose(dt, S, B, O); lent(dt, r); if (h) shed(dt, r); fe.over(dt, S, B, O); inert.apply(C, dt);
  }
  /** 施法层叠在身上的拧、倾、沉是照人立着算的，翻滚时人倒过来，照样加就成了往回猛掰九十度，翻过去那一帧再整个甩回来。进翻滚时收势当场作废，叠着的那份 0.1 秒里退掉，滚完再慢慢还给它 */
  const ADD = ['lean', 'side', 'twist', 'drop', 'tf', 'ts'] as const, cs = new Float32Array(6), mvS = new Float32Array(SLOT), last = new Float32Array(6), back5 = new Float32Array(20); let rolling = false, keep = 1;
  function lent(dt: number, r: boolean) { keep = r ? damp(keep, 0, 24, dt) : Math.min(1, keep + dt * 4); const e = Math.exp(-24 * dt); for (let i = 0; i < 6; i++) { const k = ADD[i]; last[i] = r ? last[i] * e : (O[k] - cs[i]) * keep; O[k] = cs[i] + last[i]; } if (keep < 1) for (let i = 0; i < 20; i += 4) qnlerp(C, 7 + i, back5, i, C, 7 + i, keep); /* 滚着还按住法术：腰背和头跟着滚，只有手在放 */ }
  /** 滚着的时候手归翻滚：法术一出手，两只手 0.1 秒里从推掌、举掌放下来，换成翻滚自己撑地、抱团的手，不然是脸先着地。还没出手的等它出了手；还按着蓄力的只留托着法术的那只。
   *  FREE：放出去的那段走到第几秒算出手（法术的提示点）；狂风、火旋风、陨石的东西在远处，不用等。hk：右、左手归施法层几成 */
  const FREE: Record<number, number> = { 0: .5 + .07, 2: .10, 3: .30, 5: .10 }, AR = 3 + BI.clavR * 4, AL = 3 + BI.clavL * 4, hk = [1, 1], ctS = new Float32Array(SLOT), backR = new Float32Array(16), backL = new Float32Array(16); let since = 0;
  /** 这一发出手了没有。mode 0 没在放，1 按着，2 放出去 */
  function shot() { ct.save(ctS, 0); const m = ctS[0], id = ctS[1]; return m === 2 ? ctS[2] >= (FREE[id] ?? 0) : m === 1 && (gest.name !== 'hold' || id === 7); }
  function shed(dt: number, r: boolean) {
    const out = shot(), m = ctS[0], l = ct.palm === 1; since = r && out ? since + dt : 0;
    for (let s = 0; s < 2; s++) { const mine = (s === 1) === l, to = !r ? 1 : out ? 0 : m === 1 && !mine ? 0 : mine || (m === 2 && ctS[1] === 2) ? 1 : hk[s]; hk[s] = to < hk[s] ? Math.max(to, hk[s] - dt / .11) : Math.min(to, hk[s] + dt / (gest.name === 'slam' ? .14 : .28)); const w = smooth(0, 1, hk[s]); if (w > .999) continue; const a = s ? AL : AR, b = s ? backL : backR; for (let i = 0; i < 16; i += 4) qnlerp(C, a + i, b, i, C, a + i, w); O.x[s * 10 + 9] *= w; }
    /* 手全放下了，这一招就到此为止，滚起来不再接着举。陨石还在往下拽的除外；等 0.2 秒是因为掌前那口火还认着是哪只手 */ if (m === 2 && ctS[1] !== 8 && since > .2 && hk[0] + hk[1] < .04) ct.reset();
  }
  // ---------------------------------------------------------------- 倒流录带
  // 一格：位置 3、画面高度、朝向 sin cos、速度 3、胯 3、22 根骨 88 = 100 个插值的数；后面是三层各 16 个状态，再加 着地 悬停 体力 起跳 落地秒 落地速度 腾空秒，哪只脚并在着地里
  const row = new Float32Array(TL + SLOT * 3 + 7), rowQ = row.subarray(12, 100);
  function record() { const r = row, L = rig.L; r[0] = pos.x; r[1] = pos.y; r[2] = pos.z; r[3] = visY; r[4] = Math.sin(B.heading); r[5] = Math.cos(B.heading); r[6] = vel.x; r[7] = vel.y; r[8] = vel.z; for (let k = 0; k < 3; k++) r[9 + k] = rig.P[k]; for (let i = 0; i < 22; i++) { const a = rig.core[i] * 4, o = 12 + i * 4; let s = 0; for (let k = 0; k < 4; k++) s += (i ? L[a + k] : rig.G[k]) * r[o + k]; s = s < 0 ? -1 : 1; for (let k = 0; k < 4; k++) r[o + k] = (i ? L[a + k] : rig.G[k]) * s; } mv.save(r, TL); ct.save(r, TL + SLOT); fe.save(r, TL + SLOT * 2); const f = TL + SLOT * 3; r[f] = +B.grounded + B.lastFoot * 2; r[f + 1] = +B.hovering; r[f + 2] = B.energy; r[f + 3] = B.launch; r[f + 4] = B.landT; r[f + 5] = B.landV; r[f + 6] = B.airT; const cut = broke || Math.abs(pos.x - was[0]) + Math.abs(pos.y - was[1]) + Math.abs(pos.z - was[2]) > 3; broke = false; was[0] = pos.x; was[1] = pos.y; was[2] = pos.z; tape.put(ctx.time.now, r, cut); }
  /** 倒带：身体照录带倒着走，双臂和躯干叠上“拧回时间”的手势。没录到、或玩家自己动了就返回 false，回到正常走法 */
  function replay(dt: number) {
    const r = row; if (!tape.at(ctx.time.now, r)) return false; pos.set(r[0], r[1], r[2]); visY = r[3]; const h = B.heading = Math.atan2(r[4], r[5]); vel.set(r[6], r[7], r[8]); const L = rig.L, G = rig.G; for (let k = 0; k < 3; k++) rig.P[k] = r[9 + k]; for (let i = 0; i < 22; i++) { const a = rig.core[i] * 4, o = 12 + i * 4, l = 1 / Math.hypot(r[o], r[o + 1], r[o + 2], r[o + 3]); for (let k = 0; k < 4; k++) L[a + k] = r[o + k] * l; } for (let k = 0; k < 4; k++) G[k] = L[k]; { const c = Math.cos(h), n = Math.sin(h); C[0] = r[9] * c - r[11] * n; C[1] = r[10]; C[2] = r[9] * n + r[11] * c; C.set(rowQ, 3); qaxis(t, 40, 0, 1, 0, -h); qmul(t, 44, t, 40, L, 0); for (let k = 0; k < 4; k++) C[3 + k] = t[44 + k]; inert.see(C, dt); } B.grounded = r[TL + SLOT * 3] % 2 > .5;
    /* 躺着、滚着时不叠手势，手会按进地里 */ const g = gest.x, w = smooth(0, .25, gest.age) * smooth(.45, .9, 1 - 2 * (C[3] * C[3] + C[5] * C[5])); for (let i = 0; i < 3; i++) add(SP[i], 0, 1, 0, g[20] * SK[i] * w); headYaw = damp(headYaw, clamp(wrap(api.yaw + Math.PI - h), -1.05, 1.05), 6, dt); add('head', 0, 1, 0, headYaw * .6 * w); ct.fingers(); rig.fk(); O.handFree = 1; arms(dt, w); tame(dt); shade(); return true;
  }
  /** 松开 R：从录带那一刻接着走 */
  function resume() { const r = row, f = TL + SLOT * 3; mv.load(r, TL); ct.load(r, TL + SLOT); fe.load(r, TL + SLOT * 2); B.grounded = r[f] % 2 > .5; B.lastFoot = r[f] > 1.5 ? 1 : 0; B.hovering = r[f + 1] > .5; B.energy = r[f + 2]; B.launch = r[f + 3]; B.landT = r[f + 4]; B.landV = r[f + 5]; B.airT = r[f + 6]; slow = Math.hypot(vel.x, vel.z); airW = B.grounded ? 0 : 1; owned = false; legs.adopt(pos.x, visY, pos.z); inert.cut(.12); }
  /** 倒流时脱开录带：身体从画面上这一刻的状态接着走，手上还是倒流的手势 */
  function leave(found: boolean) { back0 = false; broke = true; if (found) { resume(); ct.reset(); } else { mv.reset(); ct.reset(); fe.reset(); vel.set(0, 0, 0); legs.adopt(pos.x, visY, pos.z); } }
  const shade = () => { slamT = -1; for (let i = 0; i < 2; i++) { const c = legs.feet[i].c * 3, gy = groundY(rig.P[c] + pos.x, rig.P[c + 2] + pos.z), hgt = Math.max(0, rig.P[c + 1] + visY - gy - rig.ankle); contact.put(i, rig.P[c] + pos.x, gy, rig.P[c + 2] + pos.z, B.heading, .30 + hgt * .8, .52 + hgt * .8, .80 * Math.exp(-hgt * 9)); } const gy = groundY(pos.x, pos.z); contact.put(2, pos.x + rig.P[0], gy, pos.z + rig.P[2], B.heading, 1.15, 1.0, .42 * Math.exp(-Math.max(0, pos.y - gy) * 1.4)); };
  // 地面：位置没怎么变就用上次的射线结果，每 8 步重查一次
  const gc = Array.from({ length: 4 }, () => ({ x: 1e9, z: 0, py: 0, n: 0, y: 0, sx: 0, sz: 0 })); let gi = 0;
  function ground(x: number, z: number, o: Ground) {
    for (const q of gc) if (Math.abs(q.x - x) + Math.abs(q.z - z) < .004 && Math.abs(q.py - pos.y) < .01 && q.n++ < 12) { o.y = q.y; o.sx = q.sx; o.sz = q.sz; return; } const c = gc[gi = (gi + 1) % 4];
    const h = D().raycast(v3.set(x, pos.y + .55, z), down, 1.3); if (h && h.normal.y > .35) { o.y = h.point.y; o.sx = -h.normal.x / h.normal.y; o.sz = -h.normal.z / h.normal.y; } else { o.y = clamp(D().groundHeight(x, z), pos.y - .5, pos.y + .4); o.sx = o.sz = 0; } c.x = x; c.z = z; c.py = pos.y; c.n = 0; c.y = o.y; c.sx = o.sx; c.sz = o.sz;
  }
  const gtmp: Ground = { y: 0, sx: 0, sz: 0 }, groundY = (x: number, z: number) => { ground(x, z, gtmp); return gtmp.y; };
  const env: LegEnv = { px: 0, py: 0, pz: 0, vx: 0, vz: 0, sp: 0, grounded: true, heading: 0, drop: 0, resid: 0, warp: 1, phase: 0, con, kneel: 0, ground, step: step1 };
  /** 手势接管手臂的权重：滚着、倒着时是 0，站起来以后 0.28 秒里渐入。原来跟着身子立起来一下就到顶，手会甩到耳边 */
  let armFree = -1, armUp = 1;
  function arms(dt: number, k0: number) {
    const G = O.x, P = rig.P; if ((G[9] < .01 && G[19] < .01) || k0 < .01) { armFree = -1; return; } const free = O.handFree > .5 ? 1 : 0; armFree = armFree < 0 ? free : damp(armFree, free, 14, dt);
    const a = api.yaw + O.handYaw + wrap(B.heading + Math.PI - api.yaw) * armFree, sy = Math.sin(a), cy = Math.cos(a), pt = api.pitch * G[30] * .85, cp = Math.cos(pt), sp = Math.sin(pt), uL = rig.id.uparmL * 3, uR = rig.id.uparmR * 3;
    const ox = (P[uL] + P[uR]) / 2, oy = (P[uL + 1] + P[uR + 1]) / 2 + .015, oz = (P[uL + 2] + P[uR + 2]) / 2, V = (i: number, o: number, tilt: boolean) => { const r = G[i], u0 = G[i + 1], f0 = G[i + 2], u = tilt ? u0 * cp + f0 * sp : u0, f = tilt ? f0 * cp - u0 * sp : f0; tw[o] = cy * r - sy * f; tw[o + 1] = u; tw[o + 2] = -sy * r - cy * f; };
    for (let s = 0; s < 2; s++) { const i = s * 10, w = G[i + 9] * k0; if (w < .01) continue; V(i, 0, true); V(i + 3, 3, true); V(i + 6, 6, true); tw[0] += ox; tw[1] += oy; tw[2] += oz; if (O.aim > .5 && G[30] > .01 && G[31] < .01 && !ctx.time.rewinding) point(s === 0 ? uR : uL, G[30] * smooth(.35, .9, w)); if (s === 0 && G[31] > .01) { const g = groundY(pos.x + tw[0], pos.z + tw[2]) - visY + .048; tw[1] = Math.max(g, tw[1] + (g - tw[1]) * G[31]); }
      // 肘朝外下；手举过肩时肘朝外
      const k = s === 0 ? 1 : -1, hi = smooth(.15, .5, G[i + 1]), ot = .75 + hi * .5 - .45 * smooth(-.1, -.35, G[i + 1]); tw[9] = cy * ot * k + sy * .35; tw[10] = -.85 + hi * .75; tw[11] = -sy * ot * k + cy * .35; { const n = s * 4, q = O.pole[n + 3]; if (q > .01) { const r = O.pole[n], u = O.pole[n + 1], f = O.pole[n + 2], l = q / (Math.hypot(r, u, f) || 1), e = (1 - q) / Math.hypot(tw[9], tw[10], tw[11]); tw[9] = tw[9] * e + (cy * r - sy * f) * l; tw[10] = tw[10] * e + u * l; tw[11] = tw[11] * e + (-sy * r - cy * f) * l; } } rig.arm(rig.id[s === 0 ? 'uparmR' : 'uparmL'], s === 0 ? -1 : 1, tw, 0, tw, 9, tw, 3, tw, 6, smooth(0, 1, w)); }
  }
  /** 出手那几帧手臂真的指着命中点：镜头在右肩外一米多，照镜头的方向平着推，近处会差出七八度，片段自己又往里拐二十度。绕肩把手挪到肩和命中点的连线上，掌心也跟着对正。只补还差的那点，施法层已经对准时这里什么都不做 */
  const goal = new THREE.Vector3(), gd = new THREE.Vector3(); let goalAt = -1, goalD = 90, rayN = 0, rayAt = -1;
  function point(u: number, w: number) {
    const c = ctx.render.camera, P = rig.P, px = pos.x + P[u], py = visY + P[u + 1], pz = pos.z + P[u + 2]; if (goalAt !== clock) { goalAt = clock; const p = api.pitch, cp = Math.cos(p); gd.set(-Math.sin(api.yaw) * cp, Math.sin(p), -Math.cos(api.yaw) * cp); const s = Math.max(0, (pos.x - c.position.x) * gd.x + (pos.y + 1.2 - c.position.y) * gd.y + (pos.z - c.position.z) * gd.z) + .45; goal.copy(c.position).addScaledVector(gd, s); /* 隔一步打一次射线，中间沿用上次的远近；刚开始推手时当步就打 */ if (rayN++ & 1 && clock - rayAt < .05) rayAt = clock; else { rayN = 1; rayAt = clock; const h = D().raycast(goal, gd, 90); goalD = h ? h.distance : 90; } goal.addScaledVector(gd, goalD); }
    let x = goal.x - px, y = goal.y - py, z = goal.z - pz; const far = Math.hypot(x, y, z); if (far < .8) return; x /= far; y /= far; z /= far; const ax = tw[0] - P[u], ay = tw[1] - P[u + 1], az = tw[2] - P[u + 2], l = Math.hypot(ax, ay, az) || 1; { /* 镜头在右肩后面：手臂完全指过去就顺着视线缩没了，只剩一只手贴在兜帽边；左手更会整个藏到头后面。高低全补，左右只补一成，整条前臂留在画面里，方向由掌心来对 */ const s = .1, h = Math.hypot(x, z), m = h / (Math.hypot(ax, az) || 1); x = x * s + ax * m * (1 - s); z = z * s + az * m * (1 - s); const q = h / (Math.hypot(x, z) || 1); x *= q; z *= q; } const dot = (ax * x + ay * y + az * z) / l, k = w * smooth(.55, .82, dot) * smooth(.8, 1.4, far) /* 贴着墙、或这一下本来就不是朝前推的，不管 */; if (k < .01) return;
    qarc(t, 56, ax / l, ay / l, az / l, x, y, z); t[60] = t[61] = t[62] = 0; t[63] = 1; qnlerp(t, 56, t, 60, t, 56, k * .9); qrot(tw, 0, t, 56, ax, ay, az); tw[0] += P[u]; tw[1] += P[u + 1]; tw[2] += P[u + 2];
    let hx = goal.x - pos.x - tw[0], hy = goal.y - visY - tw[1], hz = goal.z - pos.z - tw[2]; const hl = 1 / (Math.hypot(hx, hy, hz) || 1), n = 1 / (Math.hypot(tw[6], tw[7], tw[8]) || 1); hx *= hl; hy *= hl; hz *= hl; const q = k * smooth(.75, .95, (tw[6] * hx + tw[7] * hy + tw[8] * hz) * n); if (q > .01) { qarc(t, 56, tw[6] * n, tw[7] * n, tw[8] * n, hx, hy, hz); qnlerp(t, 56, t, 60, t, 56, q); qrot(tw, 3, t, 56, tw[3], tw[4], tw[5]); qrot(tw, 6, t, 56, tw[6], tw[7], tw[8]); }
  }
  /** 按下、松开 R：施法层当帧撤手，它叠在身上的拧腰、低头、下蹲、注视和反解出来的手臂不归惯性过渡管，一帧就没了，人会从蹲着跳成站直。这零点几秒里从刚才的样子慢慢松开。soft 是按下起的秒数，body = 按下时正在施法或立着（翻滚、被掀翻时只管手臂，身子照旧），go 是这一步往新姿势走几成 */
  let soft = 9, go = 1, body = false, lastY = 0, lastK = 0, lastH = 0, turnO = 0; const olds = new Float32Array(28), SO: number[] = [];
  function settle(dt: number) {
    if (!SO.length) for (const n of ['spine1', 'spine2', 'chest', 'neck', 'head', 'clavL', 'clavR']) SO.push(rig.id[n] * 4); if (soft === 0) turnO = oldOk && body ? wrap(lastH - B.heading) : 0; /* 转圈转到一半时，移动层记的朝向和画面上的差着几十度 */
    soft += dt; if (gest.name !== 'rewind' && gest.name !== 'idle' && gest.name !== 'hover') soft = Math.max(soft, .25); /* 松手就放法术：两三帧内交接完，不拖 */ go = soft < .42 ? 1 - Math.exp(-dt * (9 + 260 * (soft / .42) ** 3)) : 1; return lastH = wrap(B.heading + turnO * (1 - smooth(0, .5, soft)));
  }
  /** 手臂一帧最多转这么多：反解在肘伸直、掌心翻过半圈那几处会突然换一边，分几帧转过去 */
  const ARM = [0, 0, 0, 0, 0, 0], old = new Float32Array(24); let oldOk = false;
  function tame(dt: number) {
    if (!ARM[0]) ['uparmL', 'loarmL', 'handL', 'uparmR', 'loarmR', 'handR'].forEach((n, i) => { ARM[i] = rig.id[n]; }); const { L } = rig, top = Math.cos(Math.min(1.5, (rolling ? 34 : 62) * dt) / 2); let from = -1;
    for (let i = 0; i < 6; i++) { const a = ARM[i] * 4, o = i * 4; if (oldOk && go < 1 && dt > 0) { qnlerp(L, a, old, o, L, a, go); if (from < 0) from = i; } if (oldOk && dt > 0) { const d = Math.abs(old[o] * L[a] + old[o + 1] * L[a + 1] + old[o + 2] * L[a + 2] + old[o + 3] * L[a + 3]); if (d < top) { const s = Math.acos(Math.min(1, d)), k = Math.acos(top) / s, g = old[o] * L[a] + old[o + 1] * L[a + 1] + old[o + 2] * L[a + 2] + old[o + 3] * L[a + 3] < 0 ? -1 : 1, x = Math.sin((1 - k) * s) / Math.sin(s), y = Math.sin(k * s) / Math.sin(s) * g; for (let z = 0; z < 4; z++) L[a + z] = old[o + z] * x + L[a + z] * y; if (from < 0) from = i; } } for (let z = 0; z < 4; z++) old[o + z] = L[a + z]; } oldOk = true;
    if (from >= 0) for (let h = from < 3 ? 0 : 3; h < 6; h += 3) for (let i = ARM[h], e = ARM[h + 2] + 15; i <= e; i++) rig.fkOne(i);
  }
  // ---------------------------------------------------------------- 帽子、挡雨片、下摆
  function cloth(dt: number) {
    const heading = B.heading; skirt.step(dt, pos.x, visY, pos.z, wind, heading, react.gust, B.grounded ? 0 : vel.y, Math.max(0, O.x[32])); const qd = tw, H = hoodS, Y = yokeS, ch = Math.cos(heading), sh = Math.sin(heading); rig.delta(rig.id.chest, qd, 0); rig.delta(rig.id.head, qd, 4); qnlerp(qd, 8, qd, 0, qd, 4, .88); rig.carry(rig.id.neck, hoodPv[0], hoodPv[1], hoodPv[2], qd, 12); const wx = qd[12] + pos.x, wy = qd[13] + visY, wz = qd[14] + pos.z;
    if (dt > 0) {
      const cl = (v: number) => clamp(v, -30, 30), ux = (wx - H.px) / dt, uy = (wy - H.py) / dt, uz = (wz - H.pz) / dt, ax = cl((ux - H.ux) / dt), az = cl((uz - H.uz) / dt), ay = cl((uy - H.uy) / dt); H.px = wx; H.py = wy; H.pz = wz; H.ux = ux; H.uy = uy; H.uz = uz; react.gust(wx, wy, wz, t); const rx_ = wind.x + t[0] - ux, rz_ = wind.z + t[2] - uz, V = Math.hypot(rx_, rz_), fx = rx_ * .6 - ax * .55, fz = rz_ * .6 - az * .55;
      // 风越大抖得越快越狠：挡雨片下沿会掀起来啪啪地打
      const fr = 1.6 + Math.min(V, 14) * .28, n1 = noise1(clock * fr * 2, 21), n2 = noise1(clock * fr * 3.1, 22), rough = Math.min(V, 16), out = -(fx * sh + fz * ch), sd = fx * ch - fz * sh, sub = Math.max(1, Math.ceil(dt * 120)), h = Math.min(dt, .1) / sub;
      for (let s = 0; s < sub; s++) { H.vx += (fx * 1.25 + n1 * rough * .55 - H.x * 150 - H.vx * 9) * h; H.vz += (fz * 1.25 + n2 * rough * .5 - H.z * 150 - H.vz * 9) * h; H.x = clamp(H.x + H.vx * h, -.24, .24); H.z = clamp(H.z + H.vz * h, -.24, .24);
        const lift = out * 1.9 + Math.abs(sd) * .7 + Math.max(0, t[1]) * 2 + (n1 + n2 * .7) * rough * 1.35 + ay * .14; Y.vo += (lift - Y.o * 62 - Y.vo * 5) * h; Y.o += Y.vo * h; if (Y.o < 0) { Y.o = 0; if (Y.vo < 0) Y.vo *= -.25; } else if (Y.o > .52) { Y.o = .52; if (Y.vo > 0) Y.vo = 0; } Y.vs += (sd * 1.7 + n2 * rough * .7 - Y.s * 80 - Y.vs * 6) * h; Y.s = clamp(Y.s + Y.vs * h, -.35, .35); }
    }
    // 帽子：绕领口小角度摆
    const tilt = (x: number, z: number, o: number) => { const l = Math.hypot(x, z, 1); qarc(qd, o, 0, 1, 0, x / l, 1 / l, z / l); }; hoodSag(rig, sagV); tilt(H.x + sagV[0], H.z + sagV[1], 16); qmul(qd, 20, qd, 16, qd, 8); qrot(t, 0, qd, 20, hoodPv[0], hoodPv[1], hoodPv[2]); putMat(mats, iHood, qd, 20, qd[12] - t[0], qd[13] - t[1], qd[14] - t[2]);
    // 挡雨片：只能往外掀；手臂抬起时顺着肩胛一起张开，免得边插进背里
    const G = rig.G, armUp = (b: string, s: number) => { qrot(t, 0, G, rig.id[b] * 4, s, 0, 0); return smooth(-.35, .55, t[1]); }, au = Math.max(armUp('uparmL', 1), armUp('uparmR', -1)); rig.carry(rig.id.chest, yokePv[0], yokePv[1], yokePv[2], qd, 12); rig.delta(rig.id.chest, qd, 0); qrot(t, 4, qd, 0, 1, 0, 0); const rxx = t[4], rxy = t[5], rxz = t[6]; qrot(t, 4, qd, 0, 0, 0, 1);
    capeAngles(rig, Y.o, Y.s, au, capeV); qaxis(t, 40, rxx, rxy, rxz, capeV[0]); qaxis(t, 44, t[4], t[5], t[6], -capeV[1] * .35); qmul(t, 48, t, 40, t, 44); qmul(t, 52, t, 48, qd, 0); qrot(t, 0, t, 52, yokePv[0], yokePv[1], yokePv[2]); putMat(mats, iYoke, t, 52, qd[12] - t[0], qd[13] - t[1], qd[14] - t[2]);
    skirt.write(mats, pos.x, visY, pos.z);
  }
  /** 大腿抬过胯时，裤子的大腿段收细、往后让一点：深蹲、弓步、爬起时不从前襟和口袋那儿顶出来（那一段本来就盖在衣服里） */
  function slim() {
    const G = rig.G, bp = rig.bp; for (let h = 0; h < 2; h++) { const i = h ? rig.id.thighR : rig.id.thighL, c = h ? rig.id.calfR : rig.id.calfL; qrot(t, 0, G, 0, 0, -1, 0); const x = rig.P[c * 3] - rig.P[i * 3], y = rig.P[c * 3 + 1] - rig.P[i * 3 + 1], z = rig.P[c * 3 + 2] - rig.P[i * 3 + 2], k = smooth(.62, -.05, (x * t[0] + y * t[1] + z * t[2]) / rig.len[c]); if (k < .01) continue;
      const o = i * 16, q = 1 - .24 * k, bx = bp[i * 3] * (1 - q), bz = bp[i * 3 + 2] * (1 - q) - .014 * k; for (let r = 0; r < 3; r++) { mats[o + 12 + r] += mats[o + r] * bx + mats[o + 8 + r] * bz; mats[o + r] *= q; mats[o + 8 + r] *= q; } }
  }
  /** 关节弯了多少，给材质混第二张褶皱法线：左右肘、左右腋下、腰 */
  function creases() {
    const G = rig.G, id = rig.id, bend = (a: string, b: string, s: number) => { qrot(t, 0, G, id[a] * 4, s, 0, 0); qrot(t, 3, G, id[b] * 4, s, 0, 0); return Math.acos(clamp(t[0] * t[3] + t[1] * t[4] + t[2] * t[5], -1, 1)); }, lift = (a: string, s: number) => { qrot(t, 0, G, id[a] * 4, s, 0, 0); qrot(t, 3, G, id.chest * 4, 0, 1, 0); return Math.acos(clamp(-(t[0] * t[3] + t[1] * t[4] + t[2] * t[5]), -1, 1)); };
    const F = CU.uFold.value; F.set(smooth(.45, 1.7, bend('uparmL', 'loarmL', 1)), smooth(.45, 1.7, bend('uparmR', 'loarmR', -1)), smooth(.5, 1.7, lift('uparmL', 1)), smooth(.5, 1.7, lift('uparmR', -1))); qrot(t, 0, G, 0, 0, 1, 0); qrot(t, 3, G, id.chest * 4, 0, 1, 0); CU.uWaist.value = smooth(.18, .8, Math.acos(clamp(t[0] * t[3] + t[1] * t[4] + t[2] * t[5], -1, 1)));
  }

  function step(c: Ctx, dt: number) {
    const i = c.input, me = api, real = c.time.realDt; moved = 0;
    if (me.enabled) { const s = .0021 * (c.render.camera.fov / 60); if (i.mouse.dx || i.mouse.dy) moved = 1; me.yaw = wrap(me.yaw - i.mouse.dx * s); me.pitch = clamp(me.pitch - i.mouse.dy * s, -1.25, 1.2); }
    if (c.time.rewinding !== wasRewind) { wasRewind = c.time.rewinding; if (wasRewind) { gest.wait = false; gest.set('rewind'); back0 = ready && (c.tuning['倒流.主角跟着倒']?.value ?? 0) > .5; /* 街倒回去，人留在现在 */ if (!back0 && ready) { body = O.aim > .02 || 1 - 2 * (C[3] * C[3] + C[5] * C[5]) > .6; ct.reset(); if (body) inert.cut(.1); soft = 0; broke = true; } } else { if (!back0) { /* 点一下就松：按下时那段慢慢站起来还没走完，接着走完它，不在松手那一帧弹起来 */ body = body && soft < .42; soft = 0; } if (back0) { back0 = false; resume(); } if (gest.name === 'rewind') gest.set('idle'); } }
    if (back0 && (i.down('KeyW') || i.down('KeyA') || i.down('KeyS') || i.down('KeyD') || i.pressed('Space'))) leave(true); // 倒流时自己迈步，就脱开录带
    if (!ready) { cam.update(real, pos, me.yaw, me.pitch, { speed: 0, vx: 0, vz: 0, bx: 0, bz: 0, cast: 0, air: 0, crouch: 0, head: 1.6, moved: false, enabled: true }); return; }
    if (!warmed && !api.later) rehearse(); let t0 = performance.now(), t1 = t0; const lap = (k: keyof typeof tm) => { t1 = performance.now(); tm[k] += (t1 - t0 - tm[k]) * .05; t0 = t1; };
    const n = dt > .034 ? Math.ceil(dt / .034) : 1, h = dt / n; if (ride) ride.n = n; for (let k = 0; k < n; k++) { clock += h; if (back0) { gest.update(h); if (replay(h)) { lap('pose'); continue; } leave(false); } sense(me.enabled); if (k) S.jump = S.roll = false; beat(h, lap); } ride = null; if (!c.time.rewinding && dt > 0) record(); // 掉帧时分段算，动作不跳
    skirt.low = c.quality?.level === 'low'; rig.write(mats); slim(); cloth(dt); creases(); lap('cloth'); const g = group.position; mvD[0] = pos.x - g.x; mvD[1] = visY - g.y; mvD[2] = pos.z - g.z; if (Math.abs(mvD[0]) + Math.abs(mvD[1]) + Math.abs(mvD[2]) > 3) mvD[0] = mvD[1] = mvD[2] = 0; g.set(pos.x, visY, pos.z); group.updateMatrixWorld(true); mvP[0] = pos.x; mvP[1] = visY; mvP[2] = pos.z; c.render.mover?.(mvP, mvD, .8, 2.35);
    gait.speed = Math.hypot(vel.x, vel.z); gait.grounded = B.grounded; gait.hover = B.hovering; gait.energy = B.energy; gait.slam = slamT;
    if (me.enabled) cam.update(real, v3.set(pos.x, visY, pos.z), me.yaw, me.pitch, { speed: gait.speed, vx: vel.x, vz: vel.z, bx: rig.P[rig.id.chest * 3], bz: rig.P[rig.id.chest * 3 + 2], cast: gest.name === 'hover' ? 0 : gest.active, air: airW, crouch: Math.max(0, gest.x[22], crouchJ), head: rig.P[rig.id.head * 3 + 1] + .1, moved: moved > 0, enabled: true }); if (me.enabled && ready) { const P = rig.P, a = veil.at, at = (o: number, i: number) => { a[o] = pos.x + P[i * 3]; a[o + 1] = visY + P[i * 3 + 1]; a[o + 2] = pos.z + P[i * 3 + 2]; }; at(0, rig.id.head); at(3, rig.id.chest); at(6, ct.palm === 1 ? rig.id.handL : rig.id.handR); veil.update(real, c.render.camera, -Math.sin(me.yaw), -Math.cos(me.yaw), true); } lap('cam');
    const f = cam.fade(pos), on = !group.userData.off, I = rig.P, U = CU; U.uClock.value = clock; U.uFade.value = f; U.uBody.value.set(pos.x + I[0], visY + I[1], pos.z + I[2], .125); U.uLow.value = c.quality?.level === 'low' ? 1 : 0; group.visible = f > .01 && on; contact.fade(on ? f : 0);
  }

  /** 一小步：移动、手势的钟、姿势 */
  function beat(h: number, lap?: (k: 'move' | 'pose') => void) {
    drive(h); lap?.('move'); if (B.hovering && gest.name === 'idle') gest.set('hover'); else if (!B.hovering && gest.name === 'hover') gest.set('idle'); gest.update(h); visY = B.grounded ? damp(visY, pos.y, 17, h) : pos.y; if (Math.abs(visY - pos.y) > .6) visY = pos.y; pose(h); lap?.('pose');
  }
  /** 头一帧（还在加载画面后面）把跑跳滚、九种手势、掀翻踉跄、倒带都空跑一遍：不然第一次用到时脚本引擎现场编译，一帧卡三五十毫秒。跑完回到原样 */
  let warmed = false; const rehearse = () => { for (const _ of drill()); };
  /** 分段空跑：每停一下人都已经站回原位，中间可以照常走帧。排练塌楼时主线程总在等物理，正好塞在那里 */
  function* drill(): Generator<void> {
    if (warmed) return; warmed = muted = true; const h = 1 / 60, at: V3 = [pos.x, pos.y, pos.z], yw = api.yaw, pt = api.pitch, go = (n: number, f = 0, r = 0, o = '') => { n = Math.ceil(n * part); for (let k = 0; k < n; k++) { S.run = o.includes('s'); S.crouch = o.includes('c'); S.jump = k === 0 && o.includes('j'); S.roll = k === 0 && o.includes('q'); S.hoverKey = o.includes('e'); clock += h; look(f, r); beat(h); rig.write(mats); slim(); cloth(h); creases(); } }, back = () => api.warp(at, yw, pt), rest = () => { gest.set('idle'); muted = false; }; let part = 1;
    for (let r = 0; r < 2; r++) { part = r ? .5 : 1;
      for (const n of ['cast', 'hold', 'slam', 'raise', 'rewind', 'idle'] as PoseName[]) { gest.set(n, .7); go(14, r, 0); }
      back(); rest(); yield; muted = true; go(25, 1, 0, 's'); go(14, -1, 0, 's'); go(14, 0, 1, 's'); go(10); go(16, 1, 0, 'js'); go(6, 1, 0, 's'); go(44, 1, 0, 'sq'); back(); rest(); yield; muted = true; go(8, 0, 1); go(8, 0, 0, 'c'); go(14, 0, 0, 'e'); go(8, 1, 0, 'e'); pos.y = at[1] + 4; vel.y = -9; go(34, 1, 0, 's'); back(); pos.y = at[1] + 2.4; vel.y = -7; go(20); back(); rest(); yield; muted = true;
      if (!r) for (const [dv, x] of [[7, 1], [7, -1], [3, 1], [1, -1]]) { react.sham(dv > 2); fe.shove(S, B, x * Math.sin(B.heading), x * Math.cos(B.heading), dv, 1); go(dv > 6 ? 70 : 24, 0, 0, ''); back(); rest(); yield; muted = true; }
    }
    for (let k = 0; k < 40; k++) { record(); gest.set('rewind'); replay(h); } tape.clear(); inert.see(C, h); gest.wait = false; gest.set('idle'); back(); react.sham(false); part = 1; go(40); for (const l of [mv, ct, fe]) l.reset(); back(); go(1); oldOk = false; broke = true; muted = false;
  }

  // ---------------------------------------------------------------- 准星
  const o = new THREE.Vector3(), d = new THREE.Vector3(), aimO = { point: new THREE.Vector3(), normal: new THREE.Vector3(), hit: null as Hit | null };
  const api = {
    /** 载入时另外安排空跑（main.ts 塞在排练塌楼的空档里） */ later: false, drill,
    name: 'player', pos, yaw: 0, pitch: -.06, enabled: true, gait,
    /** 从镜头射线求点，但起点挪到角色身前：镜头和角色之间的东西（电线杆、护栏）不会挡住准星。返回的对象是复用的，要留着就自己拷贝 */
    aim(max = 200) { const c = ctx.render.camera; c.getWorldDirection(d); const s = Math.max(0, (pos.x - c.position.x) * d.x + (pos.y + 1.2 - c.position.y) * d.y + (pos.z - c.position.z) * d.z) + .45; o.copy(c.position).addScaledVector(d, s); const h: Hit | null = D().raycast(o, d, max); if (h) { aimO.point.copy(h.point); aimO.normal.copy(h.normal); } else { aimO.point.copy(o).addScaledVector(d, max); aimO.normal.set(0, 1, 0); } aimO.hit = h; return aimO; },
    hand(out: THREE.Vector3) { if (!ready) return out.set(pos.x, pos.y + 1.3, pos.z); const l = ct.palm === 1, i = l ? rig.id.handL : rig.id.handR; qrot(t, 0, rig.G, i * 4, l ? .075 : -.075, -.035, 0); return out.set(pos.x + rig.P[i * 3] + t[0], visY + rig.P[i * 3 + 1] + t[1], pos.z + rig.P[i * 3 + 2] + t[2]); },
    /** 掌心正前方 ahead 米处：法术从这里出来，不从手里面冒出来 */
    palm(out: THREE.Vector3, ahead: number) { api.hand(out); if (!ready) return out; const i = ct.palm === 1 ? rig.id.handL : rig.id.handR; qrot(t, 0, rig.G, i * 4, 0, -ahead, 0); out.x += t[0]; out.y += t[1]; out.z += t[2]; return out; },
    /** 这一发是不是左手出的 */
    get left() { return ready && ct.palm === 1; },
    /** 空中拍地：先急坠，落地那一刻才拍（看 gait.slam） */
    pose(n: PoseName, w = 1) { if (n === 'slam' && !B.grounded && !(gest.name === 'slam' && gest.wait)) { gest.set(n, w); gest.wait = true; vel.y = Math.min(vel.y, -3); return; } if (n !== 'slam') gest.wait = false; gest.set(n, w); },
    /** 瞬移，测试和重置用 */
    warp(p: V3, yaw?: number, pitch?: number) { pos.set(...p); if (yaw !== undefined) { api.yaw = yaw; B.heading = yaw + Math.PI; } if (pitch !== undefined) api.pitch = pitch; B.grounded = true; B.hovering = false; B.launch = -1; B.airT = 0; B.landT = 9; owned = oldOk = false; hk[0] = hk[1] = 1; airW = crouchJ = 0; flinch.x = flinch.z = flinch.vx = flinch.vz = 0; broke = true; inert.reset(); if (ready) { mv.reset(); ct.reset(); fe.reset(); } place(); },
    /** 倒流时被领着走：这一帧走到 (x,z)，朝 (dx,dz) 跑。每帧都要叫，不叫就还给玩家 */
    carry(x: number, z: number, dx: number, dz: number) { rideO.tx = x; rideO.tz = z; rideO.x = dx; rideO.z = dz; ride = rideO; },
    /** 自检用 */
    debug: () => ({ /** 不经过状态机，直接把一帧姿势穿上模型（看动作包原样用） */ show(q: Float32Array, x: number, z: number, h: number, dt: number) { pos.set(x, 0, z); visY = 0; B.heading = h; B.grounded = true; clock += dt; const c = Math.cos(h), n = Math.sin(h), P = rig.P; rig.apply(q); qaxis(t, 40, 0, 1, 0, h); qmul(t, 44, t, 40, q, 3); for (let k = 0; k < 4; k++) rig.G[k] = rig.L[k] = t[44 + k]; P[0] = q[0] * c + q[2] * n; P[1] = q[1]; P[2] = -q[0] * n + q[2] * c; rig.fk(); rig.write(mats); slim(); cloth(dt); creases(); group.position.set(x, 0, z); }, mats: () => mats, skirt: () => skirt, visY: () => visY, group, rig, legs, gest, react, cam, heading: () => B.heading, phase: () => O.phase, vel, body: B, out: O, layers: () => ({ mv, ct, fe }), owned: () => owned }),
    init, update(c: Ctx) { step(c, c.time.rewinding ? c.time.realDt : Math.max(0, c.time.dt)); },
    stats: () => ({ speed: +gait.speed.toFixed(2), state: B.hovering ? 'hover' : B.grounded ? 'ground' : 'air', pose: gest.name, move: ready ? mv.stats() : '', spell: ready ? ct.stats() : '', feel: ready ? fe.stats() : '', cam: +cam.dist.toFixed(2), hem: +(skirt?.jitter ?? 0).toFixed(3), ms: `移动${tm.move.toFixed(2)} 动作${tm.pose.toFixed(2)} 布${tm.cloth.toFixed(2)} 镜头${tm.cam.toFixed(2)}` }),
  };
  return api;
}
