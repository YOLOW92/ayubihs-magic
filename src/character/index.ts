// 角色：读模型和动作，移动、混合、施法手势、对爆炸和风的反应、雨衣下摆、镜头和准星。模型和动作由 assets-src/character 生成。
// 分工：legs.ts 双脚贴地，gesture.ts 手势关键帧，react.ts 气浪和风，skirt.ts 下摆，camera.ts 镜头，look.ts 材质。
import * as THREE from 'three';
import type { Ctx, Hit, Player, V3 } from '../core/contracts';
import { BI, Inert, SLOT, Tape, loadPack, type Body, type Cast, type Feel, type Kit, type Move, type Out, type PackJson, type Sense } from './act';
import { CameraRig } from './camera';
import { createCast } from './cast';
import { createFeel } from './feel';
import { createMove } from './move';
import { GN, Gestures, type PoseName } from './gesture';
import { Legs, type Ground, type LegEnv } from './legs';
import { CU, Contact, coatMaterial, gearMaterial, skinMaterial } from './look';
import { clamp, damp, noise1, qarc, qaxis, qmul, qnlerp, qrot, smooth, wrap, type F32 } from './qmath';
import { React, side } from './react';
import { Rig, newPose, putMat, type ClipsJson, type ModelJson, type Pose } from './rig';
import { Skirt } from './skirt';

const T: Record<string, [new (b: ArrayBuffer, o: number, n: number) => ArrayLike<number>, number]> = { f4: [Float32Array, 4], i2: [Int16Array, 2], u2: [Uint16Array, 2], u1: [Uint8Array, 1], u4: [Uint32Array, 4] };
/** Player 之外的可选扩展。slam：掌心拍到地面那一刻起的秒数，没拍到是 -1（空中施放要等落地） */
export interface Gait { speed: number; grounded: boolean; hover: boolean; energy: number; slam: number }
/** 出生点：斑马线正中，背后和两侧 4 米内没有车（原来的 (0,0,40) 紧贴一辆公交，开场镜头被挤到车窗上） */
const SPAWN: V3 = [0, 0, 0];
type P2 = Player & { gait: Gait; warp(p: V3, yaw?: number, pitch?: number): void };

