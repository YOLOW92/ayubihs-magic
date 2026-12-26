// 人在楼里时的两件事：
// 1 外皮没破的楼层平时不画屋里（看不见，省）。镜头或主角进了楼，所在层和上下各一层照画，不然隔墙、柱子、家具全没有，只剩楼板和窗。
// 2 屋里的亮是烘在墙面、家具上的，照不到会动的主角，进屋就成一个黑影。补一盏跟着人走的弱灯：头顶有楼板、那层没停电才亮，进出门口渐变。
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { K } from './defs';
import type { Query } from './query';
import type { Inst, View } from './view';

const UP = new THREE.Vector3(0, 1, 0), O = new THREE.Vector3();
/** 灯多亮（坎德拉）：主角身上得到的光和烘在墙上的差不多，离墙一米也不会照出一个亮斑 */ const LAMP = 1.5;

export function createIndoor(ctx: Ctx, view: View, q: Query) {
  /** 每栋楼各层从多高开始（本地 y），按承重件和隔墙的底算；没有的层是无穷大 */
  const base = new Map<Inst, Float32Array>(), levels = (n: Inst) => { let L = base.get(n); if (!L) { base.set(n, L = new Float32Array(104).fill(1e9)); n.L.json.pieces.forEach((p, i) => { const k = view.kind[n.base + i], f = p.floor % 100, j = n.base + i; if (k === K.column || k === K.core || (k === K.wall && p.floor < 100)) L![f] = Math.min(L![f], view.aabb[j * 6 + 1] - n.pose[1]); }); } return L; };
  /** 这一点在哪栋楼里、第几层、离外墙多深。不在楼里返回 null */
  const at = (p: THREE.Vector3, slack: number) => {
    for (const n of view.insts) {
      if (!n || n.nP <= 200 || p.x < n.min[0] - 1 || p.x > n.max[0] + 1 || p.z < n.min[2] - 1 || p.z > n.max[2] + 1 || p.y > n.max[1]) continue;
      const a = 2 * Math.atan2(n.pose[4], n.pose[6]), c = Math.cos(a), s = Math.sin(a), dx = p.x - n.pose[0], dz = p.z - n.pose[2], S = n.L.json.size, deep = Math.min(S[0] / 2 - Math.abs(dx * c - dz * s), S[2] / 2 - Math.abs(dx * s + dz * c)); if (deep < -slack) continue;
      const L = levels(n), y = p.y - n.pose[1] + 0.5; let f = 0; for (let k = 1; k < 104; k++) if (L[k] <= y) f = k; return { n, f, deep };
    } return null;
  };
  const lamp = ctx.lights.flash({ pos: [0, -50, 0], color: [1, 0.92, 0.8], intensity: 0, range: 6, duration: Infinity, keep: true, curve: () => 1 /* 有曲线的每次排格子都最后插，前面留的位子不会再被挤掉 */ }); let k = 0, roof = false;
  return {
    /** 每帧 view.pose 之前调：决定哪几层屋里要画 */
    look() { const e = ctx.render.camera.position, h = ctx.player?.pos, a = at(e, 0.5), b = h ? at(O.copy(h), 0.5) : null; view.watch(0, a ? a.n.id : -1, a ? a.f : 0); view.watch(1, b ? b.n.id : -1, b ? b.f : 0); },
    light(now: number) {
      const h = ctx.player?.pos; if (!h) return; const a = at(h, 0); let want = 0;
      if (a) { if (ctx.time.frame % 6 === 0) { const c = q.cast(O.set(h.x, h.y + 1.9, h.z), UP, 6); roof = !!c && c.kind === 'piece'; } const F = a.n.frame, on = F ? F.dim[a.f] > now : a.n.still > a.n.nP * 0.6; if (roof && on) want = Math.max(0, Math.min(1, a.deep / 1.6)); } else roof = false;
      k += (want - k) * Math.min(1, ctx.time.realDt * 5); if (k < 0.004) k = want ? k : 0; lamp.intensity = LAMP * k; if (!k) return;
      // 灯放在人和镜头之间、齐头高：照得到看得见的这一面，又离吊顶远，顶上不出光斑
      const e = ctx.render.camera.position, dx = e.x - h.x, dz = e.z - h.z, l = Math.hypot(dx, dz) || 1, r = Math.min(1, l * 0.5); lamp.pos[0] = h.x + dx / l * r; lamp.pos[1] = h.y + 1.6; lamp.pos[2] = h.z + dz / l * r;
    },
  };
}
