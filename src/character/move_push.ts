// 起跳蹬地：按下那一帧身体就已经在往上走（操控不等动作），画面上先沉一下，脚掌钉在起跳点，由真实腿长蹬直、踮起脚尖，再离地。
import { BI, type Body } from './act';
import { qarc, qmul, qmulInv, qrot, type F32 } from './qmath';
import type { Pose, Rig } from './rig';

/** 原地跳：画面上的胯比胶囊低多少（米），从按下起每 1/60 秒一个数。胯自己的走法是 先沉 12 厘米 → 0.12 秒左右腿蹬直 → 到最高点前追平 */
const DIP = [0, .110, .225, .325, .395, .430, .430, .405, .372, .334, .292, .250, .210, .174, .142, .114, .090, .070, .053, .039, .027, .017, .009, .003, 0];
export const PUSH = (DIP.length - 1) / 60;
export const dipAt = (t: number) => { const f = t * 60, i = Math.floor(f); return i < 0 ? 0 : i >= DIP.length - 1 ? 0 : DIP[i] + (DIP[i + 1] - DIP[i]) * (f - i); };

export class Push {
  /** 钉住的脚掌（世界）、当时脚和脚趾的世界朝向 */
  private ball = new Float32Array(6); private qF = new Float32Array(8); private qT = new Float32Array(8); private t = new Float32Array(72); readonly on = [false, false]; private a = [0, 0];
  constructor(private rig: Rig) {}
  /** 起跳那一刻，踩在地上的脚记下来 */
  grab(b: Body, only: number) { const { rig } = this, { P, G, id } = rig; for (let s = 0; s < 2; s++) { const f = id[s ? 'footR' : 'footL'], e = id[s ? 'toeR' : 'toeL'], low = P[f * 3 + 1] + b.visY - b.pos.y < rig.ankle + .06 && 1 - 2 * (G[f * 4] * G[f * 4] + G[f * 4 + 2] * G[f * 4 + 2]) > .85 && Math.hypot(P[e * 3] - P[0], P[e * 3 + 2] - P[2]) < .4; /* 脚放平、离得不远才钉 */ this.on[s] = low && (only < 0 || only === s); this.a[s] = 0; if (!this.on[s]) continue; this.ball[s * 3] = P[e * 3] + b.pos.x; this.ball[s * 3 + 1] = P[e * 3 + 1] + b.visY; this.ball[s * 3 + 2] = P[e * 3 + 2] + b.pos.z; for (let k = 0; k < 4; k++) { this.qF[s * 4 + k] = G[f * 4 + k]; this.qT[s * 4 + k] = G[e * 4 + k]; } } }
  drop() { this.on[0] = this.on[1] = false; }
  /** 姿势里把钉着的脚留在原地。够不着就踮脚，踮到头就放开 */
  pose(p: Pose, b: Body) {
    const { rig, t } = this, c = Math.cos(b.heading), n = Math.sin(b.heading);
    for (let s = 0; s < 2; s++) { if (!this.on[s]) continue; const A = s ? BI.thighR : BI.thighL, C = A + 1, F = A + 2, T = A + 3, oa = rig.core[A] * 3, oc = rig.core[C] * 3, of = rig.core[F] * 3, ot = rig.core[T] * 3, O = rig.off;
      // 世界 → 身体坐标
      const wx = this.ball[s * 3] - b.pos.x, bx = wx * c - (this.ball[s * 3 + 2] - b.pos.z) * n, by = this.ball[s * 3 + 1] - b.pos.y, bz = wx * n + (this.ball[s * 3 + 2] - b.pos.z) * c; t[0] = 0; t[1] = -Math.sin(b.heading / 2); t[2] = 0; t[3] = Math.cos(b.heading / 2); qmul(t, 4, t, 0, this.qF, s * 4); qmul(t, 8, t, 0, this.qT, s * 4);
      qrot(t, 12, p, 3, O[oa], O[oa + 1], O[oa + 2]); const hx = p[0] + t[12], hy = p[1] + t[13], hz = p[2] + t[14]; qmul(t, 16, p, 3, p, 3 + A * 4); qmul(t, 20, t, 16, p, 3 + C * 4); // 大腿、小腿的朝向
      qrot(t, 24, t, 16, O[oc], O[oc + 1], O[oc + 2]); qrot(t, 27, t, 20, O[of], O[of + 1], O[of + 2]); const l1 = Math.hypot(t[24], t[25], t[26]), l2 = Math.hypot(t[27], t[28], t[29]), R = (l1 + l2) * .988; qrot(t, 30, t, 4, 0, 0, 1); const fl = Math.hypot(t[30], t[32]) || 1, ax = t[32] / fl, az = -t[30] / fl;
      let a = 0, dx = 0, dy = 0, dz = 0, d = 9; const top = Math.min(1.0, this.a[s] + .42); for (; a <= top; a += .04) { const k = Math.sin(a / 2); t[36] = ax * k; t[37] = 0; t[38] = az * k; t[39] = Math.cos(a / 2); qmul(t, 40, t, 36, t, 4); qrot(t, 33, t, 40, O[ot], O[ot + 1], O[ot + 2]); dx = bx - t[33] - hx; dy = by - t[34] - hy; dz = bz - t[35] - hz; d = Math.hypot(dx, dy, dz); if (d <= R) break; }
      if (a > top) { this.on[s] = false; continue; } this.a[s] = a; dx /= d; dy /= d; dz /= d;
      // 膝盖始终朝脚尖那边弯，动作原来的方向只留左右那一点（全听动作的话，脚在身前、腿快伸直时会往后折）
      const fx = t[30] / fl, fz = t[32] / fl, sd = (t[24] * fz - t[26] * fx) * .8; let k = 0, ex = fx * .3 + fz * sd, ey = 0, ez = fz * .3 - fx * sd; k = ex * dx + ey * dy + ez * dz; ex -= k * dx; ey -= k * dy; ez -= k * dz; k = 1 / (Math.hypot(ex, ey, ez) || 1); const u = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - u * u)), nx = dx * u + ex * k * h, ny = dy * u + ey * k * h, nz = dz * u + ez * k * h;
      qarc(t, 44, t[24] / l1, t[25] / l1, t[26] / l1, nx / l1, ny / l1, nz / l1); qmul(t, 48, t, 44, t, 16); qrot(t, 52, t, 44, t[27], t[28], t[29]); qarc(t, 56, t[52] / l2, t[53] / l2, t[54] / l2, (dx * d - nx) / l2, (dy * d - ny) / l2, (dz * d - nz) / l2); qmul(t, 60, t, 44, t, 20); qmul(t, 64, t, 56, t, 60);
      qmulInv(p, 3 + A * 4, p, 3, t, 48); qmulInv(p, 3 + C * 4, t, 48, t, 64); qmulInv(p, 3 + F * 4, t, 64, t, 40); qmulInv(p, 3 + T * 4, t, 40, t, 8);
    }
  }
}
