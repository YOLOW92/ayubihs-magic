// 角色：读模型和动作，移动、混合、双脚贴地、施法手势、雨衣下摆、镜头和准星。模型和动作由 assets-src/character 生成。
import * as THREE from 'three';
import type { Ctx, Hit, Player, V3 } from '../core/contracts';
import { CameraRig } from './camera';
import { Gestures, type PoseName } from './gesture';
import { CU, Contact, coatMaterial, gearMaterial, skinMaterial } from './look';
import { clamp, damp, noise1, qarc, qaxis, qmul, qnlerp, qrot, smooth, wrap, type F32 } from './qmath';
import { CORE, Rig, newPose, putMat, type ClipsJson, type ModelJson, type Pose } from './rig';
import { Skirt } from './skirt';

const T: Record<string, [new (b: ArrayBuffer, o: number, n: number) => ArrayLike<number>, number]> = { f4: [Float32Array, 4], i2: [Int16Array, 2], u2: [Uint16Array, 2], u1: [Uint8Array, 1], u4: [Uint32Array, 4] };
interface Foot { s: 'L' | 'R'; k: number; a: number; b: number; c: number; toe: number; x: number; y: number; z: number; yaw: number; on: boolean; w: number; st: number; fx: number; fz: number; fyaw: number; lz: number; g: number; gy: number; air: number; dx: number; dz: number; lf: number }

