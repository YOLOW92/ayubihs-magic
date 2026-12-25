// 街区给的静态盒子常常粗到盖进可破坏的楼里（整个街廓一个盒子）。楼一塌，碎块就会搁在看不见的盒子顶上。
// 所以把盒子里压着楼占地的部分挖掉：四叉切分，外面的留、里面的扔。物理线程和主线程用同一份结果。
import type { MatKind, V3 } from '../core/contracts';
export interface SBox { pos: V3; half: V3; yaw?: number; mat?: MatKind }
export interface Foot { x: number; z: number; hx: number; hz: number; yaw: number; top: number }
/** 一栋楼的占地（只有大件才挖，车和路灯不挖） */
export function footOf(def: { size: V3; pieces: Float32Array }, pos: V3, yaw: number): Foot | null { return def.pieces.length < 9 * 200 ? null : { x: pos[0], z: pos[2], hx: def.size[0] / 2 + 0.15, hz: def.size[2] / 2 + 0.15, yaw, top: pos[1] + def.size[1] }; }
/** 平面上一个点转到有向矩形的本地坐标 */
const loc = (px: number, pz: number, x: number, z: number, yaw: number) => { const c = Math.cos(yaw), s = Math.sin(yaw), dx = px - x, dz = pz - z; return [dx * c - dz * s, dx * s + dz * c]; };
const corners = (x: number, z: number, hx: number, hz: number, yaw: number) => { const c = Math.cos(yaw), s = Math.sin(yaw); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + a * hx * c + b * hz * s, z - a * hx * s + b * hz * c]); };
function apart(A: number[][], x: number, z: number, hx: number, hz: number, yaw: number) { const L = A.map(p => loc(p[0], p[1], x, z, yaw)); return L.every(p => p[0] > hx) || L.every(p => p[0] < -hx) || L.every(p => p[1] > hz) || L.every(p => p[1] < -hz); }
export function carve(boxes: SBox[], feet: Foot[]): SBox[] {
  const out: SBox[] = [];
  for (const b of boxes) {
    const near = feet.filter(f => b.pos[1] - b.half[1] < f.top && Math.hypot(b.pos[0] - f.x, b.pos[2] - f.z) < Math.hypot(b.half[0], b.half[2]) + Math.hypot(f.hx, f.hz)); if (!near.length) { out.push(b); continue; }
    const yaw = b.yaw ?? 0, cut = (x: number, z: number, hx: number, hz: number) => {
      const A = corners(x, z, hx, hz, yaw), hit = near.filter(f => !apart(A, f.x, f.z, f.hx, f.hz, f.yaw) && !apart(corners(f.x, f.z, f.hx, f.hz, f.yaw), x, z, hx, hz, yaw)); if (!hit.length) { out.push({ ...b, pos: [x, b.pos[1], z], half: [hx, b.half[1], hz] }); return; }
      if (hit.some(f => A.every(p => { const l = loc(p[0], p[1], f.x, f.z, f.yaw); return Math.abs(l[0]) <= f.hx && Math.abs(l[1]) <= f.hz; }))) return; if (Math.max(hx, hz) < 0.55) return;
      const c = Math.cos(yaw), s = Math.sin(yaw); if (hx >= hz) { cut(x + c * hx / 2, z - s * hx / 2, hx / 2, hz); cut(x - c * hx / 2, z + s * hx / 2, hx / 2, hz); } else { cut(x + s * hz / 2, z + c * hz / 2, hx, hz / 2); cut(x - s * hz / 2, z - c * hz / 2, hx, hz / 2); }
    }; cut(b.pos[0], b.pos[2], b.half[0], b.half[2]);
  } return out;
}
