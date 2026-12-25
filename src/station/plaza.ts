// 站前广场：把 plan.json 里 g=plaza 的件交给破坏模块；花坛的叶子借街区绿篱的实例画，花坛被掀掉时跟着收
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { groundY } from '../city/ground';
import planJson from './plan.json';
export interface PlazaItem { a: string; p: V3; yaw: number; id: number }
type Plan = typeof planJson;
/** 花坛里三丛灌木的中心（资产本地坐标），和 plaza.py 的 st_bed 一致 */
const CLUMP = [-1.48, 0, 1.48], beds = (plan: Plan) => plan.place.filter(q => q.a === 'st_bed');
/** 花坛要的叶丛，每个花坛 3 丛 x 6 株。街区总装把它接在 buildIslands 返回的绿篱后面，一次画完，不加绘制调用 */
export function shrubs(plan: Plan = planJson): { pos: V3; s: number }[] {
  const out: { pos: V3; s: number }[] = []; let k = 0; const h = () => { const v = Math.sin(++k * 91.7) * 43758.5453; return v - Math.floor(v); };
  for (const b of beds(plan)) { const c = Math.cos(b.yaw), s = Math.sin(b.yaw); for (const m of CLUMP) for (const [u, w] of [[-0.44, -0.44], [0.12, -0.4], [0.5, -0.2], [-0.18, 0.06], [0.34, 0.24], [-0.46, 0.3]]) { const x = m + u + (h() - 0.5) * 0.12, z = w + (h() - 0.5) * 0.1; out.push({ pos: [b.p[0] + x * c + z * s, b.p[1] + 0.32, b.p[2] - x * s + z * c], s: 0.66 + h() * 0.24 }); } }
  return out;
}
export function create(ctx: Ctx, plan: Plan) {
  const items: PlazaItem[] = [], clumps: { id: number; at: V3; first: number; up: boolean }[] = []; let im: THREE.InstancedMesh | null = null, tick = 0; const home: THREE.Matrix4[] = [], none = new THREE.Matrix4().makeScale(0, 0, 0);
  return {
    /** 摆好的件和破坏模块编号，灯和声音按它找 */
    items,
    async init(): Promise<void> {
      const at = beds(plan);
      await Promise.all(plan.place.filter(q => q.g === 'plaza').map(async q => {
        // 地铁口跨在洞上，用规格里的高度；别的落在真实地面上
        const [x, y, z] = q.p, p: V3 = [x, q.a === 'st_subway' ? y : groundY(x, z), z], id = await ctx.destruction.spawn(q.a.startsWith('st_') ? '../station/' + q.a : q.a, p, q.yaw); items.push({ a: q.a, p, yaw: q.yaw, id });
        if (q.a === 'st_bed') CLUMP.forEach((m, i) => clumps.push({ id, at: [m, 0.5, -0.12], first: (at.indexOf(q) * CLUMP.length + i) * 6, up: true }));
      }));
      const n = shrubs(plan).length, g = ctx.render.scene.getObjectByName('shrubs') as THREE.InstancedMesh | undefined; if (!g || g.count < n || !ctx.destruction.standing) return;
      im = g; const m = new THREE.Matrix4(), v = new THREE.Vector3(), w = shrubs(plan); for (let i = 0; i < n; i++) { g.getMatrixAt(g.count - n + i, m); v.setFromMatrixPosition(m); if (v.distanceTo(new THREE.Vector3(...w[i].pos)) > 0.01) { console.warn('车站：花坛的叶丛没接在绿篱最后'); im = null; return; } home.push(m.clone()); }
    },
    /** 每帧只看一丛：灌木那一件不在原位了就收掉叶子，倒流回来再放回去 */
    update(): void {
      if (!im || !clumps.length) return; const c = clumps[tick++ % clumps.length], up = ctx.destruction.standing!(c.id, c.at); if (up === c.up) return;
      c.up = up; const base = im.count - home.length; for (let i = c.first; i < c.first + 6; i++) im.setMatrixAt(base + i, up ? home[i] : none); im.instanceMatrix.needsUpdate = true;
    },
  };
}
