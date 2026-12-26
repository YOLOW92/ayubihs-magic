// 人横过来有一米七长，挡墙的竖胶囊只有 0.3 米粗，头、脚、手会插进墙里。这里从胯往头、往脚、往要去的方向轮流打水平射线，记住墙面，身体哪个部位越过墙面就把整个人推回来；手单独收回来。
import { BI, type Body, type Sense } from './act';
import type { Mini } from './feel_rig';
import type { Pose } from './rig';
import { qrot, type F32 } from './qmath';
/** 部位离骨头多厚（连衣服） */
const FAT: [number, number][] = [[BI.head, .13], [BI.neck, .11], [BI.chest, .15], [BI.hips, .14], [BI.loarmL, .07], [BI.loarmR, .07], [BI.calfL, .07], [BI.calfR, .07], [BI.footL, .07], [BI.footR, .07], [BI.toeL, .07], [BI.toeR, .07]];
const THIN: [number, number][] = [[BI.head, .11], [BI.neck, .09], [BI.chest, .125], [BI.hips, .12], [BI.loarmL, .05], [BI.loarmR, .05], [BI.calfL, .065], [BI.calfR, .065], [BI.footL, .07], [BI.footR, .07], [BI.toeL, .07], [BI.toeR, .07]];
/** 一面墙只管打中的地方左右这么宽（柱子、车头不是无限长的墙） */
const WIDE = .55;
export class Wall {
  /** 三面墙：x z 法线x 法线z 有没有 */ private w: F32 = new Float32Array(15); private n = 0; private t: F32 = new Float32Array(8);
  constructor(private m: Mini) { }
  reset() { this.w.fill(0); this.n = 0; }
  /** 每步一条射线，轮流：头那边、脚那边、速度方向。先调过 m.fk */
  private scan(s: Sense, b: Body) {
    const { P } = this.m, w = this.w, k = this.n = (this.n + 1) % 3, o = k * 5; let x = 0, z = 0, far = .3; if (k === 0) { x = P[BI.head * 3]; z = P[BI.head * 3 + 2]; } else if (k === 1) { const l = BI.footL * 3, r = BI.footR * 3, i = P[l] * P[l] + P[l + 2] * P[l + 2] > P[r] * P[r] + P[r + 2] * P[r + 2] ? l : r; x = P[i]; z = P[i + 2]; } else { x = b.vel.x * .12; z = b.vel.z * .12; far = 1.1; }
    const l = Math.sqrt(x * x + z * z); w[o + 4] = 0; if (l < .08) return; const h = s.ray(b.pos.x, b.pos.y + Math.max(.35, Math.min(P[1], 1.1)), b.pos.z, x / l, 0, z / l, l + far); if (h < 0) return; const nx = s.rayN[0], nz = s.rayN[2], q = Math.sqrt(nx * nx + nz * nz); if (q < .75) return; w[o] = b.pos.x + x / l * h; w[o + 1] = b.pos.z + z / l * h; w[o + 2] = nx / q; w[o + 3] = nz / q; w[o + 4] = 1;
  }
  /** 越过墙面多深（米，≤0 是没越过） */
  private deep(o: number, x: number, z: number, r: number) { const w = this.w, dx = x - w[o], dz = z - w[o + 1], side = dx * w[o + 3] - dz * w[o + 2]; return side > WIDE || side < -WIDE ? -1 : r - dx * w[o + 2] - dz * w[o + 3]; }
  keep(s: Sense, b: Body, p: Pose, air: boolean, dt: number) {
    this.scan(s, b); const { m, w, t } = this, { P, G } = m, { pos, vel } = b, F = m.gal ? THIN : FAT; let any = false;
    for (let k = 0; k < 3; k++) { const o = k * 5; if (!w[o + 4]) continue; let e = 0; for (let i = 0; i < F.length; i++) { const q = F[i][0] * 3, d = this.deep(o, pos.x + P[q], pos.z + P[q + 2], F[i][1]); if (d > e) e = d; } if (e <= 0) continue; any = true;
      const c = Math.min(e, Math.max(.10, e * 14 * dt), .5), nx = w[o + 2], nz = w[o + 3]; pos.x += nx * c; pos.z += nz * c; const v = vel.x * nx + vel.z * nz; if (v < 0) { const u = air ? 1.12 : 1; vel.x -= nx * v * u; vel.z -= nz * v * u; } }
    for (let h = 0; h < 2; h++) { // 手
      const a = h ? BI.uparmR : BI.uparmL, i = a + 2, q = i * 3; qrot(t, 0, G, i * 4, h ? -.14 : .14, 0, 0); let x = 0, z = 0; for (let k = 0; k < 3; k++) { const o = k * 5; if (!w[o + 4]) continue; const e = Math.max(this.deep(o, pos.x + P[q] + x, pos.z + P[q + 2] + z, .05), this.deep(o, pos.x + P[q] + t[0] + x, pos.z + P[q + 2] + t[2] + z, .02)); if (e > 0) { x += w[o + 2] * e; z += w[o + 3] * e; } }
      if (x || z) { m.reach(p, a, P[q] + x, P[q + 1], P[q + 2] + z, 0, -1, 0, .05); any = true; } }
    return any;
  }
}
