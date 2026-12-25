// 站房：摆 plan.json 里 g 为 hall 的件，站钟的两根指针按 now 走（开局 18:42）
import type { Ctx, V3 } from '../core/contracts';
interface Place { a: string; p: number[]; yaw: number; g: string }
export interface Plan { place: Place[] }
/** 破坏模块画面层里用到的几样。指针是普通构件：静止时画面不会自己重画，改完位姿要给那一件补写一次矩阵 */
interface View {
  insts: { id: number; base: number; pose: Float64Array; L: { json: { pieces: { p: string }[]; clock?: V3 } } }[];
  loc: Float64Array; rest: Float64Array; owner: Int32Array; slot: Int32Array;
  of(p: number): { place(s: number, x: number, y: number, z: number, a: number, b: number, c: number, d: number, k: number): void };
}
interface Hand { p: number; reach: number; out: number; period: number; phase: number; last: number }
const REST = -1, START = 18 * 3600 + 42 * 60;
export function create(ctx: Ctx, plan: Plan): { init(): Promise<void>; update(): void; ids: Map<string, number[]> } {
  const ids = new Map<string, number[]>(), hands: Hand[] = [], at: V3 = [0, 0, 0]; let view: View | null = null, tick = NaN;
  return {
    ids,
    async init() {
      const jobs = plan.place.filter(q => q.g === 'hall').map(async q => { const id = await ctx.destruction.spawn((q.a.startsWith('st_') ? '../station/' : '') + q.a, q.p as V3, q.yaw); (ids.get(q.a) ?? ids.set(q.a, []).get(q.a)!).push(id); });
      await Promise.all(jobs); view = (window as unknown as { __destr?: { view: View } }).__destr?.view ?? null; const n = view?.insts[ids.get('st_shed')?.[0] ?? -1], c = n?.L.json.clock; if (!view || !n || !c) return;
      for (let k = 0; k < 3; k++) at[k] = n.pose[k] + c[k]; // 站钟朝西（-X），楼梯间摆放不转
      n.L.json.pieces.forEach((q, i) => { const p = n.base + i, h = q.p === 'hand_h' ? 43200 : q.p === 'hand_m' ? 3600 : 0; if (!h) return; const y = view!.loc[p * 7 + 1] - c[1], z = view!.loc[p * 7 + 2] - c[2]; hands.push({ p, reach: Math.hypot(y, z), out: view!.loc[p * 7] - c[0], period: h, phase: n.id, last: NaN }); });
    },
    update() {
      if (!view || !hands.length) return; const t = Math.floor(ctx.time.now); if (t === tick) return; tick = t; const s = START + t, V = view;
      for (const h of hands) {
        if (V.owner[h.p] !== REST) continue; const a = (s % h.period) / h.period * Math.PI * 2, i = h.p * 7, pose = V.insts[h.phase].pose;
        // 朝西看过去顺时针 = 绕 +X 从 +Y 转向 +Z；网格本身朝 +Z 建，先转到朝西
        const sy = Math.SQRT1_2, sa = Math.sin(a / 2), ca = Math.cos(a / 2), x = sa * sy, y = -ca * sy, z = -sa * sy, w = ca * sy, L = V.loc, R = V.rest;
        L[i] = at[0] - pose[0] + h.out; L[i + 1] = at[1] - pose[1] + Math.cos(a) * h.reach; L[i + 2] = at[2] - pose[2] + Math.sin(a) * h.reach; L[i + 3] = x; L[i + 4] = y; L[i + 5] = z; L[i + 6] = w;
        for (let k = 0; k < 7; k++) R[i + k] = L[i + k] + (k < 3 ? pose[k] : 0); if (V.slot[h.p] >= 0) V.of(h.p).place(V.slot[h.p], R[i], R[i + 1], R[i + 2], x, y, z, w, 1);
      }
    },
  };
}