export function create(ctx: Ctx): Player & { gait: { speed: number; grounded: boolean; hover: boolean; energy: number }; warp(p: V3, yaw?: number, pitch?: number): void } {
  const pos = new THREE.Vector3(0, 0, 40), vel = new THREE.Vector3(), group = new THREE.Group(), gest = new Gestures(), cam = new CameraRig(ctx), contact = new Contact(), D = () => ctx.destruction;
  let rig: Rig, skirt: Skirt, skel: THREE.Skeleton, mats: F32, ready = false, iHood = 0, iYoke = 0, hoodPv: number[] = [], yokePv: number[] = [];
  const A = newPose(), B = newPose(), C = newPose(), idle0 = newPose(), t = new Float32Array(64), v3 = new THREE.Vector3(), dl = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
  let grounded = true, heading = Math.PI, hv = 0, phase = 0, idleT = 0, airT = 0, airW = 0, landT = 9, landV = 0, back = false, aimW = 0, visY = 0, pelvis = 0, leanF = 0, leanS = 0, clock = 0, hovering = false, hoverW = 0, energy = 1, crouchJ = 0, launchT = -1, warp = 0, moved = 0, pvx = 0, pvz = 0, slow = 0, headYaw = 0, headPitch = 0, turnSide = 0, wasRewind = false;
  const flinch = { x: 0, z: 0, vx: 0, vz: 0 }, hoodS = { x: 0, z: 0, vx: 0, vz: 0, px: 0, py: 0, pz: 0, ux: 0, uz: 0, uy: 0 }, yokeS = { x: 0, z: 0, vx: 0, vz: 0 };
  const blasts: { x: number; y: number; z: number; t: number; s: number }[] = []; const winds: { id: string; pos: V3; r: number; s: number }[] = [];
  const feet: Foot[] = [];
  const tm = { move: 0, pose: 0, cloth: 0, cam: 0 }; const gait = { speed: 0, grounded: true, hover: false, energy: 1 };
  ctx.bus.on('explosion', e => { if (ctx.time.rewinding) return; if (blasts.length > 12) blasts.shift(); const d = Math.hypot(e.pos[0] - pos.x, e.pos[1] - pos.y - 1, e.pos[2] - pos.z); if (d < 90) blasts.push({ x: e.pos[0], y: e.pos[1], z: e.pos[2], t: clock + d / 340, s: e.strength }); });
  ctx.bus.on('spell', e => { if (e.id !== 'wind' && e.id !== 'firestorm') return; const i = winds.findIndex(w => w.id === e.id); if (e.phase === 'end') { if (i >= 0) winds.splice(i, 1); } else if (i < 0) winds.push({ id: e.id, pos: e.pos, r: 22, s: e.phase === 'charge' ? .4 : 1 }); else { winds[i].pos = e.pos; winds[i].s = 1; } });
  ctx.bus.on('reset', () => { blasts.length = winds.length = 0; });
  /** 某点的瞬时气流：爆炸冲击波（先推后吸一小下）和旋风 */
  const gust = (x: number, y: number, z: number, o: F32) => {
    o[0] = o[1] = o[2] = 0;
    for (const b of blasts) { const a = clock - b.t; if (a < 0 || a > .9) continue; const dx = x - b.x, dy = y - b.y, dz = z - b.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) + .5, m = b.s * 46 / (1 + (d / 9) ** 2) * (Math.exp(-a * 9) - .28 * Math.exp(-((a - .38) ** 2) * 40)) / d; o[0] += dx * m; o[1] += (dy * .6 + d * .25) * m; o[2] += dz * m; }
    for (const w of winds) { const dx = x - w.pos[0], dz = z - w.pos[2], d = Math.hypot(dx, dz) + .5, m = w.s * 11 * smooth(w.r * 1.6, w.r * .3, d) / d; o[0] += (-dz - dx * .35) * m; o[1] += 2.2 * m * d / 11; o[2] += (dx - dz * .35) * m; }
  };
  const wind = { x: 1.0, y: 0, z: .45 };

  async function init() {
    const u = new URL('assets/character/', document.baseURI).href, get = (f: string) => fetch(u + f); const L = new THREE.TextureLoader(), tex = (f: string, srgb = false) => L.loadAsync(u + f).then(x => { x.flipY = false; x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; x.anisotropy = 8; x.needsUpdate = true; return x; });
    const [mj, mb, cj, cb, nrm, orm, skin] = await Promise.all([get('model.json').then(r => r.json() as Promise<ModelJson>), get('model.bin').then(r => r.arrayBuffer()), get('clips.json').then(r => r.json() as Promise<ClipsJson>), get('clips.bin').then(r => r.arrayBuffer()), tex('coat_n.webp'), tex('coat_orm.webp'), tex('skin.webp', true)]);
    rig = new Rig(mj, cj, cb); iHood = rig.nB; iYoke = iHood + 1; skirt = new Skirt(mj, rig, iHood + 2); hoodPv = mj.hoodPivot; yokePv = mj.yokePivot;
    skel = new THREE.Skeleton(mj.bones.map(() => new THREE.Bone())); skel.computeBoneTexture(); mats = skel.boneMatrices as Float32Array; skel.update = () => { skel.boneTexture!.needsUpdate = true; };
    const M: Record<string, THREE.Material> = { coat: coatMaterial(nrm, orm), gear: gearMaterial(), skin: skinMaterial(skin) }, I = new THREE.Matrix4();
    for (const [k, m] of Object.entries(mj.meshes)) {
      const g = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(m.attr)) { const [K] = T[a.type], arr = new K(mb, a.off, a.n) as never, at = new THREE.BufferAttribute(arr, a.size, a.norm); if (n === 'index') g.setIndex(at); else g.setAttribute(n === 'color' ? 'gcol' : n, at); }
      const o = new THREE.SkinnedMesh(g, M[k]); o.bindMode = THREE.DetachedBindMode; o.bind(skel, I); o.frustumCulled = false; o.castShadow = o.receiveShadow = true; o.userData.reflect = true; o.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.5); o.name = 'char_' + k; group.add(o);
    }
    ['L', 'R'].forEach((s, h) => FN.forEach((f, i) => { for (let j = 1; j < 4; j++) fid[h * 15 + i * 3 + j - 1] = rig.id[f + j + s]; }));
    for (const s of ['L', 'R'] as const) feet.push({ s, k: s === 'L' ? 1 : -1, a: rig.id['thigh' + s], b: rig.id['calf' + s], c: rig.id['foot' + s], toe: rig.id['toe' + s], x: 0, y: 0, z: 0, yaw: 0, on: false, w: 0, st: 1, fx: 0, fz: 0, fyaw: 0, lz: 0, g: 0, gy: 0, air: 0, dx: 0, dz: 0, lf: 0 });
    group.name = 'player'; ctx.render.scene.add(group, contact.mesh); rig.sample(rig.clips.idle, 0, idle0); place(); ready = true;
  }
  function place() { for (const f of feet) { f.on = false; f.st = 1; f.w = 0; } skirt?.reset(); visY = pos.y; vel.set(0, 0, 0); }

  // ---------------------------------------------------------------- 移动
  function move(dt: number, input: boolean) {
    const i = ctx.input, me = api, f = input ? (i.down('KeyW') ? 1 : 0) - (i.down('KeyS') ? 1 : 0) : 0, r = input ? (i.down('KeyD') ? 1 : 0) - (i.down('KeyA') ? 1 : 0) : 0, any = f !== 0 || r !== 0, run = any && (i.down('ShiftLeft') || i.down('ShiftRight')), busy = gest.name !== 'hover' && gest.active > .35;
    const l = Math.hypot(f, r) || 1, sy = Math.sin(me.yaw), cy = Math.cos(me.yaw), dx = (-sy * f + cy * r) / l, dz = (-cy * f - sy * r) / l; let max = any ? (run ? (busy ? 3.3 : 5.7) : busy ? 1.65 : 2.05) : 0; if (gest.plant || (landT < .35 && landV > 8)) max = 0;
    const tx = dx * max, tz = dz * max; let ex = tx - vel.x, ez = tz - vel.z; const el = Math.hypot(ex, ez), sp = Math.hypot(vel.x, vel.z); let acc = grounded ? (any ? (sp > 2 ? 6.5 : 8) : 9.5) : any ? 5 : .6; if (hovering) { acc = 9; const hx = dx * (any ? 7 : 0), hz = dz * (any ? 7 : 0); ex = hx - vel.x; ez = hz - vel.z; } const e2 = Math.hypot(ex, ez) || 1, dv = Math.min(e2, acc * dt); vel.x += ex / e2 * dv; vel.z += ez / e2 * dv; void el;
    // 跳
    if (input && i.pressed('Space') && grounded && !gest.plant) { vel.y = 4.9; grounded = false; airT = 0; landT = 9; launchT = -1; }
    // E：借魔法托起来。地面按下先沉一下再腾空，空中按住是缓降；体力约 3 秒，落地恢复
    const e = input && i.down('KeyE'); if (input && i.pressed('KeyE') && grounded && energy > .3) launchT = 0; if (launchT >= 0) { launchT += dt; if (launchT > .16) { launchT = -1; grounded = false; airT = 0; vel.y = Math.max(vel.y, 7.5); splash(1); } }
    hovering = e && !grounded; if (hovering) { const up = energy > 0; const want = up ? 9.5 : -1.9; vel.y += clamp(want - vel.y, -30 * dt, (up ? 17 : 34) * dt); energy = Math.max(0, energy - dt / 3); } else if (!grounded) { vel.y -= (vel.y < 0 ? 15.5 : 13) * dt; vel.y = Math.max(vel.y, -28); } if (grounded) energy = Math.min(1, energy + dt / 1.2);
    // 摔得太快时离地前自动托一下
    if (!grounded && !hovering && vel.y < -9) { const h = D().raycast(v3.copy(pos).setY(pos.y + .3), down, 6); if (h && h.distance < 4.5) vel.y = damp(vel.y, -6.5, 9, dt); }
    if (grounded) vel.y = Math.min(vel.y, 0) - 2; const y0 = pos.y, vy = vel.y; dl.set(vel.x * dt, vel.y * dt, vel.z * dt); const px = pos.x, pz = pos.z, res = D().moveCapsule(pos, dl, .30, 1.70); const was = grounded; grounded = res.grounded && vel.y <= .5;
    // 走下台阶时贴住地，不当成腾空
    if (was && !grounded && vel.y <= 0) { const h = D().raycast(v3.copy(pos).setY(pos.y + .3), down, .75); if (h && h.normal.y > .5) { pos.y = h.point.y; grounded = true; } }
    if (grounded) { if (!was) { landT = 0; landV = -vy; if (landV > 3) { step1(pos.x, pos.y, pos.z, Math.min(1.4, landV / 7)); if (landV > 7) splash(landV / 14); cam.punch(-Math.min(.9, landV * .05)); } } vel.y = 0; airT = 0; } else { airT += dt; if (vel.y > 0 && pos.y - y0 < vy * dt * .2) vel.y = 0; }
    if (dt > 0) { const ax = (pos.x - px) / dt, az = (pos.z - pz) / dt, a = Math.hypot(ax, az), b = Math.hypot(vel.x, vel.z); if (b > .3 && a < b * .6) { vel.x = damp(vel.x, ax, 12, dt); vel.z = damp(vel.z, az, 12, dt); } } if (pos.y < -30) { pos.set(0, 1, 40); place(); }
  }
  const step1 = (x: number, y: number, z: number, g: number) => ctx.audio?.play('step_wet', { pos: [x, y + .05, z], gain: g, rate: .94 + .12 * Math.abs(noise1(clock * 3, 5)) });
  const splash = (k: number) => { if (!ctx.time.rewinding) ctx.fx?.spawn('waterSplash', { pos: [pos.x, pos.y + .03, pos.z], radius: .9 * k + .3, intensity: .5 * k, duration: .8, seed: (clock * 997) % 1000 | 0 }); };

  // ---------------------------------------------------------------- 动作
  const GA: [string, number][] = [['idle', 0], ['walk', 1.45], ['brisk', 2.0], ['jog', 3.07], ['run', 4.04]];
  function loco(o: Pose, sp: number, dt: number, dir: number) {
    const c = rig.clips; idleT += dt; let k = 0; while (k < GA.length - 2 && sp > GA[k + 1][1]) k++; const a = GA[k], b = GA[k + 1], w = clamp((sp - a[1]) / (b[1] - a[1]), 0, 1), sl = (n: string) => c[n].speed * c[n].dur;
    let stride = k === 0 ? sl('walk') * (.55 + .45 * w) : sl(a[0]) + (sl(b[0]) - sl(a[0])) * w; warp = 1; if (sp > 4.04) { const s = 1 + (sp - 4.04) * .13; stride *= s; warp = s; } if (k === 0) warp = .55 + .45 * w;
    phase += dir * sp / stride * dt; phase -= Math.floor(phase);
    const at = (n: string, p: Pose) => n === 'idle' ? rig.sample(c.idle, idleT / c.idle.dur * c.idle.n, p) : rig.sample(c[n], phase * c[n].n, p); at(a[0], A); at(b[0], B); rig.mix(o, A, B, k === 0 ? smooth(0, 1, w) : w);
  }
  const SP = ['spine1', 'spine2', 'chest'], SK = [.3, .33, .37], NK = ['neck', 'head'];
  const J = { up: 10, top: 19, down: 25.5, land: 27, end: 45 };
  const PX = 1, PY = 2; void PX; void PY;
  function add(b: string, x: number, y: number, z: number, rad: number) { if (Math.abs(rad) < 1e-5) return; qaxis(t, 40, x, y, z, rad); rig.pre(rig.id[b], t, 40); }
  const FN = ['thumb', 'index', 'middle', 'ring', 'pinky'], fid = new Int16Array(30), last = new Float32Array(6).fill(-9);
  function fingers(h: number, th: number, cu: number, sp: number) { // h 0 左 1 右
    const q = h * 3; if (Math.abs(last[q] - th) + Math.abs(last[q + 1] - cu) + Math.abs(last[q + 2] - sp) < .002) return; last[q] = th; last[q + 1] = cu; last[q + 2] = sp;
    const k = h ? -1 : 1, L = rig.L; for (let f = 0; f < 5; f++) for (let j = 1; j < 4; j++) { const i = fid[h * 15 + f * 3 + j - 1] * 4; if (f === 0) { const a = th; if (j === 1) { qaxis(t, 40, 0, 0, 1, -k * (.10 + a * .55)); qaxis(t, 44, 0, 1, 0, k * (.10 + a * .75 - sp * .15)); qmul(t, 48, t, 44, t, 40); } else qaxis(t, 48, .25, .97, 0, k * (.10 + a * (j === 2 ? .75 : 1.0))); } else { const c = clamp(cu + (f - 2.5) * .05 * (1 - cu), 0, 1), ang = j === 1 ? c * 1.32 : j === 2 ? c * 1.72 : c * 1.05; qaxis(t, 40, 0, 0, 1, -k * ang); if (j === 1) { qaxis(t, 44, 0, 1, 0, k * (2.5 - f) * .12 * sp * (1 - cu)); qmul(t, 48, t, 44, t, 40); } else for (let z = 0; z < 4; z++) t[48 + z] = t[40 + z]; } for (let z = 0; z < 4; z++) L[i + z] = t[48 + z]; }
  }
  const tw = new Float32Array(24);
  function pose(dt: number) {
    const G = gest.x, sp = Math.hypot(vel.x, vel.z), P = rig.P, ha = api.yaw + Math.PI; slow = damp(slow, grounded ? sp : slow * .98, 14, dt); const mh = sp > .25 ? Math.atan2(vel.x, vel.z) : heading;
    // 朝向：平时身体朝移动方向；施法时上身朝准星，腿朝移动方向的折中，倒退就倒着放步子
    const cast = gest.name === 'hover' ? 0 : clamp(Math.max(G[9], G[19]) * 1.4, 0, 1) * (gest.name === 'idle' && gest.age > .1 ? .6 : 1); aimW = damp(aimW, cast > .3 ? 1 : 0, cast > .3 ? 14 : 5, dt); let tgt = heading, resid = 0, rate = 0;
    if (sp > .25 && grounded) { if (aimW > .35) { const rel = wrap(mh - ha); if (Math.abs(rel) > 1.85) back = true; else if (Math.abs(rel) < 1.45) back = false; const rr = back ? wrap(rel + Math.PI) : rel; tgt = ha + rr * .55; resid = rr * .45; } else { back = false; tgt = mh; } rate = 11; } else if (hovering || !grounded) { tgt = hovering ? (sp > 1.5 ? mh : heading) : heading; rate = 3; back = false; } else { back = false; const off = wrap(ha - heading); if (aimW > .3 && Math.abs(off) > (turnSide ? .25 : .75)) { turnSide = 1; tgt = ha - Math.sign(off) * .2; rate = 7; } else turnSide = 0; }
    { const e = wrap(tgt - heading), w = rate; hv += (e * w * w - 2 * w * hv) * Math.min(dt, .04); if (rate === 0) hv = damp(hv, 0, 14, dt); hv = clamp(hv, -11, 11); heading = wrap(heading + hv * dt); }
    // 混合
    loco(C, slow, dt, back ? -1 : 1); const cl = rig.clips.jump; airW = damp(airW, grounded ? 0 : 1, grounded ? 16 : 15, dt); landT += dt;
    if (airW > .01) { const f = vel.y > 0 ? J.top - (J.top - J.up) * clamp(vel.y / 4.9, 0, 1) : J.top + (J.down - J.top) * clamp(-vel.y / 6, 0, 1); rig.sample(cl, hovering || hoverW > .3 ? 20 + Math.sin(clock * 1.3) * .8 : f, A); const y = A[1]; rig.sample(rig.clips.run, .22 * rig.clips.run.n, B); const rw = clamp((slow - 2.5) / 3, 0, .55) * (1 - hoverW); rig.mix(A, A, B, rw); A[0] = A[2] = 0; A[1] = .955; void y; rig.mix(C, C, A, airW); }
    const lw = landT < .62 ? (1 - smooth(.28, .62, landT)) * clamp((landV - 2.2) / 5, 0, 1) * (sp > 1 ? .55 : 1) : 0; if (lw > .01) { rig.sample(cl, J.land + landT * 27, A); A[0] = A[2] = 0; rig.mix(C, C, A, lw); }
    // 头颈前倾太多的动捕，拉回到站立的角度
    qnlerp(C, 3 + 4 * 4, C, 3 + 4 * 4, idle0, 3 + 4 * 4, .55); qnlerp(C, 3 + 5 * 4, C, 3 + 5 * 4, idle0, 3 + 5 * 4, .7); rig.apply(C); { const r = smooth(2.3, 4.2, slow) * .42, a = 1 - clamp(G[9], 0, 1), b = 1 - clamp(G[19], 0, 1); fingers(1, G[24] + r * a * .8, G[25] + r * a, G[26]); fingers(0, G[27] + r * b * .8, G[28] + r * b, G[29]); }
    // 惯性：起步前倾、转弯侧倾，被气浪推一下
    const ax = dt > 0 ? (vel.x - pvx) / dt : 0, az = dt > 0 ? (vel.z - pvz) / dt : 0; pvx = vel.x; pvz = vel.z; const sh = Math.sin(heading), ch = Math.cos(heading); leanF = damp(leanF, grounded ? clamp((ax * sh + az * ch) * .014, -.12, .13) : clamp(-(vel.x * sh + vel.z * ch) * .012, -.1, .1) * -1, 7, dt); leanS = damp(leanS, grounded ? clamp((ax * ch - az * sh) * .011 , -.12, .12) : 0, 7, dt);
    gust(pos.x, pos.y + 1.2, pos.z, t); flinch.vx += (t[0] * .55 - flinch.x * 120 - flinch.vx * 13) * dt; flinch.vz += (t[2] * .55 - flinch.z * 120 - flinch.vz * 13) * dt; flinch.x += flinch.vx * dt; flinch.z += flinch.vz * dt; const fl = clamp(flinch.x * sh + flinch.z * ch, -.3, .3), fs = clamp(flinch.x * ch - flinch.z * sh, -.3, .3);
    const pull = Math.max(0, wrap(0)); void pull; crouchJ = damp(crouchJ, launchT >= 0 ? .22 : 0, launchT >= 0 ? 18 : 10, dt); hoverW = damp(hoverW, hovering ? 1 : 0, hovering ? 6 : 4, dt);
    // 上身扭向准星
    const twist = clamp(wrap(ha - heading), -1.25, 1.25) * aimW + G[20] * Math.max(G[9], .2) * (gest.name === 'hover' ? 0 : 1), lean = G[21] + leanF + fl * .8 + smooth(3.4, 5.6, slow) * .13 * (1 - airW); for (let i = 0; i < 3; i++) { const b = SP[i], k = SK[i]; add(b, 0, 1, 0, twist * k); add(b, 1, 0, 0, lean * k); add(b, 0, 0, 1, (-leanS * .8 - fs * .8) * k); }
    // 手臂离雨衣远一点；空中和浮空时张开
    const abd = .05 * (1 - smooth(2.4, 4, slow)) + .035 + airW * .25 * (1 - hoverW); add('uparmL', 0, 0, 1, abd); add('uparmR', 0, 0, 1, -abd);
    if (hoverW > .01) { const b = Math.sin(clock * 1.5) * .06; add('thighR', 1, 0, 0, (-.34 + b) * hoverW); add('calfR', 1, 0, 0, (.62 - b) * hoverW); add('thighL', 1, 0, 0, (.10 - b * .5) * hoverW); add('calfL', 1, 0, 0, .22 * hoverW); add('footL', 1, 0, 0, .55 * hoverW); add('footR', 1, 0, 0, .45 * hoverW); }
    // 头看向准星方向，超过脖子能转的角度就放弃
    const hy = wrap(ha - heading - twist), okY = Math.abs(hy) < 1.9 ? 1 : 0; headYaw = damp(headYaw, clamp(hy, -1.05, 1.05) * okY * (hovering ? .5 : 1), 6, dt); headPitch = damp(headPitch, (clamp(-api.pitch, -.55, .5) * .8 - .10) * okY + G[23], 7, dt); for (let i = 0; i < 2; i++) { const b = NK[i], k = i ? .55 : .45; add(b, 1, 0, 0, headPitch * k - lean * k * .6); add(b, 0, 1, 0, headYaw * k); }
    // 根
    qaxis(t, 40, 0, 1, 0, heading); qmul(t, 44, t, 40, C, 3); if (hoverW > .01) { const tilt = clamp(Math.hypot(vel.x, vel.z) * .035, 0, .28) * hoverW, L = Math.hypot(vel.x, vel.z) || 1; qaxis(t, 48, vel.z / L, 0, -vel.x / L, tilt); qmul(t, 52, t, 48, t, 44); for (let z = 0; z < 4; z++) t[44 + z] = t[52 + z]; } for (let z = 0; z < 4; z++) rig.G[z] = rig.L[z] = t[44 + z];
    const cr = Math.max(0, G[22]) + crouchJ; P[0] = C[0] * ch + C[2] * sh; P[1] = C[1] + pelvis - cr; P[2] = -C[0] * sh + C[2] * ch; if (cr > .2) { P[0] -= sh * (cr - .2) * .35; P[2] -= ch * (cr - .2) * .35; } rig.fk();
    legs(dt, sp, resid); arms(); rig.fkP(rig.id.toeL); rig.fkP(rig.id.toeR);
  }
  // ---------------------------------------------------------------- 脚：支撑相锁在地上，停步时迈小步收脚
  const groundAt = (x: number, z: number) => { const h = D().raycast(v3.set(x, pos.y + .55, z), down, 1.2); return h && h.normal.y > .35 ? h.point.y : clamp(D().groundHeight(x, z), pos.y - .5, pos.y + .4); };
  function legs(dt: number, sp: number, resid: number) {
    const P = rig.P, G = rig.G, still = sp < .3 && grounded, cs = Math.cos(resid), sn = Math.sin(resid), s1 = warp, vx = sp > .1 ? vel.x / sp : 0, vz = sp > .1 ? vel.z / sp : 0; let low = 0; const cr = Math.max(0, gest.x[22]) + crouchJ;
    for (const f of feet) { const o = feet[f.k > 0 ? 1 : 0], c = f.c * 3, e3 = f.toe * 3, hx = P[0], hz = P[2], ox = P[c] - P[e3], oz = P[c + 2] - P[e3 + 2]; // 锁的是前脚掌，脚跟抬起时绕它转
      let x = P[e3] - hx, y = P[c + 1] - pelvis + cr, z = P[e3 + 2] - hz; if (resid) { const a = x * cs + z * sn; z = -x * sn + z * cs; x = a; } if (s1 !== 1 && grounded) { const d = x * vx + z * vz; x += vx * d * (s1 - 1); z += vz * d * (s1 - 1); if (cr > .2) { /* 蹲下时前后脚分开 */ } } x += hx; z += hz; if (cr > .12) { const k = (cr - .12) * .75 * f.k; x += Math.sin(heading) * k + Math.cos(heading) * f.k * cr * .10; z += Math.cos(heading) * k - Math.sin(heading) * f.k * cr * .10; }
      qrot(t, 0, G, f.c * 4, 0, 0, 1); const fy = Math.atan2(t[0], t[2]) + resid * .6, lift = Math.min(P[c + 1] + cr - pelvis - rig.ankle, P[f.toe * 3 + 1] + cr - pelvis - rig.toeh), wx = x + pos.x, wz = z + pos.z, along = x * vx + z * vz, back_ = along - f.lz < 0; f.lz = along; let w = 0;
      if (!grounded) { f.on = false; f.st = 1; f.w = damp(f.w, 0, 20, dt); f.air = 1; } else {
        if (f.air === 1 && dt > 0) { f.air = 0; f.on = false; }
        if (still) {
          if (!f.on) { f.on = true; f.x = wx + (f.x - wx) * f.w; f.z = wz + (f.z - wz) * f.w; f.yaw = fy; f.st = 1; f.w = 1; } if (f.st >= 1) { const e = Math.hypot(wx - f.x, wz - f.z), ey = Math.abs(wrap(fy - f.yaw)); if ((e > .09 || ey > .42) && o.st >= 1 && (e + ey * .3 >= Math.hypot(P[o.toe * 3] + pos.x - o.x, P[o.toe * 3 + 2] + pos.z - o.z) * .7)) { f.st = 0; f.fx = f.x; f.fz = f.z; f.fyaw = f.yaw; } } if (f.st < 1) { f.st = Math.min(1, f.st + dt / .30); const u = smooth(0, 1, f.st); f.x = f.fx + (wx - f.fx) * u; f.z = f.fz + (wz - f.fz) * u; f.yaw = f.fyaw + wrap(fy - f.fyaw) * u; y += Math.sin(f.st * Math.PI) * .055; if (f.st >= 1) step1(f.x, pos.y, f.z, .32); }
          w = 1;
        } else {
          f.st = 1; const thr = sp > 2.6 ? .045 : .028, con = lift < thr && (back ? !back_ : back_); if (con && !f.on && f.air !== 2) { f.on = true; f.x = wx; f.z = wz; f.yaw = fy; if (f.w < .3) { step1(wx, pos.y, wz, clamp(.45 + sp * .13, .4, 1.15)); f.w = Math.max(f.w, 0); } } else if (!con && f.on) f.on = false; if (!con) f.air = 0; if (f.on && Math.hypot(wx - f.x, wz - f.z) > .20) { f.on = false; f.air = 2; } /* 拉得太远就松开，慢慢还给动作 */ w = f.on ? 1 : 0;
        }
        f.w = still ? Math.max(f.w, damp(f.w, 1, 18, dt)) : damp(f.w, w, w ? 26 : 13, dt);
      }
      f.dx = wx - f.x; f.dz = wz - f.z; f.lf = lift; const k = grounded ? f.w : 0, tx = wx + (f.x - wx) * k, tz = wz + (f.z - wz) * k; f.g = grounded ? damp(f.g, clamp(groundAt(tx, tz) - pos.y, -.4, .4), 22, dt) : damp(f.g, 0, 8, dt); low = Math.min(low, f.g); f.gy = y + f.g; const yaw = fy + wrap(f.yaw - fy) * k, ty = Math.max(f.gy, grounded ? rig.ankle + f.g - .012 : -9);
      if (grounded || cr > .05) { const dy = wrap(yaw - fy + resid * .6), cy = Math.cos(dy), sy = Math.sin(dy); rig.leg(f.a, f.b, f.c, tx - pos.x + ox * cy + oz * sy, ty, tz - pos.z - ox * sy + oz * cy, Math.sin(yaw), Math.cos(yaw)); // 脚保持动捕的俯仰，只校正水平朝向
        const d = wrap(yaw - Math.atan2(t0x(f), t0z(f))); qaxis(t, 40, 0, 1, 0, d); qmul(t, 44, t, 40, rig.G, f.c * 4); rig.setG(f.c, t, 44); qmul(rig.G, f.toe * 4, rig.G, f.c * 4, rig.L, f.toe * 4); } else { rig.fkOne(f.toe); }
      rig.fkP(f.toe); const gy = grounded ? pos.y + f.g : groundAt(P[c] + pos.x, P[c + 2] + pos.z), hgt = Math.max(0, P[c + 1] + pos.y - gy - rig.ankle); qrot(t, 0, G, f.c * 4, 0, 0, 1); contact.put(f.k > 0 ? 0 : 1, P[c] + pos.x + t[0] * .055, gy, P[c + 2] + pos.z + t[2] * .055, Math.atan2(t[0], t[2]), .30 + hgt * .8, .52 + hgt * .8, .80 * Math.exp(-hgt * 9));
    }
    pelvis = damp(pelvis, grounded ? clamp(low, -.32, 0) : 0, 10, dt); const gy = grounded ? pos.y : groundAt(pos.x, pos.z), hg = Math.max(0, pos.y - gy); contact.put(2, pos.x + P[0], gy, pos.z + P[2], heading, 1.15, 1.0, .42 * Math.exp(-hg * 1.4));
  }
  // 腿解完以后脚的前方向
  const tf = new Float32Array(3); const t0x = (f: Foot) => { qrot(tf, 0, rig.G, f.c * 4, 0, 0, 1); return tf[0]; }, t0z = (_: Foot) => tf[2];
  function arms() {
    const G = gest.x, P = rig.P; if (G[9] < .01 && G[19] < .01) return; const free = gest.name === 'hover' || (gest.name === 'idle' && hoverW > .2), a = free ? heading + Math.PI : api.yaw, sy = Math.sin(a), cy = Math.cos(a), pt = api.pitch * G[30] * .85, cp = Math.cos(pt), sp = Math.sin(pt), c = rig.id.chest * 3, uL = rig.id.uparmL * 3, uR = rig.id.uparmR * 3; void c;
    const ox = (P[uL] + P[uR]) / 2, oy = (P[uL + 1] + P[uR + 1]) / 2 + .015, oz = (P[uL + 2] + P[uR + 2]) / 2, V = (i: number, o: number, tilt: boolean) => { const r = G[i], u0 = G[i + 1], f0 = G[i + 2], u = tilt ? u0 * cp + f0 * sp : u0, f = tilt ? f0 * cp - u0 * sp : f0; tw[o] = cy * r - sy * f; tw[o + 1] = u; tw[o + 2] = -sy * r - cy * f; };
    for (let s = 0; s < 2; s++) { const i = s * 10, w = G[i + 9]; if (w < .01) continue; V(i, 0, true); V(i + 3, 3, true); V(i + 6, 6, true); tw[0] += ox; tw[1] += oy; tw[2] += oz; if (s === 0 && G[31] > .01) { const g = groundAt(pos.x + tw[0], pos.z + tw[2]) - pos.y + .045; tw[1] += (g - tw[1]) * G[31]; } // 肘朝外下
      const k = s === 0 ? 1 : -1; tw[9] = cy * .75 * k + sy * .35; tw[10] = -.85; tw[11] = -sy * .75 * k + cy * .35; rig.arm(rig.id[s === 0 ? 'uparmR' : 'uparmL'], s === 0 ? -1 : 1, tw, 0, tw, 9, tw, 3, tw, 6, smooth(0, 1, w)); }
  }
  // ---------------------------------------------------------------- 帽子、挡雨片、下摆
  function cloth(dt: number) {
    skirt.step(dt, pos.x, visY, pos.z, wind, heading, gust, grounded ? 0 : vel.y); const qd = tw, H = hoodS; rig.delta(rig.id.chest, qd, 0); rig.delta(rig.id.head, qd, 4); qnlerp(qd, 8, qd, 0, qd, 4, .88); rig.carry(rig.id.neck, hoodPv[0], hoodPv[1], hoodPv[2], qd, 12); const wx = qd[12] + pos.x, wy = qd[13] + visY, wz = qd[14] + pos.z;
    if (dt > 0) { const ux = (wx - H.px) / dt, uy = (wy - H.py) / dt, uz = (wz - H.pz) / dt; H.px = wx; H.py = wy; H.pz = wz; const cl = (v: number) => clamp(v, -30, 30), ax = cl((ux - H.ux) / dt), az = cl((uz - H.uz) / dt), ay = cl((uy - H.uy) / dt); H.ux = ux; H.uy = uy; H.uz = uz; gust(wx, wy, wz, t); const fx = (wind.x + t[0] - ux) * .55 - ax * .55, fz = (wind.z + t[2] - uz) * .55 - az * .55, n = noise1(clock * 2.3, 21) * .4 * Math.min(3, Math.hypot(ux, uz));
      const h = Math.min(dt, 1 / 30); H.vx += (fx + n - H.x * 150 - H.vx * 11) * h; H.vz += (fz - H.z * 150 - H.vz * 11) * h; H.x = clamp(H.x + H.vx * h, -.16, .16); H.z = clamp(H.z + H.vz * h, -.16, .16);
      const Y = yokeS; Y.vx += (fx * 1.5 + n * 2 - Y.x * 95 - Y.vx * 7) * h; Y.vz += (fz * 1.5 + ay * .1 - Y.z * 95 - Y.vz * 7) * h; Y.x = clamp(Y.x + Y.vx * h, -.4, .4); Y.z = clamp(Y.z + Y.vz * h, -.4, .4); }
    // 帽子：绕领口小角度摆
    const tilt = (x: number, z: number, o: number) => { const l = Math.hypot(x, z, 1); qarc(qd, o, 0, 1, 0, x / l, 1 / l, z / l); }; tilt(H.x, H.z, 16); qmul(qd, 20, qd, 16, qd, 8); qrot(t, 0, qd, 20, hoodPv[0], hoodPv[1], hoodPv[2]); putMat(mats, iHood, qd, 20, qd[12] - t[0], qd[13] - t[1], qd[14] - t[2]);
    // 挡雨片：只能往外掀
    const ch = Math.cos(heading), sh = Math.sin(heading), Y = yokeS; let out = -(Y.x * sh + Y.z * ch), side = Y.x * ch - Y.z * sh; out = out < 0 ? out * .06 : out; rig.carry(rig.id.chest, yokePv[0], yokePv[1], yokePv[2], qd, 12); qaxis(t, 40, ch, 0, -sh, out); qaxis(t, 44, sh, 0, ch, -side * .35); qmul(t, 48, t, 40, t, 44); qmul(t, 52, t, 48, qd, 0); qrot(t, 0, t, 52, yokePv[0], yokePv[1], yokePv[2]); putMat(mats, iYoke, t, 52, qd[12] - t[0], qd[13] - t[1], qd[14] - t[2]);
    skirt.write(mats, pos.x, visY, pos.z);
  }

  function step(c: Ctx, dt: number, look = true) {
    const i = c.input, me = api, real = c.time.realDt; moved = 0;
    if (look && me.enabled) { const s = .0021 * (c.render.camera.fov / 60); if (i.mouse.dx || i.mouse.dy) moved = 1; me.yaw = wrap(me.yaw - i.mouse.dx * s); me.pitch = clamp(me.pitch - i.mouse.dy * s, -1.25, 1.2); }
    if (c.time.rewinding !== wasRewind) { wasRewind = c.time.rewinding; if (wasRewind) gest.set('rewind'); else if (gest.name === 'rewind') gest.set('idle'); }
    if (!ready) { cam.update(real, pos, me.yaw, me.pitch, { speed: 0, cast: 0, air: 0, crouch: 0, moved: false, enabled: true }); return; }
    let t0 = performance.now(), t1 = t0; const lap = (k: keyof typeof tm) => { t1 = performance.now(); tm[k] += (t1 - t0 - tm[k]) * .05; t0 = t1; }; const n = dt > .034 ? Math.ceil(dt / .034) : 1, h = dt / n; for (let k = 0; k < n; k++) { clock += h; move(h, me.enabled); lap('move'); if (hovering && gest.name === 'idle') gest.set('hover'); else if (!hovering && gest.name === 'hover') gest.set('idle'); gest.update(h); visY = grounded ? damp(visY, pos.y, 17, h) : pos.y; if (Math.abs(visY - pos.y) > .6) visY = pos.y; pose(h); lap('pose'); } // 掉帧时分段算，动作不跳
    rig.write(mats); cloth(dt); lap('cloth'); group.position.set(pos.x, visY, pos.z); group.updateMatrixWorld(true); gait.speed = Math.hypot(vel.x, vel.z); gait.grounded = grounded; gait.hover = hovering; gait.energy = energy;
    if (me.enabled) cam.update(real, v3.set(pos.x, visY, pos.z), me.yaw, me.pitch, { speed: gait.speed, cast: gest.name === 'hover' ? 0 : gest.active, air: airW, crouch: Math.max(0, gest.x[22]) + crouchJ, moved: moved > 0, enabled: true }); lap('cam'); CU.uClock.value = clock;
    const f = cam.fade(pos); CU.uFade.value = f; group.visible = f > .01 && !group.userData.off; contact.mesh.visible = true; while (blasts.length && clock - blasts[0].t > 1) blasts.shift();
  }

  // ---------------------------------------------------------------- 准星
  const o = new THREE.Vector3(), d = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const api = {
    name: 'player', pos, yaw: 0, pitch: -.06, enabled: true, gait,
    aim(max = 200) { // 从镜头射线求点，但起点挪到角色身前：镜头和角色之间的东西（电线杆、护栏）不会挡住准星
      const c = ctx.render.camera; c.getWorldDirection(d); const s = Math.max(0, (pos.x - c.position.x) * d.x + (pos.y + 1.2 - c.position.y) * d.y + (pos.z - c.position.z) * d.z) + .45; o.copy(c.position).addScaledVector(d, s); const h: Hit | null = D().raycast(o, d, max); return { point: h ? h.point.clone() : o.clone().addScaledVector(d, max), normal: h ? h.normal.clone() : up.clone(), hit: h };
    },
    hand(out: THREE.Vector3) { if (!ready) return out.set(pos.x, pos.y + 1.3, pos.z); const i = rig.id.handR; qrot(t, 0, rig.G, i * 4, -.075, -.035, 0); return out.set(pos.x + rig.P[i * 3] + t[0], visY + rig.P[i * 3 + 1] + t[1], pos.z + rig.P[i * 3 + 2] + t[2]); },
    pose(n: PoseName, w = 1) { gest.set(n, w); },
    /** 瞬移，测试和重置用 */
    warp(p: V3, yaw?: number, pitch?: number) { pos.set(...p); if (yaw !== undefined) { api.yaw = yaw; heading = yaw + Math.PI; } if (pitch !== undefined) api.pitch = pitch; hv = 0; grounded = true; place(); },
    /** 自检用：脚踝、脚尖离各自贴地高度的世界位置 */
    debug: () => ({ foot: (k: number) => { const i = feet[k].c * 3; return [pos.x + rig.P[i], visY + rig.P[i + 1] - rig.ankle, pos.z + rig.P[i + 2]]; }, toe: (k: number) => { const i = feet[k].toe * 3; return [pos.x + rig.P[i], visY + rig.P[i + 1] - rig.toeh, pos.z + rig.P[i + 2]]; }, mats: () => mats, skirt: () => skirt, visY: () => visY, group, lock: (k: number) => [+feet[k].on, feet[k].w, feet[k].dx, feet[k].dz, phase, feet[k].lf] }),
    init, update(c: Ctx) { step(c, c.time.rewinding ? c.time.realDt : Math.max(0, c.time.dt)); },
    stats: () => ({ speed: +gait.speed.toFixed(2), state: hovering ? 'hover' : grounded ? 'ground' : 'air', pose: gest.name, cam: +cam.dist.toFixed(2), hem: +(skirt?.jitter ?? 0).toFixed(3), ms: `移动${tm.move.toFixed(2)} 动作${tm.pose.toFixed(2)} 布${tm.cloth.toFixed(2)} 镜头${tm.cam.toFixed(2)}` }),
  }; void CORE;
  return api;
}
