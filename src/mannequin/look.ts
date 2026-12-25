// 画面：把物理给的位姿写进槽位矩阵，管伤痕（焦、霜、灰）。伤痕存"起始时刻 + 原量 → 现量"，着色器按 now 走过渡；历史一个定长栈，倒流时弹出、写回原量。
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { DummyBatch, LOD, Rows, Slots } from './batch';
import type { LinkX } from './link';
import type { Pack } from './load';
import { createMaterials, PAINTS } from './material';
import { FRAGS, INST, PARTS, SLOTS, type Look } from './types';

const LOG = 1024, T = new Float64Array(8), qa = new THREE.Quaternion(), va = new THREE.Vector3();
export interface LookX extends Look { /** 现在结了多少霜 0..1 */ frost(d: number): number }
export function createLook(ctx: Ctx, pack: Pack, link: LinkX): LookX {
  const n = link.count, r = ctx.render.renderer, S = new Slots(n, r), data = new Float32Array(INST * 4 * Math.ceil(n / INST) * 4), inst = new THREE.DataTexture(data, INST * 4, Math.ceil(n / INST), THREE.RGBAFormat, THREE.FloatType), ir = new Rows(inst, INST, r); inst.needsUpdate = true;
  const M = createMaterials(ctx, pack, inst), cam = ctx.render.camera, solid = new DummyBatch(S, pack.geo, M.solid, cam, r, false), clear = new DummyBatch(S, pack.geo, M.clear, cam, r, true);
  solid.name = 'dummies'; clear.name = 'dummies-clear'; solid.castShadow = solid.receiveShadow = clear.receiveShadow = true; for (const b of [solid, clear]) { b.layers.set(2); b.userData.reflect = true; b.updateMatrixWorld(true); ctx.render.scene.add(b); }
  /** 每个人偶整体的包围球（人偶坐标） */
  const ball = new Float32Array(n * 4), frag = new Float32Array(n * FRAGS * 4), part = new Float32Array(n * PARTS * 4), rowOf = pack.file.recipes;
  for (let d = 0; d < n; d++) {
    const R = link.recipe(d), sp = link.spot(d), lo = [9, 9, 9], hi = [-9, -9, -9]; S.bind(d, R); for (const p of R.parts) { part.set([...p.c, p.r], (d * PARTS + p.i) * 4); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.c[k] - p.r); hi[k] = Math.max(hi[k], p.c[k] + p.r); } } R.frags.forEach((f, j) => { if (j < FRAGS) frag.set([...f.c, f.r], (d * FRAGS + j) * 4); });
    const c = [0, 1, 2].map(k => (lo[k] + hi[k]) / 2); let rad = 0; for (const p of R.parts) rad = Math.max(rad, Math.hypot(p.c[0] - c[0], p.c[1] - c[1], p.c[2] - c[2]) + p.r); ball.set([...c, rad], d * 4);
    // 配色：先按摆放表的偏好，相邻的别撞色（见 paint）
    const o = d * 16, u = (sp.seed * 91.7) % 1; let paint = PAINTS.findIndex(p => u < p[4]); if (paint < 0) paint = 0; if (paint === 5 && R.clear) paint = 3; /* 撑伞的不用黑亮漆：伞下看着像脸全黑了 */ data[o] = pickRow(d) + rowOf.indexOf(R) * 256; data[o + 1] = sp.seed; data[o + 2] = sp.indoor ?? 0; data[o + 3] = paint; data[o + 4] = data[o + 7] = data[o + 10] = -1e6; data[o + 15] = 1;
  }
  /** 三米内不同配色行 */
  function pickRow(d: number) { const L = link.recipe(d).palettes, me = link.at[d].at, near = new Set<number>(); for (let e = 0; e < d; e++) { const p = link.at[e].at; if ((p[0] - me[0]) ** 2 + (p[2] - me[2]) ** 2 < 12) near.add(data[e * 16] % 256); } const s = Math.floor(link.spot(d).seed * 7919); for (let k = 0; k < L.length; k++) { const c = L[(s + k) % L.length]; if (!near.has(c)) return c; } return L[s % L.length]; }
  // 伤痕历史：每条 [时刻, 人偶号, 四个纹素里 12 个数的原值]
  const H = new Float64Array(LOG * 14); let hn = 0, h0 = 0;
  const draw = (d: number) => {
    const k = link.at[d].scale, s = d * SLOTS; if (link.state[d] !== 2) { link.whole(d, T); const b = d * 4; S.split[d] = 0; S.place(s, T[0], T[1], T[2], T[3], T[4], T[5], T[6], k, ball[b], ball[b + 1], ball[b + 2], ball[b + 3]); return; }
    S.split[d] = 1; for (let q = 0; q < PARTS + FRAGS; q++) { const on = link.part(d, q, T); S.on[s + 1 + q] = on ? 1 : 0; if (!on) continue; const C = q < PARTS ? part : frag, i = (q < PARTS ? d * PARTS + q : d * FRAGS + q - PARTS) * 4, w = k * T[7], cx = C[i], cy = C[i + 1], cz = C[i + 2], qx = T[3], qy = T[4], qz = T[5], qw = T[6], x = cx * w, y = cy * w, z = cz * w, tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x); S.place(s + 1 + q, T[0] - (x + qw * tx + qy * tz - qz * ty), T[1] - (y + qw * ty + qz * tx - qx * tz), T[2] - (z + qw * tz + qx * ty - qy * tx), qx, qy, qz, qw, w, cx, cy, cz, C[i + 3]); }
  };
  for (let d = 0; d < n; d++) draw(d); S.upload();
  const undo = () => { const i = (--hn % LOG) * 14, o = H[i + 1] * 16 + 4; for (let k = 0; k < 12; k++) data[o + k] = H[i + 2 + k]; ir.mark(H[i + 1]); };
  return {
    update(now) { while (hn > h0 && H[((hn - 1) % LOG) * 14] > now + 1e-6) undo(); for (let i = 0; i < link.nDirty; i++) draw(link.dirty[i]); if (link.nDirty) S.upload(); ir.flush(); },
    scar(d, ch, birth, amount, at: V3, radius) {
      const o = d * 16 + 4, now = ch === 0 ? data[o + 1] : ch === 1 ? data[o + 4] : data[o + 7]; if (amount <= now + 0.02) return; const i = (hn % LOG) * 14; H[i] = ctx.time.now; H[i + 1] = d; for (let k = 0; k < 12; k++) H[i + 2 + k] = data[o + k]; hn++; if (hn - h0 > LOG) h0 = hn - LOG;
      if (ch === 0) { // 过渡走到一半又挨一下：从看得见的那个量接着走
        const a = Math.min(1, Math.max(0, (birth - data[o]) / 1.1)), e = a * a * (3 - 2 * a); data[o + 2] += (data[o + 1] - data[o + 2]) * e; data[o] = birth; data[o + 1] = amount; link.whole(d, T); qa.set(-T[3], -T[4], -T[5], T[6]); if (link.state[d] === 2 && link.centre(d, 3, T)) { va.set(at[0] - T[0], at[1] - T[1], at[2] - T[2]).applyQuaternion(qa.set(-T[3], -T[4], -T[5], T[6])); va.y += 1.2; } else va.set(at[0] - T[0], at[1] - T[1], at[2] - T[2]).applyQuaternion(qa);
        // 中心收到身边半米：半径是从那里往里烧多深
        const l = va.length(); const y = Math.min(1.7, Math.max(0.1, va.y)), h = Math.hypot(va.x, va.z) || 1, k = Math.min(1, 0.45 / h); data[o + 8] = va.x * k; data[o + 9] = y; data[o + 10] = va.z * k; data[o + 11] = 0.25 + radius * amount ** 1.5 + (l < 1 ? 0.35 : 0);
      } else if (ch === 1) { const a = Math.min(1, Math.max(0, (birth - data[o + 3]) / 1.6)), e = a * a * (3 - 2 * a); data[o + 5] += (data[o + 4] - data[o + 5]) * e; data[o + 3] = birth; data[o + 4] = amount; } else { data[o + 6] = birth; data[o + 7] = amount; } ir.mark(d);
    },
    frost: d => data[d * 16 + 8],
    prune(now) { while (hn > h0 && H[((hn - 1) % LOG) * 14] > now) undo(); }, reset() { while (hn > h0) undo(); hn = h0 = 0; },
    stats() { const o = { draws: +(solid.draws / Math.max(1, solid.passes)).toFixed(1), passes: solid.passes + clear.passes, tris: Math.round(solid.tris / Math.max(1, solid.passes)), scars: hn - h0, lod0: LOD.a }; solid.passes = solid.draws = solid.tris = clear.passes = clear.draws = clear.tris = 0; return o; },
  };
}