export function create(ctx: Ctx): P2 {
  const pos = new THREE.Vector3(...SPAWN), vel = new THREE.Vector3(), group = new THREE.Group(), gest = new Gestures(), cam = new CameraRig(ctx), contact = new Contact(), react = new React(ctx, pos), D = () => ctx.destruction;
  let rig: Rig, legs: Legs, skirt: Skirt, skel: THREE.Skeleton, mats: F32, ready = false, iHood = 0, iYoke = 0, hoodPv: number[] = [], yokePv: number[] = [];
  const A = newPose(), B = newPose(), C = newPose(), idle0 = newPose(), fall = newPose(), t = new Float32Array(64), tw = new Float32Array(24), v3 = new THREE.Vector3(), dl = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
  // 移动
  let grounded = true, airT = 0, landT = 9, landV = 0, hovering = false, energy = 1, launchT = -1, visY = 0, clock = 0, stagT = 0, slamT = -1;
  // 姿势
  let heading = Math.PI, hv = 0, phase = 0, idleT = 0, airW = 0, jumpPh = 0, back = false, aimW = 0, leanF = 0, leanS = 0, hoverW = 0, crouchJ = 0, warp = 0, pvx = 0, pvz = 0, slow = 0, headYaw = 0, headPitch = 0, turnSide = 0, wasRewind = false, duck = 0, duckV = 0, duckS = 0, guardA = 0, lastFoot = 0, moved = 0;
  const flinch = { x: 0, z: 0, vx: 0, vz: 0 }, hoodS = { x: 0, z: 0, vx: 0, vz: 0, px: 0, py: 0, pz: 0, ux: 0, uz: 0, uy: 0 }, yokeS = { o: 0, s: 0, vo: 0, vs: 0 }, con = new Float32Array(4);
  const tm = { move: 0, pose: 0, cloth: 0, cam: 0 }, gait: Gait = { speed: 0, grounded: true, hover: false, energy: 1, slam: -1 };
  // 新动作层（docs/HERO.md）：网址 ?hero=move,cast,feel,tape 或 all 逐个打开，没开的那几层照旧走老代码
  const HERO = (ctx.params.get('hero') ?? '').split(','), use = (k: string) => HERO.includes(k) || HERO.includes('all'); let mv: Move | null = null, ct: Cast | null = null, fe: Feel | null = null, layered = false, owned = false, back0 = false, tape: Tape | null = null, broke = true, was: V3 = [0, 0, 0]; const inert = new Inert(), layers: (Move | Cast | Feel)[] = [];
  const mvP: V3 = [0, 0, 0], mvD: V3 = [0, 0, 0], wind = { x: 1.0, y: 0, z: .45 };

  async function init() {
    const u = new URL('assets/character/', document.baseURI).href, get = (f: string) => fetch(u + f); const L = new THREE.TextureLoader(), tex = (f: string, srgb = false) => L.loadAsync(u + f).then(x => { x.flipY = false; x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; x.anisotropy = 8; x.needsUpdate = true; return x; });
    const [mj, mb, cj, cb, nrm, orm, fold, skin] = await Promise.all([get('model.json').then(r => r.json() as Promise<ModelJson>), get('model.bin').then(r => r.arrayBuffer()), get('clips.json').then(r => r.json() as Promise<ClipsJson>), get('clips.bin').then(r => r.arrayBuffer()), tex('coat_n.webp'), tex('coat_orm.webp'), tex('coat_f.webp'), tex('skin.webp', true)]);
    rig = new Rig(mj, cj, cb); iHood = rig.nB; iYoke = iHood + 1; skirt = new Skirt(mj, rig, iHood + 2); hoodPv = mj.hoodPivot; yokePv = mj.yokePivot;
    skel = new THREE.Skeleton(mj.bones.map(() => new THREE.Bone())); skel.computeBoneTexture(); mats = skel.boneMatrices as Float32Array; skel.update = () => { skel.boneTexture!.needsUpdate = true; };
    const M: Record<string, THREE.Material> = { coat: coatMaterial(nrm, orm, fold, ctx.quality?.level === 'low'), gear: gearMaterial(), skin: skinMaterial(skin) }, I = new THREE.Matrix4();
    for (const [k, m] of Object.entries(mj.meshes)) {
      const g = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(m.attr)) { const [K] = T[a.type], arr = new K(mb, a.off, a.n) as never, at = new THREE.BufferAttribute(arr, a.size, a.norm); if (n === 'index') g.setIndex(at); else g.setAttribute(n === 'color' ? 'gcol' : n, at); }
      const o = new THREE.SkinnedMesh(g, M[k]); o.bindMode = THREE.DetachedBindMode; o.bind(skel, I); o.frustumCulled = false; o.castShadow = o.receiveShadow = true; o.userData.reflect = true; o.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.5); o.name = 'char_' + k; group.add(o);
      if (k === 'gear') { const at = g.attributes; legs = new Legs(rig, at.position.array, at.skinIndex.array, at.skinWeight.array, at.position.count); }
    }
    ['L', 'R'].forEach((s, h) => FN.forEach((f, i) => { for (let j = 1; j < 4; j++) fid[h * 15 + i * 3 + j - 1] = rig.id[f + j + s]; for (let j = 0; j < 3; j++) { const c = rig.id[f + Math.min(j + 2, 3) + s] * 3, x = rig.off[c], z = rig.off[c + 2], l = Math.hypot(x, z) || 1, g = x > 0 ? 1 : -1, o = (h * 15 + i * 3 + j) * 3; fax[o] = -z / l * g; fax[o + 2] = x / l * g; } /* 每节手指绕垂直于自己的轴弯，不往旁边歪 */ }));
    group.name = 'player'; ctx.render.scene.add(group, contact.mesh); rig.sample(rig.clips.idle, 0, idle0); if (use('tape')) tape = new Tape(TL + SLOT * 3 + 12, TL);
    { const kit: Kit = { ctx, rig, cut: h => inert.cut(h) }, ask: Record<string, () => Move | Cast | Feel | null> = { move: () => mv = createMove(kit), cast: () => ct = createCast(kit), feel: () => fe = createFeel(kit) }; for (const k of ['move', 'cast', 'feel']) if (use(k)) { const j = await get(k + '.json').then(r => r.ok === false ? null : r.json() as Promise<PackJson>, () => null).catch(() => null); if (j) loadPack(rig, j, await get(k + '.bin').then(r => r.arrayBuffer())); const l = ask[k](); if (l) layers.push(l); } layered = layers.length > 0; S.rig = rig; }
    fall.set(idle0); for (const [i, a] of [[10, -.34], [11, .50], [12, .30], [18, -.12], [19, .34], [20, .38]] as const) rx(fall, i, a); fall[1] = .93; fall[0] = fall[2] = 0; place(); ready = true;
  }
  /** 姿势里某根骨绕自己父骨的 X 轴转：大腿负 = 抬，小腿正 = 屈膝，脚正 = 绷脚尖 */
  const rx = (p: Pose, i: number, a: number) => { qaxis(t, 60, 1, 0, 0, a); qmul(t, 56, t, 60, p, 3 + i * 4); for (let z = 0; z < 4; z++) p[3 + i * 4 + z] = t[56 + z]; };
  function place() { legs?.reset(); skirt?.reset(); visY = pos.y; vel.set(0, 0, 0); }

  // ---------------------------------------------------------------- 移动
  function move(dt: number, input: boolean) {
    const i = ctx.input, me = api, f = input ? (i.down('KeyW') ? 1 : 0) - (i.down('KeyS') ? 1 : 0) : 0, r = input ? (i.down('KeyD') ? 1 : 0) - (i.down('KeyA') ? 1 : 0) : 0, any = f !== 0 || r !== 0, run = any && (i.down('ShiftLeft') || i.down('ShiftRight')), busy = gest.name !== 'hover' && gest.active > .35;
    const l = Math.hypot(f, r) || 1, sy = Math.sin(me.yaw), cy = Math.cos(me.yaw), dx = (-sy * f + cy * r) / l, dz = (-cy * f - sy * r) / l; let max = any ? (run ? (busy ? 3.3 : 5.6) : busy ? 1.65 : 2.0) : 0; if ((gest.plant && grounded) || (landT < .35 && landV > 8)) max = 0; if (stagT > 0) { max *= .3; stagT -= dt; }
    const tx = dx * max, tz = dz * max; let ex = tx - vel.x, ez = tz - vel.z; const sp = Math.hypot(vel.x, vel.z); let acc = grounded ? (any ? (sp > 2 ? 6.5 : 8) : 9.5) : any ? 5 : .6; if (stagT > 0) acc = grounded ? 5 : 1; else if (hovering) { acc = 9; const hx = dx * (any ? 7 : 0), hz = dz * (any ? 7 : 0); ex = hx - vel.x; ez = hz - vel.z; } const e2 = Math.hypot(ex, ez) || 1, dv = Math.min(e2, acc * dt); vel.x += ex / e2 * dv; vel.z += ez / e2 * dv;
    // 跳：从正在蹬地的那只脚起跳
    if (input && i.pressed('Space') && grounded && !gest.plant) { vel.y = 4.9; grounded = false; airT = 0; landT = 9; launchT = -1; }
    // E：借魔法托起来。地面按下先沉一下再腾空，空中按住是缓降；体力约 3 秒，落地恢复
    const e = input && i.down('KeyE') && !gest.wait; if (input && i.pressed('KeyE') && grounded && energy > .3 && !gest.plant) launchT = 0; if (launchT >= 0) { launchT += dt; if (launchT > .17) { launchT = -1; grounded = false; airT = 0; vel.y = Math.max(vel.y, 7.5); splash(1); } }
    hovering = e && !grounded; if (hovering) { const up = energy > 0, want = up ? 9.5 : -1.9; vel.y += clamp(want - vel.y, -30 * dt, (up ? 17 : 34) * dt); energy = Math.max(0, energy - dt / 3); } else if (!grounded) { vel.y -= (gest.wait ? 46 : vel.y < 0 ? 15.5 : 13) * dt; vel.y = Math.max(vel.y, -28); } if (grounded) energy = Math.min(1, energy + dt / 1.2);
    // 摔得太快时落地前自动托一下
    if (!grounded && !hovering && !gest.wait && vel.y < -9) { const h = D().raycast(v3.copy(pos).setY(pos.y + .3), down, 6); if (h && h.distance < 4.5) vel.y = damp(vel.y, -6.5, 9, dt); }
    if (grounded) vel.y = Math.min(vel.y, 0) - 2; const y0 = pos.y, vy = vel.y; dl.set(vel.x * dt, vel.y * dt, vel.z * dt); const px = pos.x, pz = pos.z, res = D().moveCapsule(pos, dl, .30, 1.70); const was = grounded; grounded = res.grounded && vel.y <= .5;
    // 走下台阶时贴住地，不当成腾空
    if (was && !grounded && vel.y <= 0) { const h = D().raycast(v3.copy(pos).setY(pos.y + .3), down, .75); if (h && h.normal.y > .5) { pos.y = h.point.y; grounded = true; } }
    if (grounded) { if (!was) { landT = 0; landV = -vy; if (landV > 3) { step1(pos.x, pos.z, Math.min(1.4, landV / 7)); if (landV > 7) splash(landV / 14); cam.punch(-Math.min(.9, landV * .05)); } if (gest.wait) { gest.wait = false; landV = 0; } } vel.y = 0; airT = 0; } else { if (was) jumpPh = lastFoot ? .90 : .40; airT += dt; if (vel.y > 0 && pos.y - y0 < vy * dt * .2) vel.y = 0; }
    if (dt > 0) { const ax = (pos.x - px) / dt, az = (pos.z - pz) / dt, a = Math.hypot(ax, az), b = Math.hypot(vel.x, vel.z); if (b > .3 && a < b * .6) { vel.x = damp(vel.x, ax, 12, dt); vel.z = damp(vel.z, az, 12, dt); } } if (pos.y < -30) { pos.set(...SPAWN); place(); }
  }
  /** 老变量 ↔ 新的 Body：move 或 feel 层开着时以 Body 为准 */
  const TL = 107, S: Sense = { now: 0, clock: 0, rig: null as never, idle: idle0, wx: 0, wz: 0, run: false, crouch: false, jump: false, hoverKey: false, yaw: 0, pitch: 0, busy: 0, plant: false, gest, react, low: false, ground: (x, z, o) => ground(x, z, o), ray(x, y, z, dx, dy, dz, max) { const h = D().raycast(v3.set(x, y, z), rayD.set(dx, dy, dz), max); if (!h) return -1; S.rayN[0] = h.normal.x; S.rayN[1] = h.normal.y; S.rayN[2] = h.normal.z; S.rayMat = h.mat; return h.distance; }, rayN: new Float32Array(3), rayMat: '', step: (x, z, g) => step1(x, z, g), splash: k => splash(k), punch: k => cam.punch(k) }, rayD = new THREE.Vector3();
  const B_: Body = { pos, vel, visY: 0, heading, grounded: true, airT: 0, landT: 9, landV: 0, hovering: false, energy: 1, launch: -1, lastFoot: 0 }, O: Out = { p: C, foot: 0, con, phase: 0, warp: 1, resid: 0, plant: new Float32Array(2), lean: 0, side: 0, twist: 0, drop: 0, tf: 0, ts: 0, lookYaw: 0, lookPitch: 0, lookW: 0, x: new Float32Array(GN), handFree: 0 };
  function sense(input: boolean) { const i = ctx.input, f = input ? (i.down('KeyW') ? 1 : 0) - (i.down('KeyS') ? 1 : 0) : 0, r = input ? (i.down('KeyD') ? 1 : 0) - (i.down('KeyA') ? 1 : 0) : 0, l = Math.hypot(f, r) || 1, sy = Math.sin(api.yaw), cy = Math.cos(api.yaw); S.now = ctx.time.now; S.clock = clock; S.wx = (-sy * f + cy * r) / l; S.wz = (-cy * f - sy * r) / l; S.run = input && (i.down('ShiftLeft') || i.down('ShiftRight')); S.crouch = input && (i.down('ControlLeft') || i.down('KeyC')); S.jump = input && i.pressed('Space'); S.hoverKey = input && i.down('KeyE'); S.yaw = api.yaw; S.pitch = api.pitch; S.busy = gest.name === 'hover' ? 0 : gest.active; S.plant = gest.plant; S.low = ctx.quality?.level === 'low'; }
  const toBody = () => { B_.visY = visY; B_.heading = heading; B_.grounded = grounded; B_.airT = airT; B_.landT = landT; B_.landV = landV; B_.hovering = hovering; B_.energy = energy; B_.launch = launchT; B_.lastFoot = lastFoot; }, fromBody = () => { heading = B_.heading; grounded = B_.grounded; airT = B_.airT; landT = B_.landT; landV = B_.landV; hovering = B_.hovering; energy = B_.energy; launchT = B_.launch; lastFoot = B_.lastFoot; };
  function drive(dt: number, input: boolean) { if (!layered) { move(dt, input); return; } sense(input); toBody(); owned = !!fe?.owns(dt, S, B_); if (owned) fromBody(); else if (mv) { mv.drive(dt, S, B_); fromBody(); } else { fromBody(); move(dt, input); } }
  const step1 = (x: number, z: number, g: number) => { if (!ctx.time.rewinding) ctx.audio?.play('step_wet', { pos: [x, pos.y + .05, z], gain: g, rate: .94 + .12 * Math.abs(noise1(clock * 3, 5)) }); };
  const splash = (k: number) => { if (!ctx.time.rewinding) ctx.fx?.spawn('waterSplash', { pos: [pos.x, pos.y + .03, pos.z], radius: .9 * k + .3, intensity: .5 * k, duration: .8, seed: (clock * 997) % 1000 | 0 }); };
  /** 气浪到了：近处护头、被推着退一两步；远一点只侧身低头 */
  function hit(k: number, near: boolean, x: number, z: number) {
    flinch.vx += x * k * (near ? 5.5 : 2.6); flinch.vz += z * k * (near ? 5.5 : 2.6); duckV += k * (near ? 3 : 4.2); const rel = side(-x, -z, heading); duckS = rel > 0 ? -1 : 1; if (!near) return;
    const v = 1.5 + 1.7 * k; if (grounded && !gest.plant) { vel.x += x * v; vel.z += z * v; const m = Math.hypot(vel.x, vel.z); if (m > 5.6) { vel.x *= 5.6 / m; vel.z *= 5.6 / m; } stagT = .55; } else if (!grounded) { vel.x += x * v; vel.z += z * v; }
    if (gest.name === 'idle' || gest.name === 'hover' || (gest.name === 'cast' && gest.age > .3)) { gest.set('guard', k); guardA = clamp(rel, -1.25, 1.25); }
  }

  // ---------------------------------------------------------------- 动作
  const GA: [string, number][] = [['idle', 0], ['walk', 1.45], ['brisk', 2.0], ['jog', 3.07], ['run', 4.04], ['sprint', 5.6]];
  function loco(o: Pose, sp: number, dt: number, dir: number) {
    const c = rig.clips; idleT += dt; let k = 0; while (k < GA.length - 2 && sp > GA[k + 1][1]) k++; const a = GA[k], b = GA[k + 1], w = clamp((sp - a[1]) / (b[1] - a[1]), 0, 1), sl = (n: string) => c[n].speed * c[n].dur;
    const stride = k === 0 ? sl('walk') * (.55 + .45 * w) : sl(a[0]) + (sl(b[0]) - sl(a[0])) * w; warp = k === 0 ? .55 + .45 * w : 1; phase += dir * sp / stride * dt; phase -= Math.floor(phase);
    const ca = c[k ? a[0] : 'walk'].con, cb = c[b[0]].con; for (let i = 0; i < 4; i++) { const d = cb[i] - ca[i]; con[i] = ca[i] + (i & 1 ? d : d - Math.round(d)) * w; }
    const at = (n: string, p: Pose) => n === 'idle' ? rig.sample(c.idle, idleT / c.idle.dur * c.idle.n, p) : rig.sample(c[n], phase * c[n].n, p); at(a[0], A); at(b[0], B); rig.mix(o, A, B, k === 0 ? smooth(0, 1, w) : w);
  }
  const SP = ['spine1', 'spine2', 'chest'], SK = [.3, .33, .37], NK = ['neck', 'head'], LAND = 27;
  function add(b: string, x: number, y: number, z: number, rad: number) { if (Math.abs(rad) < 1e-5) return; qaxis(t, 40, x, y, z, rad); rig.pre(rig.id[b], t, 40); }
  const FN = ['thumb', 'index', 'middle', 'ring', 'pinky'], fid = new Int16Array(30), last = new Float32Array(6).fill(-9), fax = new Float32Array(90);
  /** 握拳时拇指横压在食指中指外侧：右手第一节的四元数，二三节的屈角。由 check.ts 的 thumb 求出来 */
  const THUMB = [-.0581, -.4693, .1779, .863, .268, 1.12];
  /** 手指：th 拇指、cu 四指弯曲、sp 张开，都是 0..1；h 0 左 1 右。握紧时四指并拢，拇指横压在食指中指外侧 */
  function fingers(h: number, th: number, cu: number, sp: number) {
    const q = h * 3; if (Math.abs(last[q] - th) + Math.abs(last[q + 1] - cu) + Math.abs(last[q + 2] - sp) < .002) return; last[q] = th; last[q + 1] = cu; last[q + 2] = sp; const k = h ? -1 : 1, L = rig.L, tk = smooth(.55, 1, th);
    for (let f = 0; f < 5; f++) for (let j = 1; j < 4; j++) {
      const i = fid[h * 15 + f * 3 + j - 1] * 4;
      if (f === 0) { if (j === 1) { qaxis(t, 40, 0, 0, 1, -k * (.10 + th * .50)); qaxis(t, 44, 0, 1, 0, k * (.10 + th * .55 - sp * .15)); qmul(t, 48, t, 44, t, 40); if (tk > 0) { t[56] = THUMB[0]; t[57] = -k * THUMB[1]; t[58] = -k * THUMB[2]; t[59] = THUMB[3]; qnlerp(t, 48, t, 48, t, 56, tk); } } else { const a = .10 + th * (j === 2 ? .72 : .95); qaxis(t, 48, .25, .97, 0, k * (a + (THUMB[j + 2] - a) * tk)); } }
      else { const c = clamp(cu + (f - 2.5) * .05 * (1 - cu), 0, 1) * (f === 4 ? .84 : f === 3 ? .95 : 1), ang = j === 1 ? c * 1.42 : j === 2 ? c * 1.72 : c * .72; { const q = (h * 15 + f * 3 + j - 1) * 3; qaxis(t, 40, fax[q], fax[q + 1], fax[q + 2], -k * ang); } if (j === 1) { qaxis(t, 44, 0, 1, 0, k * (2.5 - f) * .12 * sp * (1 - cu)); qmul(t, 48, t, 44, t, 40); qaxis(t, 44, 1, 0, 0, cu * cu * (f === 1 ? .20 : f === 2 ? .02 : f === 3 ? -.16 : -.34)); qmul(t, 56, t, 44, t, 48); for (let z = 0; z < 4; z++) t[48 + z] = t[56 + z]; } else for (let z = 0; z < 4; z++) t[48 + z] = t[40 + z]; }
      for (let z = 0; z < 4; z++) L[i + z] = t[48 + z];
    }
  }
  function pose(dt: number) {
    const G = ct ? O.x : gest.x, sp = Math.hypot(vel.x, vel.z), P = rig.P, ha = api.yaw + Math.PI; slow = damp(slow, grounded ? sp : slow * .98, 14, dt); const mh = sp > .25 ? Math.atan2(vel.x, vel.z) : heading;
    // 朝向：平时身体朝移动方向；施法时上身朝准星，腿朝移动方向的折中，倒退就倒着放步子；被气浪推着走时身体不转
    const cast = gest.name === 'hover' || gest.name === 'guard' ? 0 : clamp(Math.max(G[9], G[19]) * 1.4, 0, 1) * (gest.name === 'idle' && gest.age > .1 ? .6 : 1); aimW = damp(aimW, cast > .3 ? 1 : 0, cast > .3 ? 14 : 5, dt); let tgt = heading, resid = 0, rate = 0; const stag = stagT > 0;
    if (sp > .25 && grounded) { if (aimW > .35 || stag) { const h0 = stag ? heading : ha, rel = wrap(mh - h0); if (Math.abs(rel) > 1.85) back = true; else if (Math.abs(rel) < 1.45) back = false; const rr = back ? wrap(rel + Math.PI) : rel; tgt = stag ? heading : ha + rr * .55; resid = stag ? rr * .8 : rr * .45; } else { back = false; tgt = mh; } rate = stag ? 0 : 11; } else if (hovering || !grounded) { tgt = hovering && sp > 1.5 ? mh : gest.wait ? ha : heading; rate = gest.wait ? 9 : 3; back = false; } else { back = false; const off = wrap(ha - heading); if (aimW > .3 && Math.abs(off) > (turnSide ? .25 : .75)) { turnSide = 1; tgt = ha - Math.sign(off) * .2; rate = 7; } else turnSide = 0; }
    { const e = wrap(tgt - heading), w = rate; hv += (e * w * w - 2 * w * hv) * Math.min(dt, .04); if (rate === 0) hv = damp(hv, 0, 14, dt); hv = clamp(hv, -11, 11); heading = wrap(heading + hv * dt); } const sh = Math.sin(heading), ch = Math.cos(heading);
    if (!mv) { // 走跑混合；空中：上升是一膝提起的跨步，下落双腿前伸准备着地
    loco(C, slow, dt, back ? -1 : 1); airW = damp(airW, grounded ? 0 : 1, grounded ? 16 : 13, dt); landT += dt; hoverW = damp(hoverW, hovering ? 1 : 0, hovering ? 6 : 4, dt); const up = smooth(-2.4, 3.2, vel.y);
    if (airW > .01) { const c = rig.clips.sprint; rig.sample(c, jumpPh * c.n, A); rig.mix(A, idle0, A, .62 + .38 * clamp(slow / 3.5, 0, 1)); rig.mix(A, fall, A, up); if (hoverW > .01) rig.mix(A, A, idle0, hoverW); A[0] = A[2] = 0; A[1] = .93; rig.mix(C, C, A, airW); }
    const lw = landT < .62 ? (1 - smooth(.28, .62, landT)) * clamp((landV - 2.2) / 5, 0, 1) * (sp > 1 ? .55 : 1) : 0; if (lw > .01) { rig.sample(rig.clips.jump, LAND + landT * 27, A); A[0] = A[2] = 0; rig.mix(C, C, A, lw); } }
    // 头颈前倾太多的动捕，拉回到站立的角度
    if (!mv) { qnlerp(C, 3 + 4 * 4, C, 3 + 4 * 4, idle0, 3 + 4 * 4, .55); qnlerp(C, 3 + 5 * 4, C, 3 + 5 * 4, idle0, 3 + 5 * 4, .7); } if (layered) relay(dt, stag); else if (tape) inert.apply(C, dt); rig.apply(C); { const r = smooth(2.3, 4.2, slow) * .42 + airW * .1, a = 1 - clamp(G[9], 0, 1), b = 1 - clamp(G[19], 0, 1); fingers(1, G[24] + r * a * .8, G[25] + r * a, G[26]); fingers(0, G[27] + r * b * .8, G[28] + r * b, G[29]); }
    // 惯性：起步前倾、转弯侧倾；气浪把上身推开，再慢慢回来
    const ax = dt > 0 && !stag ? (vel.x - pvx) / dt : 0, az = dt > 0 && !stag ? (vel.z - pvz) / dt : 0; pvx = vel.x; pvz = vel.z; leanF = damp(leanF, grounded ? clamp((ax * sh + az * ch) * .014, -.12, .13) : 0, 7, dt); leanS = damp(leanS, grounded ? clamp((ax * ch - az * sh) * .011, -.12, .12) : 0, 7, dt);
    react.gust(pos.x, pos.y + 1.2, pos.z, t); const gx = t[0] * .62, gz = t[2] * .62; for (let k = 0; k < 2; k++) { const h = dt / 2; flinch.vx += (gx - flinch.x * 58 - flinch.vx * 8.5) * h; flinch.vz += (gz - flinch.z * 58 - flinch.vz * 8.5) * h; flinch.x += flinch.vx * h; flinch.z += flinch.vz * h; duckV += (-duck * 70 - duckV * 13) * h; duck += duckV * h; } const fl = clamp(flinch.x * sh + flinch.z * ch, -.5, .5), fs = clamp(flinch.x * ch - flinch.z * sh, -.5, .5), dk = clamp(duck, 0, .5);
    crouchJ = damp(crouchJ, launchT >= 0 ? .24 : 0, launchT >= 0 ? 20 : 10, dt); gest.mix = damp(gest.mix, 1 - smooth(-.5, 5, vel.y), 5, dt);
    // 上身扭向准星
    const gd = gest.name === 'guard' ? guardA * .45 : 0, twist = clamp(wrap(ha - heading), -1.25, 1.25) * aimW + (gest.name === 'hover' ? 0 : G[20] * Math.max(G[9], .2)) + gd * G[9] + dk * .8 * duckS + O.twist, lean = G[21] + (mv ? 0 : leanF + crouchJ * 1.2) + fl * .75 + dk * .35 + O.lean, sd = ((mv ? 0 : leanS) + fs) * -.8 + G[34] - O.side; for (let i = 0; i < 3; i++) { const b = SP[i], k = SK[i]; add(b, 0, 1, 0, twist * k); add(b, 1, 0, 0, lean * k); add(b, 0, 0, 1, sd * k); }
    // 手臂离雨衣远一点；手举过肩时肩胛一起上提
    const abd = .05 * (1 - smooth(2.4, 4, slow)) + .035 + airW * .09 * (1 - hoverW); add('uparmL', 0, 0, 1, abd); add('uparmR', 0, 0, 1, -abd); add('clavL', 0, 0, 1, smooth(.05, .5, G[11]) * .40 * G[19]); add('clavR', 0, 0, 1, -smooth(.05, .5, G[1]) * .40 * G[9]);
    if (hoverW > .01 && !mv) { const w = hoverW, m = gest.mix, b = Math.sin(clock * 1.5) * .05; add('thighR', 1, 0, 0, (-.80 + .36 * m + b) * w); add('calfR', 1, 0, 0, (1.18 - .36 * m - b) * w); add('thighL', 1, 0, 0, (.20 - .36 * m - b * .5) * w); add('calfL', 1, 0, 0, (.30 + .10 * m) * w); add('footL', 1, 0, 0, (.62 - .2 * m) * w); add('footR', 1, 0, 0, (.50 - .2 * m) * w); }
    // 头看向准星方向，超过脖子能转的角度就放弃
    const hy = wrap(ha - heading - twist), okY = Math.abs(hy) < 1.9 ? 1 : 0; const lkY = clamp(wrap(O.lookYaw - heading - twist), -1.15, 1.15); headYaw = damp(headYaw, clamp(hy, -1.05, 1.05) * okY * (hovering ? .5 : 1) * (1 - O.lookW) + lkY * O.lookW, 6, dt); headPitch = damp(headPitch, ((clamp(-api.pitch, -.55, .5) * .8 - .10) * okY) * (1 - O.lookW) - O.lookPitch * O.lookW + G[23] + dk * .7, 9, dt); for (let i = 0; i < 2; i++) { const b = NK[i], k = i ? .55 : .45; add(b, 1, 0, 0, headPitch * k - lean * k * .6); add(b, 0, 1, 0, headYaw * k); }
    // 根：朝向 × 动捕的胯，再加前倾（手势、浮空、水平飞行）
    qaxis(t, 40, 0, 1, 0, heading); qmul(t, 44, t, 40, C, 3); { const m = gest.mix, tf = G[33] + O.tf + (mv ? 0 : hoverW * (.20 * (1 - m) - .07 * m) + clamp((vel.x * sh + vel.z * ch) * .034, -.2, .26) * hoverW), ts = O.ts + (mv ? 0 : clamp((vel.x * ch - vel.z * sh) * .034, -.24, .24) * hoverW); if (Math.abs(tf) + Math.abs(ts) > 1e-4) { qaxis(t, 48, ch, 0, -sh, tf); qmul(t, 52, t, 48, t, 44); qaxis(t, 48, sh, 0, ch, -ts); qmul(t, 44, t, 48, t, 52); } } for (let z = 0; z < 4; z++) rig.G[z] = rig.L[z] = t[44 + z];
    const cr = Math.max(-.02, G[22]) + (mv ? 0 : crouchJ) + dk * .16 + O.drop; P[0] = C[0] * ch + C[2] * sh; P[1] = C[1] + legs.pelvis - cr; P[2] = -C[0] * sh + C[2] * ch; const kn = G[32]; if (cr > .2 && kn < .5) { const k = (cr - .2) * .35 * (1 - kn * 2); P[0] -= sh * k; P[2] -= ch * k; } rig.fk();
    env.px = pos.x; env.py = visY; env.pz = pos.z; env.vx = vel.x; env.vz = vel.z; env.sp = sp; env.grounded = grounded; env.heading = heading; env.drop = cr; env.resid = resid; env.warp = warp; env.phase = phase; env.kneel = grounded ? kn : 0; if (layered) { env.mode = O.foot; env.plant = O.plant; if (mv) { env.resid = O.resid; env.warp = O.warp; env.phase = O.phase; } } legs.step(dt, env); if (grounded) lastFoot = legs.feet[0].cw > legs.feet[1].cw ? 0 : 1; arms(dt);
    slamT = gest.name === 'slam' && !gest.wait && gest.age > .29 ? gest.age - .29 : -1;
    // 接触阴影
    for (let i = 0; i < 2; i++) { const f = legs.feet[i], c = f.c * 3, gy = grounded ? f.gw : groundY(P[c] + pos.x, P[c + 2] + pos.z), hgt = Math.max(0, P[c + 1] + visY - gy - rig.ankle); qrot(t, 0, rig.G, f.c * 4, 0, 0, 1); contact.put(i, P[c] + pos.x + t[0] * .055, gy, P[c + 2] + pos.z + t[2] * .055, Math.atan2(t[0], t[2]), .30 + hgt * .8, .52 + hgt * .8, .80 * Math.exp(-hgt * 9)); }
    const gy = grounded ? pos.y : groundY(pos.x, pos.z), hg = Math.max(0, pos.y - gy); contact.put(2, pos.x + P[0], gy, pos.z + P[2], heading, 1.15 + kn * .3, 1.0 + kn * .5, (.42 + kn * .2) * Math.exp(-hg * 1.4));
  }
  /** 新动作层接力：move 写底，feel 垫，cast 盖，feel 再盖，最后过一遍惯性过渡 */
  function relay(dt: number, stag: boolean) {
    toBody(); O.p = C; O.lean = O.side = O.twist = O.drop = O.tf = O.ts = O.lookW = O.handFree = 0; O.plant[0] = O.plant[1] = 1; O.foot = 0; O.phase = phase; O.warp = warp; if (stag) O.foot = 0;
    if (mv && !owned) mv.pose(dt, S, B_, O); fe?.under(dt, S, B_, O); if (ct) ct.pose(dt, S, B_, O); fe?.over(dt, S, B_, O); heading = B_.heading; inert.apply(C, dt);
  }
  // ---------------------------------------------------------------- 倒流录带
  // 一格：位置 3、画面高度、朝向 sin cos、速度 3、胯 3、22 根骨 88、手指 6 = 107 个插值的数；后面是三层各 16 个状态，再加 着地 悬停 体力 起跳 落地秒 落地速度 腾空秒 哪只脚 步态相位 平滑速度 腾空权重 起跳相位
  const row = new Float32Array(TL + SLOT * 3 + 12), rowQ = row.subarray(12, 100);
  function record() { const r = row, L = rig.L; r[0] = pos.x; r[1] = pos.y; r[2] = pos.z; r[3] = visY; r[4] = Math.sin(heading); r[5] = Math.cos(heading); r[6] = vel.x; r[7] = vel.y; r[8] = vel.z; for (let k = 0; k < 3; k++) r[9 + k] = rig.P[k]; for (let i = 0; i < 22; i++) { const a = rig.core[i] * 4, o = 12 + i * 4; let s = 0; for (let k = 0; k < 4; k++) s += (i ? L[a + k] : rig.G[k]) * r[o + k]; s = s < 0 ? -1 : 1; for (let k = 0; k < 4; k++) r[o + k] = (i ? L[a + k] : rig.G[k]) * s; } for (let k = 0; k < 6; k++) r[100 + k] = last[k]; mv?.save(r, TL); ct?.save(r, TL + SLOT); fe?.save(r, TL + SLOT * 2); const f = TL + SLOT * 3; r[f] = +grounded; r[f + 1] = +hovering; r[f + 2] = energy; r[f + 3] = launchT; r[f + 4] = landT; r[f + 5] = landV; r[f + 6] = airT; r[f + 7] = lastFoot; r[f + 8] = phase; r[f + 9] = slow; r[f + 10] = airW; r[f + 11] = jumpPh; const cut = broke || Math.abs(pos.x - was[0]) + Math.abs(pos.y - was[1]) + Math.abs(pos.z - was[2]) > 3; broke = false; was[0] = pos.x; was[1] = pos.y; was[2] = pos.z; tape!.put(ctx.time.now, r, cut); }
  /** 倒带：身体照录带倒着走，双臂和躯干叠上“拧回时间”的手势。没录到、或玩家自己动了就返回 false，回到正常走法 */
  function replay(dt: number) {
    const r = row; if (!tape!.at(ctx.time.now, r)) return false; pos.set(r[0], r[1], r[2]); visY = r[3]; heading = Math.atan2(r[4], r[5]); vel.set(r[6], r[7], r[8]); const L = rig.L, G = rig.G; for (let k = 0; k < 3; k++) rig.P[k] = r[9 + k]; for (let i = 0; i < 22; i++) { const a = rig.core[i] * 4, o = 12 + i * 4, l = 1 / Math.hypot(r[o], r[o + 1], r[o + 2], r[o + 3]); for (let k = 0; k < 4; k++) L[a + k] = r[o + k] * l; } for (let k = 0; k < 4; k++) G[k] = L[k]; { const c = Math.cos(heading), n = Math.sin(heading); C[0] = r[9] * c - r[11] * n; C[1] = r[10]; C[2] = r[9] * n + r[11] * c; C.set(rowQ, 3); qaxis(t, 40, 0, 1, 0, -heading); qmul(t, 44, t, 40, L, 0); for (let k = 0; k < 4; k++) C[3 + k] = t[44 + k]; inert.see(C, dt); } grounded = r[TL + SLOT * 3] > .5;
    const g = gest.x, w = smooth(0, .25, gest.age); for (let i = 0; i < 3; i++) add(SP[i], 0, 1, 0, g[20] * SK[i] * w); headYaw = damp(headYaw, clamp(wrap(api.yaw + Math.PI - heading), -1.05, 1.05), 6, dt); add('head', 0, 1, 0, headYaw * .6 * w); rig.fk(); fingers(1, r[103] + (g[24] - r[103]) * w, r[104] + (g[25] - r[104]) * w, r[105] + (g[26] - r[105]) * w); fingers(0, r[100] + (g[27] - r[100]) * w, r[101] + (g[28] - r[101]) * w, r[102] + (g[29] - r[102]) * w); arms(dt); rig.fk(); moving(dt); return true;
  }
  /** 松开 R：从录带那一刻接着走 */
  function resume() { const r = row, f = TL + SLOT * 3; mv?.load(r, TL); ct?.load(r, TL + SLOT); fe?.load(r, TL + SLOT * 2); grounded = r[f] > .5; hovering = r[f + 1] > .5; energy = r[f + 2]; launchT = r[f + 3]; landT = r[f + 4]; landV = r[f + 5]; airT = r[f + 6]; lastFoot = r[f + 7]; phase = r[f + 8]; slow = r[f + 9]; airW = r[f + 10]; jumpPh = r[f + 11]; pvx = vel.x; pvz = vel.z; legs.reset(); inert.cut(.12); }
  const moving = (_dt: number) => { slamT = -1; for (let i = 0; i < 2; i++) { const c = legs.feet[i].c * 3, gy = groundY(rig.P[c] + pos.x, rig.P[c + 2] + pos.z), hgt = Math.max(0, rig.P[c + 1] + visY - gy - rig.ankle); contact.put(i, rig.P[c] + pos.x, gy, rig.P[c + 2] + pos.z, heading, .30 + hgt * .8, .52 + hgt * .8, .80 * Math.exp(-hgt * 9)); } const gy = groundY(pos.x, pos.z); contact.put(2, pos.x + rig.P[0], gy, pos.z + rig.P[2], heading, 1.15, 1.0, .42 * Math.exp(-Math.max(0, pos.y - gy) * 1.4)); };
  // 地面：位置没怎么变就用上次的射线结果，每 8 步重查一次
  const gc = Array.from({ length: 4 }, () => ({ x: 1e9, z: 0, py: 0, n: 0, y: 0, sx: 0, sz: 0 })); let gi = 0;
  function ground(x: number, z: number, o: Ground) {
    for (const q of gc) if (Math.abs(q.x - x) + Math.abs(q.z - z) < .004 && Math.abs(q.py - pos.y) < .01 && q.n++ < 12) { o.y = q.y; o.sx = q.sx; o.sz = q.sz; return; } const c = gc[gi = (gi + 1) % 4];
    const h = D().raycast(v3.set(x, pos.y + .55, z), down, 1.3); if (h && h.normal.y > .35) { o.y = h.point.y; o.sx = -h.normal.x / h.normal.y; o.sz = -h.normal.z / h.normal.y; } else { o.y = clamp(D().groundHeight(x, z), pos.y - .5, pos.y + .4); o.sx = o.sz = 0; } c.x = x; c.z = z; c.py = pos.y; c.n = 0; c.y = o.y; c.sx = o.sx; c.sz = o.sz;
  }
  const gtmp: Ground = { y: 0, sx: 0, sz: 0 }, groundY = (x: number, z: number) => { ground(x, z, gtmp); return gtmp.y; };
  const env: LegEnv = { px: 0, py: 0, pz: 0, vx: 0, vz: 0, sp: 0, grounded: true, heading: 0, drop: 0, resid: 0, warp: 1, phase: 0, con, kneel: 0, ground, step: step1 };
  function arms(dt: number) {
    const G = ct ? O.x : gest.x, P = rig.P; if (G[9] < .01 && G[19] < .01) return; const free = ct ? O.handFree > .5 : gest.name === 'hover' || gest.name === 'guard' || (gest.name === 'idle' && (hoverW > .2 || aimW < .3)); armFree = damp(armFree, free ? 1 : 0, 14, dt);
    const a = api.yaw + wrap(heading + Math.PI + (gest.name === 'guard' ? guardA : 0) - api.yaw) * armFree, sy = Math.sin(a), cy = Math.cos(a), pt = api.pitch * G[30] * .85, cp = Math.cos(pt), sp = Math.sin(pt), uL = rig.id.uparmL * 3, uR = rig.id.uparmR * 3;
    const ox = (P[uL] + P[uR]) / 2, oy = (P[uL + 1] + P[uR + 1]) / 2 + .015, oz = (P[uL + 2] + P[uR + 2]) / 2, V = (i: number, o: number, tilt: boolean) => { const r = G[i], u0 = G[i + 1], f0 = G[i + 2], u = tilt ? u0 * cp + f0 * sp : u0, f = tilt ? f0 * cp - u0 * sp : f0; tw[o] = cy * r - sy * f; tw[o + 1] = u; tw[o + 2] = -sy * r - cy * f; };
    for (let s = 0; s < 2; s++) { const i = s * 10, w = G[i + 9]; if (w < .01) continue; V(i, 0, true); V(i + 3, 3, true); V(i + 6, 6, true); tw[0] += ox; tw[1] += oy; tw[2] += oz; if (s === 0 && G[31] > .01) { const g = groundY(pos.x + tw[0], pos.z + tw[2]) - visY + .048; tw[1] = Math.max(g, tw[1] + (g - tw[1]) * G[31]); }
      // 肘朝外下；手举过肩时肘朝外
      const k = s === 0 ? 1 : -1, hi = smooth(.15, .5, G[i + 1]), ot = .75 + hi * .5 - .45 * smooth(-.1, -.35, G[i + 1]); tw[9] = cy * ot * k + sy * .35; tw[10] = -.85 + hi * .75; tw[11] = -sy * ot * k + cy * .35; rig.arm(rig.id[s === 0 ? 'uparmR' : 'uparmL'], s === 0 ? -1 : 1, tw, 0, tw, 9, tw, 3, tw, 6, smooth(0, 1, w)); }
  }
  let armFree = 0;
  // ---------------------------------------------------------------- 帽子、挡雨片、下摆
  function cloth(dt: number) {
    skirt.step(dt, pos.x, visY, pos.z, wind, heading, react.gust, grounded ? 0 : vel.y, Math.max(0, (ct ? O.x : gest.x)[32])); const qd = tw, H = hoodS, Y = yokeS, ch = Math.cos(heading), sh = Math.sin(heading); rig.delta(rig.id.chest, qd, 0); rig.delta(rig.id.head, qd, 4); qnlerp(qd, 8, qd, 0, qd, 4, .88); rig.carry(rig.id.neck, hoodPv[0], hoodPv[1], hoodPv[2], qd, 12); const wx = qd[12] + pos.x, wy = qd[13] + visY, wz = qd[14] + pos.z;
    if (dt > 0) {
      const cl = (v: number) => clamp(v, -30, 30), ux = (wx - H.px) / dt, uy = (wy - H.py) / dt, uz = (wz - H.pz) / dt, ax = cl((ux - H.ux) / dt), az = cl((uz - H.uz) / dt), ay = cl((uy - H.uy) / dt); H.px = wx; H.py = wy; H.pz = wz; H.ux = ux; H.uy = uy; H.uz = uz; react.gust(wx, wy, wz, t); const rx_ = wind.x + t[0] - ux, rz_ = wind.z + t[2] - uz, V = Math.hypot(rx_, rz_), fx = rx_ * .6 - ax * .55, fz = rz_ * .6 - az * .55;
      // 风越大抖得越快越狠：挡雨片下沿会掀起来啪啪地打
      const fr = 1.6 + Math.min(V, 14) * .28, n1 = noise1(clock * fr * 2, 21), n2 = noise1(clock * fr * 3.1, 22), rough = Math.min(V, 16), out = -(fx * sh + fz * ch), sd = fx * ch - fz * sh, sub = Math.max(1, Math.ceil(dt * 120)), h = Math.min(dt, .1) / sub;
      for (let s = 0; s < sub; s++) { H.vx += (fx * 1.25 + n1 * rough * .55 - H.x * 150 - H.vx * 9) * h; H.vz += (fz * 1.25 + n2 * rough * .5 - H.z * 150 - H.vz * 9) * h; H.x = clamp(H.x + H.vx * h, -.24, .24); H.z = clamp(H.z + H.vz * h, -.24, .24);
        const lift = out * 1.9 + Math.abs(sd) * .7 + Math.max(0, t[1]) * 2 + (n1 + n2 * .7) * rough * 1.35 + ay * .14; Y.vo += (lift - Y.o * 62 - Y.vo * 5) * h; Y.o += Y.vo * h; if (Y.o < 0) { Y.o = 0; if (Y.vo < 0) Y.vo *= -.25; } else if (Y.o > .52) { Y.o = .52; if (Y.vo > 0) Y.vo = 0; } Y.vs += (sd * 1.7 + n2 * rough * .7 - Y.s * 80 - Y.vs * 6) * h; Y.s = clamp(Y.s + Y.vs * h, -.35, .35); }
    }
    // 帽子：绕领口小角度摆
    const tilt = (x: number, z: number, o: number) => { const l = Math.hypot(x, z, 1); qarc(qd, o, 0, 1, 0, x / l, 1 / l, z / l); }; tilt(H.x, H.z, 16); qmul(qd, 20, qd, 16, qd, 8); qrot(t, 0, qd, 20, hoodPv[0], hoodPv[1], hoodPv[2]); putMat(mats, iHood, qd, 20, qd[12] - t[0], qd[13] - t[1], qd[14] - t[2]);
    // 挡雨片：只能往外掀；手臂抬起时顺着肩胛一起张开，免得边插进背里
    const G = rig.G, armUp = (b: string, s: number) => { qrot(t, 0, G, rig.id[b] * 4, s, 0, 0); return smooth(-.35, .55, t[1]); }, au = Math.max(armUp('uparmL', 1), armUp('uparmR', -1)); rig.carry(rig.id.chest, yokePv[0], yokePv[1], yokePv[2], qd, 12); rig.delta(rig.id.chest, qd, 0); qrot(t, 4, qd, 0, 1, 0, 0); const rxx = t[4], rxy = t[5], rxz = t[6]; qrot(t, 4, qd, 0, 0, 0, 1);
    qaxis(t, 40, rxx, rxy, rxz, Y.o + au * .16 + .02); qaxis(t, 44, t[4], t[5], t[6], -Y.s * .35); qmul(t, 48, t, 40, t, 44); qmul(t, 52, t, 48, qd, 0); qrot(t, 0, t, 52, yokePv[0], yokePv[1], yokePv[2]); putMat(mats, iYoke, t, 52, qd[12] - t[0], qd[13] - t[1], qd[14] - t[2]);
    skirt.write(mats, pos.x, visY, pos.z);
  }
  /** 关节弯了多少，给材质混第二张褶皱法线：左右肘、左右腋下、腰 */
  function creases() {
    const G = rig.G, id = rig.id, bend = (a: string, b: string, s: number) => { qrot(t, 0, G, id[a] * 4, s, 0, 0); qrot(t, 3, G, id[b] * 4, s, 0, 0); return Math.acos(clamp(t[0] * t[3] + t[1] * t[4] + t[2] * t[5], -1, 1)); }, lift = (a: string, s: number) => { qrot(t, 0, G, id[a] * 4, s, 0, 0); qrot(t, 3, G, id.chest * 4, 0, 1, 0); return Math.acos(clamp(-(t[0] * t[3] + t[1] * t[4] + t[2] * t[5]), -1, 1)); };
    const F = CU.uFold.value; F.set(smooth(.45, 1.7, bend('uparmL', 'loarmL', 1)), smooth(.45, 1.7, bend('uparmR', 'loarmR', -1)), smooth(.5, 1.7, lift('uparmL', 1)), smooth(.5, 1.7, lift('uparmR', -1))); qrot(t, 0, G, 0, 0, 1, 0); qrot(t, 3, G, id.chest * 4, 0, 1, 0); CU.uWaist.value = smooth(.18, .8, Math.acos(clamp(t[0] * t[3] + t[1] * t[4] + t[2] * t[5], -1, 1)));
  }

  function step(c: Ctx, dt: number) {
    const i = c.input, me = api, real = c.time.realDt; moved = 0;
    if (me.enabled) { const s = .0021 * (c.render.camera.fov / 60); if (i.mouse.dx || i.mouse.dy) moved = 1; me.yaw = wrap(me.yaw - i.mouse.dx * s); me.pitch = clamp(me.pitch - i.mouse.dy * s, -1.25, 1.2); }
    if (c.time.rewinding !== wasRewind) { wasRewind = c.time.rewinding; if (wasRewind) { gest.wait = false; gest.set('rewind'); back0 = !!tape && ready && (c.tuning['倒流.主角跟着倒']?.value ?? 1) > .5; } else { if (back0) { back0 = false; resume(); } if (gest.name === 'rewind') gest.set('idle'); } }
    if (back0 && (i.down('KeyW') || i.down('KeyA') || i.down('KeyS') || i.down('KeyD') || i.pressed('Space'))) { back0 = false; broke = true; legs.reset(); vel.set(0, 0, 0); } // 倒流时自己迈步，就脱开录带
    if (!ready) { cam.update(real, pos, me.yaw, me.pitch, { speed: 0, cast: 0, air: 0, crouch: 0, moved: false, enabled: true }); return; }
    if (!warmed) rehearse(); let t0 = performance.now(), t1 = t0; const lap = (k: keyof typeof tm) => { t1 = performance.now(); tm[k] += (t1 - t0 - tm[k]) * .05; t0 = t1; }, r = react.poll(); if (r) hit(r.k, r.near, r.x, r.z);
    const n = dt > .034 ? Math.ceil(dt / .034) : 1, h = dt / n; for (let k = 0; k < n; k++) { clock += h; if (back0) { gest.update(h); if (replay(h)) { lap('pose'); continue; } back0 = false; broke = true; legs.reset(); inert.reset(); } drive(h, me.enabled); lap('move'); if (hovering && gest.name === 'idle') gest.set('hover'); else if (!hovering && gest.name === 'hover') gest.set('idle'); gest.update(h); visY = grounded ? damp(visY, pos.y, 17, h) : pos.y; if (Math.abs(visY - pos.y) > .6) visY = pos.y; pose(h); lap('pose'); } if (tape && !c.time.rewinding && dt > 0) record(); // 掉帧时分段算，动作不跳
    skirt.low = c.quality?.level === 'low'; rig.write(mats); cloth(dt); creases(); lap('cloth'); const g = group.position; mvD[0] = pos.x - g.x; mvD[1] = visY - g.y; mvD[2] = pos.z - g.z; if (Math.abs(mvD[0]) + Math.abs(mvD[1]) + Math.abs(mvD[2]) > 3) mvD[0] = mvD[1] = mvD[2] = 0; g.set(pos.x, visY, pos.z); group.updateMatrixWorld(true); mvP[0] = pos.x; mvP[1] = visY; mvP[2] = pos.z; c.render.mover?.(mvP, mvD, .8, 2.35);
    gait.speed = Math.hypot(vel.x, vel.z); gait.grounded = grounded; gait.hover = hovering; gait.energy = energy; gait.slam = slamT;
    if (me.enabled) cam.update(real, v3.set(pos.x, visY, pos.z), me.yaw, me.pitch, { speed: gait.speed, cast: gest.name === 'hover' ? 0 : gest.active, air: airW, crouch: Math.max(0, gest.x[22]) + crouchJ, moved: moved > 0, enabled: true }); lap('cam');
    const f = cam.fade(pos), on = !group.userData.off, I = rig.P, U = CU; U.uClock.value = clock; U.uFade.value = f; U.uBody.value.set(pos.x + I[0], visY + I[1], pos.z + I[2], .125); U.uLow.value = c.quality?.level === 'low' ? 1 : 0; group.visible = f > .01 && on; contact.fade(on ? f : 0);
  }

  /** 头一帧（还在加载画面后面）把所有手势、走跑、护头踉跄空跑一遍：不然第一次爆炸时脚本引擎现场编译，一帧卡三五十毫秒。跑完回到原样 */
  let warmed = false; function rehearse() {
    warmed = true; const h = 1 / 60, at: V3 = [pos.x, pos.y, pos.z], yw = api.yaw, pt = api.pitch, beat = () => { gest.update(h); pose(h); rig.write(mats); cloth(h); creases(); };
    for (let r = 0; r < 2; r++) for (const n of ['cast', 'slam', 'hold', 'raise', 'rewind', 'idle'] as PoseName[]) { gest.set(n, .7); vel.set(0, 0, 0); if (n === 'idle') vel.set(r ? 5 : 2, 0, 1); grounded = n !== 'raise'; for (let k = 0; k < 14; k++) { if (n === 'idle' && k === 6) hit(1, r > 0, .7, .7); beat(); } }
    grounded = true; gest.wait = false; gest.set('idle'); vel.set(0, 0, 0); for (let k = 0; k < 80; k++) beat(); api.warp(at, yw, pt); beat();
  }

  // ---------------------------------------------------------------- 准星
  const o = new THREE.Vector3(), d = new THREE.Vector3(), aimO = { point: new THREE.Vector3(), normal: new THREE.Vector3(), hit: null as Hit | null };
  const api = {
    name: 'player', pos, yaw: 0, pitch: -.06, enabled: true, gait,
    /** 从镜头射线求点，但起点挪到角色身前：镜头和角色之间的东西（电线杆、护栏）不会挡住准星。返回的对象是复用的，要留着就自己拷贝 */
    aim(max = 200) { const c = ctx.render.camera; c.getWorldDirection(d); const s = Math.max(0, (pos.x - c.position.x) * d.x + (pos.y + 1.2 - c.position.y) * d.y + (pos.z - c.position.z) * d.z) + .45; o.copy(c.position).addScaledVector(d, s); const h: Hit | null = D().raycast(o, d, max); if (h) { aimO.point.copy(h.point); aimO.normal.copy(h.normal); } else { aimO.point.copy(o).addScaledVector(d, max); aimO.normal.set(0, 1, 0); } aimO.hit = h; return aimO; },
    hand(out: THREE.Vector3) { if (!ready) return out.set(pos.x, pos.y + 1.3, pos.z); const l = ct?.palm === 1, i = l ? rig.id.handL : rig.id.handR; qrot(t, 0, rig.G, i * 4, l ? .075 : -.075, -.035, 0); return out.set(pos.x + rig.P[i * 3] + t[0], visY + rig.P[i * 3 + 1] + t[1], pos.z + rig.P[i * 3 + 2] + t[2]); },
    /** 空中拍地：先急坠，落地那一刻才拍（看 gait.slam） */
    pose(n: PoseName, w = 1) { if (n === 'slam' && !grounded && !(gest.name === 'slam' && gest.wait)) { gest.set(n, w); gest.wait = true; vel.y = Math.min(vel.y, -3); return; } if (n !== 'slam') gest.wait = false; gest.set(n, w); },
    /** 瞬移，测试和重置用 */
    warp(p: V3, yaw?: number, pitch?: number) { pos.set(...p); if (yaw !== undefined) { api.yaw = yaw; heading = yaw + Math.PI; } if (pitch !== undefined) api.pitch = pitch; hv = 0; grounded = true; stagT = 0; flinch.x = flinch.z = flinch.vx = flinch.vz = 0; broke = true; inert.reset(); for (const l of layers) l.reset(); place(); },
    /** 自检用 */
    debug: () => ({ /** 不经过状态机，直接把一帧姿势穿上模型（看动作包原样用） */ show(q: Float32Array, x: number, z: number, h: number, dt: number) { pos.set(x, 0, z); visY = 0; heading = h; grounded = true; clock += dt; const c = Math.cos(h), n = Math.sin(h), P = rig.P; rig.apply(q); qaxis(t, 40, 0, 1, 0, h); qmul(t, 44, t, 40, q, 3); for (let k = 0; k < 4; k++) rig.G[k] = rig.L[k] = t[44 + k]; P[0] = q[0] * c + q[2] * n; P[1] = q[1]; P[2] = -q[0] * n + q[2] * c; rig.fk(); rig.write(mats); cloth(dt); creases(); group.position.set(x, 0, z); }, mats: () => mats, skirt: () => skirt, visY: () => visY, group, rig, legs, gest, react, cam, heading: () => heading, phase: () => phase, vel }),
    init, update(c: Ctx) { step(c, c.time.rewinding ? c.time.realDt : Math.max(0, c.time.dt)); },
    stats: () => ({ speed: +gait.speed.toFixed(2), state: hovering ? 'hover' : grounded ? 'ground' : 'air', pose: gest.name, cam: +cam.dist.toFixed(2), hem: +(skirt?.jitter ?? 0).toFixed(3), ms: `移动${tm.move.toFixed(2)} 动作${tm.pose.toFixed(2)} 布${tm.cloth.toFixed(2)} 镜头${tm.cam.toFixed(2)}` }),
  };
  return api;
}
