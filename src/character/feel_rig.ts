// 受力层自己的小骨架工具：只算 22 根核心骨。姿势（局部四元数）进、姿势出，不碰 rig 里正在画的那一份。
import { CORE, type Pose, type Rig } from './rig';
import { qarc, qaxis, qbasis, qmul, qmulInv, qnlerp, qrot, type F32 } from './qmath';
import { BI } from './act';
/** 骨头左右对调的下标 */
const MIRROR = [0, 1, 2, 3, 4, 5, 14, 15, 16, 17, 18, 19, 20, 21, 6, 7, 8, 9, 10, 11, 12, 13];
/** 会碰地的部位离骨头中心多厚（米，连衣服）。真模型量过，雨衣后背和挡雨片比动捕清理时用的（feel.py 的 FAT）厚三四厘米。最后一个是头顶 */
const FAT: [number, number][] = [[BI.hips, .15], [BI.spine2, .155], [BI.chest, .16], [BI.neck, .11], [BI.head, .115], [BI.uparmL, .09], [BI.uparmR, .09], [BI.loarmL, .07], [BI.loarmR, .07], [BI.handL, .025], [BI.handR, .025], [BI.calfL, .062], [BI.calfR, .062], [BI.toeL, .035], [BI.toeR, .035], [BI.footL, .055], [BI.footR, .055]];
/** 新主角只穿衬衫，薄一圈。头顶另算 */
const THIN: [number, number][] = [[BI.hips, .115], [BI.spine2, .115], [BI.chest, .125], [BI.neck, .08], [BI.head, .09], [BI.uparmL, .055], [BI.uparmR, .055], [BI.loarmL, .045], [BI.loarmR, .045], [BI.handL, .025], [BI.handR, .025], [BI.calfL, .055], [BI.calfR, .055], [BI.toeL, .035], [BI.toeR, .035], [BI.footL, .055], [BI.footR, .055]];
export class Mini {
  readonly G = new Float32Array(CORE * 4); readonly P = new Float32Array(CORE * 3); private par: number[]; private off = new Float32Array(CORE * 3); private len = new Float32Array(CORE); private t = new Float32Array(48); private m = new Float32Array(3 + CORE * 4);
  /** 新主角的身材 */ readonly gal: boolean;
  constructor(rig: Rig) { this.gal = rig.gal; const at = new Map(rig.core.map((b, i) => [b, i])); this.par = rig.core.map(b => { const p = rig.par[b]; return p < 0 ? -1 : at.get(p)!; }); rig.core.forEach((b, i) => { for (let k = 0; k < 3; k++) this.off[i * 3 + k] = i ? rig.off[b * 3 + k] : 0; this.len[i] = Math.hypot(this.off[i * 3], this.off[i * 3 + 1], this.off[i * 3 + 2]); }); }
  /** 正向运动学。h 朝向；结果相对角色脚底点、世界轴向 */
  fk(p: Pose, h: number) { const { G, P, t, off, par } = this, c = Math.cos(h), s = Math.sin(h); t[0] = t[2] = 0; t[1] = Math.sin(h / 2); t[3] = Math.cos(h / 2); qmul(G, 0, t, 0, p, 3); P[0] = p[0] * c + p[2] * s; P[1] = p[1]; P[2] = -p[0] * s + p[2] * c; for (let i = 1; i < CORE; i++) { const a = par[i]; qmul(G, i * 4, G, a * 4, p, 3 + i * 4); qrot(P, i * 3, G, a * 4, off[i * 3], off[i * 3 + 1], off[i * 3 + 2]); for (let k = 0; k < 3; k++) P[i * 3 + k] += P[a * 3 + k]; } }
  private set(p: Pose, i: number) { qmulInv(p, 3 + i * 4, this.G, this.par[i] * 4, this.G, i * 4); }
  private pos(i: number) { const { G, P, off } = this, a = this.par[i]; qrot(P, i * 3, G, a * 4, off[i * 3], off[i * 3 + 1], off[i * 3 + 2]); for (let k = 0; k < 3; k++) P[i * 3 + k] += P[a * 3 + k]; }
  /** 两节反解：a 是大腿或上臂（a+1、a+2 是下一节和末端）。末端到 (x,y,z)，弯曲平面保持原样再偏向 (fx,fy,fz) 一点；末端的世界朝向不变。写回 p */
  reach(p: Pose, a: number, x: number, y: number, z: number, fx: number, fy: number, fz: number, bias = .06, w = 1) {
    const { G, P, t, len } = this, b = a + 1, c = a + 2, l1 = len[b], l2 = len[c], A = a * 3, B = b * 3, C = c * 3; if (w < 1) { x = P[C] + (x - P[C]) * w; y = P[C + 1] + (y - P[C + 1]) * w; z = P[C + 2] + (z - P[C + 2]) * w; }
    let tx = x - P[A], ty = y - P[A + 1], tz = z - P[A + 2], d = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1e-6; tx /= d; ty /= d; tz /= d; d = Math.min(Math.max(d, .2), (l1 + l2) * .998); let ex = P[B] - P[A], ey = P[B + 1] - P[A + 1], ez = P[B + 2] - P[A + 2]; const cx = P[C] - P[A], cy = P[C + 1] - P[A + 1], cz = P[C + 2] - P[A + 2], cl = 1 / (Math.sqrt(cx * cx + cy * cy + cz * cz) || 1e-6);
    qarc(t, 0, cx * cl, cy * cl, cz * cl, tx, ty, tz); qrot(t, 4, t, 0, ex, ey, ez); let px = t[4] + fx * bias, py = t[5] + fy * bias, pz = t[6] + fz * bias, k = px * tx + py * ty + pz * tz; px -= k * tx; py -= k * ty; pz -= k * tz; k = 1 / (Math.sqrt(px * px + py * py + pz * pz) || 1); const u = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - u * u)) * k, kx = tx * u + px * h, ky = ty * u + py * h, kz = tz * u + pz * h, i1 = 1 / l1, i2 = 1 / l2;
    const gx = (P[C] - P[B]) * i2, gy = (P[C + 1] - P[B + 1]) * i2, gz = (P[C + 2] - P[B + 2]) * i2; for (let q = 0; q < 4; q++) t[20 + q] = G[c * 4 + q]; qarc(t, 0, ex * i1, ey * i1, ez * i1, kx * i1, ky * i1, kz * i1); qmul(t, 8, t, 0, G, a * 4); for (let q = 0; q < 4; q++) G[a * 4 + q] = t[8 + q]; this.set(p, a); qarc(t, 0, gx, gy, gz, (tx * d - kx) * i2, (ty * d - ky) * i2, (tz * d - kz) * i2); qmul(t, 8, t, 0, G, b * 4); for (let q = 0; q < 4; q++) G[b * 4 + q] = t[8 + q]; this.set(p, b); for (let q = 0; q < 4; q++) G[c * 4 + q] = t[20 + q]; this.set(p, c); this.pos(b); this.pos(c);
  }
  /** 手的朝向：手指指 f，掌心朝 n（世界方向）。s = 1 左 -1 右 */
  palm(p: Pose, hand: number, s: number, fx: number, fy: number, fz: number, nx: number, ny: number, nz: number, w = 1) { const { t, G } = this; let l = 1 / (Math.hypot(fx, fy, fz) || 1); fx *= l; fy *= l; fz *= l; l = nx * fx + ny * fy + nz * fz; nx -= l * fx; ny -= l * fy; nz -= l * fz; l = -1 / (Math.hypot(nx, ny, nz) || 1); nx *= l; ny *= l; nz *= l; const a = fx * s, b = fy * s, c = fz * s; qbasis(t, 0, a, b, c, nx, ny, nz, b * nz - c * ny, c * nx - a * nz, a * ny - b * nx); qnlerp(G, hand * 4, G, hand * 4, t, 0, w); this.set(p, hand); }
  /** 局部加一个转动：绕父骨坐标系的轴 */
  turn(p: Pose, i: number, x: number, y: number, z: number, a: number) { const { t } = this; if (a < 1e-5 && a > -1e-5) return; qaxis(t, 0, x, y, z, a); qmul(t, 4, t, 0, p, 3 + i * 4); for (let k = 0; k < 4; k++) p[3 + i * 4 + k] = t[4 + k]; }
  /** 整个人绕竖直轴转（姿势在朝向坐标系里） */
  spin(p: Pose, a: number) { if (!a) return; const c = Math.cos(a), s = Math.sin(a), x = p[0], z = p[2]; p[0] = x * c + z * s; p[2] = -x * s + z * c; this.turn(p, 0, 0, 1, 0, a); }
  /** 左右镜像 */
  mirror(p: Pose) { const m = this.m; m.set(p); p[0] = -m[0]; for (let i = 0; i < CORE; i++) { const a = 3 + i * 4, b = 3 + MIRROR[i] * 4; p[a] = m[b]; p[a + 1] = -m[b + 1]; p[a + 2] = -m[b + 2]; p[a + 3] = m[b + 3]; } }
  /** 身体最低的地方离地多高（扣掉各部位的厚度）。先调 fk；g(x,z) 是相对脚底点的地面高度 */
  low(g0: number, gx: number, gz: number) { const { P, G, t, gal } = this, F = gal ? THIN : FAT; let m = 9; for (let i = 0; i < F.length; i++) { const b = F[i][0] * 3, y = P[b + 1] - F[i][1] - (g0 + P[b] * gx + P[b + 2] * gz); if (y < m) m = y; } for (let h = 0; h < 2; h++) { const b = h ? BI.handR : BI.handL; qrot(t, 0, G, b * 4, h ? -.13 : .13, 0, 0); const y = P[b * 3 + 1] + t[1] - .012 - (g0 + (P[b * 3] + t[0]) * gx + (P[b * 3 + 2] + t[2]) * gz); if (y < m) m = y; /* 指尖 */ } qrot(t, 0, G, BI.head * 4, 0, gal ? .055 : .13, .01); const y = P[BI.head * 3 + 1] + t[1] - (gal ? .09 : .10) - (g0 + (P[BI.head * 3] + t[0]) * gx + (P[BI.head * 3 + 2] + t[2]) * gz); return y < m ? y : m; }
  /** 胸口朝哪（世界方向的 y：1 仰面 -1 趴着）、右侧朝上多少 */
  chestUp() { const { t, G } = this; qrot(t, 0, G, BI.chest * 4, 0, 0, 1); return t[1]; }
  rightUp() { const { t, G } = this; qrot(t, 0, G, BI.chest * 4, -1, 0, 0); return t[1]; }
  /** 胯到脖子的水平朝向 */
  axis() { const { P } = this, n = BI.neck * 3; return Math.atan2(P[n] - P[0], P[n + 2] - P[2]); }
}
export const lerpPose = (o: Pose, b: Pose, w: number) => { for (let k = 0; k < 3; k++) o[k] += (b[k] - o[k]) * w; for (let i = 0; i < CORE; i++) qnlerp(o, 3 + i * 4, o, 3 + i * 4, b, 3 + i * 4, w); };
export type { F32 };
