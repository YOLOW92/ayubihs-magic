// 穿在身上的全部：读模型和贴图、建网格，每帧摆下摆（或裙子和长发）、挡雨片（或领结）、帽子（或刘海）、褶皱，新主角再加脸。index.ts 只叫 wear.step。
// model.json 里有 skirt.split 就是新主角的布局，没有就是旧雨衣；网址 gal=1 读 gal.json，没有这个文件就退回旧的。
import * as THREE from 'three';
import { gal } from '../core/flags';
import type { Ctx } from '../core/contracts';
import { grab, texOf } from '../load/tex';
import type { Body } from './act';
import { capeAngles, hoodSag } from './cape';
import { Dress } from './dress';
import { Face } from './face';
import { CU, coatMaterial, gearMaterial, skinMaterial } from './look';
import { MOODS, clothMaterial, hairMaterial, faceMaterial, shoeMaterial } from './look_gal';
import { clamp, noise1, qarc, qaxis, qmul, qnlerp, qrot, smooth, type F32 } from './qmath';
import type { React } from './react';
import { putMat, type ModelJson, type Rig } from './rig';
import { Skirt } from './skirt';

const T: Record<string, [new (b: ArrayBuffer, o: number, n: number) => ArrayLike<number>, number]> = { f4: [Float32Array, 4], i2: [Int16Array, 2], u2: [Uint16Array, 2], u1: [Uint8Array, 1], i1: [Int8Array, 1], u4: [Uint32Array, 4] };
export interface Files { mj: ModelJson; mb: ArrayBuffer; tex: Record<string, THREE.Texture> }
/** 新主角的贴图。缺哪张就用一个像素的平色顶上，不耽误进游戏。model.json 的 tex 可以改文件名，写 null 就是没有这张 */
const GAL: Record<string, [string, boolean, [number, number, number, number]]> = { c: ['gal_c.webp', true, [225, 225, 224, 255]], n: ['gal_n.webp', false, [128, 128, 255, 255]], orm: ['gal_orm.webp', false, [255, 200, 0, 255]], skin: ['gal_skin.webp', true, [226, 178, 156, 255]], skin_n: ['gal_skin_n.webp', false, [128, 128, 122, 255]], hair: ['gal_hair.webp', false, [150, 128, 128, 255]] };
export async function wearFiles(u: string): Promise<Files> {
  const set = (x: THREE.Texture, srgb: boolean) => { x.flipY = false; x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; x.anisotropy = 8; x.needsUpdate = true; return x; }, tex = (f: string, srgb = false) => grab(u + f).then(p => set(texOf(p), srgb));
  if (gal) try {
    const ok = async (f: string) => { const r = await fetch(u + f); if (!r.ok) throw new Error(f + ' ' + r.status); return r; }, [mj, mb] = await Promise.all([ok('gal.json').then(r => r.json() as Promise<ModelJson>), ok('gal.bin').then(r => r.arrayBuffer())]), out: Files['tex'] = {}; { let need = 0; for (const m of Object.values(mj.meshes)) for (const a of Object.values(m.attr)) need = Math.max(need, a.off + a.n * T[a.type][1]); if (mb.byteLength < need) throw new Error(`gal.bin 不完整：${mb.byteLength} / ${need}`); } /* 有的服务器缺文件时回一个网页，只看状态码看不出来 */
    await Promise.all(Object.entries(GAL).map(async ([k, [f, srgb, px]]) => { const n = mj.tex && k in mj.tex ? mj.tex[k] : f, flat = () => set(new THREE.DataTexture(new Uint8Array(px), 1, 1), srgb); out[k] = n ? await tex(n, srgb).catch(() => { console.warn('新主角缺贴图，先用平色：', n); return flat(); }) : flat(); })); return { mj, mb, tex: out };
  } catch (e) { console.warn('新主角的模型没读到，先穿雨衣：', String(e)); }
  const [mj, mb, n, orm, f, skin] = await Promise.all([fetch(u + 'model.json').then(r => r.json() as Promise<ModelJson>), fetch(u + 'model.bin').then(r => r.arrayBuffer()), tex('coat_n.webp'), tex('coat_orm.webp'), tex('coat_f.webp'), tex('skin.webp', true)]); return { mj, mb, tex: { n, orm, f, skin } };
}

