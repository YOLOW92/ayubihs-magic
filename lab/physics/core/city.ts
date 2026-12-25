// 真街区：摆放顺序和 src/city/props.ts、trees.ts 一致（游戏里先后由下载快慢决定，这里固定下来）。
import type { AssetDef, Cmd } from '#src/destruction/defs';
import type { V3 } from '#src/core/contracts';
export interface Pack { tag: string; defs: Record<string, AssetDef>; layout: Layout; colliders: { boxes: number[][]; slots: Record<string, number[][]>; rest: Record<string, number[][]> }; height: Int16Array; ground: { R: number; heightN: number; heightStep: number }; train: { top: number; off: number } }
export interface Layout { buildings: { a: string; slot: string; front: [number, number]; yaw: number }[]; items: { a: string; p: V3; yaw: number; door?: number }[]; guardrail: [number, number][][]; rail: { a: string; x: number; z0: number; z1: number; zc: number; train: { a: string; n: number; z: number } }; trees: [number, number, number][] }
export const groundY = (P: Pack, x: number, z: number) => { const { R, heightN: N } = P.ground, i = Math.floor((x + R) * 4), j = Math.floor((z + R) * 4); return i < 0 || j < 0 || i >= N || j >= N ? 0 : P.height[j * N + i] / 1000; };
const parts = (d: AssetDef) => { let n = d.pieces.length / 9; for (let i = 0; i < d.pieces.length; i += 9) n += d.protos[d.pieces[i]].chunks.length; return n; };

/** 摆出整个街区的命令；which 可以只摆一部分（调试用） */
export function cityCmds(P: Pack, which = /./): { cmds: Cmd[]; names: string[] } {
  const cmds: Cmd[] = [], names: string[] = [], id = new Map<string, number>(); let base = 0; const L = P.layout, g = (x: number, z: number) => groundY(P, x, z);
  const put = (a: string, pos: V3, yaw: number) => { const d = P.defs[a]; if (!d || !which.test(a)) return; let k = id.get(a); if (k === undefined) { id.set(a, k = id.size); cmds.push({ c: 'asset', id: k, def: d }); } cmds.push({ c: 'spawn', asset: k, id: names.length, base, pos, yaw, fixed: false }); names.push(a); base += parts(d); };
  cmds.push({ c: 'ground', x0: -P.ground.R + P.ground.heightStep / 2, z0: -P.ground.R + P.ground.heightStep / 2, step: P.ground.heightStep, nx: P.ground.heightN, nz: P.ground.heightN, y: P.height, scale: 0.001 });
  for (const b of L.buildings) { const d = P.defs[b.a].size[2] / 2; put(b.a, [b.front[0] - Math.sin(b.yaw) * d, 0, b.front[1] - Math.cos(b.yaw) * d], b.yaw); }
  for (const i of L.items) { const a = i.door && P.defs[i.a + '_open'] ? i.a + '_open' : i.a; put(a, [i.p[0], i.p[1] <= 0.15 ? g(i.p[0], i.p[2]) : i.p[1], i.p[2]], i.yaw); }
  const s = P.defs.guardrail, ax = s.size[0] >= s.size[2], len = Math.max(s.size[0], s.size[2]);
  for (const run of L.guardrail) { let i = 0, prev = run[0]; while (i < run.length - 1) { let j = i + 1; while (j < run.length && Math.hypot(run[j][0] - prev[0], run[j][1] - prev[1]) < len) j++; if (j >= run.length) break; const dx = run[j][0] - prev[0], dz = run[j][1] - prev[1], l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l, x = prev[0] + ux * len / 2, z = prev[1] + uz * len / 2; put('guardrail', [x, g(x, z), z], ax ? Math.atan2(-uz, ux) : Math.atan2(ux, uz)); prev = [prev[0] + ux * len, prev[1] + uz * len]; i = j - 1; } }
  const R = L.rail, r = P.defs[R.a], rx = r.size[0] >= r.size[2], rl = Math.max(r.size[0], r.size[2]); for (let i = Math.ceil((R.z0 - R.zc) / rl), e = Math.floor((R.z1 - R.zc) / rl); i <= e; i++) put(R.a, [R.x, 0, R.zc + i * rl], rx ? Math.PI / 2 : 0);
  const t = P.defs[R.train.a], tx = t.size[0] >= t.size[2], tl = Math.max(t.size[0], t.size[2]) + 0.35; for (let i = 0; i < R.train.n; i++) put(R.train.a, [R.x - P.train.off, P.train.top, R.train.z + i * tl], tx ? Math.PI / 2 : 0);
  for (const [x, z, h] of L.trees) { const k = h / 8; put(k < 0.92 ? 'tree_s' : k < 1.08 ? 'tree_m' : 'tree_l', [x, g(x, z), z], x * 7 + z); }
  // 六个地块都有正式的楼，顶替楼的盒子只留 rest（同 src/city/index.ts）
  const boxes = [...P.colliders.boxes, ...Object.values(P.colliders.rest).flat()]; cmds.push({ c: 'static', boxes: boxes.map(b => ({ pos: [b[0], b[1], b[2]], half: [b[3], b[4], b[5]], yaw: b[6] })) });
  return { cmds, names };
}
