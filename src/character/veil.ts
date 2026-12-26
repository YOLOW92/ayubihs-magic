// 挡在镜头和主角之间的人偶：镜头不为它们让路（一让就冲到后脑勺上），改成让它们化成一层网点。这里只算“谁、淡到几成”，写进一张小表；人偶的材质拿 VEIL 去用。
// 只跟已有的位置比远近，不打射线，每帧几微秒。
import type * as THREE from 'three';
import { clamp, type F32 } from './qmath';

const SLOTS = 6, NEAR = 2.5, THIN = .2;
/** 给材质用的 vec2 数组：[人偶号 + 1, 留几成]，号是 0 的格子空着 */
export const VEIL = { value: new Float32Array(SLOTS * 2) };
interface Dolls { count: number; state: ArrayLike<number>; whole(d: number, o: Float64Array): void; centre(d: number, k: number, o: Float64Array): boolean }
const dolls = () => (globalThis as unknown as { __mq?: { link?: Dolls } }).__mq?.link;

export class Veil {
  private p = new Float64Array(8); /** 头、胸、右手 */ readonly at: F32 = new Float32Array(9); private seen = new Uint8Array(SLOTS);
  /** 线段 c→q 和竖着的一根 (x,z)、从 y0 到 y1 最近有多远；主角自己身上那一小截不算 */
  private gap(c: THREE.Vector3, i: number, x: number, y0: number, y1: number, z: number) {
    const a = this.at, dx = a[i] - c.x, dy = a[i + 1] - c.y, dz = a[i + 2] - c.z, l2 = dx * dx + dz * dz || 1e-6, u = clamp(((x - c.x) * dx + (z - c.z) * dz) / l2, 0, .95), y = c.y + dy * u, v = y < y0 ? y0 - y : y > y1 ? y - y1 : 0; return Math.hypot(c.x + dx * u - x, c.z + dz * u - z, v);
  }
  /** (fx, fz) 镜头平着朝哪 */
  update(dt: number, cam: THREE.PerspectiveCamera, fx: number, fz: number, on: boolean) {
    const L = dolls(), V = VEIL.value, S = this.seen, p = this.p, c = cam.position; if (!L) return; S.fill(0);
    if (on) for (let d = 0; d < L.count; d++) {
      const broken = L.state[d] === 2; if (!broken) L.whole(d, p); else if (!L.centre(d, 3, p)) continue; const x = p[0], z = p[2], dx = x - c.x, dz = z - c.z, r2 = dx * dx + dz * dz; if (r2 > NEAR * NEAR) continue;
      /* 立着的从小腿到头顶；碎了的只看躯干那一块 */ const y0 = p[1] + (broken ? -.3 : .3), y1 = p[1] + (broken ? .3 : 1.62); let hit = false; for (let i = 0; i < 9 && !hit; i += 3) hit = this.gap(c, i, x, y0, y1, z) < .34;
      /* 没挡着人，可贴着镜头站，一个后背占掉三分之一画面 */ if (!hit && !(r2 < 1.7 * 1.7 && c.y < y1 + .5 && dx * fx + dz * fz > .15)) continue;
      let k = -1; for (let s = 0; s < SLOTS; s++) if (V[s * 2] === d + 1) { k = s; break; } else if (k < 0 && V[s * 2] === 0) k = s; if (k < 0) continue; if (V[k * 2] === 0) { V[k * 2] = d + 1; V[k * 2 + 1] = 1; } S[k] = 1;
    }
    for (let s = 0; s < SLOTS; s++) { const o = s * 2; if (V[o] === 0) continue; if (S[s]) V[o + 1] = Math.max(THIN, V[o + 1] - dt * (1 - THIN) / .1); else if ((V[o + 1] += dt * (1 - THIN) / .2) >= 1) V[o] = V[o + 1] = 0; }
  }
}