/** 安全裤裤脚有多高：gear 里料子是布的那些点的最低处 */
function shorts(mj: ModelJson, mb: ArrayBuffer) { const a = mj.meshes.gear.attr, P = new Float32Array(mb, a.position.off, a.position.n), X = new Uint16Array(mb, a.aux.off, a.aux.n); let y = 9; for (let i = 0; i < P.length / 3; i++) if (X[i * 2 + 1] < 13000 && P[i * 3 + 1] > .4) y = Math.min(y, P[i * 3 + 1]); return y; }
export class Wear {
  readonly cloth: Skirt | Dress; readonly mats: F32; readonly meshes: Record<string, THREE.SkinnedMesh> = {}; /** 眨眼、转眼珠、表情。旧模型没有 */ readonly face: Face | null; readonly gal: boolean;
  private skel: THREE.Skeleton; private iHood: number; private iYoke: number; private hoodPv: number[]; private yokePv: number[]; private core = 0; private t = new Float32Array(64); private qd = new Float32Array(24); private capeV = new Float32Array(4); private sagV = new Float32Array(2); private wind = { x: 1.0, y: 0, z: .45 };
  private hoodS = { x: 0, z: 0, vx: 0, vz: 0, px: 0, py: 0, pz: 0, ux: 0, uz: 0, uy: 0 }; private yokeS = { o: 0, s: 0, vo: 0, vs: 0 };
  constructor(private ctx: Ctx, { mj, mb, tex }: Files, private rig: Rig, group: THREE.Group, private react: React, private B: Body) {
    const low = ctx.quality?.level === 'low'; this.gal = rig.gal; this.iHood = rig.nB; this.iYoke = this.iHood + 1; this.hoodPv = mj.hoodPivot; this.yokePv = mj.yokePivot; this.cloth = this.gal ? new Dress(mj, rig, this.iHood + 2) : new Skirt(mj, rig, this.iHood + 2); this.face = this.gal ? new Face(ctx, rig) : null;
    const skel = this.skel = new THREE.Skeleton(mj.bones.map(() => new THREE.Bone())); skel.computeBoneTexture(); this.mats = skel.boneMatrices as Float32Array; skel.update = () => { skel.boneTexture!.needsUpdate = true; };
    const M: Record<string, THREE.Material> = this.gal ? { coat: clothMaterial(tex.c, tex.n, tex.orm), gear: shoeMaterial(), skin: faceMaterial(tex.skin, tex.skin_n, MOODS.map(k => !!mj.meshes.skin?.attr[k]), shorts(mj, mb), mj.eyes), hair: hairMaterial(tex.hair, low) } : { coat: coatMaterial(tex.n, tex.orm, tex.f, low), gear: gearMaterial(), skin: skinMaterial(tex.skin) }, I = new THREE.Matrix4();
    for (const [k, m] of Object.entries(mj.meshes)) {
      const g = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(m.attr)) { const [K] = T[a.type], arr = new K(mb, a.off, a.n) as never, at = new THREE.BufferAttribute(arr, a.size, a.norm); if (n === 'index') g.setIndex(at); else g.setAttribute(n === 'color' ? 'gcol' : n, at); }
      const o = new THREE.SkinnedMesh(g, M[k]); o.bindMode = THREE.DetachedBindMode; o.bind(skel, I); o.frustumCulled = false; o.castShadow = o.receiveShadow = true; o.userData.reflect = true; o.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.5); o.name = 'char_' + k; group.add(o); this.meshes[k] = o;
      if (k === 'hair' && m.core) this.core = m.core * 3;
    }
  }
  reset() { this.cloth.reset(); }
  /** 骨架算好以后叫一次：写骨头矩阵，再摆不跟骨头走的那些。visY 画面上脚底的高度，kneel 单膝跪地几成；后三个给脸：准星朝向、俯仰、施法几成 */
  step(dt: number, clock: number, visY: number, kneel: number, aimY: number, aimP: number, busy: number) {
    const low = this.ctx.quality?.level === 'low'; if (this.core) this.meshes.hair.geometry.setDrawRange(0, low ? this.core : Infinity);
    this.rig.write(this.mats); if (!this.gal) this.slim(); this.hang(dt, clock, visY, kneel); if (!this.gal) this.creases(); this.face?.step(dt, clock, low, aimY, aimP, busy, (this.cloth as Dress).hairV);
  }
  // ---------------------------------------------------------------- 帽子、挡雨片、下摆
  private hang(dt: number, clock: number, visY: number, kneel: number) {
    const { rig, mats, t, qd, hoodS: H, yokeS: Y, hoodPv, yokePv, wind, react, gal } = this, { pos, vel, heading, grounded } = this.B; this.cloth.step(dt, pos.x, visY, pos.z, wind, heading, react.gust, grounded ? 0 : vel.y, Math.max(0, kneel)); const ch = Math.cos(heading), sh = Math.sin(heading); rig.delta(rig.id.chest, qd, 0); rig.delta(rig.id.head, qd, 4);
    if (gal) { for (let k = 0; k < 4; k++) qd[8 + k] = qd[4 + k]; rig.carry(rig.id.head, hoodPv[0], hoodPv[1], hoodPv[2], qd, 12); } /* 刘海长在头上 */ else { qnlerp(qd, 8, qd, 0, qd, 4, .88); rig.carry(rig.id.neck, hoodPv[0], hoodPv[1], hoodPv[2], qd, 12); } const wx = qd[12] + pos.x, wy = qd[13] + visY, wz = qd[14] + pos.z;
    if (dt > 0) {
      const cl = (v: number) => clamp(v, -30, 30), ux = (wx - H.px) / dt, uy = (wy - H.py) / dt, uz = (wz - H.pz) / dt, ax = cl((ux - H.ux) / dt), az = cl((uz - H.uz) / dt), ay = cl((uy - H.uy) / dt); H.px = wx; H.py = wy; H.pz = wz; H.ux = ux; H.uy = uy; H.uz = uz; react.gust(wx, wy, wz, t); const rx_ = wind.x + t[0] - ux, rz_ = wind.z + t[2] - uz, V = Math.hypot(rx_, rz_), fx = rx_ * .6 - ax * .55, fz = rz_ * .6 - az * .55;
      // 风越大抖得越快越狠：挡雨片下沿会掀起来啪啪地打
      const fr = 1.6 + Math.min(V, 14) * .28, n1 = noise1(clock * fr * 2, 21), n2 = noise1(clock * fr * 3.1, 22), rough = Math.min(V, 16), out = (gal ? 1 : -1) * (fx * sh + fz * ch), sd = fx * ch - fz * sh, sub = Math.max(1, Math.ceil(dt * 120)), h = Math.min(dt, .1) / sub;
      for (let s = 0; s < sub; s++) { H.vx += (fx * 1.25 + n1 * rough * .55 - H.x * 150 - H.vx * 9) * h; H.vz += (fz * 1.25 + n2 * rough * .5 - H.z * 150 - H.vz * 9) * h; H.x = clamp(H.x + H.vx * h, -.24, .24); H.z = clamp(H.z + H.vz * h, -.24, .24);
        const lift = out * 1.9 + Math.abs(sd) * .7 + Math.max(0, t[1]) * 2 + (n1 + n2 * .7) * rough * 1.35 + ay * .14; Y.vo += (lift - Y.o * 62 - Y.vo * 5) * h; Y.o += Y.vo * h; if (Y.o < 0) { Y.o = 0; if (Y.vo < 0) Y.vo *= -.25; } else if (Y.o > .52) { Y.o = .52; if (Y.vo > 0) Y.vo = 0; } Y.vs += (sd * 1.7 + n2 * rough * .7 - Y.s * 80 - Y.vs * 6) * h; Y.s = clamp(Y.s + Y.vs * h, -.35, .35); }
    }
    // 帽子绕领口、刘海绕发际线，小角度摆
    const { sagV, capeV } = this; hoodSag(rig, sagV, gal ? .22 : .16); let hx = H.x + sagV[0], hz = H.z + sagV[1]; if (gal) { /* 发梢往脸里去的那份收住，不然扎进额头 */ qrot(t, 0, qd, 8, 0, 0, 1); const l = Math.hypot(t[0], t[2]) || 1, fx = t[0] / l, fz = t[2] / l, k = hx * fx + hz * fz - .03; if (k > 0) { hx -= fx * k; hz -= fz * k; } }
    { const l = Math.hypot(hx, hz, 1); qarc(qd, 16, 0, 1, 0, hx / l, 1 / l, hz / l); } qmul(qd, 20, qd, 16, qd, 8); qrot(t, 0, qd, 20, hoodPv[0], hoodPv[1], hoodPv[2]); putMat(mats, this.iHood, qd, 20, qd[12] - t[0], qd[13] - t[1], qd[14] - t[2]);
    // 挡雨片、领结：只能往外掀；手臂抬起时挡雨片顺着肩胛一起张开，免得边插进背里
    const G = rig.G, armUp = (b: string, s: number) => { qrot(t, 0, G, rig.id[b] * 4, s, 0, 0); return smooth(-.35, .55, t[1]); }, au = gal ? 0 : Math.max(armUp('uparmL', 1), armUp('uparmR', -1)); rig.carry(rig.id.chest, yokePv[0], yokePv[1], yokePv[2], qd, 12); rig.delta(rig.id.chest, qd, 0); qrot(t, 4, qd, 0, 1, 0, 0); const rxx = t[4], rxy = t[5], rxz = t[6]; qrot(t, 4, qd, 0, 0, 0, 1);
    capeAngles(rig, Y.o, Y.s, au, capeV, gal ? 1 : -1); qaxis(t, 40, rxx, rxy, rxz, gal ? -capeV[0] : capeV[0]); qaxis(t, 44, t[4], t[5], t[6], -capeV[1] * (gal ? .25 : .35)); qmul(t, 48, t, 40, t, 44); qmul(t, 52, t, 48, qd, 0); qrot(t, 0, t, 52, yokePv[0], yokePv[1], yokePv[2]); putMat(mats, this.iYoke, t, 52, qd[12] - t[0], qd[13] - t[1], qd[14] - t[2]);
    this.cloth.write(mats, pos.x, visY, pos.z);
  }
  /** 只给旧雨衣：大腿抬过胯时，裤子的大腿段收细、往后让一点，深蹲、弓步、爬起时不从前襟和口袋那儿顶出来（那一段本来就盖在衣服里）。新主角的腿露在外面，不许收 */
  private slim() {
    const { rig, mats, t } = this, G = rig.G, bp = rig.bp; for (let h = 0; h < 2; h++) { const i = h ? rig.id.thighR : rig.id.thighL, c = h ? rig.id.calfR : rig.id.calfL; qrot(t, 0, G, 0, 0, -1, 0); const x = rig.P[c * 3] - rig.P[i * 3], y = rig.P[c * 3 + 1] - rig.P[i * 3 + 1], z = rig.P[c * 3 + 2] - rig.P[i * 3 + 2], k = smooth(.62, -.05, (x * t[0] + y * t[1] + z * t[2]) / rig.len[c]); if (k < .01) continue;
      const o = i * 16, q = 1 - .24 * k, bx = bp[i * 3] * (1 - q), bz = bp[i * 3 + 2] * (1 - q) - .014 * k; for (let r = 0; r < 3; r++) { mats[o + 12 + r] += mats[o + r] * bx + mats[o + 8 + r] * bz; mats[o + r] *= q; mats[o + 8 + r] *= q; } }
  }
  /** 只给旧雨衣：关节弯了多少，给材质混第二张褶皱法线，左右肘、左右腋下、腰 */
  private creases() {
    const { rig, t } = this, G = rig.G, id = rig.id, bend = (a: string, b: string, s: number) => { qrot(t, 0, G, id[a] * 4, s, 0, 0); qrot(t, 3, G, id[b] * 4, s, 0, 0); return Math.acos(clamp(t[0] * t[3] + t[1] * t[4] + t[2] * t[5], -1, 1)); }, lift = (a: string, s: number) => { qrot(t, 0, G, id[a] * 4, s, 0, 0); qrot(t, 3, G, id.chest * 4, 0, 1, 0); return Math.acos(clamp(-(t[0] * t[3] + t[1] * t[4] + t[2] * t[5]), -1, 1)); };
    const F = CU.uFold.value; F.set(smooth(.45, 1.7, bend('uparmL', 'loarmL', 1)), smooth(.45, 1.7, bend('uparmR', 'loarmR', -1)), smooth(.5, 1.7, lift('uparmL', 1)), smooth(.5, 1.7, lift('uparmR', -1))); qrot(t, 0, G, 0, 0, 1, 0); qrot(t, 3, G, id.chest * 4, 0, 1, 0); CU.uWaist.value = smooth(.18, .8, Math.acos(clamp(t[0] * t[3] + t[1] * t[4] + t[2] * t[5], -1, 1)));
  }
}
